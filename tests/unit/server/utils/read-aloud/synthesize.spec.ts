import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'
import { wrapPcmAsWav } from '~~/server/utils/read-aloud/audio'
import {
  readSpeechCredentials,
  synthesizeSpeech,
} from '~~/server/utils/read-aloud/synthesize'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  getKey: vi.fn(),
  getCloudflare: vi.fn(),
  speakWithOpenAi: vi.fn(),
}))

vi.mock('~~/server/utils/keys/resolver', async importOriginal => ({
  ...await importOriginal<typeof import('~~/server/utils/keys/resolver')>(),
  readApiKey: mocks.getKey,
}))
vi.mock('~~/server/utils/gateways/cloudflare', () => ({
  getCloudflareGatewayCredentials: mocks.getCloudflare,
}))
vi.mock('~~/server/utils/read-aloud/openai-speech', () => ({
  speakWithOpenAi: mocks.speakWithOpenAi,
}))

const WAV = wrapPcmAsWav([new Uint8Array(480)]) as Uint8Array<ArrayBuffer>
const MP3 = Uint8Array.from([0xFF, 0xFB, 0, 0])
const fetchMock = vi.fn()

function findModel(route: string, voiceSet?: string) {
  return READ_ALOUD_MODELS.find((model) => {
    return model.route === route && (!voiceSet || model.voiceSet === voiceSet)
  })!
}

function speak(route: string, voiceSet?: string) {
  const model = findModel(route, voiceSet)

  return synthesizeSpeech(
    route === 'cloudflare'
      ? {
        type: 'cloudflare',
        credentials: { accountId: 'account', apiKey: 'user-key' },
      } as Parameters<typeof synthesizeSpeech>[0]
      : { type: 'key', apiKey: 'user-key' },
    {
      model,
      voice: model.voices[0]!,
      text: 'Hello',
      abortSignal: new AbortController().signal,
    },
  )
}

function readRequest(index = 0) {
  const [url, options] = fetchMock.mock.calls[index]!

  return {
    url: String(url),
    headers: new Headers(options.headers),
    body: JSON.parse(options.body),
  }
}

const SCOPE = personalKeyScope(7)

beforeEach(() => {
  vi.clearAllMocks()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('readSpeechCredentials', () => {
  it('reads the key of the route that the user picked', async () => {
    mocks.getKey.mockResolvedValue('user-key')

    expect(await readSpeechCredentials(SCOPE, findModel('vercel')))
      .toEqual({ type: 'key', apiKey: 'user-key' })
    expect(mocks.getKey).toHaveBeenCalledWith({
      scope: SCOPE,
      provider: 'vercel-gateway',
    })
  })

  it('has nothing without a key', async () => {
    mocks.getKey.mockResolvedValue(null)
    mocks.getCloudflare.mockResolvedValue(null)

    expect(await readSpeechCredentials(SCOPE, findModel('google'))).toBeNull()
    expect(await readSpeechCredentials(SCOPE, findModel('cloudflare'))).toBeNull()
  })
})

describe('synthesizeSpeech', () => {
  it('sends a direct model only to its own provider', async () => {
    const hosts: Record<string, string> = {
      google: 'generativelanguage.googleapis.com',
      xai: 'api.x.ai',
      deepseek: 'api.deepseek.com',
      openrouter: 'openrouter.ai',
    }

    for (const [route, host] of Object.entries(hosts)) {
      fetchMock.mockReset()
      fetchMock.mockResolvedValue(route === 'google'
        ? Response.json({ candidates: [] })
        : new Response(MP3))
      await speak(route).catch(() => {})

      expect(new URL(readRequest().url).hostname).toBe(host)
    }
  })

  it('reads with OpenAI over its live session', async () => {
    mocks.speakWithOpenAi.mockResolvedValue(WAV)

    expect(await speak('openai')).toMatchObject({ mediaType: 'audio/wav' })
    expect(mocks.speakWithOpenAi).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: 'user-key', text: 'Hello' }),
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads with DeepSeek', async () => {
    fetchMock.mockResolvedValue(new Response(WAV))

    await speak('deepseek')

    expect(readRequest().body).toMatchObject({
      text: 'Hello',
      voice_id: 'stella',
      format: 'wav',
    })
  })

  it('downloads the file that Qwen made', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({
        output: { audio: { url: 'http://oss.aliyuncs.com/sound.wav' } },
      }))
      .mockResolvedValueOnce(new Response(WAV))

    expect((await speak('qwen')).bytes.length).toBe(WAV.length)
    expect(readRequest().body.input).toMatchObject({ voice: 'Cherry' })
    expect(String(fetchMock.mock.calls[1]![0]))
      .toBe('https://oss.aliyuncs.com/sound.wav')
  })

  it('asks OpenRouter for the voice by its name', async () => {
    fetchMock.mockImplementation(async () => new Response(MP3))
    await speak('openrouter', 'elevenlabs')

    expect(readRequest().body)
      .toMatchObject({ voice: 'sarah', response_format: 'mp3' })

    fetchMock.mockImplementation(async () => new Response(WAV))
    await speak('openrouter', 'gemini')

    expect(readRequest(1).body.response_format).toBe('wav')
  })

  it.each([
    ['base64', { audio: btoa(String.fromCharCode(...MP3)) }],
    ['a data URI', {
      audio: `data:audio/mpeg;base64,${btoa(String.fromCharCode(...MP3))}`,
    }],
  ])('reads %s from Cloudflare', async (_name, result) => {
    fetchMock.mockResolvedValue(Response.json({ result }))

    expect(await speak('cloudflare', 'elevenlabs'))
      .toMatchObject({ mediaType: 'audio/mpeg' })

    const request = readRequest()

    expect(request.url).toContain('/accounts/account/ai/run')
    expect(request.headers.get('cf-aig-gateway-id')).toBe('default')
    expect(request.headers.get('cf-aig-collect-log-payload')).toBe('false')
  })

  it('downloads the file of Cloudflare from its storage only', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({
        result: { audio: 'https://a.r2.cloudflarestorage.com/sound' },
      }))
      .mockResolvedValueOnce(new Response(MP3))

    expect((await speak('cloudflare', 'grok')).mediaType).toBe('audio/mpeg')

    fetchMock.mockResolvedValueOnce(Response.json({
      result: { audio: 'https://evil.test/sound' },
    }))

    await expect(speak('cloudflare', 'grok'))
      .rejects.toMatchObject({ statusCode: 502 })
  })

  it.each(['qwen', 'cloudflare'])(
    'fails when %s sends no sound',
    async (route) => {
      fetchMock.mockResolvedValue(Response.json({}))

      await expect(speak(route)).rejects.toMatchObject({ statusCode: 502 })
    },
  )
})
