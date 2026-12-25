/**
 * Turns the transcript events of a live voice session into the two things
 * the chat needs (BES-702): a question for the chat model, and the small
 * talk that the voice model answered itself. The signal "this needs the chat
 * model" carries no text, so the question is what the user said since the
 * last closed turn. No timers and no network here: the caller passes the
 * events, so recorded calls can be replayed in tests.
 */

/** A pause this long after a reply starts a new turn of the user. */
export const NEW_TURN_PAUSE_MS = 700

/** One word during an answer is a "yes" or "uh-huh", not an interruption. */
const INTERRUPTION_WORDS = 2

/** With fewer words a match with the spoken answer can be chance. */
const MIN_COMPARED_WORDS = 4

/** The voice changes some words of the text it speaks, such as numbers. */
const SPOKEN_ANSWER_SHARE = 0.6

export interface VoiceTranscriptDelta {
  text: string
  startMs: number
  endMs: number
}

export interface VoiceLocalTurn {
  userText: string
  assistantText: string
}

export interface VoiceQuestion {
  delegationId: string
  text: string
  /** The question as the voice model wrote it, for when no words came. */
  modelText: string
}

interface UserSegment {
  text: string
  endMs: number
  reply: string
  isDuringAnswer: boolean
}

function cleanTranscript(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function listWords(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

export function isInterruption(text: string): boolean {
  const words = text.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word))

  return words.length >= INTERRUPTION_WORDS
}

/**
 * True when the voice only read out the answer of the chat model. That text
 * is already in the chat, whatever the user said meanwhile.
 */
export function isSpokenAnswer(reply: string, spokenText: string): boolean {
  const words = listWords(reply)

  if (words.length < MIN_COMPARED_WORDS) {
    return false
  }

  const spokenWords = new Set(listWords(spokenText))
  const sharedWords = words.filter(word => spokenWords.has(word))

  return sharedWords.length / words.length >= SPOKEN_ANSWER_SHARE
}

export function createVoiceBridge() {
  let closedSegments: UserSegment[] = []
  let segments: UserSegment[] = []
  let pendingDelegation: {
    id: string
    offsetMs: number
    modelText: string
  } | null = null
  let answeredUntilMs = -1
  let isAnswerOpen = false

  /**
   * False for a word that came too late for a question already taken. It
   * belongs to that question, so it must not start a new one.
   */
  function addUserDelta(delta: VoiceTranscriptDelta): boolean {
    if (!pendingDelegation && delta.startMs <= answeredUntilMs) {
      return false
    }

    const current = segments.at(-1)
    const isNewTurn = !current || (
      (
        current.reply.trim().length > 0
        || (current.isDuringAnswer && !isAnswerOpen)
      )
      && delta.startMs - current.endMs >= NEW_TURN_PAUSE_MS
    )

    if (isNewTurn) {
      segments.push({
        text: delta.text,
        endMs: delta.endMs,
        reply: '',
        isDuringAnswer: isAnswerOpen,
      })

      return true
    }

    current.text += delta.text
    current.endMs = delta.endMs

    return true
  }

  function addVoiceDelta(delta: VoiceTranscriptDelta): void {
    const current = segments.at(-1)

    if (current && !pendingDelegation) {
      current.reply += delta.text
    }
  }

  /** The answer to the last question has been spoken to its end. */
  function closeAnswer(): void {
    isAnswerOpen = false
  }

  function startDelegation(
    id: string,
    offsetMs: number,
    modelText: string = '',
  ): void {
    pendingDelegation = { id, offsetMs, modelText }
  }

  /**
   * False while words from before the signal can still arrive. The caller
   * waits a moment for them, or a late transcript cuts the question.
   */
  function isQuestionComplete(): boolean {
    const current = segments.at(-1)

    return !pendingDelegation
      || Boolean(current && current.endMs >= pendingDelegation.offsetMs)
  }

  /**
   * Closes the pending question. The text is empty when the voice model
   * signals again without new words, for example after a correction it has
   * already passed on. Turns before the question are closed with it, so the
   * spoken answer is never taken for small talk.
   */
  function takeQuestion(): VoiceQuestion | null {
    if (!pendingDelegation) {
      return null
    }

    const { id, offsetMs, modelText } = pendingDelegation
    const text = cleanTranscript(segments.at(-1)?.text ?? '')

    pendingDelegation = null
    isAnswerOpen = true
    answeredUntilMs = offsetMs
    closedSegments = [...closedSegments, ...segments.slice(0, -1)]
    segments = []

    return { delegationId: id, text, modelText: cleanTranscript(modelText) }
  }

  /**
   * The finished small talk, oldest first. The last turn stays open until
   * `isFinal`, because the user or the voice may still add to it. What the
   * voice said after a single word during an answer is that answer, which is
   * already in the chat. After an interruption it is a reply to the user.
   */
  function takeLocalTurns(isFinal: boolean = false): VoiceLocalTurn[] {
    const closedCount = isFinal
      ? segments.length
      : Math.max(0, segments.length - 1)
    const finished = [...closedSegments, ...segments.slice(0, closedCount)]

    closedSegments = []
    segments = segments.slice(closedCount)

    return finished.flatMap((segment) => {
      if (segment.isDuringAnswer && !isInterruption(segment.text)) {
        return []
      }

      const userText = cleanTranscript(segment.text)
      const assistantText = cleanTranscript(segment.reply)

      return userText && assistantText ? [{ userText, assistantText }] : []
    })
  }

  return {
    addUserDelta,
    addVoiceDelta,
    closeAnswer,
    startDelegation,
    isQuestionComplete,
    takeQuestion,
    takeLocalTurns,
  }
}

export type VoiceBridge = ReturnType<typeof createVoiceBridge>
