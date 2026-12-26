import type { VoiceCallUsage } from '#shared/types/voice-chat.d'
import type { VoiceChatEndReason } from '#shared/utils/voice-chat'
import type { VoiceReplyProgress } from '~/types/voice-call'
import type {
  VoiceLocalTurn,
  VoiceTranscriptDelta,
} from '~/utils/voice-chat/bridge'
import {
  createVoiceBridge,
  isInterruption,
  isSpokenAnswer,
  NEW_TURN_PAUSE_MS,
} from '~/utils/voice-chat/bridge'
import { createPauseFiller } from '~/utils/voice-chat/pause-filler'
import { createSpeechText } from '#shared/utils/speech-text'
import type {
  VoiceNoticeId,
  VoiceTextKind,
  VoiceTransport,
  VoiceTransportEvent,
} from '~/utils/voice-chat/transport'

/** Words from before the signal can arrive this much later. */
const LATE_WORDS_WAIT_MS = 250

/** Without new words for this long, the voice has finished speaking. */
const VOICE_QUIET_MS = 1_200

/** After this much more silence the small talk so far is complete. */
const SMALL_TALK_SAVE_DELAY_MS = 2_000

/** An answer longer than this is read on the screen, not listened to. */
const MAX_SPOKEN_CHARACTERS = 1_500

/** Enough of the latest answers to tell them from small talk. */
const MAX_REMEMBERED_CHARACTERS = 3 * MAX_SPOKEN_CHARACTERS

/** Words that start later than this after the answer are no interruption. */
const INTERRUPTION_WINDOW_MS = 2_000

/** The latest words of the voice, to tell the answer from a filler. */
const COMPARED_VOICE_CHARACTERS = 60

/** No filler is this long, so more words can only be the answer. */
const MAX_FILLER_CHARACTERS = 200

const NOTICE = {
  approval: 'The answer needs the user\'s permission for a tool. Tell the user '
    + 'in one short sentence that the permission waits on the screen. A '
    + 'spoken yes does not count.',
  failed: 'The chat model could not answer. Tell the user in one short '
    + 'sentence that the details are on the screen.',
  onScreen: 'Tell the user in one short sentence that the rest of the answer '
    + 'is on the screen.',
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
  /**
   * Sends the question to the chat model as a normal message. It resolves
   * when the message is on its way, not when the reply is complete: nothing
   * is spoken before that.
   */
  ask: (question: string) => void | Promise<void>
  /** Stops the reply that is still being written. */
  stopReply: () => void | Promise<void>
  /**
   * Saves the small talk. Runs before the next question is sent. Turns that
   * it refuses come again with the next ones; the question never waits.
   */
  saveTurns: (turns: VoiceLocalTurn[]) => void | Promise<void>
  /** How far the running reply is. Null before it has started. */
  readProgress: () => VoiceReplyProgress | null
  /** A short sound: the question was heard and went to the chat model. */
  playHeardSound: () => void
  onState: (state: VoiceCallState) => void
  onUsage: (usage: VoiceCallUsage) => void
  onEnd: (reason: VoiceChatEndReason) => void
}

/** `id` moves to the newest signal of the provider for the same question. */
interface AskedQuestion {
  id: string
  text: string
}

interface RunningAnswer {
  question: AskedQuestion
  speech: ReturnType<typeof createSpeechText>
  consumedLength: number
  spokenLength: number
  spokenText: string
  /** The voice was in the answer when it last spoke, not in a filler. */
  isHeard: boolean
  heardUntilMs: number
  isMutedByUser: boolean
  hasNamedApproval: boolean
  isWaitingForApproval: boolean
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
  let waitingQuestions = 0
  let unsavedTurns: VoiceLocalTurn[] = []
  let turnsQueue: Promise<void> = Promise.resolve()
  let spokenText = ''
  let isVoiceActive = false
  let isVoiceDue = false
  /** The voice says a filler, which is neither an answer nor small talk. */
  let isFilling = false
  /** What the voice said since the answer came during a filler. */
  let wordsAfterFiller: { text: string, length: number } | null = null
  let interruption = { text: '', endMs: 0 }
  let unsentText = ''
  let endReason: VoiceChatEndReason | null = null
  let isEnded = false
  let questionQueue: Promise<void> = Promise.resolve()
  let latestQuestion: AskedQuestion | null = null
  let lateWordsTimer: ReturnType<typeof setTimeout> | undefined
  let voiceQuietTimer: ReturnType<typeof setTimeout> | undefined
  let smallTalkTimer: ReturnType<typeof setTimeout> | undefined
  let standbyTimer: ReturnType<typeof setTimeout> | undefined
  let callTimer: ReturnType<typeof setTimeout> | undefined

