import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGateway } from '@ai-sdk/gateway'
import { APICallError } from '@ai-sdk/provider'
import { createError } from 'evlog'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  order: [] as string[],
  loggerSet: vi.fn(),
  featureOn: true,
  rateLimit: { allowed: true, retryAfter: null as number | null },
  consentError: null as unknown,
  legalRecord: {} as Record<string, unknown>,
  settings: {
    model: null as string | null,
    language: null,
    holdSpace: null,
    noticeAckProviders: [] as string[],
  },
  transcription: vi.fn(),
  shipStat: vi.fn(),
  keyProviders: ['openai'] as string[],
  waitUntil: vi.fn(),
  addVoiceCallCost: vi.fn(),
  findRunningCall: vi.fn(),
}))

vi.mock('~~/server/utils/voice-chat/calls', async importOriginal => ({
  ...await importOriginal<typeof import('~~/server/utils/voice-chat/calls')>(),
  addVoiceCallCost: mocks.addVoiceCallCost,
  findRunningChainedCall: mocks.findRunningCall,
}))

vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  getRequestHeader: (
    event: { headers: Record<string, string> },
    name: string,
  ) => event.headers[name.toLowerCase()],
}))

vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: async (_event: unknown, flag: string) => {
    mocks.order.push('feature')

    if (!mocks.featureOn || flag !== 'voice-input') {
      throw createError({ message: 'Not found', status: 404 })
    }

    return { active: true }
  },
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: mocks.loggerSet }),
}))

vi.mock('~~/server/utils/auth-rate-limit', () => ({
  consumeMemoryRateLimit: (key: string, rule: unknown) => {
    mocks.order.push('rate-limit')
    mocks.loggerSet({ rateLimitKey: key, rule })

    return mocks.rateLimit
  },
}))

vi.mock('~~/server/utils/legal/consent', async () => {
  const actual = await vi.importActual<
    typeof import('~~/server/utils/legal/consent')
  >('~~/server/utils/legal/consent')

  return {
    readLegalConsent: async () => {
      mocks.order.push('consent-read')

      return mocks.legalRecord
    },
    assertLegalConsent: () => {
      mocks.order.push('consent-assert')

      if (mocks.consentError) {
        throw mocks.consentError
      }
    },
    assertVoiceTransferConsent: (
      ...args: Parameters<typeof actual.assertVoiceTransferConsent>
    ) => {
      mocks.order.push('voice-transfer-consent')
      actual.assertVoiceTransferConsent(...args)
    },
  }
})

vi.mock('~~/server/utils/voice-input/settings', () => ({
  readVoiceInputSettings: async () => {
    mocks.order.push('settings')

    return mocks.settings
  },
}))

vi.mock('~~/server/utils/voice-input/transcribe', () => ({
  runVoiceInputTranscription: async (request: unknown) => {
    mocks.order.push('transcribe')

    return await mocks.transcription(request)
  },
}))

vi.mock('~~/server/utils/voice-input/language-stats', () => ({
  recordVoiceInputLanguage: (...args: unknown[]) => {
    mocks.shipStat(...args)
  },
}))

const AUDIO_TEXT = 'SECRET TRANSCRIPT TEXT'
const CONTEXT_TEXT = 'SECRET CONTEXT'
const DICTATION = { dictationId: 'dictation-1', sequence: 0 }

function buildWavBytes(seconds: number): Uint8Array {
  const dataBytes = Math.round(seconds * 32_000)
  const bytes = new Uint8Array(44 + dataBytes)
  const view = new DataView(bytes.buffer)
  const writeTag = (offset: number, tag: string) => {
    for (let index = 0; index < 4; index++) {
      view.setUint8(offset + index, tag.charCodeAt(index))
    }
  }

  writeTag(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeTag(8, 'WAVE')
  writeTag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16_000, true)
  view.setUint32(28, 32_000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeTag(36, 'data')
  view.setUint32(40, dataBytes, true)

  return bytes
}

interface EventOptions {
  audio?: Blob | string | null
  meta?: string | object | null
  contentLength?: string
  formError?: boolean
  context?: Record<string, unknown>
}

function createEvent(options: EventOptions = {}) {
  const form = new FormData()
  const audio = options.audio === undefined
    ? new Blob([buildWavBytes(1) as BlobPart], { type: 'audio/wav' })
    : options.audio
  const meta = options.meta === undefined
    ? { dictationId: 'dictation-1234', sequence: 0 }
    : options.meta

  if (audio !== null) {
    form.append('audio', audio)
  }

  if (meta !== null) {
    form.append(
      'meta',
      typeof meta === 'string' ? meta : JSON.stringify(meta),
    )
  }

  return {
    context: options.context ?? {},
    headers: options.contentLength
      ? { 'content-length': options.contentLength }
      : {},
    req: {
      formData: async () => {
        mocks.order.push('form')

        if (options.formError) {
          throw new Error('bad form')
        }

        return form
      },
    },
    res: { headers: new Headers() },
  }
}

async function callRoute(event: ReturnType<typeof createEvent>) {
  const { default: handler } = await import(
    '~~/server/api/v1/voice-input/transcriptions/index.post'
  )

  return await (handler as unknown as (
    input: unknown,
  ) => Promise<Record<string, any>>)(event)
}

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number, code?: string, message: string }
  }

  throw new Error('Expected a rejection')
}

