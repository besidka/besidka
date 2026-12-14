import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  collapseRepeatedSentences,
  VOICE_INPUT_PROVIDER_TIMEOUT_MS,
  buildVoiceInputProviderOptions,
  runVoiceInputTranscription,
} from '~~/server/utils/voice-input/transcribe'

const mocks = vi.hoisted(() => ({
  doGenerate: vi.fn(),
  openaiFactory: vi.fn(),
  googleFactory: vi.fn(),
  openaiTranscription: vi.fn(),
  googleTranscription: vi.fn(),
  findFirst: vi.fn(),
}))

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
  it('sends a base language array and the context to OpenAI', () => {
    expect(buildVoiceInputProviderOptions('openai', 'pt-BR', 'earlier text'))
      .toEqual({
        openai: { languages: ['pt'], prompt: 'earlier text' },
      })
  })

  it('sends nothing to OpenAI when there is no hint and no context', () => {
    expect(buildVoiceInputProviderOptions('openai', null, undefined))
      .toEqual({ openai: {} })
    expect(buildVoiceInputProviderOptions('openai', undefined, ''))
      .toEqual({ openai: {} })
  })

  it('sends only the language code to Google and never the context', () => {
    expect(buildVoiceInputProviderOptions('google', 'en-US', 'earlier text'))
      .toEqual({ google: { languageCodes: ['en-US'] } })
    expect(buildVoiceInputProviderOptions('google', null, 'earlier text'))
      .toEqual({ google: {} })
  })

  it('never includes diarization or speaker options', () => {
    const serialized = JSON.stringify([
      buildVoiceInputProviderOptions('openai', 'en', 'x'),
      buildVoiceInputProviderOptions('google', 'en', 'x'),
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
      userId: 1,
      provider: 'openai',
      modelId: 'gpt-transcribe',
      audio,
    }))

    expect(failure.status).toBe(422)
    expect(failure.code).toBe('voice-input-no-key')
    expect(failure.message).toContain('OpenAI')
    expect(mocks.doGenerate).not.toHaveBeenCalled()
  })

  it('looks the key up for this user and provider only', async () => {
    await runVoiceInputTranscription({
      userId: 7,
      provider: 'google',
      modelId: 'gemini-transcribe-1',
      audio,
    })

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: 7, provider: 'google' },
      columns: { apiKey: true },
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
      userId: 1,
      provider: 'openai',
      modelId: 'gpt-transcribe',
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
      userId: 1,
      provider: 'openai',
      modelId: 'gpt-transcribe',
      audio,
    })

    expect(result).toEqual({
      text: 'hello world',
      language: 'en',
      providerSeconds: 2.5,
      inputAudioTokens: null,
      outputTextTokens: null,
    })
  })

  it('reads the language from OpenAI provider metadata as a fallback', async () => {
    mocks.doGenerate.mockResolvedValue({
      text: 'x',
      language: undefined,
      providerMetadata: { openai: { languages: ['pl'] } },
    })

    const result = await runVoiceInputTranscription({
      userId: 1,
      provider: 'openai',
      modelId: 'gpt-transcribe',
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
      userId: 1,
      provider: 'google',
      modelId: 'gemini-transcribe-1',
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
      userId: 1,
      provider: 'openai',
      modelId: 'gpt-transcribe',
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
      userId: 1,
      provider: 'openai',
      modelId: 'gpt-transcribe',
      audio,
    })

    expect(tokenResult.inputAudioTokens).toBe(80)
    expect(tokenResult.outputTextTokens).toBe(12)

    mocks.doGenerate.mockResolvedValue({
      text: 'x',
      usage: { total_input_tokens: 70, total_output_tokens: 'bad' },
    })

    const totalsResult = await runVoiceInputTranscription({
      userId: 1,
      provider: 'google',
      modelId: 'gemini-transcribe-1',
      audio,
    })

    expect(totalsResult.inputAudioTokens).toBe(70)
    expect(totalsResult.outputTextTokens).toBeNull()
  })

  it('lets a provider error reach the caller', async () => {
    mocks.doGenerate.mockRejectedValue(new Error('boom'))

    await expect(runVoiceInputTranscription({
      userId: 1,
      provider: 'openai',
      modelId: 'gpt-transcribe',
      audio,
    })).rejects.toThrow('boom')
  })
})
