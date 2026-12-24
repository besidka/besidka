import { APICallError } from '@ai-sdk/provider'
import type {
  CloudflareGatewayCredentials,
} from '~~/server/utils/gateways/cloudflare'

/**
 * Speech-to-text over the two gateways that have no AI SDK transcription
 * model (BES-608). Both run on the user's own credentials: OpenRouter on the
 * user's OpenRouter key, Cloudflare on the user's own account id and Workers
 * AI token through its REST API (never Besidka's `AI` binding, so nothing is
 * billed to Besidka). Errors are thrown as `APICallError` without the request
 * body, so the transcription route maps them like any AI SDK failure and the
 * audio never reaches a log.
 */

const OPENROUTER_TRANSCRIPTIONS_URL = 'https://openrouter.ai/api/v1/audio/transcriptions'

const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4/accounts'

const CLOUDFLARE_DEFAULT_GATEWAY_ID = 'default'

export interface GatewayTranscriptionResult {
  text: string
  language: string | null
  providerSeconds: number | null
  inputAudioTokens: number | null
  outputTextTokens: number | null
  providerCost: number | null
}

export interface GatewayTranscriptionInput {
  modelId: string
  audio: Uint8Array
  language: string | null
  abortSignal: AbortSignal
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function readString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

export function toBaseLanguage(language: string): string {
  return language.split('-')[0]!.toLowerCase()
}

export function toBase64(audio: Uint8Array): string {
  let binary = ''

  for (let index = 0; index < audio.length; index += 0x8000) {
    binary += String.fromCharCode(...audio.subarray(index, index + 0x8000))
  }

  return btoa(binary)
}

async function readJson(response: Response): Promise<{
  text: string
  data: unknown
}> {
  const text = await response.text()

  try {
    return { text, data: JSON.parse(text) }
  } catch {
    return { text, data: undefined }
  }
}

export async function postToGateway(
  url: string,
  init: RequestInit,
): Promise<unknown> {
  const response = await fetch(url, init)
  const { text, data } = await readJson(response)

  if (!response.ok || (isRecord(data) && data.success === false)) {
    throw new APICallError({
      message: `Speech-to-text request failed (${response.status})`,
      url,
      requestBodyValues: {},
      statusCode: response.status,
      responseBody: text.slice(0, 2_000),
      data,
      isRetryable: response.status === 429 || response.status >= 500,
    })
  }

  if (data === undefined) {
    throw new APICallError({
      message: 'Speech-to-text answer was not JSON',
      url,
      requestBodyValues: {},
      statusCode: response.status,
      isRetryable: false,
    })
  }

  return data
}

/**
 * Fish Audio's Pro models write speaker markers (`<|speaker:0|>`) and
 * emotion cues (`[laughter]`) into the text unless told not to. Voice input
 * is transcription only, so both are switched off.
 */
const OPENROUTER_PROVIDER_OPTIONS: Record<string, Record<string, unknown>> = {
  'fish-audio/transcribe-1-pro': {
    'fish-audio': { diarize: false, tag_audio_events: false },
  },
}

/**
 * OpenRouter's speech-to-text endpoint, JSON form: base64 WAV (not a data
 * URI) and an ISO 639-1 language hint. The answer carries `usage.cost` in
 * USD, the only route that reports its own cost per phrase.
 */
export async function transcribeWithOpenRouter(
  input: GatewayTranscriptionInput & { apiKey: string },
): Promise<GatewayTranscriptionResult> {
  const providerOptions = OPENROUTER_PROVIDER_OPTIONS[input.modelId]
  const data = await postToGateway(OPENROUTER_TRANSCRIPTIONS_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: input.modelId,
      input_audio: {
        data: toBase64(input.audio),
        format: 'wav',
      },
      ...(input.language ? { language: toBaseLanguage(input.language) } : {}),
      ...(providerOptions ? { provider: { options: providerOptions } } : {}),
    }),
    signal: input.abortSignal,
  })
  const record = isRecord(data) ? data : {}
  const usage = isRecord(record.usage) ? record.usage : {}

  return {
    text: readString(record.text) ?? '',
    language: readString(record.language),
    providerSeconds: readNumber(usage.seconds),
    inputAudioTokens: readNumber(usage.prompt_tokens),
    outputTextTokens: readNumber(usage.completion_tokens),
    providerCost: readNumber(usage.cost),
  }
}

type CloudflareRequest = {
  path: string
  init: RequestInit
}

function buildCloudflarePartnerInput(
  modelId: string,
  dataUri: string,
  language: string | null,
): Record<string, unknown> {
  const base = language ? toBaseLanguage(language) : null

  if (modelId.startsWith('assemblyai/')) {
    return {
      audio_url: dataUri,
      ...(base ? { language_code: base } : {}),
    }
  }

  if (modelId.startsWith('elevenlabs/')) {
    return {
      file: dataUri,
      ...(base ? { language_code: base } : {}),
    }
  }

  return {
    file: dataUri,
    ...(base ? { language: base } : {}),
  }
}

