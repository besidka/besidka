import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildVoiceChatInstructions } from '~~/server/utils/voice-chat/instructions'
import {
  createOpenAiLiveSession,
  hangUpOpenAiLiveSession,
} from '~~/server/utils/voice-chat/openai-live'
import {
  createVoiceChatStartError,
  readVoiceChatErrorCode,
} from '~~/server/utils/voice-chat/provider-errors'
import {
  buildVoiceChatSeed,
  VOICE_CHAT_SEED_MAX_MESSAGES,
  VOICE_CHAT_SEED_MAX_TOKENS,
} from '~~/server/utils/voice-chat/seed'
import {
  VOICE_CHAT_ANSWER_MARK,
  VOICE_CHAT_NOTE_MARK,
} from '#shared/utils/voice-chat'
import { estimateMemoryTokens } from '#shared/utils/memory-tokens'

const fetchMock = vi.fn()

function text(value: string) {
  return { type: 'text' as const, text: value }
}

const input = {
  apiKey: 'test-key',
  model: 'gpt-live-1.2',
  voice: 'gleam',
  instructions: 'Be kind',
  seed: [
    { role: 'user' as const, text: 'Question' },
    { role: 'assistant' as const, text: 'Answer' },
  ],
  sdp: 'v=0\r\noffer',
  language: null,
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('buildVoiceChatSeed', () => {
  it('keeps only text of user and assistant messages, in order', () => {
    expect(buildVoiceChatSeed([
      { role: 'system', parts: [text('secret')] },
      { role: 'user', parts: [text('One')] },
      {
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'hidden thought' },
          text('Two'),
          {
            type: 'file',
            mediaType: 'image/png',
            url: 'https://example.com/a.png',
          },
          text('Three'),
        ],
      },
      { role: 'user', parts: [] },
    ])).toEqual([
      { role: 'user', text: 'One' },
      { role: 'assistant', text: 'Two\n\nThree' },
    ])
  })

  it('stays in the token and message budget and keeps the newest', () => {
    const messages = Array.from({ length: 60 }, (_item, index) => {
      return {
        role: index % 2 ? 'assistant' : 'user',
        parts: [text(`${index} ${'довге слово '.repeat(400)}`)],
      }
    })
    const seed = buildVoiceChatSeed(messages)
    const tokens = seed.reduce((sum, message) => {
      return sum + estimateMemoryTokens(message.text, 'openai')
    }, 0)

    expect(seed.length).toBeGreaterThan(0)
    expect(seed.length).toBeLessThanOrEqual(VOICE_CHAT_SEED_MAX_MESSAGES)
    expect(tokens).toBeLessThanOrEqual(VOICE_CHAT_SEED_MAX_TOKENS)
    expect(seed.at(-1)?.text.startsWith('59 ')).toBe(true)
  })
})

describe('buildVoiceChatInstructions', () => {
  it('sets the grammatical gender and the starting language', () => {
    const feminine = buildVoiceChatInstructions({
      provider: 'openai',
      language: 'uk',
      presentation: 'feminine',
    })

    expect(feminine).toContain('in the feminine form')
    expect(feminine).toContain('Start in the language with the code "uk".')
    expect(buildVoiceChatInstructions({
      provider: 'openai',
      language: null,
      presentation: 'masculine',
    })).toContain('in the masculine form')
  })

  it('tells Gemini how the parts of an answer arrive', () => {
    const instructions = buildVoiceChatInstructions({
      provider: 'google',
      language: 'uk',
      presentation: 'feminine',
    })

    expect(instructions).toContain('call the function ask_besidka')
    expect(instructions).toContain(VOICE_CHAT_ANSWER_MARK)
    expect(instructions).toContain(VOICE_CHAT_NOTE_MARK)
  })
})

