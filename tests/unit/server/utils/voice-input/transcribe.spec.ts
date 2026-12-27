import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { providers } from '~~/providers'
import { findTranscriptionModelByRoute } from '#shared/utils/voice-input'
import {
  collapseRepeatedSentences,
  VOICE_INPUT_PROVIDER_TIMEOUT_MS,
  buildVoiceInputProviderOptions,
  runVoiceInputTranscription,
} from '~~/server/utils/voice-input/transcribe'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  doGenerate: vi.fn(),
  openaiFactory: vi.fn(),
  googleFactory: vi.fn(),
  xaiFactory: vi.fn(),
  gatewayFactory: vi.fn(),
  openaiTranscription: vi.fn(),
  googleTranscription: vi.fn(),
  xaiTranscription: vi.fn(),
  gatewayTranscription: vi.fn(),
  findFirst: vi.fn(),
  openRouter: vi.fn(),
  cloudflare: vi.fn(),
  cloudflareCredentials: vi.fn(),
  deepSeek: vi.fn(),
  qwen: vi.fn(),
  qwenAudio: vi.fn(),
}))

vi.mock('@ai-sdk/xai', () => ({
  createXai: (options: unknown) => {
    mocks.xaiFactory(options)

    return {
      transcription: (modelId: string) => {
        mocks.xaiTranscription(modelId)

        return { doGenerate: mocks.doGenerate }
      },
    }
  },
}))

vi.mock('@ai-sdk/gateway', () => ({
  createGateway: (options: unknown) => {
    mocks.gatewayFactory(options)

    return {
      transcription: (modelId: string) => {
        mocks.gatewayTranscription(modelId)

        return { doGenerate: mocks.doGenerate }
      },
    }
  },
}))

vi.mock('~~/server/utils/voice-input/gateway-transcribe', () => ({
  transcribeWithOpenRouter: mocks.openRouter,
  transcribeWithCloudflare: mocks.cloudflare,
}))

vi.mock('~~/server/utils/voice-input/direct-transcribe', () => ({
  transcribeWithDeepSeek: mocks.deepSeek,
  transcribeWithQwen: mocks.qwen,
  transcribeWithQwenAudio: mocks.qwenAudio,
}))

vi.mock('~~/server/utils/gateways/cloudflare', () => ({
  getCloudflareGatewayCredentials: mocks.cloudflareCredentials,
}))

function entryFor(route: string, modelId: string) {
  const entry = findTranscriptionModelByRoute(providers, route, modelId)

  if (!entry) {
    throw new Error(`No voice model ${route} ${modelId}`)
  }

  return entry
}

vi.mock('@ai-sdk/openai', () => ({
  createOpenAI: (options: unknown) => {
    mocks.openaiFactory(options)

    return {
      transcription: (modelId: string) => {
        mocks.openaiTranscription(modelId)

        return { doGenerate: mocks.doGenerate }
      },
    }
  },
}))

vi.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: (options: unknown) => {
    mocks.googleFactory(options)

    return {
      transcription: (modelId: string) => {
        mocks.googleTranscription(modelId)

        return { doGenerate: mocks.doGenerate }
      },
    }
  },
}))

const audio = new Uint8Array([1, 2, 3])

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number, code?: string, message: string }
  }

  throw new Error('Expected a rejection')
}

describe('collapseRepeatedSentences', () => {
  it('drops a sentence repeated right after itself', () => {
    expect(collapseRepeatedSentences(
      'Что пара бить, если ты писако? Что пара бить, если ты писако?',
    )).toBe('Что пара бить, если ты писако?')
  })

  it('keeps short repeats and repeats that are not adjacent', () => {
    expect(collapseRepeatedSentences('Yes. Yes. No.')).toBe('Yes. Yes. No.')
    expect(collapseRepeatedSentences(
      'I said hello. Then bye. I said hello.',
    )).toBe('I said hello. Then bye. I said hello.')
  })

  it('keeps the line breaks between the kept sentences', () => {
    expect(collapseRepeatedSentences(
      'First line here.\nSecond line here.\n\nSecond line here. Done now.',
    )).toBe('First line here.\nSecond line here. Done now.')
  })

  it('returns one sentence unchanged', () => {
    expect(collapseRepeatedSentences('Hello there')).toBe('Hello there')
  })
})

