import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import type {
  TranscriptionModelEntry,
  VoiceInputRouteId,
} from '#shared/utils/voice-input'
import {
  coversVoiceInputLanguage,
  getVoiceInputRouteKeyProviderId,
  getVoiceInputRouteLabel,
} from '#shared/utils/voice-input'
import { createGateway } from '@ai-sdk/gateway'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createXai } from '@ai-sdk/xai'
import { createError } from 'evlog'
import type * as schema from '~~/server/db/schema'
import {
  transcribeWithCloudflare,
  transcribeWithOpenRouter,
} from '~~/server/utils/voice-input/gateway-transcribe'
import {
  transcribeWithDeepSeek,
  transcribeWithQwen,
  transcribeWithQwenAudio,
} from '~~/server/utils/voice-input/direct-transcribe'
import {
  getCloudflareGatewayCredentials,
} from '~~/server/utils/gateways/cloudflare'

export const VOICE_INPUT_PROVIDER_TIMEOUT_MS = 25_000

export interface VoiceInputTranscriptionRequest {
  userId: number
  entry: TranscriptionModelEntry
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
  /** USD the route reported for this call (OpenRouter only). */
  providerCost: number | null
}

type KeyProvider = typeof schema.keys.$inferSelect['provider']

async function readProviderKey(
  userId: number,
  route: VoiceInputRouteId,
): Promise<string | null> {
  const provider = getVoiceInputRouteKeyProviderId(route) as KeyProvider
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
 * the feature to transcription only (BES-23 legal analysis). Through Vercel
 * AI Gateway only OpenAI, Google and Deepgram Nova-3 get a hint: other
 * vendors there reject options they do not know with a 400. Nova-3 hears
 * English unless it is told a language or asked to detect it, and writes
 * lowercase text without punctuation unless it is asked to format it.
 */
export function buildVoiceInputProviderOptions(
  entry: Pick<TranscriptionModelEntry, 'route' | 'provider' | 'model'>,
  language: string | null | undefined,
  context: string | undefined,
): Record<string, Record<string, string | string[] | boolean>> {
  const vendor = entry.route === 'vercel' ? entry.provider : entry.route
  const hint = entry.model.languages.hint === 'none' ? null : language

  if (vendor === 'openai') {
    const options: Record<string, string | string[]> = {}

    if (hint) {
      options.languages = [toBaseLanguage(hint)]
    }

    if (context && entry.route === 'openai') {
      options.prompt = context
    }

    return { openai: options }
  }

  if (vendor === 'google') {
    return { google: hint ? { languageCodes: [hint] } : {} }
  }

  if (vendor === 'xai') {
    return { xai: hint ? { language: toBaseLanguage(hint) } : {} }
  }

  if (vendor === 'deepgram') {
    const options: Record<string, string | boolean> = {
      punctuate: true,
      smartFormat: true,
    }

    if (hint) {
      options.language = toBaseLanguage(hint)
    } else if (entry.model.languages.hint !== 'none') {
      options.detectLanguage = true
    }

    return { deepgram: options }
  }

  return {}
}

function createTranscriptionModel(
  entry: TranscriptionModelEntry,
  apiKey: string,
): TranscriptionModelV4 {
  switch (entry.route) {
    case 'openai':
      return createOpenAI({ apiKey }).transcription(entry.model.id)
    case 'google':
      return createGoogleGenerativeAI({ apiKey }).transcription(entry.model.id)
    case 'xai':
      return createXai({ apiKey }).transcription(entry.model.id)
    default:
      return createGateway({ apiKey }).transcription(entry.model.id)
  }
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

function createNoKeyError(route: VoiceInputRouteId) {
  const label = getVoiceInputRouteLabel(route)

  return createError({
    message: `Voice input needs your ${label} key`,
    status: 422,
    code: 'voice-input-no-key',
    why: 'The key for the selected voice model is not saved.',
    fix: 'Add the key in Profile, API keys, or pick another voice model.',
  })
}

/**
 * Qwen-Audio models use another endpoint than Qwen3 ASR. A language that is
 * not on the model's published list is left out of the request, so the model
 * detects it instead of refusing an unknown code.
 */
async function runQwenTranscription(
  entry: TranscriptionModelEntry,
  input: Parameters<typeof transcribeWithQwen>[0],
): ReturnType<typeof transcribeWithQwen> {
  if (!entry.model.id.startsWith('qwen-audio-')) {
    return await transcribeWithQwen(input)
  }

  const isListed = !!input.language
    && coversVoiceInputLanguage(entry.model.languages, input.language)

  return await transcribeWithQwenAudio({
    ...input,
    language: isListed ? input.language : null,
  })
}

/**
 * Runs one phrase through the user's own key on the route of the chosen
 * model. AI SDK routes (OpenAI, Google, xAI, Vercel AI Gateway) call the
 * model's `doGenerate()` directly, because `transcribe()` from `ai` drops the
 * provider's usage; this wrapper is the one place to re-check on SDK
 * upgrades. OpenRouter and Cloudflare have no AI SDK transcription model and
 * go through `gateway-transcribe.ts`; DeepSeek and Qwen go through
 * `direct-transcribe.ts`. The audio and the text are never
 * logged or stored here.
 */
export async function runVoiceInputTranscription(
  request: VoiceInputTranscriptionRequest,
): Promise<VoiceInputTranscriptionResult> {
  const { entry } = request
  const abortSignal = AbortSignal.timeout(VOICE_INPUT_PROVIDER_TIMEOUT_MS)

  if (entry.route === 'cloudflare') {
    const credentials = await getCloudflareGatewayCredentials(
      String(request.userId),
    )

    if (!credentials) {
      throw createNoKeyError(entry.route)
    }

    const result = await transcribeWithCloudflare({
      credentials,
      modelId: entry.model.id,
      audio: request.audio,
      language: entry.model.languages.hint === 'none'
        ? null
        : request.language ?? null,
      abortSignal,
    })

    return {
      ...result,
      text: collapseRepeatedSentences(result.text.trim()),
    }
  }

  const apiKey = await readProviderKey(request.userId, entry.route)

  if (!apiKey) {
    throw createNoKeyError(entry.route)
  }

  if (entry.route === 'deepseek' || entry.route === 'qwen') {
    const result = entry.route === 'deepseek'
      ? await transcribeWithDeepSeek({
        apiKey,
        audio: request.audio,
        abortSignal,
      })
      : await runQwenTranscription(entry, {
        apiKey,
        modelId: entry.model.id,
        audio: request.audio,
        language: request.language ?? null,
        abortSignal,
      })

    return {
      ...result,
      text: collapseRepeatedSentences(result.text.trim()),
    }
  }

  if (entry.route === 'openrouter') {
    const result = await transcribeWithOpenRouter({
      apiKey,
      modelId: entry.model.id,
      audio: request.audio,
      language: request.language ?? null,
      abortSignal,
    })

    return {
      ...result,
      text: collapseRepeatedSentences(result.text.trim()),
    }
  }

  const model = createTranscriptionModel(entry, apiKey)

  const result = await model.doGenerate({
    audio: request.audio,
    mediaType: 'audio/wav',
    providerOptions: buildVoiceInputProviderOptions(
      entry,
      request.language,
      request.context,
    ),
    abortSignal,
  })
  const usage = readUsage((result as { usage?: unknown }).usage)

  return {
    text: collapseRepeatedSentences(result.text.trim()),
    language: readLanguage(result.language, result.providerMetadata),
    providerSeconds: usage.providerSeconds
      ?? readNumber(result.durationInSeconds),
    inputAudioTokens: usage.inputAudioTokens,
    outputTextTokens: usage.outputTextTokens,
    providerCost: null,
  }
}