  const pauseFiller = createPauseFiller({
    isWaiting: canFillPause,
    isVoiceActive: () => isVoiceActive,
    readProgress: () => getCurrentAnswer() ? options.readProgress() : null,
    say: fillPause,
  })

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
    clearTimeout(smallTalkTimer)
    clearTimeout(standbyTimer)
    clearTimeout(callTimer)
    pauseFiller.stop()
  }

  /**
   * An answer that waits for a tap, was stopped or goes on only on the screen
   * needs no word about its progress.
   */
  function canFillPause(): boolean {
    if (isEnded || endReason || !latestQuestion) {
      return false
    }

    if (!answer) {
      return waitingQuestions > 0
    }

    return !answer.isMutedByUser
      && !answer.isWaitingForApproval
      && answer.spokenLength < MAX_SPOKEN_CHARACTERS
  }

  function fillPause(instruction: string): void {
    if (!latestQuestion) {
      return
    }

    isFilling = true
    wordsAfterFiller = { text: '', length: 0 }

    if (answer) {
      answer.isHeard = false
    }

    transport?.fill(latestQuestion.id, instruction)
  }

  function speak(id: string, text: string): void {
    isVoiceDue = true
    pauseFiller.onVoice()
    transport?.speak(id, text)
  }

  function announce(id: string, noticeId: VoiceNoticeId): void {
    isVoiceDue = true
    pauseFiller.onVoice()
    transport?.announce(id, NOTICE[noticeId], noticeId)
  }

  /**
   * After the last word of an answer the next exchange can be small talk
   * again. The voice may start a while after it got the text, so an answer
   * that was handed over but not heard yet is still open.
   */
  function closeSpokenAnswer(): void {
    if (!answer && !waitingQuestions && !isVoiceDue && !isVoiceActive) {
      bridge.closeAnswer()
    }
  }

  /**
   * The reply that the caller reports now. The end of a stopped reply can
   * come when the next question is already on its way, and must not touch it.
   */
  function getCurrentAnswer(): RunningAnswer | null {
    return !isAsking && answer?.question === latestQuestion ? answer : null
  }

  function speakPieces(running: RunningAnswer, pieces: string[]): void {
    for (const piece of pieces) {
      if (running.isMutedByUser) {
        transport?.inform(running.question.id, piece)

        continue
      }

      if (running.spokenLength >= MAX_SPOKEN_CHARACTERS) {
        return
      }

      running.spokenLength += piece.length
      running.spokenText += ` ${piece}`
      spokenText = `${spokenText} ${piece}`.slice(-MAX_REMEMBERED_CHARACTERS)
      speak(running.question.id, piece)

      if (running.spokenLength >= MAX_SPOKEN_CHARACTERS) {
        announce(running.question.id, 'onScreen')
      }
    }
  }

  /** One save at a time: a question waits for the one that is running. */
  function saveSmallTalk(isFinal: boolean = false): Promise<void> {
    turnsQueue = turnsQueue.then(() => sendSmallTalk(isFinal))

    return turnsQueue
  }

  /**
   * Saving takes a second or two. Done in the silence after small talk, it
   * does not hold up the next question.
   */
  function scheduleSmallTalkSave(): void {
    if (answer || waitingQuestions || !bridge.isQuestionComplete()) {
      return
    }

    smallTalkTimer = setTimeout(() => {
      saveSmallTalk(true)
    }, SMALL_TALK_SAVE_DELAY_MS)
  }

  async function sendSmallTalk(isFinal: boolean): Promise<void> {
    const newTurns = bridge.takeLocalTurns(isFinal).filter((turn) => {
      return !isSpokenAnswer(turn.assistantText, spokenText)
    })
    const turns = [...unsavedTurns, ...newTurns]

    unsavedTurns = []

    if (turns.length === 0) {
      return
    }

    try {
      await options.saveTurns(turns)
    } catch {
      unsavedTurns = [...turns, ...unsavedTurns]
    }
  }

  /**
   * Stops the old reply, saves the small talk and asks. A question that a
   * newer one overtook before it was sent goes out together with it: the
   * chat model must see what the correction corrects.
   */
  async function sendQuestion(asked: AskedQuestion): Promise<void> {
    unsentText = `${unsentText} ${asked.text}`.trim()

    if (isEnded || asked !== latestQuestion) {
      return
    }

    if (answer) {
      answer = null
      await options.stopReply()
    }

    await saveSmallTalk()

    if (isEnded || asked !== latestQuestion) {
      return
    }

    answer = {
      question: asked,
      speech: createSpeechText(),
      consumedLength: 0,
      spokenLength: 0,
      spokenText: '',
      isHeard: false,
      heardUntilMs: 0,
      isMutedByUser: false,
      hasNamedApproval: false,
      isWaitingForApproval: false,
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
      if (latestQuestion && (answer || waitingQuestions)) {
        latestQuestion.id = question.delegationId

        return
      }

      if (!question.modelText) {
        announce(question.delegationId, 'unheard')

        return
      }
    }

    const asked: AskedQuestion = {
      id: question.delegationId,
      text: question.text || question.modelText,
    }

    latestQuestion = asked
    waitingQuestions += 1
    setState('thinking')
    isFilling = false
    wordsAfterFiller = null
    pauseFiller.start()
    questionQueue = questionQueue.then(async () => {
      try {
        await sendQuestion(asked)
      } catch {
        failQuestion(asked)
      } finally {
        waitingQuestions -= 1
      }
    })
  }

  /**
   * Only an answer that is being spoken can be interrupted. A "thanks" or
   * "do you hear me" while the user still waits must not silence the answer
   * that is on its way.
   */
  function onUserText(delta: VoiceTranscriptDelta): void {
    if (!answer || answer.isMutedByUser || !answer.isHeard) {
      return
    }

    const isSameTurn = delta.startMs - interruption.endMs < NEW_TURN_PAUSE_MS
    const isLate = delta.startMs - answer.heardUntilMs > INTERRUPTION_WINDOW_MS

    if (isLate && !(isSameTurn && interruption.text)) {
      return
    }

    interruption = {
      text: isSameTurn ? interruption.text + delta.text : delta.text,
      endMs: delta.endMs,
    }

    if (isInterruption(interruption.text)) {
      answer.isMutedByUser = true
      isVoiceDue = false
      transport?.dropSpeech(answer.question.id)
    }
  }

  /**
   * GPT-Live gets the answer while it still says a filler and goes on without
   * a pause. Its words show where the answer begins.
   */
  function guessVoiceKind(text: string): VoiceTextKind {
    if (!wordsAfterFiller) {
      return 'answer'
    }

    if (answer && answer.spokenLength > 0) {
      wordsAfterFiller = {
        text: (wordsAfterFiller.text + text).slice(-COMPARED_VOICE_CHARACTERS),
        length: wordsAfterFiller.length + text.length,
      }

      if (
        isSpokenAnswer(wordsAfterFiller.text, answer.spokenText)
        || wordsAfterFiller.length > MAX_FILLER_CHARACTERS
      ) {
        wordsAfterFiller = null
        isFilling = false

        return 'answer'
      }
    }

    return isFilling ? 'filler' : 'talk'
  }

  function onVoiceText(kind: VoiceTextKind, endMs: number): void {
    clearTimeout(smallTalkTimer)
    isVoiceActive = true
    isVoiceDue = false
    pauseFiller.onVoice()

    if (kind === 'answer' && answer && answer.spokenLength > 0) {
      answer.isHeard = true
      answer.heardUntilMs = endMs
    }

    setState('speaking')
    clearTimeout(voiceQuietTimer)
    voiceQuietTimer = setTimeout(() => {
      isVoiceActive = false
      isFilling = false
      setState(answer ? 'thinking' : 'listening')
      closeSpokenAnswer()
      scheduleSmallTalkSave()
    }, VOICE_QUIET_MS)
  }

  function finish(reason: VoiceChatEndReason): void {
    if (isEnded) {
      return
    }

    isEnded = true
    answer = null
    clearTimers()

    sendSmallTalk(true)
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
        clearTimeout(smallTalkTimer)
        isFilling = false
        pauseFiller.onUserWords()

        if (wordsAfterFiller) {
          wordsAfterFiller.text = ''
        }

        if (bridge.addUserDelta(event.delta)) {
          onUserText(event.delta)
        }

        if (bridge.isQuestionComplete()) {
          dispatchQuestion()
        }

        return
      case 'voice-text': {
        const kind = event.kind ?? guessVoiceKind(event.delta.text)

        if (kind !== 'filler') {
          bridge.addVoiceDelta(event.delta)
        }

        onVoiceText(kind, event.delta.endMs)

        return
      }
      case 'question':
        if (endReason) {
          return
        }

        clearTimeout(smallTalkTimer)
        bridge.startDelegation(event.id, event.offsetMs, event.text)
        options.playHeardSound()

        if (bridge.isQuestionComplete()) {
          dispatchQuestion()

          return
        }

        clearTimeout(lateWordsTimer)
        lateWordsTimer = setTimeout(dispatchQuestion, LATE_WORDS_WAIT_MS)

        return
      case 'usage':
        options.onUsage(event.usage)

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
    const current = getCurrentAnswer()

    if (!current || text.length <= current.consumedLength) {
      return
    }

    const added = text.slice(current.consumedLength)

    current.consumedLength = text.length
    speakPieces(current, current.speech.add(added))
  }

  /**
   * Speaks the last words now, although the reply may still go on after a
   * tool. A short answer without a line break would wait for the end.
   */
  function flushReply(): void {
    const current = getCurrentAnswer()

    if (current) {
      speakPieces(current, current.speech.finish())
    }
  }

  function finishReply(): void {
    const finished = getCurrentAnswer()

    if (!finished) {
      return
    }

    speakPieces(finished, finished.speech.finish())
    transport?.setReplyState?.('done')
    answer = null

    if (finished.isMutedByUser) {
      if (state === 'thinking') {
        setState('listening')
      }

      closeSpokenAnswer()

      return
    }

    if (finished.spokenLength === 0) {
      announce(finished.question.id, 'silent')

      return
    }

    if (finished.speech.hasSkippedContent()) {
      transport?.inform(finished.question.id, NOTICE.skipped)
    }

    closeSpokenAnswer()
  }

  /** A newer question speaks for itself, so an older failure stays silent. */
  function failQuestion(asked: AskedQuestion): void {
    if (isEnded || asked !== latestQuestion) {
      return
    }

    answer = null
    transport?.setReplyState?.('done')
    announce(asked.id, 'failed')
    setState('listening')
  }

  function failReply(): void {
    const failed = getCurrentAnswer()

    if (failed) {
      failQuestion(failed.question)
    }
  }

  /** The reply waits for a tap. A spoken yes must never approve a tool. */
  function requestApproval(): void {
    const waiting = getCurrentAnswer()

    if (!waiting) {
      return
    }

    waiting.isWaitingForApproval = true
    transport?.setReplyState?.('approval')

    if (waiting.hasNamedApproval) {
      return
    }

    waiting.hasNamedApproval = true
    announce(waiting.question.id, 'approval')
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
    flushReply,
    finishReply,
    failReply,
    requestApproval,
    /** The user tapped, and the reply goes on. */
    resumeReply() {
      const resumed = getCurrentAnswer()

      if (resumed?.isWaitingForApproval) {
        resumed.isWaitingForApproval = false
        transport?.setReplyState?.('running')
      }
    },
    end,
    /** The user stopped the reply on the screen: nothing more is spoken. */
    dropReply() {
      if (answer) {
        transport?.dropSpeech(answer.question.id)
      }

      answer = null
      isVoiceDue = false
      closeSpokenAnswer()

      if (state === 'thinking') {
        setState('listening')
      }
    },
    hasRunningAnswer: () => answer !== null,
  }
}

export type VoiceCall = ReturnType<typeof createVoiceCall>
