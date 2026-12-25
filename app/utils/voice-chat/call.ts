import type { VoiceCallSeconds } from '#shared/types/voice-chat.d'
import type { VoiceChatEndReason } from '#shared/utils/voice-chat'
import type {
  VoiceLocalTurn,
  VoiceTranscriptDelta,
} from '~/utils/voice-chat/bridge'
import { createVoiceBridge, NEW_TURN_PAUSE_MS } from '~/utils/voice-chat/bridge'
import { createSpeechText } from '~/utils/voice-chat/speech-text'
import type {
  VoiceTransport,
  VoiceTransportEvent,
} from '~/utils/voice-chat/transport'

/** Words from before the signal can arrive this much later. */
const LATE_WORDS_WAIT_MS = 250

/** Without new words for this long, the voice has finished speaking. */
const VOICE_QUIET_MS = 1_200

/** An answer longer than this is read on the screen, not listened to. */
const MAX_SPOKEN_CHARACTERS = 1_500

/** One word during an answer is a "yes" or "uh-huh", not an interruption. */
const INTERRUPTION_WORDS = 2

const NOTICE = {
  approval: 'The answer needs the user\'s permission for a tool. Tell the user '
    + 'in one short sentence that the permission waits on the screen. A '
    + 'spoken yes does not count.',
  failed: 'The chat model could not answer. Tell the user in one short '
    + 'sentence that the details are on the screen.',
  onScreen: 'The rest of the answer is on the screen.',
  skipped: 'Code or a table from this answer is on the screen.',
  silent: 'The chat model finished without a text. The result is on the '
    + 'screen. Tell the user so in one short sentence.',
  unheard: 'No question was heard. Ask the user in one short sentence to '
    + 'repeat it.',
}

export type VoiceCallState
  = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'standby' | 'ended'

export interface VoiceCallOptions {
  limits: { maxCallSeconds: number, maxStandbySeconds: number }
  /** Sends the question to the chat model as a normal message. */
  ask: (question: string) => void | Promise<void>
  /** Stops the reply that is still being written. */
  stopReply: () => void | Promise<void>
  /** Saves the small talk. Runs before the next question is sent. */
  saveTurns: (turns: VoiceLocalTurn[]) => void | Promise<void>
  /** A short sound: the question was heard and went to the chat model. */
  playHeardSound: () => void
  onState: (state: VoiceCallState) => void
  onSeconds: (seconds: VoiceCallSeconds) => void
  onEnd: (reason: VoiceChatEndReason) => void
}

interface RunningAnswer {
  questionId: string
  speech: ReturnType<typeof createSpeechText>
  consumedLength: number
  spokenLength: number
  isMutedByUser: boolean
  hasNamedApproval: boolean
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length
}

/**
 * The rules of one voice call: what goes to the chat model, what is spoken
 * and when the call ends. It knows neither the provider nor the screen.
 */
