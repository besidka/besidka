import type { VoiceCallTokenUsage } from '#shared/types/voice-chat.d'
import {
  VOICE_CHAT_ANSWER_MARK,
  VOICE_CHAT_NOTE_MARK,
} from '#shared/utils/voice-chat'
import { isInterruption } from '~/utils/voice-chat/bridge'
import { createSilenceWatch } from '~/utils/voice-chat/silence-watch'
import type {
  VoiceTextKind,
  VoiceTransport,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { createWebRtcSession } from '~/utils/voice-chat/webrtc-session'

/** The label that Google expects for the channel with the events. */
const DATA_CHANNEL_LABEL = 'events'

/** The transcript can run ahead of the voice, which is still speaking. */
const VOICE_PULSE_MS = 500

/** Gemini sometimes prints the function call as text and never makes it. */
const PRINTED_CALL = '<function_call'

/**
 * Gemini takes a silent end for an error and tries again. Of the texts that
 * were tried in live talks this one came closest to a short "OK".
 */
const STOPPED_NOTE = 'Done. The user pressed Stop, so this request is '
  + 'finished and needs no answer. Confirm with one word in the language of '
  + 'the user, such as OK, and wait for the next question.'

interface SpokenPart {
  isNote: boolean
  /** A word for the time the user waits. The answer goes before it. */
  isFiller?: boolean
  text: string
}

interface ReadingPart extends SpokenPart {
  spokenLength: number
  isInterrupted: boolean
}

/** The text from the sentence on that the voice was in when it stopped. */
export function listUnreadText(text: string, spokenLength: number): string {
  const spoken = text.slice(0, spokenLength)
  const lastEnd = [...spoken.matchAll(/[.!?…]\s+/g)].at(-1)

  return lastEnd ? text.slice(lastEnd.index + lastEnd[0].length) : text
}

/**
 * A filler closes the function call before there is an answer. With the note
 * alone Gemini at times answered the question by itself.
 */
function toCallResult(part: SpokenPart): Record<string, string> {
  if (part.isFiller) {
    return { answer: 'not ready yet', note: part.text }
  }

  return part.isNote ? { note: part.text } : { answer: part.text }
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function readCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : 0
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {}
}

function countModalityTokens(value: unknown, modality: string): number {
  if (!Array.isArray(value)) {
    return 0
  }

  return value.reduce<number>((sum, entry) => {
    const { modality: name, tokens } = readRecord(entry)

    return name === modality ? sum + readCount(tokens) : sum
  }, 0)
}

/**
 * The counts of the whole session so far. Google bills the thinking as text
 * that the model wrote.
 */
export function parseGoogleLiveUsage(
  value: unknown,
): VoiceCallTokenUsage | null {
  const usage = readRecord(value)

  if (!readCount(usage.total_tokens)) {
    return null
  }

  const cachedAudio = countModalityTokens(
    usage.cached_tokens_by_modality,
    'audio',
  )
  const cachedText = countModalityTokens(
    usage.cached_tokens_by_modality,
    'text',
  )
  const inputAudio = countModalityTokens(
    usage.input_tokens_by_modality,
    'audio',
  )
  const inputText = countModalityTokens(usage.input_tokens_by_modality, 'text')

  return {
    inputAudioTokens: Math.max(0, inputAudio - cachedAudio),
    cachedInputAudioTokens: cachedAudio,
    outputAudioTokens: countModalityTokens(
      usage.output_tokens_by_modality,
      'audio',
    ),
    inputTextTokens: Math.max(0, inputText - cachedText),
    cachedInputTextTokens: cachedText,
    outputTextTokens: countModalityTokens(
      usage.output_tokens_by_modality,
      'text',
    ) + readCount(usage.total_thought_tokens),
  }
}

/**
 * Gemini Live (BES-703). It asks the chat model through a function call. The
 * first part of the answer is the result of that call; the next parts are
 * text turns, one at a time, each after the voice has finished the one
 * before it. Its events carry no times, so ours are the arrival times.
 */
export function createGoogleLiveTransport(
  options: VoiceTransportOptions,
): VoiceTransport {
  const createdAt = Date.now()
  const transcriptSources = new Map<string, string>()
  let readyAt: number | null = null
  let tokens: VoiceCallTokenUsage | undefined
  let questionId: string | null = null
  let openCall: { id: string, name: string } | null = null
  let parts: SpokenPart[] = []
  let reading: ReadingPart | null = null
  let isTurnRunning = false
  let isAnswerDropped = false
  let isAnswerDue = false
  /** The user started to speak after the last question. */
  let hasNewWords = false
  let printedCallCount = 0
  let userStartMs = 0
  let userEndMs = 0
  let voicePulse: ReturnType<typeof setInterval> | undefined

  const silence = createSilenceWatch({
    onEvent: options.onEvent,
    isAnswerDue: () => isAnswerDue && !isAnswerDropped,
  })

  const session = createWebRtcSession({
    ...options,
    channelLabel: DATA_CHANNEL_LABEL,
    isReadyWhenOpen: true,
    onServerEvent,
    onEvent(event) {
      if (event.type === 'ready') {
        readyAt = Date.now()
        silence.restart()
      }

      if (event.type === 'closed') {
        silence.stop()
        clearInterval(voicePulse)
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
        ...(tokens ? { tokens } : {}),
      },
    })
  }

  /** Between two parts Gemini may still say the last words of the first. */
  function getReadingKind(): VoiceTextKind | undefined {
    if (!reading) {
      return undefined
    }

    if (reading.isFiller) {
      return 'filler'
    }

    return reading.isNote ? 'talk' : 'answer'
  }

  function sendVoiceText(text: string): void {
    const now = readClock()

    options.onEvent({
      type: 'voice-text',
      delta: { text, startMs: now, endMs: now },
      kind: getReadingKind(),
    })
  }

  function stopVoicePulse(): void {
    clearInterval(voicePulse)
    voicePulse = undefined
  }

  function takeNextPart(): SpokenPart | null {
    const [first] = parts

    if (!first) {
      return null
    }

    if (openCall || first.isNote) {
      parts = parts.slice(1)

      return first
    }

    const noteIndex = parts.findIndex(part => part.isNote)
    const count = noteIndex === -1 ? parts.length : noteIndex
    const text = parts.slice(0, count).map(part => part.text).join(' ')

    parts = parts.slice(count)

    return { isNote: false, text }
  }

  function speakNext(): void {
    const part = isTurnRunning ? null : takeNextPart()

    if (!part) {
      return
    }

    isTurnRunning = true
    reading = { ...part, spokenLength: 0, isInterrupted: false }

    if (openCall) {
      sendCallResult(toCallResult(part))

      return
    }

    const mark = part.isNote ? VOICE_CHAT_NOTE_MARK : VOICE_CHAT_ANSWER_MARK

    session.send({
      event_type: 'input',
      content: [{ type: 'text', text: `${mark} ${part.text}` }],
    })
  }

  function sendCallResult(result: Record<string, string>): void {
    if (!openCall) {
      return
    }

    session.send({
      event_type: 'function_result',
      call_id: openCall.id,
      name: openCall.name,
      is_error: false,
      result,
    })
    openCall = null
  }

  function addPart(id: string, part: SpokenPart): void {
    if (id !== questionId) {
      return
    }

    if (!part.isFiller) {
      isAnswerDue = false
    }

    parts = [...parts.filter(waiting => !waiting.isFiller), part]
    speakNext()
  }

  /**
   * The voice stops for any word. After a "yes" or "uh-huh" it goes on with
   * the sentence that it was in; after more words the rest is not read.
   */
  function onWordsOfUser(text: string): void {
    if (!reading?.isInterrupted) {
      return
    }

    if (reading.isFiller) {
      parts = parts.filter(part => !part.isFiller)
    } else if (isInterruption(text)) {
      parts = []
    } else if (!reading.isNote) {
      parts.unshift({
        isNote: false,
        text: listUnreadText(reading.text, reading.spokenLength),
      })
    }

    reading = null
  }

  /** Gemini sometimes asks the same question twice. */
  function isRepeated(): boolean {
    return questionId !== null && !hasNewWords
  }

  function askChatModel(id: string, text: string): void {
    if (!isRepeated()) {
      parts = []
      reading = null
    }

    questionId = id
    hasNewWords = false
    isAnswerDropped = false
    isAnswerDue = true
    silence.restart()
    options.onEvent({ type: 'question', id, offsetMs: userEndMs, text })
  }

  function onFunctionCall(event: Record<string, unknown>): void {
    const id = readString(event.call_id)

    if (!id) {
      return
    }

    sendCallResult({
      note: isRepeated()
        ? 'This request goes on in your newest function call.'
        : 'The user has asked something newer.',
    })
    openCall = { id, name: readString(event.name) }

    if (isAnswerDropped && isRepeated()) {
      sendCallResult({ note: STOPPED_NOTE })

      return
    }

    askChatModel(id, readString(readRecord(event.arguments).question))
  }

  function onTranscriptDelta(event: Record<string, unknown>): void {
    const text = readString(event.text)
    const source = transcriptSources.get(readString(event.transcript_id))

    if (!text) {
      return
    }

    silence.restart()

    if (source === 'user') {
      if (event.transcription_type === 'interim') {
        return
      }

      userEndMs = readClock()
      onWordsOfUser(text)
      options.onEvent({
        type: 'user-text',
        delta: {
          text: `${text} `,
          startMs: userStartMs,
          endMs: userEndMs,
        },
      })

      return
    }

    if (text.includes(PRINTED_CALL)) {
      if (isAnswerDropped && isRepeated()) {
        return
      }

      printedCallCount += 1
      askChatModel(`printed_${printedCallCount}`, '')

      return
    }

    if (reading && !reading.isInterrupted) {
      reading.spokenLength += text.length
    }

    sendVoiceText(text)
  }

  function onStatusUpdate(event: Record<string, unknown>): void {
    const usage = parseGoogleLiveUsage(event.usage)

    if (usage) {
      tokens = usage
      reportUsage()
    }

    isTurnRunning = event.status === 'in_progress'

    if (!isTurnRunning && !reading?.isInterrupted) {
      reading = null
    }

    speakNext()
  }

  function onServerEvent(event: Record<string, unknown>): void {
    switch (event.event_type) {
      case 'output.transcript.start':
        transcriptSources.set(
          readString(event.transcript_id),
          readString(event.source),
        )

        if (event.source === 'user') {
          hasNewWords = true
          userStartMs = readClock()
        } else {
          stopVoicePulse()
          voicePulse = setInterval(() => sendVoiceText(''), VOICE_PULSE_MS)
        }

        return
      case 'output.transcript.delta':
        onTranscriptDelta(event)

        return
      case 'output.transcript.stop': {
        const id = readString(event.transcript_id)

        if (transcriptSources.get(id) !== 'user') {
          stopVoicePulse()
        }

        transcriptSources.delete(id)

        return
      }
      case 'output.interrupted':
        stopVoicePulse()

        if (reading) {
          reading.isInterrupted = true
        }

        return
      case 'function_call':
        onFunctionCall(event)

        return
      case 'interaction.status_update':
        onStatusUpdate(event)

        return
      case 'interaction.completed':
      case 'interaction.cancelled':
      case 'interaction.requires_reconnection':
        tokens = parseGoogleLiveUsage(event.usage) ?? tokens
        session.confirmClosed()

        return
      case 'error':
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
    /**
     * Gemini has no silent text: it would answer each one. It asks the chat
     * model again when it needs more.
     */
    inform() {},
    /**
     * Gemini waits for the result of an open call and passes on no other
     * question until then, so a stopped question gets a result too.
     */
    dropSpeech(id) {
      if (id !== questionId) {
        return
      }

      parts = []
      reading = null
      isAnswerDropped = true

      if (openCall) {
        hasNewWords = false
        sendCallResult({ note: STOPPED_NOTE })
      }
    },
    setMuted: session.setMicrophoneMuted,
    close: () => session.close({ event_type: 'interaction.complete' }),
  }
}