function loggedText() {
  return JSON.stringify(mocks.loggerSet.mock.calls)
}

describe('POST /api/v1/voice-input/transcriptions', () => {
  let session: { user: { id: string } } | null

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findRunningCall.mockResolvedValue({
      userId: 1, organizationId: null, startedAt: new Date(),
    })
    mocks.order.length = 0
    mocks.featureOn = true
    mocks.rateLimit = { allowed: true, retryAfter: null }
    mocks.consentError = null
    mocks.legalRecord = {}
    mocks.keyProviders = ['openai']
    mocks.settings = {
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: [],
    }
    mocks.transcription.mockResolvedValue({
      text: AUDIO_TEXT,
      language: 'en',
      providerSeconds: 1,
      inputAudioTokens: null,
      outputTextTokens: null,
    })
    session = { user: { id: '5' } }
    vi.stubGlobal('useUserSession', async () => session)
    vi.stubGlobal('useUnauthorizedError', () => {
      throw createError({ message: 'Unauthorized', status: 401 })
    })
    vi.stubGlobal('useDb', () => ({
      query: {
        keys: {
          findMany: async () => {
            mocks.order.push('keys')

            return mocks.keyProviders.map((provider) => {
              return { provider }
            })
          },
        },
      },
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('answers 401 when nobody is signed in, before the flag check', async () => {
    session = null

    expect((await failureOf(callRoute(createEvent()))).status).toBe(401)
    expect(mocks.order).toEqual([])
  })

  it('answers 404 when the voice-input flag is off', async () => {
    mocks.featureOn = false

    expect((await failureOf(callRoute(createEvent()))).status).toBe(404)
    expect(mocks.transcription).not.toHaveBeenCalled()
  })

  it('answers 429 with Retry-After when rate limited', async () => {
    mocks.rateLimit = { allowed: false, retryAfter: 12 }

    const event = createEvent()
    const failure = await failureOf(callRoute(event))

    expect(failure.status).toBe(429)
    expect(failure.code).toBe('voice-input-rate-limited')
    expect(event.res.headers.get('Retry-After')).toBe('12')
    expect(mocks.order).not.toContain('consent-read')
  })

  it('does not set Retry-After when the limiter gives no wait time', async () => {
    mocks.rateLimit = { allowed: false, retryAfter: null }

    const event = createEvent()

    await failureOf(callRoute(event))

    expect(event.res.headers.has('Retry-After')).toBe(false)
  })

  it('checks consent before it reads the form or any key', async () => {
    mocks.consentError = createError({
      message: 'Consent is required',
      status: 403,
    })

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(403)
    expect(mocks.order).toEqual([
      'feature',
      'rate-limit',
      'consent-read',
      'consent-assert',
    ])
    expect(mocks.order).not.toContain('keys')
    expect(mocks.order).not.toContain('form')
  })

  it('answers 413 from the content-length header before reading the form', async () => {
    const failure = await failureOf(callRoute(createEvent({
      contentLength: String(1_572_864 + 8_192 + 1),
    })))

    expect(failure.status).toBe(413)
    expect(mocks.order).not.toContain('form')
  })

  it('answers 413 when the audio part is over the limit', async () => {
    const failure = await failureOf(callRoute(createEvent({
      audio: new Blob([new Uint8Array(1_572_865)]),
    })))

    expect(failure.status).toBe(413)
    expect(mocks.transcription).not.toHaveBeenCalled()
  })

  it('answers 400 when the body is not valid form data', async () => {
    const failure = await failureOf(callRoute(createEvent({
      formError: true,
    })))

    expect(failure.status).toBe(400)
  })

  it('answers 400 when the audio or meta field is missing', async () => {
    expect((await failureOf(callRoute(createEvent({ audio: null })))).status)
      .toBe(400)
    expect((await failureOf(callRoute(createEvent({ meta: null })))).status)
      .toBe(400)
    expect((await failureOf(callRoute(createEvent({
      audio: 'not a file',
    })))).status).toBe(400)
  })

  it('answers 400 for meta that is not JSON or breaks the schema', async () => {
    for (const meta of [
      'not json',
      { dictationId: 'short', sequence: 0 },
      { dictationId: 'dictation-1234', sequence: 0, userId: 1 },
      { dictationId: 'dictation-1234', sequence: 0, context: 'x'.repeat(301) },
    ]) {
      expect((await failureOf(callRoute(createEvent({ meta })))).status)
        .toBe(400)
    }

    expect(mocks.transcription).not.toHaveBeenCalled()
  })

  it('rejects a recording that is not a valid WAV', async () => {
    const failure = await failureOf(callRoute(createEvent({
      audio: new Blob([new Uint8Array(100)]),
    })))

    expect(failure.status).toBe(415)
    expect(mocks.order).not.toContain('keys')
  })

  it('rejects a WAV that is too short', async () => {
    const failure = await failureOf(callRoute(createEvent({
      audio: new Blob([buildWavBytes(0.1) as BlobPart]),
    })))

    expect(failure.status).toBe(400)
  })

  it('answers 422 voice-input-no-key when no voice provider key exists', async () => {
    mocks.keyProviders = ['anthropic', 'moonshotai']

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(422)
    expect(failure.code).toBe('voice-input-no-key')
    expect(mocks.transcription).not.toHaveBeenCalled()
    expect(loggedText()).toContain('no-key')
  })

  it('never picks a gateway model the user did not save', async () => {
    mocks.keyProviders = [
      'openrouter',
      'vercel-gateway',
      'cloudflare-gateway',
      'anthropic',
      'moonshotai',
    ]

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(422)
    expect(failure.code).toBe('voice-input-no-model')
    expect(mocks.transcription).not.toHaveBeenCalled()
    expect(loggedText()).toContain('no-model')
  })

  it('asks for a model with several direct keys and nothing saved', async () => {
    mocks.keyProviders = ['openai', 'google']

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(422)
    expect(failure.code).toBe('voice-input-no-model')
    expect(mocks.transcription).not.toHaveBeenCalled()
  })

  it('uses the default of the site with nothing saved (BES-797)', async () => {
    mocks.keyProviders = ['openai', 'google', 'xai']
    vi.stubGlobal('useKV', () => ({
      get: async () => {
        return '{"defaultModels":{"dictation":"grok-voice-transcribe-2.0"},'
          + '"offers":[]}'
      },
    }))

    const { usage } = await callRoute(createEvent())

    expect(usage.model).toBe('grok-voice-transcribe-2.0')
  })

  it('uses the model that the page shows with nothing saved', async () => {
    mocks.keyProviders = ['openai', 'google', 'xai']
    vi.stubGlobal('useKV', () => ({
      get: async () => {
        return '{"defaultModels":{"dictation":"grok-voice-transcribe-2.0"},'
          + '"offers":[]}'
      },
    }))

    const { usage } = await callRoute(createEvent({
      meta: { ...DICTATION, modelId: 'gemini-transcribe-1' },
    }))

    expect(usage.model).toBe('gemini-transcribe-1')
  })

  it('sends no voice when the model of the page lost its key', async () => {
    mocks.keyProviders = ['openai']

    const failure = await failureOf(callRoute(createEvent({
      meta: { ...DICTATION, modelId: 'gemini-transcribe-1' },
    })))

    expect(failure)
      .toMatchObject({ status: 409, code: 'voice-input-model-changed' })
    expect(mocks.transcription).not.toHaveBeenCalled()
  })

  it('keeps to a saved model, whatever the page shows', async () => {
    mocks.keyProviders = ['openai', 'google']
    mocks.settings.model = 'gpt-transcribe'

    const { usage } = await callRoute(createEvent({
      meta: { ...DICTATION, modelId: 'gemini-transcribe-1' },
    }))

    expect(usage.model).toBe('gpt-transcribe')
  })

  it('uses a gateway model only when the user saved it', async () => {
    mocks.keyProviders = ['openai', 'openrouter']
    mocks.settings.model = 'openrouter:openai/whisper-large-v3-turbo'

    const result = await callRoute(createEvent())
    const request = mocks.transcription.mock.calls[0]![0]

    expect(request.entry).toMatchObject({
      id: 'openrouter:openai/whisper-large-v3-turbo',
      route: 'openrouter',
      gateway: 'openrouter',
    })
    expect(result.usage).toMatchObject({
      model: 'openai/whisper-large-v3-turbo',
      provider: 'openrouter',
    })
    expect(result.usage.cost).toBeCloseTo(0.0002 / 60, 10)
    expect(loggedText()).toContain('"gateway":"openrouter"')
  })

  it('never swaps a saved model whose key is gone for another', async () => {
    mocks.keyProviders = ['openai']
    mocks.settings.model = 'vercel:elevenlabs/scribe-v2'

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(422)
    expect(failure.code).toBe('voice-input-no-model')
    expect(mocks.transcription).not.toHaveBeenCalled()
  })

  it('uses xAI when it is the only direct voice key', async () => {
    mocks.keyProviders = ['xai']

    const result = await callRoute(createEvent())

    expect(result.usage).toMatchObject({
      model: 'grok-voice-transcribe-2.0',
      provider: 'xai',
    })
  })

  it('returns text and usage for a successful phrase', async () => {
    const event = createEvent({
      meta: {
        dictationId: 'dictation-1234',
        sequence: 2,
        language: 'en-US',
        context: CONTEXT_TEXT,
      },
    })
    const result = await callRoute(event)

    expect(result.text).toBe(AUDIO_TEXT)
    expect(result.usage).toMatchObject({
      model: 'gpt-transcribe',
      provider: 'openai',
      seconds: 1,
      characters: AUDIO_TEXT.length,
    })
    expect(result.usage.cost).toBeCloseTo(0.0045 / 60, 10)
    expect(event.res.headers.get('Cache-Control')).toBe('no-store')

    const request = mocks.transcription.mock.calls[0]![0]

    expect(request).toMatchObject({
      scope: personalKeyScope(5),
      language: 'en-US',
      context: CONTEXT_TEXT,
    })
    expect(request.entry).toMatchObject({
      id: 'gpt-transcribe',
      route: 'openai',
    })
    expect(request.audio).toBeInstanceOf(Uint8Array)
  })

  it('runs the checks in the documented order', async () => {
    await callRoute(createEvent())

    expect(mocks.order).toEqual([
      'feature',
      'rate-limit',
      'consent-read',
      'consent-assert',
      'form',
      'feature',
      'settings',
      'keys',
      'voice-transfer-consent',
      'transcribe',
    ])
  })

  it('refuses DeepSeek without the voice transfer consent', async () => {
    mocks.keyProviders = ['deepseek']
    mocks.legalRecord = {
      providerTransferConsents: {
        deepseek: { consentedAt: Date.now() - 1_000, withdrawnAt: null },
      },
    }

    const error = await callRoute(createEvent()).catch((exception) => {
      return exception
    })

    expect(error).toMatchObject({
      status: 403,
      code: 'TRANSFER_CONSENT_REQUIRED',
      data: { provider: 'deepseek', purpose: 'voice' },
    })
    expect(mocks.order).not.toContain('transcribe')
  })

  it('transcribes with DeepSeek once the voice consent is given', async () => {
    mocks.keyProviders = ['deepseek']
    mocks.legalRecord = {
      providerTransferConsents: {
        voice_deepseek: {
          consentedAt: Date.now() - 1_000,
          withdrawnAt: null,
        },
      },
    }

    const result = await callRoute(createEvent())

    expect(result.usage).toMatchObject({
      model: 'deepseek-asr',
      provider: 'deepseek',
    })
  })

  it('asks for the Qwen voice consent for a Qwen model on OpenRouter',
    async () => {
      mocks.keyProviders = ['openrouter']
      mocks.settings.model = 'openrouter:qwen/qwen3-asr-1.7b'

      const error = await callRoute(createEvent()).catch((exception) => {
        return exception
      })

      expect(error).toMatchObject({
        status: 403,
        data: { provider: 'qwen', purpose: 'voice' },
      })
    })

  it('uses the saved model when its provider has a key', async () => {
    mocks.keyProviders = ['openai', 'google']
    mocks.settings.model = 'gemini-transcribe-1'

    const result = await callRoute(createEvent())

    expect(result.usage.provider).toBe('google')
    expect(result.usage.model).toBe('gemini-transcribe-1')
  })

  it('ships a language statistic with no text and the waitUntil hook', async () => {
    const event = createEvent({
      context: {
        cloudflare: { context: { waitUntil: mocks.waitUntil } },
      },
    })

    await callRoute(event)

    expect(mocks.shipStat).toHaveBeenCalledTimes(1)

    const [stat, waitUntil] = mocks.shipStat.mock.calls[0]!

    expect(stat).toEqual({
      language: 'en',
      languageSource: 'auto',
      model: 'gpt-transcribe',
      provider: 'openai',
      seconds: 1,
      characters: AUDIO_TEXT.length,
    })
    expect(JSON.stringify(stat)).not.toContain(AUDIO_TEXT)
    expect(typeof waitUntil).toBe('function')
  })

  it('marks the language source as a hint when the client sends one', async () => {
    await callRoute(createEvent({
      meta: { dictationId: 'dictation-1234', sequence: 0, language: 'pl' },
    }))

    expect(mocks.shipStat.mock.calls[0]![0].languageSource).toBe('hint')
  })

  it('never puts audio bytes, transcript or context into logger.set', async () => {
    await callRoute(createEvent({
      meta: {
        dictationId: 'dictation-1234',
        sequence: 0,
        context: CONTEXT_TEXT,
      },
    }))

    const text = loggedText()

    expect(text).not.toContain(AUDIO_TEXT)
    expect(text).not.toContain(CONTEXT_TEXT)

    const serialized = mocks.loggerSet.mock.calls.flat()

    for (const call of serialized) {
      const attributes = (call as any)?.attributes?.voiceInput

      if (!attributes) {
        continue
      }

      for (const value of Object.values(attributes)) {
        expect(value).not.toBeInstanceOf(Uint8Array)
        expect(value).not.toBeInstanceOf(ArrayBuffer)
      }
    }
  })

  it('records counts, model and cost on the wide event after success', async () => {
    await callRoute(createEvent())

    const call = mocks.loggerSet.mock.calls.find((entry) => {
      return entry[0]?.attributes?.voiceInput
    })!
    const voiceLog = call[0].attributes.voiceInput

    expect(voiceLog).toMatchObject({
      outcome: 'ok',
      provider: 'openai',
      model: 'gpt-transcribe',
      audioSeconds: 1,
      characters: AUDIO_TEXT.length,
    })
    expect(voiceLog).not.toHaveProperty('text')
    expect(voiceLog).not.toHaveProperty('language')
  })

  it('passes the no-key 422 from the transcriber through unchanged', async () => {
    const noKey = createError({
      message: 'Voice input needs your OpenAI key',
      status: 422,
      code: 'voice-input-no-key',
    })

    mocks.transcription.mockRejectedValue(noKey)

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure).toBe(noKey)
  })

  it('maps a provider timeout to 504', async () => {
    const timeout = new Error('timed out')

    timeout.name = 'TimeoutError'
    mocks.transcription.mockRejectedValue(timeout)

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(504)
    expect(failure.code).toBe('voice-input-provider-timeout')
  })

  it('maps a provider 401 to a 424 that blames the key', async () => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'unauthorized',
      url: 'https://api.openai.com',
      requestBodyValues: {},
      statusCode: 401,
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(424)
    expect(failure.message).toBe('OpenAI refused your key')
    expect(loggedText()).toContain('provider-401')
  })

  it('names a restricted key without audio access', async () => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'unauthorized',
      url: 'https://api.openai.com',
      requestBodyValues: {},
      statusCode: 401,
      responseBody: JSON.stringify({
        error: {
          message: 'You have insufficient permissions for this operation. '
            + 'Missing scopes: api.model.audio.request.',
        },
      }),
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(424)
    expect(failure.message).toBe('Your OpenAI key cannot use speech-to-text')
    expect(loggedText()).toContain('missing-scope')
    expect(loggedText()).not.toContain('insufficient permissions')
  })

  it('says when a gateway account is out of credits', async () => {
    mocks.keyProviders = ['openrouter']
    mocks.settings.model = 'openrouter:openai/gpt-transcribe'
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'payment required',
      url: 'https://openrouter.ai/api/v1/audio/transcriptions',
      requestBodyValues: {},
      statusCode: 402,
      data: { error: { code: 402, message: 'Insufficient credits' } },
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(402)
    expect(failure.code).toBe('voice-input-no-credits')
    expect(failure.message).toBe('Your OpenRouter account is out of credits')
    expect(loggedText()).toContain('"providerReason":"402"')
    expect(loggedText()).not.toContain('Insufficient credits')
  })

  it('logs the reason of a Qwen error with its code at the top level', async () => {
    mocks.keyProviders = ['qwen']
    mocks.settings.model = 'qwen-audio-3.1-asr-flash'
    mocks.legalRecord = {
      providerTransferConsents: {
        voice_qwen: {
          consentedAt: Date.now() - 1_000,
          withdrawnAt: null,
        },
      },
    }
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'Speech-to-text request failed (429)',
      url: 'https://dashscope-intl.aliyuncs.com/api/v1',
      requestBodyValues: {},
      statusCode: 429,
      data: { code: 'Throttling.RateQuota', message: 'Too many requests' },
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(424)
    expect(failure.code).toBe('voice-input-provider-error')
    expect(loggedText()).toContain('"providerReason":"Throttling.RateQuota"')
    expect(loggedText()).not.toContain('Too many requests')
  })

  it('says when Cloudflare needs a provider key stored in the gateway', async () => {
    mocks.keyProviders = ['cloudflare-gateway']
    mocks.settings.model = 'cloudflare:elevenlabs/scribe-v3'
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'bad request',
      url: 'https://api.cloudflare.com/client/v4/accounts/acc/ai/run',
      requestBodyValues: {},
      statusCode: 400,
      data: {
        success: false,
        errors: [{ code: 2044, message: 'Provider credentials required' }],
      },
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(424)
    expect(failure.code).toBe('voice-input-gateway-key')
    expect(loggedText()).toContain('cloudflare-2044')
  })

  it('says when the provider reports an expired key', async () => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'unauthorized',
      url: 'https://api.openai.com',
      requestBodyValues: {},
      statusCode: 401,
      data: {
        error: { code: 'expired_secret_key', message: 'Key expired' },
      },
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(424)
    expect(failure.message).toBe('Your OpenAI key has expired')
    expect(loggedText()).toContain('expired_secret_key')
  })

  it('logs the provider error code but never its message', async () => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'unauthorized',
      url: 'https://api.openai.com',
      requestBodyValues: {},
      statusCode: 401,
      data: {
        error: { code: 'invalid_api_key', message: 'Incorrect API key sk-1' },
      },
    }))

    await failureOf(callRoute(createEvent()))

    expect(loggedText()).toContain('invalid_api_key')
    expect(loggedText()).not.toContain('sk-1')
  })

  it('names an OpenAI account without credits, which answers 429', async () => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'quota',
      url: 'https://api.openai.com',
      requestBodyValues: {},
      statusCode: 429,
      data: { error: { code: 'insufficient_quota', message: 'No quota' } },
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(402)
    expect(failure.code).toBe('voice-input-no-credits')
  })

  it.each([
    'API key not valid. API_KEY_INVALID',
    'Incorrect API key provided: xa***ey.',
  ])('blames the key when the provider answers 400: %s', async (body) => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'bad request',
      url: 'https://provider.example',
      requestBodyValues: {},
      statusCode: 400,
      responseBody: body,
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(424)
    expect(failure.message).toBe('OpenAI refused your key')
    expect(JSON.stringify([failure, loggedText()])).not.toContain('xa***ey')
  })

  it.each([400, 500, 503])('keeps a provider %i a 502', async (statusCode) => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'failed',
      url: 'https://api.openai.com',
      requestBodyValues: {},
      statusCode,
    }))

    expect((await failureOf(callRoute(createEvent()))).status).toBe(502)
  })

  it('says when a Qwen account has no balance, which answers 400', async () => {
    mocks.transcription.mockRejectedValue(new APICallError({
      message: 'Speech-to-text request failed (400)',
      url: 'https://dashscope-intl.aliyuncs.com/api/v1',
      requestBodyValues: {},
      statusCode: 400,
      data: { code: 'Arrearage', message: 'Access denied' },
    }))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(402)
    expect(failure.code).toBe('voice-input-no-credits')
  })

  it.each([
    [401, 424, 'Vercel AI Gateway refused your key'],
    [402, 402, 'Your Vercel AI Gateway account is out of credits'],
    [403, 424, 'Vercel AI Gateway refused your key'],
    [429, 424, 'The phrase could not be transcribed'],
    [404, 502, 'The phrase could not be transcribed'],
    [500, 502, 'The phrase could not be transcribed'],
  ])('reads a %i in the error of the Vercel SDK', async (
    providerStatus,
    status,
    message,
  ) => {
    mocks.keyProviders = ['vercel-gateway']
    mocks.settings.model = 'vercel:elevenlabs/scribe-v2'
    mocks.transcription.mockImplementation(async () => {
      return await createGateway({
        apiKey: 'test-key',
        fetch: async () => Response.json(
          { error: { message: 'SECRET INPUT', type: 'refused' } },
          { status: providerStatus },
        ),
      }).transcription('elevenlabs/scribe-v2').doGenerate({
        audio: new Uint8Array(1),
        mediaType: 'audio/wav',
      })
    })

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure).toMatchObject({ status, message })
    expect(loggedText()).toContain(`"errorCode":"provider-${providerStatus}"`)
    expect(loggedText()).toContain('"providerReason":"refused"')
    expect(loggedText()).not.toContain('SECRET INPUT')
  })

  describe('of a voice chat', () => {
    const meta = {
      dictationId: 'dictation-1234',
      sequence: 0,
      voiceCallId: 'pub-1',
    }

    it('adds the cost to the call', async () => {
      mocks.settings.noticeAckProviders = ['openai']

      const { usage } = await callRoute(createEvent({ meta }))

      expect(mocks.addVoiceCallCost)
        .toHaveBeenCalledWith(expect.anything(), 5, 'pub-1', usage.cost)
    })

    it('adds nothing for dictation or a failed phrase', async () => {
      mocks.settings.noticeAckProviders = ['openai']
      await callRoute(createEvent())
      mocks.transcription.mockRejectedValue(new Error('network'))
      await failureOf(callRoute(createEvent({ meta })))

      expect(mocks.addVoiceCallCost).not.toHaveBeenCalled()
    })

    it('keeps the words when the cost cannot be saved', async () => {
      mocks.settings.noticeAckProviders = ['openai']
      mocks.addVoiceCallCost.mockRejectedValueOnce(new Error('D1 is busy'))

      const { text } = await callRoute(createEvent({ meta }))

      expect(text).toBe(AUDIO_TEXT)
    })

    it('sends no voice of a call that has ended', async () => {
      mocks.settings.noticeAckProviders = ['openai']
      mocks.findRunningCall.mockRejectedValueOnce(createError({
        message: 'You started another voice chat',
        status: 410,
        code: 'voice-chat-call-replaced',
      }))

      const failure = await failureOf(callRoute(createEvent({ meta })))

      expect(failure)
        .toMatchObject({ status: 410, code: 'voice-chat-call-replaced' })
      expect(mocks.findRunningCall)
        .toHaveBeenCalledWith(expect.anything(), 5, 'pub-1')
      expect(mocks.transcription).not.toHaveBeenCalled()
      expect(loggedText()).toContain('"outcome":"call-ended"')
    })

    it('sends no voice to a model that the page does not know', async () => {
      mocks.settings.noticeAckProviders = ['openai']

      const failure = await failureOf(callRoute(createEvent({
        meta: { ...meta, modelId: 'grok-voice-transcribe-2.0' },
      })))

      expect(failure)
        .toMatchObject({ status: 409, code: 'voice-chat-model-changed' })
      expect(mocks.transcription).not.toHaveBeenCalled()
    })

    it('sends no voice to a provider that was not accepted', async () => {
      const failure = await failureOf(callRoute(createEvent({ meta })))

      expect(failure)
        .toMatchObject({ status: 409, code: 'voice-chat-notice-required' })
      expect(mocks.transcription).not.toHaveBeenCalled()
    })
  })

  it('maps any other provider failure to a generic 502', async () => {
    mocks.transcription.mockRejectedValue(new Error('network'))

    const failure = await failureOf(callRoute(createEvent()))

    expect(failure.status).toBe(502)
    expect(failure.message).toBe('The phrase could not be transcribed')
    expect(loggedText()).not.toContain('network')
  })
})