export function createVoiceCall(options: VoiceCallOptions) {
  const bridge = createVoiceBridge()
  let transport: VoiceTransport | null = null
  let state: VoiceCallState = 'connecting'
  let answer: RunningAnswer | null = null
  let isAsking = false
  let interruption = { text: '', endMs: 0 }
  let unsentText = ''
  let endReason: VoiceChatEndReason | null = null
  let isEnded = false
  let questionQueue: Promise<void> = Promise.resolve()
  let latestQuestionId = ''
  let lateWordsTimer: ReturnType<typeof setTimeout> | undefined
  let voiceQuietTimer: ReturnType<typeof setTimeout> | undefined
  let standbyTimer: ReturnType<typeof setTimeout> | undefined
  let callTimer: ReturnType<typeof setTimeout> | undefined

  function setState(next: VoiceCallState): void {
    if (state === next || state === 'ended') {
      return
    }

    state = next
    options.onState(next)
  }

  function clearTimers(): void {
    clearTimeout(lateWordsTimer)
    clearTimeout(voiceQuietTimer)
    clearTimeout(standbyTimer)
    clearTimeout(callTimer)
  }

  function speakPieces(running: RunningAnswer, pieces: string[]): void {
    for (const piece of pieces) {
      if (running.isMutedByUser) {
        transport?.inform(running.questionId, piece)

        continue
      }

      if (running.spokenLength >= MAX_SPOKEN_CHARACTERS) {
        return
      }

      running.spokenLength += piece.length
      transport?.speak(running.questionId, piece)

      if (running.spokenLength >= MAX_SPOKEN_CHARACTERS) {
        transport?.speak(running.questionId, NOTICE.onScreen)
      }
    }
  }

  /**
   * Stops the old reply, saves the small talk and asks. A question that a
   * newer one overtook before it was sent goes out together with it: the
   * chat model must see what the correction corrects.
   */
  async function sendQuestion(id: string, text: string): Promise<void> {
    unsentText = `${unsentText} ${text}`.trim()

    if (isEnded || id !== latestQuestionId) {
      return
    }

    if (answer) {
      answer = null
      await options.stopReply()
    }

    const turns = bridge.takeLocalTurns()

    if (turns.length > 0) {
      await options.saveTurns(turns)
    }

    if (isEnded || id !== latestQuestionId) {
      return
    }

    answer = {
      questionId: id,
      speech: createSpeechText(),
      consumedLength: 0,
      spokenLength: 0,
      isMutedByUser: false,
      hasNamedApproval: false,
    }
    isAsking = true

    const question = unsentText

    unsentText = ''

    try {
      await options.ask(question)
    } finally {
      isAsking = false
    }
  }

  function dispatchQuestion(): void {
    clearTimeout(lateWordsTimer)

    const question = bridge.takeQuestion()

    if (!question) {
      return
    }

    interruption = { text: '', endMs: 0 }

    if (!question.text) {
      if (answer) {
        answer.questionId = question.delegationId
        latestQuestionId = question.delegationId

        return
      }

      transport?.speak(question.delegationId, NOTICE.unheard)

      return
    }

    latestQuestionId = question.delegationId
    setState('thinking')
    questionQueue = questionQueue.then(async () => {
      try {
        await sendQuestion(question.delegationId, question.text)
      } catch {
        failReply()
      }
    })
  }

  function onUserText(delta: VoiceTranscriptDelta): void {
    if (!answer || answer.isMutedByUser) {
      return
    }

    const isSameTurn = delta.startMs - interruption.endMs < NEW_TURN_PAUSE_MS

    interruption = {
      text: isSameTurn ? interruption.text + delta.text : delta.text,
      endMs: delta.endMs,
    }

    if (countWords(interruption.text) >= INTERRUPTION_WORDS) {
      answer.isMutedByUser = true
    }
  }

  function onVoiceText(): void {
    setState('speaking')
    clearTimeout(voiceQuietTimer)
    voiceQuietTimer = setTimeout(() => {
      setState(answer ? 'thinking' : 'listening')
    }, VOICE_QUIET_MS)
  }

  function finish(reason: VoiceChatEndReason): void {
    if (isEnded) {
      return
    }

    isEnded = true
    answer = null
    clearTimers()

    const turns = bridge.takeLocalTurns(true)

    if (turns.length > 0) {
      options.saveTurns(turns)
    }

    setState('ended')
    options.onEnd(reason)
  }

  /** Every event of the transport goes here. */
  function onTransportEvent(event: VoiceTransportEvent): void {
    if (isEnded) {
      return
    }

    switch (event.type) {
      case 'ready':
        setState('listening')
        callTimer = setTimeout(() => {
          end('limit')
        }, options.limits.maxCallSeconds * 1_000)

        return
      case 'user-text':
        if (bridge.addUserDelta(event.delta)) {
          onUserText(event.delta)
        }

        if (bridge.isQuestionComplete()) {
          dispatchQuestion()
        }

        return
      case 'voice-text':
        bridge.addVoiceDelta(event.delta)
        onVoiceText()

        return
      case 'question':
        bridge.startDelegation(event.id, event.offsetMs)
        options.playHeardSound()

        if (bridge.isQuestionComplete()) {
          dispatchQuestion()

          return
        }

        clearTimeout(lateWordsTimer)
        lateWordsTimer = setTimeout(dispatchQuestion, LATE_WORDS_WAIT_MS)

        return
      case 'usage':
        options.onSeconds(event.seconds)

        return
      case 'standby':
        setState('standby')
        clearTimeout(standbyTimer)
        standbyTimer = setTimeout(() => {
          end('idle')
        }, options.limits.maxStandbySeconds * 1_000)

        return
      case 'active':
        clearTimeout(standbyTimer)

        if (state === 'standby') {
          setState('listening')
        }

        return
      case 'closed':
        finish(endReason ?? (event.isLost ? 'connection-lost' : 'provider'))
    }
  }

  /**
   * The whole visible text of the current reply. A recovered reply can
   * start again from an earlier point: the part already spoken is skipped.
   */
  function updateReply(text: string): void {
    const isReplaced = answer?.questionId !== latestQuestionId

    if (
      !answer
      || isReplaced
      || isAsking
      || text.length <= answer.consumedLength
    ) {
      return
    }

    const added = text.slice(answer.consumedLength)

    answer.consumedLength = text.length
    speakPieces(answer, answer.speech.add(added))
  }

  function finishReply(): void {
    if (!answer || answer.questionId !== latestQuestionId) {
      return
    }

    const finished = answer

    speakPieces(finished, finished.speech.finish())
    answer = null

    if (finished.isMutedByUser) {
      if (state === 'thinking') {
        setState('listening')
      }

      return
    }

    if (finished.spokenLength === 0) {
      transport?.speak(finished.questionId, NOTICE.silent)

      return
    }

    if (finished.speech.hasSkippedContent()) {
      transport?.inform(finished.questionId, NOTICE.skipped)
    }
  }

  function failReply(): void {
    if (!answer) {
      return
    }

    transport?.speak(answer.questionId, NOTICE.failed)
    answer = null
    setState('listening')
  }

  /** The reply waits for a tap. A spoken yes must never approve a tool. */
  function requestApproval(): void {
    if (!answer || answer.hasNamedApproval) {
      return
    }

    answer.hasNamedApproval = true
    transport?.speak(answer.questionId, NOTICE.approval)
  }

  async function end(reason: VoiceChatEndReason): Promise<void> {
    if (isEnded || endReason) {
      return
    }

    endReason = reason

    if (transport) {
      await transport.close()
    }

    finish(reason)
  }

  function attach(voiceTransport: VoiceTransport): void {
    transport = voiceTransport
  }

  return {
    attach,
    onTransportEvent,
    updateReply,
    finishReply,
    failReply,
    requestApproval,
    end,
    /** The user stopped the reply on the screen: nothing more is spoken. */
    dropReply() {
      answer = null
    },
    hasRunningAnswer: () => answer !== null,
  }
}

export type VoiceCall = ReturnType<typeof createVoiceCall>
