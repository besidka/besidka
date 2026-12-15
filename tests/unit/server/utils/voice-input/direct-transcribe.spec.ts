import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APICallError } from '@ai-sdk/provider'
import {
  transcribeWithDeepSeek,
  transcribeWithQwen,
} from '~~/server/utils/voice-input/direct-transcribe'

const audio = new Uint8Array([82, 73, 70, 70, 1, 2, 3])
const base64Audio = btoa(String.fromCharCode(...audio))

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('transcribeWithDeepSeek', () => {
  it('sends the WAV as the multipart file field only', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      request_id: 'r-1',
      text: 'Dzień dobry',
      duration_ms: 3200,
    }))

    const result = await transcribeWithDeepSeek({
      apiKey: 'ds-key',
      audio,
      abortSignal: new AbortController().signal,
    })
    const [url, init] = fetchMock.mock.calls[0]!
    const body = init.body as FormData
    const file = body.get('file') as File

    expect(url).toBe('https://api.deepseek.com/v1/tools/asr')
    expect(init.headers.Authorization).toBe('Bearer ds-key')
    expect([...body.keys()]).toEqual(['file'])
    expect(file.type).toBe('audio/wav')
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(audio)
    expect(result).toEqual({
      text: 'Dzień dobry',
      language: null,
      providerSeconds: 3.2,
      inputAudioTokens: null,
      outputTextTokens: null,
      providerCost: null,
    })
  })

  it('throws an APICallError without the audio on a failure', async () => {
    fetchMock.mockResolvedValue(new Response('busy', { status: 503 }))

    const error = await transcribeWithDeepSeek({
      apiKey: 'ds-key',
      audio,
      abortSignal: new AbortController().signal,
    }).catch((exception) => {
      return exception
    })

    expect(APICallError.isInstance(error)).toBe(true)
    expect(error.statusCode).toBe(503)
    expect(error.isRetryable).toBe(true)
    expect(JSON.stringify(error.requestBodyValues)).toBe('{}')
  })
})

describe('transcribeWithQwen', () => {
  it('sends a WAV data URI and the base language hint', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      choices: [{
        message: {
          role: 'assistant',
          content: 'Привіт',
          annotations: [{
            type: 'audio_info',
            language: 'uk',
            emotion: 'neutral',
          }],
        },
      }],
      usage: {
        seconds: 2,
        completion_tokens: 4,
        prompt_tokens_details: { audio_tokens: 50, text_tokens: 0 },
      },
    }))

    const result = await transcribeWithQwen({
      apiKey: 'qw-key',
      modelId: 'qwen3-asr-flash',
      audio,
      language: 'uk-UA',
      abortSignal: new AbortController().signal,
    })
    const [url, init] = fetchMock.mock.calls[0]!

    expect(url).toBe('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions')
    expect(init.headers.Authorization).toBe('Bearer qw-key')
    expect(JSON.parse(init.body)).toEqual({
      model: 'qwen3-asr-flash',
      messages: [{
        role: 'user',
        content: [{
          type: 'input_audio',
          input_audio: { data: `data:audio/wav;base64,${base64Audio}` },
        }],
      }],
      stream: false,
      asr_options: { enable_itn: false, language: 'uk' },
    })
    expect(result).toEqual({
      text: 'Привіт',
      language: 'uk',
      providerSeconds: 2,
      inputAudioTokens: 50,
      outputTextTokens: 4,
      providerCost: null,
    })
  })

  it('sends no language when none is set', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      choices: [{ message: { content: 'Hi' } }],
    }))

    const result = await transcribeWithQwen({
      apiKey: 'qw-key',
      modelId: 'qwen3-asr-flash',
      audio,
      language: null,
      abortSignal: new AbortController().signal,
    })

    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).asr_options)
      .toEqual({ enable_itn: false })
    expect(result.language).toBeNull()
    expect(result.providerSeconds).toBeNull()
  })
})
