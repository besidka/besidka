import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVoiceChatStartError } from '~~/server/utils/voice-chat/provider-errors'
import {
  createVoiceSession,
  hangUpVoiceSession,
} from '~~/server/utils/voice-chat/sessions'

const fetchMock = vi.fn()

const input = {
  apiKey: 'test-key',
  model: 'grok-voice-3.0',
  voice: 'eve',
  instructions: 'Be kind',
  seed: [
    { role: 'user' as const, text: 'Question' },
    { role: 'assistant' as const, text: 'Answer' },
  ],
  language: 'uk',
}

const offer = { type: 'websocket' as const }

function readRequest() {
  const [url, init] = fetchMock.mock.calls[0]!

  return { url, headers: init.headers, body: JSON.parse(init.body) }
}

async function readAnswer(
  route: 'xai' | 'vercel',
  overrides: Partial<typeof input> = {},
) {
  const { sessionId, answer } = await createVoiceSession(
    route,
    { ...input, ...overrides },
    offer,
  )

  if (answer.type !== 'websocket') {
    throw new Error('Not a socket')
  }

  return { sessionId, answer, session: answer.openingEvents[0]!.session as any }
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Grok Voice session', () => {
  beforeEach(() => {
    fetchMock.mockResolvedValue(Response.json({ value: 'short-token' }))
  })

  it('trades the key for a token of one minute', async () => {
    const { sessionId, answer } = await readAnswer('xai')

    expect(readRequest()).toMatchObject({
      url: 'https://api.grok.com/v1/realtime/client_secrets',
      headers: { Authorization: 'Bearer test-key' },
      body: { expires_after: { seconds: 60 } },
    })
    expect(sessionId).toBeNull()
    expect(answer.url)
      .toBe('wss://api.grok.com/v1/realtime?model=grok-voice-3.0')
    expect(answer.protocols).toEqual(['xai-client-secret.short-token'])
    expect(JSON.stringify(answer)).not.toContain('test-key')
  })

  it('puts the end of the chat into the instructions', async () => {
    const { answer, session } = await readAnswer('xai')

    expect(answer.openingEvents).toHaveLength(1)
    expect(session).toMatchObject({
      voice: 'eve',
      tools: [{ name: 'ask_besidka' }],
      audio: { input: { transcription: { language_hint: 'uk' } } },
    })
    expect(session.instructions).toMatch(/^Be kind\n/)
    expect(session.instructions).toContain(JSON.stringify(input.seed))
  })

  it('adds a region to a language that xAI ignores without one', async () => {
    const { session } = await readAnswer('xai', { language: 'pt' })

    expect(session.audio.input.transcription.language_hint).toBe('pt-BR')
  })

  it.each([
    ['Incorrect API key provided: xa***ey.', 'voice-chat-key-refused'],
    ['Your team has used all available credits.', 'voice-chat-no-credits'],
    ['Something else.', 'voice-chat-provider-error'],
  ])('reads the flat error "%s"', async (error, code) => {
    fetchMock.mockResolvedValue(Response.json({
      code: 'Client specified an invalid argument',
      error,
    }, { status: 400 }))

    const exception = await createVoiceSession('xai', input, offer)
      .catch((reason: unknown) => reason)
    const shown = createVoiceChatStartError(exception, 'xAI')

    expect(shown).toMatchObject({ code })
    expect(JSON.stringify([exception, shown])).not.toContain('xa***ey')
  })

  it('adds nothing for a new chat and an unknown language', async () => {
    const { session } = await readAnswer('xai', { seed: [], language: null })

    expect(session.instructions).toBe('Be kind')
    expect(session.audio.input.transcription)
      .not.toHaveProperty('language_hint')
  })
})

describe('GPT-Live session through Vercel AI Gateway', () => {
  it('asks for a token of this model and does not store the session', async () => {
    fetchMock.mockResolvedValue(Response.json({ token: 'one-session' }))

    const { answer, session } = await readAnswer('vercel', {
      model: 'openai/gpt-live-1.2',
      voice: 'gleam',
    })

    expect(readRequest()).toMatchObject({
      url: 'https://ai-gateway.vercel.sh/v1/realtime/client-secrets',
      headers: { Authorization: 'Bearer test-key' },
      body: { model: 'openai/gpt-live-1.2', routeKind: 'live' },
    })
    expect(answer.protocols)
      .toEqual(['ai-gateway-realtime.v1', 'ai-gateway-auth.one-session'])
    expect(JSON.stringify(answer)).not.toContain('test-key')
    expect(session).toMatchObject({
      model: 'openai/gpt-live-1.2',
      store: false,
      delegation: { type: 'client' },
      audio: { output: { voice: 'gleam' } },
      input: [
        { role: 'user', content: [{ type: 'input_text', text: 'Question' }] },
        { role: 'assistant', content: [{ type: 'output_text' }] },
      ],
    })
    expect(session).not.toHaveProperty('wake_policy')
  })
})

it.each(['xai', 'vercel', 'google'] as const)(
  'has no way to hang up a session of %s',
  async (route) => {
    expect(await hangUpVoiceSession(route, {
      apiKey: 'test-key',
      sessionId: 'session-1',
    })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  },
)