describe('createOpenAiLiveSession', () => {
  it('creates a private session on the key of the user', async () => {
    fetchMock.mockResolvedValue(Response.json({
      session: { id: 'live_1' },
      transport: { sdp: 'v=0\r\nanswer' },
    }, { status: 201 }))

    expect(await createOpenAiLiveSession(input)).toEqual({
      sessionId: 'live_1',
      answer: { type: 'webrtc', sdp: 'v=0\r\nanswer' },
    })

    const [url, init] = fetchMock.mock.calls[0]!
    const body = JSON.parse(init.body)

    expect(url).toBe('https://api.openai.com/v1/live/sessions')
    expect(init.headers.Authorization).toBe('Bearer test-key')
    expect(body.session).toMatchObject({
      model: 'gpt-live-1.2',
      store: false,
      delegation: { type: 'client' },
      wake_policy: { type: 'speech' },
      idle_timeout_s: 60,
      audio: { output: { voice: 'gleam' } },
      input: [
        { role: 'user', content: [{ type: 'input_text', text: 'Question' }] },
        {
          role: 'assistant',
          content: [{ type: 'output_text', text: 'Answer' }],
        },
      ],
    })
    expect(body.session.client.data_channel.allowed_client_events)
      .not.toContain('session.instructions.append')
    expect(body.transport).toEqual({ type: 'webrtc', sdp: 'v=0\r\noffer' })
  })

  it('keeps the error code and drops the message of the provider', async () => {
    fetchMock.mockResolvedValue(Response.json({
      error: { code: 'insufficient_quota', message: 'SECRET INPUT' },
    }, { status: 429 }))

    const failure = await createOpenAiLiveSession(input)
      .catch((exception: unknown) => exception)

    expect(failure).toMatchObject({ status: 429, reason: 'insufficient_quota' })
    expect(String(failure)).not.toContain('SECRET')
    expect(readVoiceChatErrorCode(failure)).toBe('provider-429')
    expect(createVoiceChatStartError(failure, 'OpenAI')).toMatchObject({
      status: 402,
      code: 'voice-chat-no-credits',
    })
  })

  it('refuses an answer without a session', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }))

    await expect(createOpenAiLiveSession(input))
      .rejects.toMatchObject({ reason: 'unexpected-response' })
  })
})

describe('createVoiceChatStartError', () => {
  it('names a refused key, a limit and a timeout', async () => {
    const cases = [
      [401, 'invalid_api_key', 'voice-chat-key-refused', 424],
      [401, 'expired_api_key', 'voice-chat-key-expired', 424],
      [429, 'rate_limit_exceeded', 'voice-chat-provider-rate-limited', 424],
      [400, 'invalid_request', 'voice-chat-provider-error', 502],
      [500, null, 'voice-chat-provider-error', 502],
    ] as const

    for (const [status, code, expected, ownStatus] of cases) {
      fetchMock.mockResolvedValue(Response.json({ error: { code } }, {
        status,
      }))

      const failure = await createOpenAiLiveSession(input)
        .catch((exception: unknown) => exception)

      expect(createVoiceChatStartError(failure, 'OpenAI'))
        .toMatchObject({ code: expected, status: ownStatus })
    }

    expect(createVoiceChatStartError(new Error('offline'), 'OpenAI'))
      .toMatchObject({ code: 'voice-chat-provider-timeout', status: 504 })
  })
})

describe('hangUpOpenAiLiveSession', () => {
  it('tells an ended session from one that is already gone', async () => {
    const input = { apiKey: 'test-key', sessionId: 'a/b' }

    fetchMock.mockResolvedValue(new Response(null, { status: 404 }))
    expect(await hangUpOpenAiLiveSession(input)).toBe(false)

    fetchMock.mockResolvedValue(new Response(null, { status: 200 }))
    expect(await hangUpOpenAiLiveSession(input)).toBe(true)

    expect(fetchMock.mock.calls[0]![0])
      .toBe('https://api.openai.com/v1/live/sessions/a%2Fb/hangup')
  })

  it('throws on any other refusal', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }))

    await expect(hangUpOpenAiLiveSession({
      apiKey: 'test-key',
      sessionId: 'live_1',
    })).rejects.toMatchObject({ status: 500 })
  })
})
