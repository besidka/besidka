import type {
  GatewayTranscriptionInput,
  GatewayTranscriptionResult,
} from '~~/server/utils/voice-input/gateway-transcribe'
import {
  isRecord,
  postToGateway,
  readNumber,
  readString,
  toBase64,
  toBaseLanguage,
} from '~~/server/utils/voice-input/gateway-transcribe'

/**
 * Speech-to-text of the two direct providers that have no AI SDK
 * transcription model (BES-608): DeepSeek and Qwen, each on the user's own
 * key. Both need the voice transfer consent, which the transcription route
 * checks before it reads the key. Errors are `APICallError`s without the
 * request body, like the gateway calls, so the audio never reaches a log.
 */

const DEEPSEEK_ASR_URL = 'https://api.deepseek.com/v1/tools/asr'

const QWEN_CHAT_COMPLETIONS_URL = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions'

const QWEN_GENERATION_URL = 'https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'

type DirectTranscriptionInput = Omit<GatewayTranscriptionInput, 'modelId'> & {
  apiKey: string
}

/**
 * DeepSeek's ASR tool: one multipart `file` field, no model and no language
 * parameter. The answer is `{ request_id, text, duration_ms }`.
 */
export async function transcribeWithDeepSeek(
  input: Omit<DirectTranscriptionInput, 'language'>,
): Promise<GatewayTranscriptionResult> {
  const form = new FormData()

  form.append(
    'file',
    new Blob([input.audio as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }),
    'phrase.wav',
  )

  const data = await postToGateway(DEEPSEEK_ASR_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${input.apiKey}` },
    body: form,
    signal: input.abortSignal,
  })
  const record = isRecord(data) ? data : {}
  const durationMs = readNumber(record.duration_ms)

  return {
    text: readString(record.text) ?? '',
    language: null,
    providerSeconds: durationMs === null ? null : durationMs / 1_000,
    inputAudioTokens: null,
    outputTextTokens: null,
    providerCost: null,
  }
}

/**
 * Qwen3 ASR through Model Studio's OpenAI-compatible chat endpoint in
 * Singapore, the same host as Qwen chats: the WAV goes as a data URI in an
 * `input_audio` part, the language hint in `asr_options.language`. The text
 * is the message content, the detected language an `audio_info`
 * annotation, the duration `usage.seconds`.
 */
export async function transcribeWithQwen(
  input: DirectTranscriptionInput & { modelId: string },
): Promise<GatewayTranscriptionResult> {
  const data = await postToGateway(QWEN_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: input.modelId,
      messages: [{
        role: 'user',
        content: [{
          type: 'input_audio',
          input_audio: {
            data: `data:audio/wav;base64,${toBase64(input.audio)}`,
          },
        }],
      }],
      stream: false,
      asr_options: {
        enable_itn: false,
        ...(input.language
          ? { language: toBaseLanguage(input.language) }
          : {}),
      },
    }),
    signal: input.abortSignal,
  })
  const record = isRecord(data) ? data : {}
  const choices = Array.isArray(record.choices) ? record.choices : []
  const firstChoice = isRecord(choices[0]) ? choices[0] : {}
  const message = isRecord(firstChoice.message) ? firstChoice.message : {}
  const annotations = Array.isArray(message.annotations)
    ? message.annotations
    : []
  const audioInfo = annotations.find((annotation) => {
    return isRecord(annotation) && annotation.type === 'audio_info'
  })
  const usage = isRecord(record.usage) ? record.usage : {}
  const promptDetails = isRecord(usage.prompt_tokens_details)
    ? usage.prompt_tokens_details
    : {}

  return {
    text: readString(message.content) ?? '',
    language: isRecord(audioInfo) ? readString(audioInfo.language) : null,
    providerSeconds: readNumber(usage.seconds),
    inputAudioTokens: readNumber(promptDetails.audio_tokens),
    outputTextTokens: readNumber(usage.completion_tokens),
    providerCost: null,
  }
}

/**
 * Qwen-Audio ASR (3.0 and newer) answers only on Model Studio's native
 * endpoint, on the same Singapore host and key. The WAV goes as the same data
 * URI, the language hint as a list. The answer names no language; the usage
 * has whole seconds and the billed tokens.
 */
export async function transcribeWithQwenAudio(
  input: DirectTranscriptionInput & { modelId: string },
): Promise<GatewayTranscriptionResult> {
  const data = await postToGateway(QWEN_GENERATION_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
      'X-DashScope-SSE': 'disable',
    },
    body: JSON.stringify({
      model: input.modelId,
      input: {
        messages: [{
          role: 'user',
          content: [{
            type: 'input_audio',
            input_audio: {
              data: `data:audio/wav;base64,${toBase64(input.audio)}`,
            },
          }],
        }],
      },
      parameters: {
        format: 'wav',
        ...(input.language
          ? { language_hints: [toBaseLanguage(input.language)] }
          : {}),
      },
    }),
    signal: input.abortSignal,
  })
  const record = isRecord(data) ? data : {}
  const output = isRecord(record.output) ? record.output : {}
  const usage = isRecord(record.usage) ? record.usage : {}

  return {
    text: readString(output.text) ?? '',
    language: null,
    providerSeconds: readNumber(usage.duration),
    inputAudioTokens: readNumber(usage.input_tokens),
    outputTextTokens: readNumber(usage.output_tokens),
    providerCost: null,
  }
}
