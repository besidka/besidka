import { isInterruption } from '~/utils/voice-chat/bridge'
import { decodePcm } from '~/utils/voice-chat/pcm'
import { createSilenceWatch } from '~/utils/voice-chat/silence-watch'
import type {
  VoiceTextKind,
  VoiceTransport,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { createWebSocketSession } from '~/utils/voice-chat/websocket-session'

/**
 * The next part is made when this little of the voice is left. Parts that
 * come in the meantime go out together, because xAI bills each of them.
 */
const NEXT_PART_WHEN_LEFT_SECONDS = 2.5

/** The voice goes on when a noise turned out to be no words. */
const NO_WORDS_WAIT_MS = 3_000

/** Tells the call that the voice still speaks, between two texts. */
const VOICE_PULSE_MS = 500

interface SpokenPart {
  isNote: boolean
  /** A word for the time the user waits. The answer goes before it. */
  isFiller?: boolean
  text: string
}

interface ExpectedResponse {
  /** The voice model makes a "talk" also by itself. */
  kind: VoiceTextKind
  questionId: string | null
  text: string
}

interface RunningResponse extends ExpectedResponse {
  /** Length of the text that already came as sound. */
  receivedLength: number
  /** The words of the next sound. */
  words: string
  isIgnored: boolean
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {}
}

function readQuestion(value: unknown): string {
  try {
    return readString(readRecord(JSON.parse(readString(value))).question)
  } catch {
    return ''
  }
}

/**
 * Grok Voice (BES-711). It asks the chat model through a function call and
 * then reads the answer word for word from texts of the app. The sound of a
 * text comes at once, much faster than it plays. So the player, and not
 * xAI, holds what the user has not heard: it pauses for any sound of the
 * user, goes on after a "yes" and forgets the rest after more words.
 */
export function createXaiVoiceTransport(
  options: VoiceTransportOptions,
): VoiceTransport {
  const createdAt = Date.now()
  let readyAt: number | null = null
  let textInputs = 0
  let questionId: string | null = null
  let droppedQuestionId: string | null = null
  let isAnswerDue = false
  let parts: SpokenPart[] = []
  let expected: ExpectedResponse | null = null
  let response: RunningResponse | null = null
  let isUserSpeaking = false
  /** The user started to speak after the last question. */
  let hasNewWords = false
  let isPaused = false
  /** Grok answers what the user has just said, maybe with a new question. */
  let isReplyDue = false
  let isNextReplyIgnored = false
  let userStartMs = 0
  let lastPulseAt = 0
  let noWordsTimer: ReturnType<typeof setTimeout> | undefined

  const silence = createSilenceWatch({
    onEvent: options.onEvent,
    isAnswerDue: () => isAnswerDue,
  })

  const session = createWebSocketSession({
    ...options,
    createAudioEvent: audio => ({ type: 'input_audio_buffer.append', audio }),
    onServerEvent,
    onSpokenText: sendVoiceText,
    onTick,
    onEvent(event) {
      if (event.type === 'ready') {
        readyAt = Date.now()
        silence.restart()
      }

      if (event.type === 'closed') {
        clearTimeout(noWordsTimer)
        silence.stop()
        reportUsage()
      }

      options.onEvent(event)
    },
  })

  function readClock(): number {
    return Date.now() - createdAt
  }

  function reportUsage(): void {
    if (readyAt === null) {
      return
    }

    options.onEvent({
      type: 'usage',
      usage: {
        activeSeconds: Math.round((Date.now() - readyAt) / 1_000),
        standbySeconds: 0,
        tokens: { textInputs },
      },
    })
  }

  function sendVoiceText(text: string, kind: VoiceTextKind): void {
    const now = readClock()

    lastPulseAt = now
    silence.restart()
    options.onEvent({
      type: 'voice-text',
      delta: { text, startMs: now, endMs: now },
      kind,
    })
  }

  function onTick(): void {
    const kind = isPaused ? null : session.player.getPlayingKind()

    if (kind && readClock() - lastPulseAt >= VOICE_PULSE_MS) {
      sendVoiceText('', kind)
    }

    speakNext()
  }

  /** xAI bills each of these. */
  function sendItem(item: Record<string, unknown>): void {
    textInputs += 1
    session.send({ type: 'conversation.item.create', item })
  }

  function takeNextPart(): SpokenPart | null {
    const [first] = parts

    if (!first || first.isNote) {
      return parts.shift() ?? null
    }

    const noteIndex = parts.findIndex(part => part.isNote)
    const count = noteIndex === -1 ? parts.length : noteIndex

    return {
      isNote: false,
      text: parts.splice(0, count).map(part => part.text).join(' '),
    }
  }

  function getPartKind(part: SpokenPart): VoiceTextKind {
    if (part.isFiller) {
      return 'filler'
    }

    return part.isNote ? 'talk' : 'answer'
  }

  function speakNext(): void {
    if (response || expected || isUserSpeaking || isPaused || isReplyDue) {
      return
    }

    if (session.player.getWaitingSeconds() > NEXT_PART_WHEN_LEFT_SECONDS) {
      return
    }

    const part = takeNextPart()

    if (!part) {
      return
    }

    expected = {
      kind: getPartKind(part),
      questionId,
      text: part.text,
    }

    if (part.isNote) {
      session.send({
        type: 'response.create',
        response: {
          instructions: `Speak the language of the user. ${part.text}`,
        },
      })

      return
    }

    sendItem({
      type: 'force_message',
      role: 'assistant',
      content: [{ type: 'output_text', text: part.text }],
    })
  }

  function addPart(id: string, part: SpokenPart): void {
    if (id !== questionId || id === droppedQuestionId) {
      return
    }

    if (!part.isFiller) {
      isAnswerDue = false
    }

    parts = [...parts.filter(waiting => !waiting.isFiller), part]
    speakNext()
  }

  function dropSpeech(): void {
    droppedQuestionId = questionId
    isAnswerDue = false
    parts = []
    stopSpeech()
  }

  function stopSpeech(): void {
    isPaused = false
    session.player.clear()

    if (response) {
      response.isIgnored = true
    }
  }

  /**
   * The user spoke into words that are no answer. A part of the answer can
   * already wait behind them: then the voice goes on, because throwing the
   * sound away would lose that part.
   */
  function stopTalk(): void {
    parts = parts.filter(part => !part.isFiller)

    if (response?.kind !== 'answer' && !session.player.isWaiting('answer')) {
      stopSpeech()
    }
  }

  function goOn(): void {
    clearTimeout(noWordsTimer)
    isPaused = false
    isReplyDue = false
    session.player.resume()
    speakNext()
  }

  function onUserSpeechStarted(): void {
    clearTimeout(noWordsTimer)
    silence.restart()
    userStartMs = readClock()
    isUserSpeaking = true
    hasNewWords = true
    isNextReplyIgnored = false

    if (parts.length || session.player.getWaitingSeconds() > 0) {
      isPaused = true
      session.player.pause()
    }
  }

  /**
   * A text that the app sends now would replace Grok's own reply, and with
   * it the call with the next question. So the app waits for that reply.
   */
  function waitForReply(): void {
    clearTimeout(noWordsTimer)
    isReplyDue = true
    noWordsTimer = setTimeout(goOn, NO_WORDS_WAIT_MS)
  }

  function onUserSpeechStopped(): void {
    isUserSpeaking = false
    waitForReply()
  }

  function onUserWords(event: Record<string, unknown>): void {
    const text = readString(event.transcript).trim()
    const isFinal = event.status !== 'in_progress'
      && event.type !== 'conversation.item.input_audio_transcription.updated'

    if (!text) {
      return
    }

    silence.restart()

    if (isPaused && isInterruption(text)) {
      if (session.player.getPlayingKind() === 'answer') {
        dropSpeech()
      } else {
        stopTalk()
      }
    }

    if (!isFinal) {
      return
    }

    isUserSpeaking = false

    if (isPaused) {
      isNextReplyIgnored = true
      goOn()
    } else if (isReplyDue) {
      waitForReply()
    }

    options.onEvent({
      type: 'user-text',
      delta: { text: `${text} `, startMs: userStartMs, endMs: readClock() },
    })
  }

  function onResponseCreated(): void {
    const isOutdated = expected?.questionId !== questionId
      || questionId === droppedQuestionId

    response = {
      ...(expected ?? { kind: 'talk', questionId, text: '' }),
      receivedLength: 0,
      words: '',
      isIgnored: expected ? isOutdated : isNextReplyIgnored,
    }

    if (!expected) {
      isNextReplyIgnored = false
      isReplyDue = false
      clearTimeout(noWordsTimer)
    }

    expected = null
  }

  function onSound(event: Record<string, unknown>): void {
    if (!response || response.isIgnored) {
      return
    }

    session.player.play(
      decodePcm(readString(event.delta)),
      response.words,
      response.kind,
    )
    response.words = ''
  }

  function onWords(event: Record<string, unknown>): void {
    if (response) {
      const words = readString(event.delta)

      response.words += words
      response.receivedLength += words.length
    }
  }

  /** xAI stops a text that it still makes when the user speaks. */
  function onResponseDone(event: Record<string, unknown>): void {
    const done = response
    const { status } = readRecord(event.response)

    response = null

    if (!done || done.isIgnored) {
      speakNext()

      return
    }

    if (done.words) {
      session.player.play(new Float32Array(0), done.words, done.kind)
    }

    const rest = done.text.slice(done.receivedLength).trim()

    if (done.kind === 'answer' && status === 'cancelled' && rest) {
      parts.unshift({ isNote: false, text: rest })
    }

    speakNext()
  }

  function onFunctionCall(event: Record<string, unknown>): void {
    const callId = readString(event.call_id)

    if (!callId) {
      return
    }

    if (response?.kind === 'filler' && !hasNewWords) {
      sendItem({
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify({ status: 'The app already works on it.' }),
      })

      return
    }

    if (response?.isIgnored) {
      session.player.clear()
    }

    parts = []
    questionId = callId
    hasNewWords = false
    isAnswerDue = true
    silence.restart()
    sendItem({
      type: 'function_call_output',
      call_id: callId,
      output: JSON.stringify({
        status: 'The app reads the answer aloud when it is ready.',
      }),
    })
    options.onEvent({
      type: 'question',
      id: callId,
      offsetMs: readClock(),
      text: readQuestion(event.arguments),
    })
  }

  function onServerEvent(event: Record<string, unknown>): void {
    switch (event.type) {
      case 'session.updated':
        session.markReady()

        return
      case 'input_audio_buffer.speech_started':
        onUserSpeechStarted()

        return
      case 'input_audio_buffer.speech_stopped':
        onUserSpeechStopped()

        return
      case 'conversation.item.input_audio_transcription.updated':
      case 'conversation.item.input_audio_transcription.completed':
        onUserWords(event)

        return
      case 'response.created':
        onResponseCreated()

        return
      case 'response.output_audio.delta':
        onSound(event)

        return
      case 'response.output_audio_transcript.delta':
        onWords(event)

        return
      case 'response.function_call_arguments.done':
        onFunctionCall(event)

        return
      case 'response.done':
        reportUsage()
        onResponseDone(event)

        return
      case 'error':
        expected = null
        options.onEvent({
          type: 'error',
          code: readString(readRecord(event.error).code) || 'unknown',
        })
    }
  }

  return {
    connect: session.connect,
    speak(id, text) {
      addPart(id, { isNote: false, text })
    },
    announce(id, instruction) {
      addPart(id, { isNote: true, text: instruction })
    },
    fill(id, instruction) {
      addPart(id, { isNote: true, isFiller: true, text: instruction })
    },
    /** Each silent text would cost money, and Grok can ask again. */
    inform() {},
    dropSpeech(id) {
      if (id === questionId) {
        dropSpeech()
      }
    },
    setMuted: session.setMicrophoneMuted,
    close: () => session.close(),
  }
}
