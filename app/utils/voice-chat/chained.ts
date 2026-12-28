import { parseError } from 'evlog'
import { ulid } from 'ulid'
import type { ChainedVoiceModels } from '#shared/types/voice-chat.d'
import { CHAINED_SPEECH_MAX_CHARACTERS } from '#shared/utils/voice-chat-chained'
import {
  speakWithDevice,
  stopDeviceVoice,
} from '~/utils/read-aloud/device-voice'
import { isInterruption } from '~/utils/voice-chat/bridge'
import { decodeSpeech } from '~/utils/voice-chat/decode-speech'
import { isEchoOfVoice } from '~/utils/voice-chat/echo'
import type { PcmCapture } from '~/utils/voice-chat/pcm-capture'
import { startFrameCapture } from '~/utils/voice-chat/pcm-capture'
import { createPcmPlayer } from '~/utils/voice-chat/pcm-player'
import { createSilenceWatch } from '~/utils/voice-chat/silence-watch'
import type { SpokenNoticeId } from '~/utils/voice-chat/spoken-notices'
import {
  countSpokenWords,
  isStopRequest,
} from '~/utils/voice-chat/spoken-words'
import type {
  VoiceCallService,
  VoiceReplyState,
  VoiceTextKind,
  VoiceTransport,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { VoiceTransportError } from '~/utils/voice-chat/transport'
import { VoiceInputUploadQueue } from '~/utils/voice-input/upload-queue'
import type { VoiceInputFrame } from '~/utils/voice-input/vad'
import { PhraseCutter } from '~/utils/voice-input/vad'
import { encodePhraseWav } from '~/utils/voice-input/wav'

/** The user has finished the question when nothing more comes for this long. */
const QUESTION_PAUSE_SECONDS = 1.2

/** A shorter sound, such as a cough, does not pause the voice. */
const MIN_USER_VOICE_SECONDS = 0.25

/** The next sound is made when this little of the voice is left. */
const NEXT_SOUND_WHEN_LEFT_SECONDS = 12

/** Tells the call that the voice still speaks, between two texts. */
const VOICE_PULSE_MS = 500

const USAGE_INTERVAL_MS = 10_000

/** The room still sounds for a moment after the voice of the device. */
const DEVICE_ECHO_MS = 400

/** Some browsers never report the end of a text. */
const DEVICE_MS_PER_CHARACTER = 200

const DEVICE_MAX_START_MS = 5_000

/** Waiting that is shorter needs no word. */
const WAITING_NOTICE_AFTER_MS = 8_000

const MAX_REMEMBERED_CHARACTERS = 1_500

/** "Yes, please go ahead" is an answer to the card, not a new question. */
const MAX_APPROVAL_ANSWER_WORDS = 4

export interface ChainedVoiceServices {
  /** The device speaks, so no text leaves it and no sound can be paused. */
  isDeviceVoice: boolean
  /** The server checks these when the user saved no models. */
  models: ChainedVoiceModels
  transcribe: (
    phrase: { wav: Uint8Array, sequence: number },
    signal: AbortSignal,
  ) => Promise<{ text: string, cost: number }>
  synthesize: (
    text: string,
    signal: AbortSignal,
  ) => Promise<{ file: ArrayBuffer, cost: number }>
  /** The installed voice for the language of a text. */
  findDeviceVoice: (text: string) => SpeechSynthesisVoice | null
  /** A fixed sentence in the language of the question. */
  getNotice: (noticeId: SpokenNoticeId, question: string) => string
}

/** Thrown when the device has no installed voice for the language. */
export class DeviceVoiceMissingError extends Error {
  constructor() {
    super('This device has no voice for the language of the answer')
    this.name = 'DeviceVoiceMissingError'
  }
}

interface SpokenPart {
  kind: VoiceTextKind
  text: string
}

interface HeardPhrase {
  startMs: number
  endMs: number
  /** The voice was speaking, so the words can be a "yes" or an echo. */
  isOverVoice: boolean
}

/** A refusal stays a refusal; a lost connection is worth one more try. */
function isWorthRetry(exception: unknown): boolean {
  const { status } = parseError(exception)

  return !status || status >= 500
}

async function withRetry<T>(
  request: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  try {
    return await request()
  } catch (exception) {
    if (signal.aborted || !isWorthRetry(exception)) {
      throw exception
    }

    return await request()
  }
}

/**
 * A voice chat without a live voice model (BES-704). The app itself finds
 * the phrases in the sound of the microphone, has them written down, asks
 * the chat model and has the answer read aloud. Every request goes through
 * the server, which adds its cost to the call.
 *
 * There is no small talk: whatever the user says goes to the chat model.
 * While the voice of a provider speaks, the user can interrupt it. The
 * browser does not remove the voice of the device from the microphone, so
 * the microphone rests while that voice speaks.
 */
export function createChainedVoiceTransport(
  options: VoiceTransportOptions,
  services: ChainedVoiceServices,
): VoiceTransport {
  const { audioContext, microphone, speaker, onEvent } = options
  const createdAt = Date.now()
  const noticeSounds = new Map<string, Float32Array<ArrayBuffer>>()
  const heardPhrases = new Map<number, HeardPhrase>()
  let capture: PcmCapture | null = null
  let cutter = new PhraseCutter(audioContext.sampleRate)
  let sequence = 0
  let userVoiceSeconds = 0
  let userStartMs = 0
  let words = ''
  let wordsStartMs = 0
  let wordsEndMs = 0
  let question = ''
  let questionId: string | null = null
  let droppedQuestionId: string | null = null
  let replyState: VoiceReplyState = 'done'
  let waitingSinceMs = 0
  let parts: SpokenPart[] = []
  let loading: AbortController | null = null
  let loadingKind: VoiceTextKind | null = null
  let isAnswerHeard = false
  let isPaused = false
  let devicePart: SpokenPart | null = null
  let deviceTimer: ReturnType<typeof setTimeout> | undefined
  let deviceQuietAtMs = 0
  let spokenText = ''
  let lastPulseMs = 0
  let isReady = false
  let isClosed = false
  let usageTimer: ReturnType<typeof setInterval> | undefined

  const player = createPcmPlayer({
    context: audioContext,
    speaker,
    onText: sendVoiceText,
    onTick,
    onBlocked: () => onEvent({ type: 'error', code: 'playback-blocked' }),
  })

  const silence = createSilenceWatch({
    onEvent,
    isAnswerDue: () => replyState === 'running' || isVoiceBusy(),
  })

  const queue = new VoiceInputUploadQueue<{ text: string, cost: number }>({
    upload: (job, signal) => {
      return withRetry(() => services.transcribe(job, signal), signal)
    },
    onResult: (job, result) => {
      onEvent({ type: 'spent', cost: result.cost })
      onUserWords(heardPhrases.get(job.sequence)!, result.text)
      heardPhrases.delete(job.sequence)
    },
    onError: (_job, exception) => fail('dictation', exception),
  })

  speaker.muted = false

  function readClock(): number {
    return Date.now() - createdAt
  }

  function fail(service: VoiceCallService, exception: unknown): void {
    if (!isClosed) {
      onEvent({ type: 'failed', service, exception })
    }
  }

  function reportUsage(): void {
    onEvent({
      type: 'usage',
      usage: {
        activeSeconds: Math.round(readClock() / 1_000),
        standbySeconds: 0,
      },
    })
  }

  function isVoiceBusy(): boolean {
    return devicePart !== null || player.getWaitingSeconds() > 0
  }

  /** The user speaks, or it is not clear yet what the user has said. */
  function isUserTurn(): boolean {
    return userVoiceSeconds >= MIN_USER_VOICE_SECONDS
      || cutter.hasPendingVoice
      || queue.pendingCount > 0
      || words.length > 0
  }

  function sendVoiceText(text: string, kind: VoiceTextKind): void {
    const now = readClock()

    lastPulseMs = now
    silence.restart()

    if (text) {
      isAnswerHeard = true
      spokenText = `${spokenText} ${text}`.slice(-MAX_REMEMBERED_CHARACTERS)
    }

    onEvent({
      type: 'voice-text',
      delta: { text, startMs: now, endMs: now },
      kind,
    })
  }

  /** Between two sounds of one answer the voice only takes a breath. */
  function getSpeakingKind(): VoiceTextKind | null {
    if (isPaused) {
      return null
    }

    return devicePart?.kind
      ?? player.getPlayingKind()
      ?? (loading && isAnswerHeard ? loadingKind : null)
  }

  function onTick(): void {
    const kind = getSpeakingKind()

    if (kind && readClock() - lastPulseMs >= VOICE_PULSE_MS) {
      sendVoiceText('', kind)
    }

    speakNext()
  }

  /**
   * The first sentence goes alone, so the voice starts early. Later ones go
   * together, which sounds better and makes fewer requests.
   */
  function takeNextPart(): SpokenPart | null {
    const first = parts.shift()

    if (!first || !isVoiceBusy()) {
      return first ?? null
    }

    let { text } = first

    while (
      parts[0]?.kind === first.kind
      && text.length + parts[0].text.length < CHAINED_SPEECH_MAX_CHARACTERS
    ) {
      text = `${text} ${parts.shift()!.text}`
    }

    return { kind: first.kind, text }
  }

  function speakNext(): void {
    if (isClosed || loading || devicePart || !parts.length || isUserTurn()) {
      return
    }

    if (services.isDeviceVoice) {
      if (readClock() >= deviceQuietAtMs) {
        speakOnDevice(parts.shift()!)
      }

      return
    }

    if (player.getWaitingSeconds() <= NEXT_SOUND_WHEN_LEFT_SECONDS) {
      loadSound(takeNextPart()!)
    }
  }

  async function requestSound(
    part: SpokenPart,
    signal: AbortSignal,
  ): Promise<Float32Array<ArrayBuffer>> {
    const saved = noticeSounds.get(part.text)

    if (saved) {
      return saved
    }

    const { file, cost } = await withRetry(
      () => services.synthesize(part.text, signal),
      signal,
    )

    onEvent({ type: 'spent', cost })

    const samples = await decodeSpeech(file)

    if (part.kind !== 'answer') {
      noticeSounds.set(part.text, samples)
    }

    return samples
  }

  async function loadSound(part: SpokenPart): Promise<void> {
    const controller = new AbortController()

    loading = controller
    loadingKind = part.kind

    try {
      const samples = await requestSound(part, controller.signal)

      if (loading !== controller) {
        return
      }

      loading = null
      player.play(samples, part.text, part.kind)

      if (isUserTurn()) {
        isPaused = true
        player.pause()
      }

      speakNext()
    } catch (exception) {
      if (loading === controller) {
        loading = null
        fail('read-aloud', exception)
      }
    }
  }

  function endDevicePart(part: SpokenPart): void {
    if (devicePart !== part) {
      return
    }

    clearTimeout(deviceTimer)
    devicePart = null
    deviceQuietAtMs = readClock() + DEVICE_ECHO_MS
    speakNext()
  }

  function speakOnDevice(part: SpokenPart): void {
    const voice = services.findDeviceVoice(part.text)

    if (!voice) {
      fail('read-aloud', new DeviceVoiceMissingError())

      return
    }

    devicePart = part
    deviceTimer = setTimeout(() => {
      stopDeviceVoice()
      endDevicePart(part)
    }, DEVICE_MAX_START_MS + part.text.length * DEVICE_MS_PER_CHARACTER)
    speakWithDevice({
      voice,
      text: part.text,
      onStart: () => sendVoiceText(part.text, part.kind),
      onEnd: () => endDevicePart(part),
      onError: () => endDevicePart(part),
    })
  }

  function stopVoice(): void {
    parts = []
    loading?.abort()
    loading = null
    isAnswerHeard = false
    isPaused = false
    player.clear()

    if (devicePart) {
      clearTimeout(deviceTimer)
      devicePart = null
      deviceQuietAtMs = readClock() + DEVICE_ECHO_MS
      stopDeviceVoice()
    }
  }

  function addPart(id: string, part: SpokenPart): void {
    if (id !== questionId || id === droppedQuestionId || isClosed) {
      return
    }

    parts = [...parts.filter(waiting => waiting.kind !== 'filler'), part]
    speakNext()
  }

  /**
   * The words go out together with the question. A pause between two phrases
   * would look like two turns to the call.
   */
  function askQuestion(): void {
    question = words
    words = ''
    questionId = ulid()
    droppedQuestionId = null
    stopVoice()
    replyState = 'running'
    waitingSinceMs = readClock()
    silence.restart()
    onEvent({
      type: 'user-text',
      delta: { text: question, startMs: wordsStartMs, endMs: wordsEndMs },
    })
    onEvent({ type: 'question', id: questionId, offsetMs: wordsEndMs })
  }

  /** Also between two sounds of the answer. */
  function isAnswerRunning(phrase: HeardPhrase): boolean {
    return phrase.isOverVoice
      || replyState === 'running'
      || loading !== null
      || parts.length > 0
  }

  /**
   * A reply that waits for a tap must not be lost to a spoken "yes". The
   * user hears once more where to look.
   */
  function onApprovalAnswer(phrase: HeardPhrase, text: string): void {
    if (!isAnswerRunning(phrase) && questionId) {
      addPart(questionId, {
        kind: 'talk',
        text: services.getNotice('approval', question),
      })
    } else if (isStopRequest(text)) {
      stopVoice()
    }
  }

  /**
   * One word while an answer is on its way or is being read is a "yes" or
   * "uh-huh", and what the voice itself said can come back as an echo.
   * Neither is a question. A "stop" ends the answer.
   */
  function onUserWords(phrase: HeardPhrase, transcript: string): void {
    const text = transcript.trim()

    if (isClosed || !text) {
      return
    }

    const canBeEcho = phrase.isOverVoice || replyState === 'approval'

    if (canBeEcho && isEchoOfVoice(text, spokenText)) {
      return
    }

    if (
      !words
      && replyState === 'approval'
      && countSpokenWords(text) <= MAX_APPROVAL_ANSWER_WORDS
    ) {
      onApprovalAnswer(phrase, text)

      return
    }

    if (!words && isAnswerRunning(phrase)) {
      if (isStopRequest(text)) {
        onEvent({ type: 'stop-asked' })

        return
      }

      if (!isInterruption(text)) {
        return
      }
    }

    if (phrase.isOverVoice) {
      droppedQuestionId = questionId
      stopVoice()
    }

    wordsStartMs = words ? wordsStartMs : phrase.startMs
    words = `${words} ${text}`.trim()
    wordsEndMs = phrase.endMs
  }

  function sendPhrase(samples: Float32Array): void {
    sequence += 1
    heardPhrases.set(sequence, {
      startMs: userStartMs,
      endMs: readClock(),
      isOverVoice: isPaused,
    })
    queue.enqueue({
      sequence,
      wav: encodePhraseWav(samples, audioContext.sampleRate),
    })
  }

  /** Nobody speaks and every phrase is written down. */
  function settle(secondsSinceVoice: number): void {
    if (words) {
      if (secondsSinceVoice >= QUESTION_PAUSE_SECONDS) {
        askQuestion()
      }

      return
    }

    if (isPaused) {
      isPaused = false
      player.resume()
    }
  }

  function onFrame(frame: VoiceInputFrame): void {
    if (isClosed || !isReady) {
      return
    }

    if (devicePart || readClock() < deviceQuietAtMs) {
      cutter = new PhraseCutter(audioContext.sampleRate)
      userVoiceSeconds = 0

      return
    }

    const step = cutter.push(frame)

    if (step.voice) {
      if (!userVoiceSeconds) {
        userStartMs = readClock()
      }

      userVoiceSeconds += frame.samples.length / audioContext.sampleRate
      silence.restart()
    }

    if (
      userVoiceSeconds >= MIN_USER_VOICE_SECONDS
      && !isPaused
      && player.getWaitingSeconds() > 0
    ) {
      isPaused = true
      player.pause()
    }

    if (step.phrase) {
      sendPhrase(step.phrase)
    }

    if (!step.voice && !cutter.hasPendingVoice) {
      userVoiceSeconds = 0

      if (queue.pendingCount === 0) {
        settle(step.secondsSinceVoice)
      }
    }
  }

  function close(): void {
    if (isClosed) {
      return
    }

    isClosed = true
    clearInterval(usageTimer)
    silence.stop()
    capture?.stop()
    queue.clear()
    stopVoice()
    player.stop()
    reportUsage()
    onEvent({ type: 'closed', isLost: false })
  }

  return {
    async connect(exchange) {
      const started = await startFrameCapture(
        audioContext,
        microphone,
        onFrame,
      )

      if (isClosed) {
        started.stop()

        throw new VoiceTransportError('closed')
      }

      capture = started

      const answer = await exchange({
        type: 'chained',
        ...services.models,
      })

      if (isClosed) {
        throw new VoiceTransportError('closed')
      }

      if (answer.type !== 'chained') {
        throw new VoiceTransportError('connection-failed')
      }

      isReady = true
      usageTimer = setInterval(reportUsage, USAGE_INTERVAL_MS)
      silence.restart()
      onEvent({ type: 'ready' })
    },
    speak(id, text) {
      addPart(id, { kind: 'answer', text })
    },
    announce(id, _instruction, noticeId) {
      questionId ??= id
      addPart(id, { kind: 'talk', text: services.getNotice(noticeId, question) })
    },
    /** The voice stays silent for a short wait: each word costs money. */
    fill(id) {
      if (readClock() - waitingSinceMs < WAITING_NOTICE_AFTER_MS) {
        return
      }

      waitingSinceMs = readClock()
      addPart(id, {
        kind: 'filler',
        text: services.getNotice('waiting', question),
      })
    },
    setReplyState(state) {
      replyState = state
    },
    inform() {},
    dropSpeech(id) {
      if (id === questionId) {
        droppedQuestionId = id
        replyState = 'done'
        stopVoice()
      }
    },
    stopSpeaking() {
      droppedQuestionId = questionId
      replyState = 'done'
      stopVoice()
    },
    setMuted(isMuted) {
      for (const track of microphone.getAudioTracks()) {
        track.enabled = !isMuted
      }
    },
    async close() {
      close()
    },
  }
}
