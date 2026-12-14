import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import type { VoiceInputProviderId } from '#shared/utils/voice-input'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createError } from 'evlog'

export const VOICE_INPUT_PROVIDER_TIMEOUT_MS = 25_000

export interface VoiceInputTranscriptionRequest {
  userId: number
  provider: VoiceInputProviderId
  modelId: string
  audio: Uint8Array
  language?: string | null
  context?: string
}

export interface VoiceInputTranscriptionResult {
  text: string
  language: string | null
  providerSeconds: number | null
  inputAudioTokens: number | null
  outputTextTokens: number | null
}

const providerNames: Record<VoiceInputProviderId, string> = {
  openai: 'OpenAI',
  google: 'Google',
}

async function readProviderKey(
  userId: number,
  provider: VoiceInputProviderId,
): Promise<string | null> {
  const row = await useDb().query.keys.findFirst({
    where: {
      userId,
      provider,
    },
    columns: {
      apiKey: true,
    },
  })

  if (!row?.apiKey) {
    return null
  }

  return await useDecryptText(row.apiKey)
}

function toBaseLanguage(language: string): string {
  return language.split('-')[0]!.toLowerCase()
}

/**
 * The only provider options voice input ever sends: a language hint and, for
 * OpenAI, the text dictated earlier in the same recording. Never diarization,
 * speaker names, references or any inference about the speaker, which keeps
 * the feature to transcription only (BES-23 legal analysis).
 */
export function buildVoiceInputProviderOptions(
  provider: VoiceInputProviderId,
  language: string | null | undefined,
  context: string | undefined,
): Record<string, Record<string, string | string[]>> {
  if (provider === 'openai') {
    const options: Record<string, string | string[]> = {}

    if (language) {
      options.languages = [toBaseLanguage(language)]
    }

    if (context) {
      options.prompt = context
    }

    return { openai: options }
  }

  const options: Record<string, string | string[]> = {}

  if (language) {
    options.languageCodes = [language]
  }

  return { google: options }
}

function createTranscriptionModel(
  provider: VoiceInputProviderId,
  modelId: string,
  apiKey: string,
): TranscriptionModelV4 {
  if (provider === 'openai') {
    return createOpenAI({ apiKey }).transcription(modelId)
  }

  return createGoogleGenerativeAI({ apiKey }).transcription(modelId)
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readUsage(
  usage: unknown,
): Pick<VoiceInputTranscriptionResult, 'providerSeconds'
| 'inputAudioTokens' | 'outputTextTokens'> {
  const record = (usage ?? {}) as Record<string, unknown>
  const inputDetails = (record.input_token_details
    ?? record.inputTokenDetails
    ?? {}) as Record<string, unknown>

  return {
    providerSeconds: record.type === 'duration'
      ? readNumber(record.seconds)
      : null,
    inputAudioTokens: readNumber(inputDetails.audio_tokens)
      ?? readNumber(record.input_tokens)
      ?? readNumber(record.total_input_tokens),
    outputTextTokens: readNumber(record.output_tokens)
      ?? readNumber(record.total_output_tokens),
  }
}

function readLanguage(
  language: string | undefined,
  providerMetadata: unknown,
): string | null {
  if (language) {
    return language
  }

  const languages = (providerMetadata as {
    openai?: { languages?: unknown }
  } | undefined)?.openai?.languages

  if (Array.isArray(languages) && typeof languages[0] === 'string') {
    return languages[0]
  }

  return null
}

const SENTENCE_BOUNDARY = /(?<=[.!?…])(\s+)/u
const MIN_REPEATED_SENTENCE_LENGTH = 8

function normalizeSentence(sentence: string): string {
  return sentence.toLocaleLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * Drops a sentence that repeats the one right before it in the same answer.
 * Speech models sometimes loop on unclear audio and return a sentence twice
 * (seen with `gemini-transcribe-1`, BES-604); a person rarely says the same
 * sentence of eight or more characters twice in a row within one phrase.
 */
export function collapseRepeatedSentences(text: string): string {
  const parts = text.split(SENTENCE_BOUNDARY)

  if (parts.length < 3) {
    return text
  }

  let result = parts[0] ?? ''
  let previous = result

  for (let index = 2; index < parts.length; index += 2) {
    const separator = parts[index - 1] ?? ' '
    const sentence = parts[index] ?? ''

    if (
      sentence.trim().length >= MIN_REPEATED_SENTENCE_LENGTH
      && normalizeSentence(previous) === normalizeSentence(sentence)
    ) {
      continue
    }

    result += separator + sentence
    previous = sentence
  }

  return result
}

/**
 * Runs one phrase through the user's own speech-to-text key. It calls the
 * model's `doGenerate()` directly, because `transcribe()` from `ai` drops the
 * provider's usage; this wrapper is the one place to re-check on SDK
 * upgrades. The audio and the text are never logged or stored here.
 */
export async function runVoiceInputTranscription(
  request: VoiceInputTranscriptionRequest,
): Promise<VoiceInputTranscriptionResult> {
  const apiKey = await readProviderKey(request.userId, request.provider)

  if (!apiKey) {
    throw createError({
      message: `Voice input needs your ${providerNames[request.provider]} key`,
      status: 422,
      code: 'voice-input-no-key',
      why: 'The key for the selected voice model is not saved.',
      fix: 'Add the key in Profile, API keys, or pick another voice model.',
    })
  }

  const model = createTranscriptionModel(
    request.provider,
    request.modelId,
    apiKey,
  )

  const result = await model.doGenerate({
    audio: request.audio,
    mediaType: 'audio/wav',
    providerOptions: buildVoiceInputProviderOptions(
      request.provider,
      request.language,
      request.context,
    ),
    abortSignal: AbortSignal.timeout(VOICE_INPUT_PROVIDER_TIMEOUT_MS),
  })
  const usage = readUsage((result as { usage?: unknown }).usage)

  return {
    text: collapseRepeatedSentences(result.text.trim()),
    language: readLanguage(result.language, result.providerMetadata),
    providerSeconds: usage.providerSeconds
      ?? readNumber(result.durationInSeconds),
    inputAudioTokens: usage.inputAudioTokens,
    outputTextTokens: usage.outputTextTokens,
  }
}
