import type { SpeechModelV4 } from '@ai-sdk/provider'
import { createGateway } from '@ai-sdk/gateway'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createXai } from '@ai-sdk/xai'
import type { ReadAloudModel, ReadAloudVoice } from '#shared/types/read-aloud.d'
import { getReadAloudKeyProviderId } from '#shared/utils/read-aloud'
import type * as schema from '~~/server/db/schema'
import {
  getCloudflareGatewayCredentials,
} from '~~/server/utils/gateways/cloudflare'
import type {
  CloudflareGatewayCredentials,
} from '~~/server/utils/gateways/cloudflare'
import {
  createSpeechError,
  downloadSpeech,
  fromBase64,
  postForAudio,
  toSpeechAudio,
} from '~~/server/utils/read-aloud/audio'
import type { SpeechAudio } from '~~/server/utils/read-aloud/audio'
import { speakWithOpenAi } from '~~/server/utils/read-aloud/openai-speech'
import { getDecryptedProviderKey } from '~~/server/utils/research/keys'
import {
  isRecord,
  readString,
} from '~~/server/utils/voice-input/gateway-transcribe'

/**
 * Text to speech on the user's own key (BES-704), one piece of a reply at a
 * time. The text and the sound stay in memory for the request: nothing of
 * them is logged, cached or stored.
 */

export const READ_ALOUD_TIMEOUT_MS = 45_000

const DEEPSEEK_SPEECH_URL = 'https://api.deepseek.com/v1/tools/tts'

const QWEN_SPEECH_URL = 'https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'

const OPENROUTER_SPEECH_URL = 'https://openrouter.ai/api/v1/audio/speech'

const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4/accounts'

const CLOUDFLARE_DEFAULT_GATEWAY_ID = 'default'

interface SpeechInput {
  model: ReadAloudModel
  voice: ReadAloudVoice
  text: string
  abortSignal: AbortSignal
}

export type SpeechCredentials
  = | { type: 'key', apiKey: string }
    | { type: 'cloudflare', credentials: CloudflareGatewayCredentials }

type KeyProvider = typeof schema.keys.$inferSelect['provider']

export async function readSpeechCredentials(
  userId: number,
  model: ReadAloudModel,
): Promise<SpeechCredentials | null> {
  if (model.route === 'cloudflare') {
    const credentials = await getCloudflareGatewayCredentials(String(userId))

    return credentials ? { type: 'cloudflare', credentials } : null
  }

  const apiKey = await getDecryptedProviderKey(
    userId,
    getReadAloudKeyProviderId(model.route) as KeyProvider,
  )

  return apiKey ? { type: 'key', apiKey } : null
}

async function speakWithSdk(
  speechModel: SpeechModelV4,
  input: SpeechInput,
  outputFormat: 'wav' | 'mp3',
): Promise<Uint8Array> {
  const result = await speechModel.doGenerate({
    text: input.text,
    voice: input.voice.id,
    outputFormat,
    abortSignal: input.abortSignal,
  })

  return typeof result.audio === 'string'
    ? fromBase64(result.audio)
    : result.audio
}

async function speakWithDeepSeek(
  apiKey: string,
  input: SpeechInput,
): Promise<Uint8Array> {
  return await postForAudio(
    DEEPSEEK_SPEECH_URL,
    { Authorization: `Bearer ${apiKey}` },
    {
      text: input.text,
      voice_id: input.voice.id,
      format: 'wav',
      filter_markdown: false,
    },
    input.abortSignal,
  )
}

/** Qwen answers with the address of a file that it keeps for 24 hours. */
async function speakWithQwen(
  apiKey: string,
  input: SpeechInput,
): Promise<Uint8Array> {
  const answer = readJsonBytes(await postForAudio(
    QWEN_SPEECH_URL,
    { Authorization: `Bearer ${apiKey}` },
    {
      model: input.model.apiId,
      input: {
        text: input.text,
        voice: input.voice.id,
        language_type: 'Auto',
      },
    },
    input.abortSignal,
  ))
  const output = isRecord(answer.output) ? answer.output : {}
  const audio = isRecord(output.audio) ? output.audio : {}
  const address = readString(audio.url)

  if (!address) {
    throw createSpeechError(502, QWEN_SPEECH_URL)
  }

  return await downloadSpeech(address, '.aliyuncs.com', input.abortSignal)
}

