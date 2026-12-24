import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APICallError } from '@ai-sdk/provider'
import {
  buildCloudflareTranscriptionRequest,
  readCloudflareTranscription,
  transcribeWithCloudflare,
  transcribeWithOpenRouter,
} from '~~/server/utils/voice-input/gateway-transcribe'

const audio = new Uint8Array([82, 73, 70, 70, 1, 2, 3])
const base64Audio = btoa(String.fromCharCode(...audio))
const credentials = { accountId: 'acc-1', apiKey: 'cf-token' }

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('transcribeWithOpenRouter', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends base64 WAV, the model and a base language', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      text: 'hello',
      usage: { seconds: 1.5, cost: 0.0001 },
    }))

    const result = await transcribeWithOpenRouter({
      apiKey: 'or-key',
      modelId: 'openai/whisper-large-v3',
      audio,
      language: 'pt-BR',
      abortSignal: new AbortController().signal,
    })
    const [url, init] = fetchMock.mock.calls[0]!

    expect(url).toBe('https://openrouter.ai/api/v1/audio/transcriptions')
    expect(init.headers.Authorization).toBe('Bearer or-key')
    expect(JSON.parse(init.body)).toEqual({
      model: 'openai/whisper-large-v3',
      input_audio: { data: base64Audio, format: 'wav' },
      language: 'pt',
    })
    expect(result).toMatchObject({
      text: 'hello',
      providerSeconds: 1.5,
      providerCost: 0.0001,
    })
  })

  it('leaves the language out when none is set', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ text: 'x' }))

    await transcribeWithOpenRouter({
      apiKey: 'or-key',
      modelId: 'cohere/transcribe-2',
      audio,
      language: null,
      abortSignal: new AbortController().signal,
    })

    expect(JSON.parse(fetchMock.mock.calls[0]![1].body))
      .not.toHaveProperty('language')
  })

  it('turns off speaker markers and emotion cues for Fish Audio', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ text: 'x' }))

    await transcribeWithOpenRouter({
      apiKey: 'or-key',
      modelId: 'fish-audio/transcribe-1-pro',
      audio,
      language: null,
      abortSignal: new AbortController().signal,
    })

    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).provider).toEqual({
      options: { 'fish-audio': { diarize: false, tag_audio_events: false } },
    })
  })

  it('throws an APICallError without the request body', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      error: { code: 402, message: 'Insufficient credits' },
    }, 402))

    let failure: unknown

    try {
      await transcribeWithOpenRouter({
        apiKey: 'or-key',
        modelId: 'openai/gpt-transcribe',
        audio,
        language: null,
        abortSignal: new AbortController().signal,
      })
    } catch (exception) {
      failure = exception
    }

    expect(APICallError.isInstance(failure)).toBe(true)
    expect((failure as APICallError).statusCode).toBe(402)
    expect((failure as APICallError).requestBodyValues).toEqual({})
    expect(JSON.stringify(failure)).not.toContain(base64Audio)
  })
})