/**
 * The request for one Cloudflare model. Workers AI models (`@cf/...`) use the
 * per-model path, which bills Workers AI on the user's account: the original
 * Whisper and Nova-3 take the raw WAV, Whisper Large V3 Turbo takes base64
 * JSON. Partner models (xAI, ElevenLabs, AssemblyAI) use the `/ai/run`
 * envelope through the user's AI Gateway, which bills the user's Cloudflare
 * credits or a provider key the user stored there; the gateway is told not
 * to keep the request payload in its logs. All shapes were checked live on
 * 2026-12-14.
 */
export function buildCloudflareTranscriptionRequest(
  credentials: CloudflareGatewayCredentials,
  input: Omit<GatewayTranscriptionInput, 'abortSignal'>,
): CloudflareRequest {
  const authorization = `Bearer ${credentials.apiKey}`
  const base = input.language ? toBaseLanguage(input.language) : null
  const audioBody = input.audio.slice().buffer

  if (input.modelId === '@cf/openai/whisper') {
    return {
      path: `/ai/run/${input.modelId}`,
      init: {
        method: 'POST',
        headers: {
          'Authorization': authorization,
          'Content-Type': 'audio/wav',
        },
        body: audioBody,
      },
    }
  }

  if (input.modelId === '@cf/deepgram/nova-3') {
    const query = new URLSearchParams({
      smart_format: 'true',
      punctuate: 'true',
      ...(base ? { language: base } : { detect_language: 'true' }),
    })

    return {
      path: `/ai/run/${input.modelId}?${query.toString()}`,
      init: {
        method: 'POST',
        headers: {
          'Authorization': authorization,
          'Content-Type': 'audio/wav',
        },
        body: audioBody,
      },
    }
  }

  if (input.modelId.startsWith('@cf/')) {
    return {
      path: `/ai/run/${input.modelId}`,
      init: {
        method: 'POST',
        headers: {
          'Authorization': authorization,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          audio: toBase64(input.audio),
          ...(base ? { language: base } : {}),
        }),
      },
    }
  }

  return {
    path: '/ai/run',
    init: {
      method: 'POST',
      headers: {
        'Authorization': authorization,
        'Content-Type': 'application/json',
        'cf-aig-gateway-id': credentials.gatewayId
          ?? CLOUDFLARE_DEFAULT_GATEWAY_ID,
        'cf-aig-collect-log-payload': 'false',
      },
      body: JSON.stringify({
        model: input.modelId,
        input: buildCloudflarePartnerInput(
          input.modelId,
          `data:audio/wav;base64,${toBase64(input.audio)}`,
          input.language,
        ),
      }),
    },
  }
}

/**
 * Reads the transcript out of the four answer shapes: Whisper (`text`),
 * Whisper Turbo (`text`, `transcription_info`), Nova-3 (Deepgram `results`)
 * and partner models (`{ state, result: { text } }`).
 */
export function readCloudflareTranscription(
  data: unknown,
): Pick<GatewayTranscriptionResult, 'text' | 'language' | 'providerSeconds'> {
  const result = isRecord(data) && isRecord(data.result) ? data.result : {}

  if (isRecord(result.results)) {
    const channels = Array.isArray(result.results.channels)
      ? result.results.channels
      : []
    const channel = isRecord(channels[0]) ? channels[0] : {}
    const alternatives = Array.isArray(channel.alternatives)
      ? channel.alternatives
      : []
    const alternative = isRecord(alternatives[0]) ? alternatives[0] : {}

    return {
      text: readString(alternative.transcript) ?? '',
      language: readString(channel.detected_language),
      providerSeconds: null,
    }
  }

  if (isRecord(result.result)) {
    if (result.state !== undefined && result.state !== 'Completed') {
      throw new APICallError({
        message: 'Speech-to-text job did not complete',
        url: `${CLOUDFLARE_API_BASE}/ai/run`,
        requestBodyValues: {},
        statusCode: 502,
        isRetryable: true,
      })
    }

    return {
      text: readString(result.result.text) ?? '',
      language: readString(result.result.language_code),
      providerSeconds: readNumber(result.result.duration)
        ?? readNumber(result.result.audio_duration_secs),
    }
  }

  const info = isRecord(result.transcription_info)
    ? result.transcription_info
    : {}

  return {
    text: readString(result.text) ?? '',
    language: readString(info.language),
    providerSeconds: readNumber(info.duration),
  }
}

export async function transcribeWithCloudflare(
  input: GatewayTranscriptionInput & {
    credentials: CloudflareGatewayCredentials
  },
): Promise<GatewayTranscriptionResult> {
  const request = buildCloudflareTranscriptionRequest(input.credentials, input)
  const url = `${CLOUDFLARE_API_BASE}/${input.credentials.accountId}`
    + request.path
  const data = await postToGateway(url, {
    ...request.init,
    signal: input.abortSignal,
  })

  return {
    ...readCloudflareTranscription(data),
    inputAudioTokens: null,
    outputTextTokens: null,
    providerCost: null,
  }
}