function readJsonBytes(bytes: Uint8Array): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes))

    return isRecord(data) ? data : {}
  } catch {
    return {}
  }
}

/**
 * OpenRouter gives Gemini voices only as WAV or PCM and the others as MP3.
 * It names the ElevenLabs voices, where ElevenLabs itself uses ids.
 */
async function speakWithOpenRouter(
  apiKey: string,
  input: SpeechInput,
): Promise<Uint8Array> {
  return await postForAudio(
    OPENROUTER_SPEECH_URL,
    { Authorization: `Bearer ${apiKey}` },
    {
      model: input.model.apiId,
      input: input.text,
      voice: input.model.voiceSet === 'elevenlabs'
        ? input.voice.name.toLowerCase()
        : input.voice.id,
      response_format: input.model.voiceSet === 'gemini' ? 'wav' : 'mp3',
    },
    input.abortSignal,
  )
}

function buildCloudflareInput(input: SpeechInput): Record<string, unknown> {
  switch (input.model.voiceSet) {
    case 'grok':
      return {
        text: input.text,
        voice_id: input.voice.id,
        language: 'auto',
      }
    case 'elevenlabs':
      return {
        text: input.text,
        voice_id: input.voice.id,
        output_format: 'mp3_44100_128',
      }
    default:
      return { text: input.text, voice: input.voice.id }
  }
}

/**
 * A partner model of Cloudflare, through the user's own AI Gateway. The
 * sound comes as base64, as a data URI or as a signed address in R2. The
 * gateway is told not to keep the text in its logs.
 */
async function speakWithCloudflare(
  credentials: CloudflareGatewayCredentials,
  input: SpeechInput,
): Promise<Uint8Array> {
  const url = `${CLOUDFLARE_API_BASE}/${credentials.accountId}/ai/run`
  const answer = readJsonBytes(await postForAudio(
    url,
    {
      'Authorization': `Bearer ${credentials.apiKey}`,
      'cf-aig-gateway-id': credentials.gatewayId
        ?? CLOUDFLARE_DEFAULT_GATEWAY_ID,
      'cf-aig-collect-log-payload': 'false',
    },
    { model: input.model.apiId, input: buildCloudflareInput(input) },
    input.abortSignal,
  ))
  const outer = isRecord(answer.result) ? answer.result : answer
  const inner = isRecord(outer.result) ? outer.result : outer
  const audio = readString(inner.audio)

  if (!audio) {
    throw createSpeechError(502, CLOUDFLARE_API_BASE)
  }

  if (/^https?:\/\//.test(audio)) {
    return await downloadSpeech(
      audio,
      '.cloudflarestorage.com',
      input.abortSignal,
    )
  }

  return fromBase64(audio.replace(/^data:[^,]*,/, ''))
}

async function requestSpeech(
  access: SpeechCredentials,
  input: SpeechInput,
): Promise<Uint8Array> {
  if (access.type === 'cloudflare') {
    return await speakWithCloudflare(access.credentials, input)
  }

  const { apiKey } = access
  const { apiId, route, voiceSet } = input.model

  switch (route) {
    case 'google':
      return await speakWithSdk(
        createGoogleGenerativeAI({ apiKey }).speech(apiId),
        input,
        'wav',
      )
    case 'xai':
      return await speakWithSdk(createXai({ apiKey }).speech(), input, 'mp3')
    case 'openai':
      return await speakWithOpenAi({
        apiKey,
        modelId: apiId,
        voice: input.voice.id,
        text: input.text,
        abortSignal: input.abortSignal,
      })
    case 'deepseek':
      return await speakWithDeepSeek(apiKey, input)
    case 'qwen':
      return await speakWithQwen(apiKey, input)
    case 'openrouter':
      return await speakWithOpenRouter(apiKey, input)
    default:
      return await speakWithSdk(
        createGateway({ apiKey }).speech(apiId),
        input,
        voiceSet === 'gemini' ? 'wav' : 'mp3',
      )
  }
}

export async function synthesizeSpeech(
  access: SpeechCredentials,
  input: SpeechInput,
): Promise<SpeechAudio> {
  return toSpeechAudio(
    await requestSpeech(access, input),
    input.model.priceSource,
  )
}