describe('buildVoiceInputProviderOptions', () => {
  const openai = entryFor('openai', 'gpt-transcribe')
  const google = entryFor('google', 'gemini-transcribe-1')
  const xai = entryFor('xai', 'grok-voice-transcribe-2.0')

  it('sends a base language array and the context to OpenAI', () => {
    expect(buildVoiceInputProviderOptions(openai, 'pt-BR', 'earlier text'))
      .toEqual({
        openai: { languages: ['pt'], prompt: 'earlier text' },
      })
  })

  it('sends nothing to OpenAI when there is no hint and no context', () => {
    expect(buildVoiceInputProviderOptions(openai, null, undefined))
      .toEqual({ openai: {} })
    expect(buildVoiceInputProviderOptions(openai, undefined, ''))
      .toEqual({ openai: {} })
  })

  it('sends only the language code to Google and never the context', () => {
    expect(buildVoiceInputProviderOptions(google, 'en-US', 'earlier text'))
      .toEqual({ google: { languageCodes: ['en-US'] } })
    expect(buildVoiceInputProviderOptions(google, null, 'earlier text'))
      .toEqual({ google: {} })
  })

  it('sends xAI one base language and never the context', () => {
    expect(buildVoiceInputProviderOptions(xai, 'uk-UA', 'earlier text'))
      .toEqual({ xai: { language: 'uk' } })
    expect(buildVoiceInputProviderOptions(xai, null, 'earlier text'))
      .toEqual({ xai: {} })
  })

  it('gives Vercel a hint only where it is accepted, never the context', () => {
    expect(buildVoiceInputProviderOptions(
      entryFor('vercel', 'openai/gpt-transcribe'),
      'de',
      'earlier text',
    )).toEqual({ openai: { languages: ['de'] } })
    expect(buildVoiceInputProviderOptions(
      entryFor('vercel', 'google/gemini-transcribe-1'),
      'de',
      undefined,
    )).toEqual({ google: { languageCodes: ['de'] } })
    expect(buildVoiceInputProviderOptions(
      entryFor('vercel', 'microsoft/mai-transcribe-2.5'),
      'de',
      'earlier text',
    )).toEqual({})
    expect(buildVoiceInputProviderOptions(
      entryFor('vercel', 'spacexai/grok-stt'),
      'de',
      undefined,
    )).toEqual({})
  })

  it('tells Nova-3 on Vercel the language or asks it to detect one', () => {
    const nova = entryFor('vercel', 'deepgram/nova-3')
    const formatting = { punctuate: true, smartFormat: true }

    expect(buildVoiceInputProviderOptions(nova, 'uk-UA', 'earlier text'))
      .toEqual({ deepgram: { ...formatting, language: 'uk' } })
    expect(buildVoiceInputProviderOptions(nova, null, 'earlier text'))
      .toEqual({ deepgram: { ...formatting, detectLanguage: true } })
    expect(buildVoiceInputProviderOptions(
      entryFor('vercel', 'deepgram/nova-3-medical'),
      'uk',
      undefined,
    )).toEqual({ deepgram: formatting })
  })

  it('never includes diarization or speaker options', () => {
    const serialized = JSON.stringify([
      buildVoiceInputProviderOptions(openai, 'en', 'x'),
      buildVoiceInputProviderOptions(google, 'en', 'x'),
      buildVoiceInputProviderOptions(xai, 'en', 'x'),
      buildVoiceInputProviderOptions(
        entryFor('vercel', 'deepgram/nova-3'),
        'en',
        'x',
      ),
    ])

    expect(serialized).not.toMatch(/diariz|speaker|reference/i)
  })
})