describe('buildCloudflareTranscriptionRequest', () => {
  it('posts raw WAV to the original Whisper on its own path', () => {
    const request = buildCloudflareTranscriptionRequest(credentials, {
      modelId: '@cf/openai/whisper',
      audio,
      language: null,
    })

    expect(request.path).toBe('/ai/run/@cf/openai/whisper')
    expect(request.init.headers).toEqual({
      'Authorization': 'Bearer cf-token',
      'Content-Type': 'audio/wav',
    })
    expect(new Uint8Array(request.init.body as ArrayBuffer)).toEqual(audio)
  })

  it('posts raw WAV to Nova-3 with the language in the query', () => {
    const hinted = buildCloudflareTranscriptionRequest(credentials, {
      modelId: '@cf/deepgram/nova-3',
      audio,
      language: 'de-AT',
    })
    const detected = buildCloudflareTranscriptionRequest(credentials, {
      modelId: '@cf/deepgram/nova-3',
      audio,
      language: null,
    })

    expect(hinted.path).toBe('/ai/run/@cf/deepgram/nova-3'
      + '?smart_format=true&punctuate=true&language=de')
    expect(detected.path).toContain('detect_language=true')
  })

  it('posts base64 JSON to Whisper Large V3 Turbo', () => {
    const request = buildCloudflareTranscriptionRequest(credentials, {
      modelId: '@cf/openai/whisper-large-v3-turbo',
      audio,
      language: 'uk',
    })

    expect(request.path).toBe('/ai/run/@cf/openai/whisper-large-v3-turbo')
    expect(JSON.parse(request.init.body as string)).toEqual({
      audio: base64Audio,
      language: 'uk',
    })
  })

  it('sends partner models through the user gateway without payload logs', () => {
    const request = buildCloudflareTranscriptionRequest(
      { ...credentials, gatewayId: 'mine' },
      { modelId: 'xai/grok-stt', audio, language: 'en' },
    )

    expect(request.path).toBe('/ai/run')
    expect(request.init.headers).toMatchObject({
      'cf-aig-gateway-id': 'mine',
      'cf-aig-collect-log-payload': 'false',
    })
    expect(JSON.parse(request.init.body as string)).toEqual({
      model: 'xai/grok-stt',
      input: {
        file: `data:audio/wav;base64,${base64Audio}`,
        language: 'en',
      },
    })
  })

  it('uses the field names each partner model expects', () => {
    const assembly = buildCloudflareTranscriptionRequest(credentials, {
      modelId: 'assemblyai/universal-3.5-pro',
      audio,
      language: 'es',
    })
    const eleven = buildCloudflareTranscriptionRequest(credentials, {
      modelId: 'elevenlabs/scribe-v3',
      audio,
      language: null,
    })

    expect(JSON.parse(assembly.init.body as string).input).toEqual({
      audio_url: `data:audio/wav;base64,${base64Audio}`,
      language_code: 'es',
    })
    expect(JSON.parse(eleven.init.body as string).input).toEqual({
      file: `data:audio/wav;base64,${base64Audio}`,
    })
    expect((eleven.init.headers as Record<string, string>)['cf-aig-gateway-id'])
      .toBe('default')
  })
})

describe('readCloudflareTranscription', () => {
  it('reads Whisper, Turbo, Nova-3 and partner answers', () => {
    expect(readCloudflareTranscription({
      result: { text: 'one' },
    }).text).toBe('one')
    expect(readCloudflareTranscription({
      result: {
        text: 'two',
        transcription_info: { language: 'en', duration: 1 },
      },
    })).toEqual({ text: 'two', language: 'en', providerSeconds: 1 })
    expect(readCloudflareTranscription({
      result: {
        results: {
          channels: [{
            detected_language: 'fr',
            alternatives: [{ transcript: 'trois' }],
          }],
        },
      },
    })).toEqual({ text: 'trois', language: 'fr', providerSeconds: null })
    expect(readCloudflareTranscription({
      result: {
        state: 'Completed',
        result: { text: 'four', language: 'English', duration: 2 },
      },
    })).toEqual({ text: 'four', language: null, providerSeconds: 2 })
  })

  it('fails a partner job that did not complete', () => {
    expect(() => readCloudflareTranscription({
      result: { state: 'Running', result: {} },
    })).toThrow(APICallError)
  })
})

describe('transcribeWithCloudflare', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('calls the user account and reads the transcript', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      success: true,
      result: { text: 'hello' },
    }))

    const result = await transcribeWithCloudflare({
      credentials,
      modelId: '@cf/openai/whisper',
      audio,
      language: null,
      abortSignal: new AbortController().signal,
    })

    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc-1'
      + '/ai/run/@cf/openai/whisper',
    )
    expect(result.text).toBe('hello')
    expect(result.providerCost).toBeNull()
  })

  it('throws on a Cloudflare error envelope with its code', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      success: false,
      errors: [{ code: 2044, message: 'Provider credentials required' }],
      result: {},
    }, 400))

    await expect(transcribeWithCloudflare({
      credentials,
      modelId: 'elevenlabs/scribe-v3',
      audio,
      language: null,
      abortSignal: new AbortController().signal,
    })).rejects.toMatchObject({
      statusCode: 400,
      data: { errors: [{ code: 2044 }] },
    })
  })
})
