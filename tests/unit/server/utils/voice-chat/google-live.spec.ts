import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createVoiceChatStartError,
} from '~~/server/utils/voice-chat/provider-errors'
import {
  createVoiceSession,
  hangUpVoiceSession,
} from '~~/server/utils/voice-chat/sessions'

const API_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions'

const fetchMock = vi.fn()

const input = {
  apiKey: 'test-key',
  model: 'gemini-live-1',
  voice: 'kore',
  instructions: 'Be kind',
  seed: [
    { role: 'user' as const, text: 'Question' },
    { role: 'assistant' as const, text: 'Answer' },
  ],
  language: null,
}

const offer = { type: 'webrtc' as const, sdp: 'v=0\r\noffer' }

function mockSession(): void {
  fetchMock
    .mockResolvedValueOnce(Response.json({ id: 'interaction/1' }))
    .mockResolvedValueOnce(Response.json({ auth_token: 'token 1' }))
    .mockResolvedValueOnce(Response.json({ answer_sdp: 'v=0\r\nanswer' }))
}

function readBody(index: number) {
  return JSON.parse(fetchMock.mock.calls[index]![1].body)
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Gemini Live session', () => {
  it('creates a session that Google does not store', async () => {
    mockSession()

    expect(await createVoiceSession('google', input, offer)).toEqual({
      sessionId: 'interaction/1',
      answer: { type: 'webrtc', sdp: 'v=0\r\nanswer' },
    })
    expect(fetchMock.mock.calls[0]![0]).toBe(API_URL)
    expect(fetchMock.mock.calls[0]![1].headers['x-goog-api-key'])
      .toBe('test-key')
    expect(readBody(0)).toMatchObject({
      model: 'gemini-live-1',
      store: false,
      system_instruction: 'Be kind',
      tools: [{ type: 'function', name: 'ask_besidka' }],
      generation_config: { speech_config: [{ voice: 'kore' }] },
      input_mode: 'silent',
      input: [
        { type: 'user_input', content: [{ type: 'text', text: 'Question' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'Answer' }] },
      ],
    })
  })

  it('sends the offer with the token of the session, not the key', async () => {
    mockSession()
    await createVoiceSession('google', input, offer)

    const [url, init] = fetchMock.mock.calls[2]!

    expect(url)
      .toBe(`${API_URL}/interaction%2F1:webrtc?auth_token=token+1`)
    expect(JSON.stringify(init.headers)).not.toContain('test-key')
    expect(readBody(2)).toEqual({ offer_sdp: 'v=0\r\noffer' })
  })

  it('starts a new chat without earlier messages', async () => {
    mockSession()
    await createVoiceSession('google', { ...input, seed: [] }, offer)

    expect(readBody(0)).not.toHaveProperty('input')
    expect(readBody(0)).not.toHaveProperty('input_mode')
  })

  it.each([
    [
      400,
      [{ error: { code: 400, details: [{ reason: 'API_KEY_INVALID' }] } }],
      'voice-chat-key-refused',
      424,
    ],
    [
      429,
      {
        error: {
          code: 'too_many_requests',
          message: 'Limited to prevent exceeding its monthly spending cap.',
        },
      },
      'voice-chat-spending-cap',
      402,
    ],
    [
      429,
      { error: { code: 'too_many_requests', message: 'Slow down' } },
      'voice-chat-provider-rate-limited',
      424,
    ],
  ])('explains the refusal %i %o', async (status, body, code, ownStatus) => {
    fetchMock.mockResolvedValue(Response.json(body, { status }))

    const failure = await createVoiceSession('google', input, offer)
      .catch((exception: unknown) => exception)

    expect(createVoiceChatStartError(failure, 'Google'))
      .toMatchObject({ code, status: ownStatus })
  })

  it('has nothing to hang up on the server', async () => {
    expect(await hangUpVoiceSession('google', {
      apiKey: 'test-key',
      sessionId: 'interaction/1',
    })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