describe('runVoiceInputTranscription', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findFirst.mockResolvedValue({ apiKey: 'encrypted-key' })
    mocks.doGenerate.mockResolvedValue({
      text: '  hello world  ',
      language: 'en',
      durationInSeconds: 2.5,
      providerMetadata: undefined,
    })
    vi.stubGlobal('useDb', () => ({
      query: { keys: { findFirst: mocks.findFirst } },
    }))
    vi.stubGlobal('useDecryptText', async (value: string) => {
      return `decrypted:${value}`
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('answers 422 voice-input-no-key when the key is missing', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const failure = await failureOf(runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('openai', 'gpt-transcribe'),
      audio,
    }))

    expect(failure.status).toBe(422)
    expect(failure.code).toBe('voice-input-no-key')
    expect(failure.message).toContain('OpenAI')
    expect(mocks.doGenerate).not.toHaveBeenCalled()
  })

  it('looks the key up for this user and provider only', async () => {
    await runVoiceInputTranscription({
      scope: personalKeyScope(7),
      entry: entryFor('google', 'gemini-transcribe-1'),
      audio,
    })

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: 7, provider: 'google' },
      columns: { apiKey: true, paidTierConfirmedAt: true },
    })
    expect(mocks.googleFactory).toHaveBeenCalledWith({
      apiKey: 'decrypted:encrypted-key',
    })
    expect(mocks.googleTranscription)
      .toHaveBeenCalledWith('gemini-transcribe-1')
    expect(mocks.openaiFactory).not.toHaveBeenCalled()
  })

  it('passes exactly the allowed options to doGenerate', async () => {
    await runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('openai', 'gpt-transcribe'),
      audio,
      language: 'de-AT',
      context: 'previous phrase',
    })

    expect(mocks.openaiFactory).toHaveBeenCalledWith({
      apiKey: 'decrypted:encrypted-key',
    })
    expect(mocks.openaiTranscription).toHaveBeenCalledWith('gpt-transcribe')

    const options = mocks.doGenerate.mock.calls[0]![0]

    expect(Object.keys(options).sort()).toEqual([
      'abortSignal',
      'audio',
      'mediaType',
      'providerOptions',
    ])
    expect(options.audio).toBe(audio)
    expect(options.mediaType).toBe('audio/wav')
    expect(options.providerOptions).toEqual({
      openai: { languages: ['de'], prompt: 'previous phrase' },
    })
    expect(options.abortSignal).toBeInstanceOf(AbortSignal)
    expect(VOICE_INPUT_PROVIDER_TIMEOUT_MS).toBe(25_000)
  })

  it('trims the text and returns the language and duration', async () => {
    const result = await runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('openai', 'gpt-transcribe'),
      audio,
    })

    expect(result).toEqual({
      text: 'hello world',
      language: 'en',
      providerSeconds: 2.5,
      inputAudioTokens: null,
      outputTextTokens: null,
      providerCost: null,
    })
  })

  it('reads the language from OpenAI provider metadata as a fallback', async () => {
    mocks.doGenerate.mockResolvedValue({
      text: 'x',
      language: undefined,
      providerMetadata: { openai: { languages: ['pl'] } },
    })

    const result = await runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('openai', 'gpt-transcribe'),
      audio,
    })

    expect(result.language).toBe('pl')
    expect(result.providerSeconds).toBeNull()
  })

  it('returns a null language when the provider reports none', async () => {
    mocks.doGenerate.mockResolvedValue({
      text: 'x',
      providerMetadata: { openai: { languages: [] } },
    })

    const result = await runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('google', 'gemini-transcribe-1'),
      audio,
    })

    expect(result.language).toBeNull()
  })

  it('reads duration usage and token usage from the provider', async () => {
    mocks.doGenerate.mockResolvedValue({
      text: 'x',
      usage: { type: 'duration', seconds: 4.2 },
    })

    const durationResult = await runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('openai', 'gpt-transcribe'),
      audio,
    })

    expect(durationResult.providerSeconds).toBe(4.2)

    mocks.doGenerate.mockResolvedValue({
      text: 'x',
      usage: {
        input_tokens: 90,
        input_token_details: { audio_tokens: 80 },
        output_tokens: 12,
      },
    })

    const tokenResult = await runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('openai', 'gpt-transcribe'),
      audio,
    })

    expect(tokenResult.inputAudioTokens).toBe(80)
    expect(tokenResult.outputTextTokens).toBe(12)

    mocks.doGenerate.mockResolvedValue({
      text: 'x',
      usage: { total_input_tokens: 70, total_output_tokens: 'bad' },
    })

    const totalsResult = await runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('google', 'gemini-transcribe-1'),
      audio,
    })

    expect(totalsResult.inputAudioTokens).toBe(70)
    expect(totalsResult.outputTextTokens).toBeNull()
  })

  it('lets a provider error reach the caller', async () => {
    mocks.doGenerate.mockRejectedValue(new Error('boom'))

    await expect(runVoiceInputTranscription({
      scope: personalKeyScope(1),
      entry: entryFor('openai', 'gpt-transcribe'),
      audio,
    })).rejects.toThrow('boom')
  })

  it('runs xAI on the xAI key with the AI SDK', async () => {
    await runVoiceInputTranscription({
      scope: personalKeyScope(3),
      entry: entryFor('xai', 'grok-voice-transcribe-2.0'),
      audio,
      language: 'en',
    })

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: 3, provider: 'xai' },
      columns: { apiKey: true, paidTierConfirmedAt: true },
    })
    expect(mocks.xaiTranscription)
      .toHaveBeenCalledWith('grok-voice-transcribe-2.0')
    expect(mocks.doGenerate.mock.calls[0]![0].providerOptions).toEqual({
      xai: { language: 'en' },
    })
  })

  it('runs a Vercel model on the Vercel AI Gateway key only', async () => {
    await runVoiceInputTranscription({
      scope: personalKeyScope(3),
      entry: entryFor('vercel', 'elevenlabs/scribe-v2'),
      audio,
      language: 'en',
    })

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: 3, provider: 'vercel-gateway' },
      columns: { apiKey: true, paidTierConfirmedAt: true },
    })
    expect(mocks.gatewayFactory).toHaveBeenCalledWith({
      apiKey: 'decrypted:encrypted-key',
    })
    expect(mocks.gatewayTranscription)
      .toHaveBeenCalledWith('elevenlabs/scribe-v2')
    expect(mocks.openaiFactory).not.toHaveBeenCalled()
  })

  it('runs an OpenRouter model on the OpenRouter key', async () => {
    mocks.openRouter.mockResolvedValue({
      text: ' bonjour ',
      language: null,
      providerSeconds: 1.2,
      inputAudioTokens: null,
      outputTextTokens: null,
      providerCost: 0.00009,
    })

    const result = await runVoiceInputTranscription({
      scope: personalKeyScope(4),
      entry: entryFor('openrouter', 'openai/whisper-large-v3'),
      audio,
      language: 'fr',
    })

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: 4, provider: 'openrouter' },
      columns: { apiKey: true, paidTierConfirmedAt: true },
    })
    expect(mocks.openRouter).toHaveBeenCalledWith(expect.objectContaining({
      apiKey: 'decrypted:encrypted-key',
      modelId: 'openai/whisper-large-v3',
      language: 'fr',
    }))
    expect(result.text).toBe('bonjour')
    expect(result.providerCost).toBe(0.00009)
    expect(mocks.doGenerate).not.toHaveBeenCalled()
  })

  it('runs DeepSeek on the DeepSeek key without a language', async () => {
    mocks.deepSeek.mockResolvedValue({
      text: ' cześć ',
      language: null,
      providerSeconds: 1,
      inputAudioTokens: null,
      outputTextTokens: null,
      providerCost: null,
    })

    const result = await runVoiceInputTranscription({
      scope: personalKeyScope(4),
      entry: entryFor('deepseek', 'deepseek-asr'),
      audio,
      language: 'pl',
    })

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: 4, provider: 'deepseek' },
      columns: { apiKey: true, paidTierConfirmedAt: true },
    })
    expect(mocks.deepSeek).toHaveBeenCalledWith({
      apiKey: 'decrypted:encrypted-key',
      audio,
      abortSignal: expect.any(AbortSignal),
    })
    expect(result.text).toBe('cześć')
    expect(mocks.doGenerate).not.toHaveBeenCalled()
  })

  it('runs Qwen on the Qwen key with the language hint', async () => {
    mocks.qwen.mockResolvedValue({
      text: 'hola',
      language: 'es',
      providerSeconds: 1,
      inputAudioTokens: 25,
      outputTextTokens: 2,
      providerCost: null,
    })

    const result = await runVoiceInputTranscription({
      scope: personalKeyScope(4),
      entry: entryFor('qwen', 'qwen3-asr-flash'),
      audio,
      language: 'es',
    })

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: 4, provider: 'qwen' },
      columns: { apiKey: true, paidTierConfirmedAt: true },
    })
    expect(mocks.qwen).toHaveBeenCalledWith(expect.objectContaining({
      apiKey: 'decrypted:encrypted-key',
      modelId: 'qwen3-asr-flash',
      language: 'es',
    }))
    expect(result.language).toBe('es')
  })

  it.each([
    ['pl', 'pl'],
    ['uk', null],
    [null, null],
  ])('runs Qwen-Audio with a listed language hint only: %s', async (
    language,
    expected,
  ) => {
    mocks.qwenAudio.mockResolvedValue({
      text: 'hej',
      language: null,
      providerSeconds: 1,
      inputAudioTokens: 13,
      outputTextTokens: 2,
      providerCost: null,
    })

    await runVoiceInputTranscription({
      scope: personalKeyScope(4),
      entry: entryFor('qwen', 'qwen-audio-3.1-asr-flash'),
      audio,
      language,
    })

    expect(mocks.qwen).not.toHaveBeenCalled()
    expect(mocks.qwenAudio).toHaveBeenCalledWith(expect.objectContaining({
      apiKey: 'decrypted:encrypted-key',
      modelId: 'qwen-audio-3.1-asr-flash',
      language: expected,
    }))
  })

  it('runs a Cloudflare model on the user\'s own Cloudflare account', async () => {
    const credentials = { accountId: 'acc', apiKey: 'token' }

    mocks.cloudflareCredentials.mockResolvedValue(credentials)
    mocks.cloudflare.mockResolvedValue({
      text: 'hi',
      language: 'en',
      providerSeconds: null,
      inputAudioTokens: null,
      outputTextTokens: null,
      providerCost: null,
    })

    await runVoiceInputTranscription({
      scope: personalKeyScope(5),
      entry: entryFor('cloudflare', '@cf/openai/whisper'),
      audio,
      language: 'en',
    })

    expect(mocks.cloudflareCredentials)
      .toHaveBeenCalledWith(personalKeyScope(5))
    expect(mocks.cloudflare).toHaveBeenCalledWith(expect.objectContaining({
      credentials,
      modelId: '@cf/openai/whisper',
      language: null,
    }))
    expect(mocks.findFirst).not.toHaveBeenCalled()
  })

  it('answers 422 when the Cloudflare credentials are missing', async () => {
    mocks.cloudflareCredentials.mockResolvedValue(undefined)

    const failure = await failureOf(runVoiceInputTranscription({
      scope: personalKeyScope(5),
      entry: entryFor('cloudflare', '@cf/openai/whisper-large-v3-turbo'),
      audio,
    }))

    expect(failure.status).toBe(422)
    expect(failure.message).toContain('Cloudflare AI Gateway')
    expect(mocks.cloudflare).not.toHaveBeenCalled()
  })
})
