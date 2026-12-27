import { createError } from 'evlog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveVoiceChatModel } from '#shared/utils/voice-chat'
import type {
  VoiceCallOffer,
  VoiceChatSettings,
} from '#shared/types/voice-chat.d'
import { TOOL_BUDGET_PART_TYPE } from '#shared/utils/tool-rounds'
import type { ChatContextTestDb } from '~~/tests/setup/helpers/chat-context-db'
import { createChatContextTestDb } from '~~/tests/setup/helpers/chat-context-db'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '~~/tests/setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
  featureOn: true,
  hasSession: true,
  userId: '7',
  rateLimit: { allowed: true, retryAfter: null as number | null },
  consentError: null as unknown,
  settings: null as unknown,
  language: 'uk' as string | null,
  apiKey: 'user-key' as string | null,
  keyOwner: 'user' as 'user' | 'organization',
  readKeyToEndWork: vi.fn(),
  createSession: vi.fn(),
  createGoogleSession: vi.fn(),
  hangUp: vi.fn(),
  googleGuard: vi.fn(),
  isGenerating: false,
  indexMessages: vi.fn(),
}))

vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  getRouterParams: (event: { params: unknown }) => event.params,
  getRequestHeader: () => undefined,
  readValidatedBody: async (
    event: { body: unknown },
    parse: (body: unknown) => unknown,
  ) => parse(event.body),
}))

vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: async (_event: unknown, flag: string) => {
    if (!mocks.featureOn || flag !== 'voice-chat') {
      throw createError({ message: 'Not found', status: 404 })
    }
  },
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: mocks.loggerSet }),
}))

vi.mock('~~/server/utils/auth-rate-limit', () => ({
  consumeMemoryRateLimit: () => mocks.rateLimit,
}))

vi.mock('~~/server/utils/legal/consent', () => ({
  requireLegalConsent: async () => {
    if (mocks.consentError) {
      throw mocks.consentError
    }
  },
}))

vi.mock('~~/server/utils/voice-chat/settings', () => ({
  readVoiceChatSettings: async () => mocks.settings,
}))

vi.mock('~~/server/utils/voice-input/settings', () => ({
  readVoiceInputSettings: async () => ({ language: mocks.language }),
}))

vi.mock('~~/server/utils/keys/resolver', async importOriginal => ({
  ...await importOriginal<typeof import('~~/server/utils/keys/resolver')>(),
  resolveKey: async () => {
    return mocks.apiKey
      ? {
        owner: { type: mocks.keyOwner, id: 7 },
        decrypt: async () => mocks.apiKey,
      }
      : null
  },
  readApiKeyToEndWork: mocks.readKeyToEndWork,
}))

vi.mock('~~/server/utils/google/data-guard', () => ({
  assertGoogleDataRecipient: mocks.googleGuard,
}))

vi.mock('~~/server/utils/chats/generation-in-progress', () => ({
  isChatGenerating: async () => mocks.isGenerating,
}))

vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: vi.fn(),
}))

vi.mock('~~/server/utils/search/index-writer', () => ({
  indexMessagesForSearch: mocks.indexMessages,
  safeDecodePublicId: (publicId: string) => {
    const match = /^pub-(\d+)$/.exec(publicId)

    return match ? Number(match[1]) : null
  },
}))

vi.mock('~~/server/utils/voice-chat/openai-live', async (importActual) => {
  const actual = await importActual<
    typeof import('~~/server/utils/voice-chat/openai-live')
  >()

  return {
    ...actual,
    createOpenAiLiveSession: mocks.createSession,
    hangUpOpenAiLiveSession: mocks.hangUp,
  }
})

vi.mock('~~/server/utils/voice-chat/google-live', () => ({
  createGoogleLiveSession: mocks.createGoogleSession,
}))

const CHAT_SLUG = '01JFXA0000000000000000000A'
const OTHER_USER_SLUG = '01JFXA0000000000000000000B'
const SECOND_SLUG = '01JFXA0000000000000000000C'
const SDP = 'v=0\r\nSECRET-OFFER'

let testDb: ChatContextTestDb

function messageId(index: number): string {
  return `01JFXB00000000000000000${String(index).padStart(3, '0')}`
}

function turn(index: number) {
  return {
    userMessageId: messageId(index * 2),
    assistantMessageId: messageId(index * 2 + 1),
    userText: `SECRET hello ${index}`,
    assistantText: `SECRET hi ${index}`,
  }
}

function createEvent(body: unknown, id?: string) {
  return {
    body,
    params: id ? { id } : {},
    res: { headers: new Headers() },
  }
}

async function call(route: string, body: unknown, id?: string) {
  const routes: Record<string, () => Promise<{ default: unknown }>> = {
    start: () => import('~~/server/api/v1/voice-chat/calls/index.post'),
    usage: () => import('~~/server/api/v1/voice-chat/calls/[id]/usage.post'),
    end: () => import('~~/server/api/v1/voice-chat/calls/[id]/end.post'),
    turns: () => import('~~/server/api/v1/voice-chat/calls/[id]/turns.post'),
  }
  const handler = (await routes[route]!()).default as (
    event: unknown,
  ) => Promise<any>

  return await handler(createEvent(body, id))
}

function start(
  chatSlug: string | null = CHAT_SLUG,
  transport: VoiceCallOffer = { type: 'webrtc', sdp: SDP },
  model = resolveVoiceChatModel(mocks.settings.model, () => true)!.id,
) {
  return call('start', { chatSlug, model, transport })
}

function pickGatewayModel() {
  testDb.sqlite.exec(
    'INSERT INTO keys (user_id, provider) VALUES (7, \'vercel-gateway\')',
  )
  mocks.settings = {
    ...mocks.settings,
    model: 'vercel:openai/gpt-live-1.2',
    noticeAckProviders: ['vercel'],
  }
  vi.stubGlobal('fetch', vi.fn(async () => {
    return Response.json({ token: 'gateway-token' })
  }))
}

function startWithGoogle() {
  testDb.sqlite.exec(
    'INSERT INTO keys (user_id, provider) VALUES (7, \'google\')',
  )
  mocks.settings = {
    ...mocks.settings,
    model: 'gemini-live-1',
    noticeAckProviders: ['google'],
  }
  mocks.createGoogleSession.mockResolvedValue({
    sessionId: 'interaction-1',
    answer: { type: 'webrtc', sdp: 'v=0\r\nanswer' },
  })

  return start()
}

function readCalls() {
  return testDb.sqlite.prepare('select * from voice_calls order by id')
    .all() as Record<string, unknown>[]
}

function readMessages() {
  return testDb.sqlite.prepare(
    'select role, parts, voice_call_id, public_id from messages order by id',
  ).all() as Record<string, unknown>[]
}

function shiftCallStart(seconds: number): void {
  testDb.sqlite.prepare(
    'update voice_calls set started_at = started_at - ?',
  ).run(seconds)
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.featureOn = true
  mocks.hasSession = true
  mocks.userId = '7'
  mocks.rateLimit = { allowed: true, retryAfter: null }
  mocks.consentError = null
  mocks.apiKey = 'user-key'
  mocks.keyOwner = 'user'
  mocks.readKeyToEndWork.mockImplementation(async () => mocks.apiKey)
  mocks.isGenerating = false
  mocks.googleGuard.mockResolvedValue(undefined)
  mocks.hangUp.mockResolvedValue(true)
  mocks.createSession.mockResolvedValue({
    sessionId: 'live_1',
    answer: { type: 'webrtc', sdp: 'v=0\r\nanswer' },
  })
  mocks.settings = {
    model: null,
    presentation: 'masculine',
    voices: {},
    noticeAckProviders: ['openai'],
  } satisfies VoiceChatSettings

  testDb = createChatContextTestDb()
  testDb.sqlite.exec(`
    CREATE TABLE keys (
      id integer PRIMARY KEY, user_id integer NOT NULL, provider text NOT NULL,
      paid_tier_confirmed_at integer
    );
    CREATE TABLE documents (
      id integer PRIMARY KEY, origin_chat_id integer, google_derived_at integer,
      organization_id integer
    );
    INSERT INTO keys (user_id, provider) VALUES (7, 'openai'), (8, 'openai');
  `)
  const runNow = testDb.db.run.bind(testDb.db)

  Object.assign(testDb.db, {
    run: (query: Parameters<typeof runNow>[0]) => ({
      then: (resolve: (result: unknown) => void) => {
        resolve(runNow(query))
      },
    }),
    batch: async (statements: PromiseLike<unknown>[]) => {
      testDb.sqlite.exec('BEGIN')

      try {
        const results: unknown[] = []

        for (const statement of statements) {
          results.push(await statement)
        }

        testDb.sqlite.exec('COMMIT')

        return results
      } catch (exception) {
        testDb.sqlite.exec('ROLLBACK')

        throw exception
      }
    },
  })
  testDb.insertChat({ id: 1, userId: 7, slug: CHAT_SLUG })
  testDb.insertChat({ id: 2, userId: 8, slug: OTHER_USER_SLUG })
  testDb.insertChat({ id: 3, userId: 7, slug: SECOND_SLUG })
  testDb.insertMessage({
    id: 1,
    chatId: 1,
    role: 'user',
    parts: [{ type: 'text', text: 'SECRET question' }],
  })
  testDb.insertMessage({
    id: 2,
    chatId: 1,
    role: 'assistant',
    parts: [{ type: 'text', text: 'SECRET answer' }],
  })

  vi.stubGlobal('useDb', () => testDb.db)
  vi.stubGlobal('assertNotCrossSiteRequest', () => {})
  vi.stubGlobal('useUserSession', async () => {
    return mocks.hasSession ? { user: { id: mocks.userId } } : null
  })
  vi.stubGlobal('useUnauthorizedError', () => {
    throw createError({ message: 'Unauthorized', status: 401 })
  })
})

afterEach(() => {
  testDb.sqlite.close()
  vi.unstubAllGlobals()
})

describe('POST /voice-chat/calls', () => {
  it('starts a call with the seed, the voice and the language', async () => {
    const response = await start()

    expect(response).toMatchObject({
      call: { id: 'pub-1', model: 'gpt-live-1.2', voice: 'meridian' },
      transport: { type: 'webrtc', sdp: 'v=0\r\nanswer' },
      limits: { maxCallSeconds: 1_800, maxStandbySeconds: 300 },
    })
    expect(JSON.stringify(response)).not.toContain('user-key')

    const request = mocks.createSession.mock.calls[0]![0]

    expect(request).toMatchObject({
      apiKey: 'user-key',
      voice: 'meridian',
      sdp: SDP,
      seed: [
        { role: 'user', text: 'SECRET question' },
        { role: 'assistant', text: 'SECRET answer' },
      ],
    })
    expect(request.instructions).toContain('in the masculine form')
    expect(readCalls()).toEqual([expect.objectContaining({
      user_id: 7,
      chat_id: 1,
      provider: 'openai',
      provider_session_id: 'live_1',
      ended_at: null,
    })])
  })

  it('starts without a chat', async () => {
    await start(null)

    expect(mocks.createSession.mock.calls[0]![0].seed).toEqual([])
    expect(readCalls()[0]!.chat_id).toBeNull()
  })

  it('never logs the offer, the chat text or the key', async () => {
    await start()

    const logged = JSON.stringify(mocks.loggerSet.mock.calls)

    expect(logged).not.toContain('SECRET')
    expect(logged).not.toContain('user-key')
    expect(logged).toContain('"seedMessages":2')
  })

  it.each([
    ['no session', () => (mocks.hasSession = false), 401],
    ['flag off', () => (mocks.featureOn = false), 404],
    [
      'rate limit',
      () => (mocks.rateLimit = { allowed: false, retryAfter: 5 }),
      429,
    ],
    [
      'no consent',
      () => (mocks.consentError = createError({ message: 'x', status: 403 })),
      403,
    ],
    ['no key', () => (mocks.apiKey = null), 422],
    [
      'notice not accepted',
      () => {
        mocks.settings = {
          ...(mocks.settings as VoiceChatSettings),
          noticeAckProviders: [],
        }
      },
      409,
    ],
    [
      'Google data refused',
      () => mocks.googleGuard.mockRejectedValue(
        createError({ message: 'x', status: 403 }),
      ),
      403,
    ],
  ])('spends nothing and stores nothing: %s', async (_name, arrange, status) => {
    arrange()

    await expect(start()).rejects.toMatchObject({ status })
    expect(mocks.createSession).not.toHaveBeenCalled()
    expect(readCalls()).toEqual([])
  })

  it('refuses the chat of another user', async () => {
    await expect(start(OTHER_USER_SLUG)).rejects.toMatchObject({ status: 404 })
    expect(mocks.createSession).not.toHaveBeenCalled()
  })

  it('tells the guard about Google data in the chat', async () => {
    testDb.sqlite.exec('update chats set google_data_at = 1 where id = 1')

    await start()

    expect(mocks.googleGuard).toHaveBeenCalledWith(expect.objectContaining({
      holdsGoogleData: true,
      recipient: { providerId: 'openai', modelId: 'gpt-live-1.2' },
    }))
  })

  it('starts the picked model with its own key and voice', async () => {
    await startWithGoogle()

    expect(mocks.createSession).not.toHaveBeenCalled()
    expect(mocks.createGoogleSession).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: 'user-key',
        model: 'gemini-live-1',
        voice: 'puck',
        instructions: expect.stringContaining('ask_besidka'),
      }),
    )
    expect(mocks.googleGuard).toHaveBeenCalledWith(expect.objectContaining({
      recipient: { providerId: 'google', modelId: 'gemini-live-1' },
    }))
    expect(readCalls()).toEqual([
      expect.objectContaining({ provider: 'google', model: 'gemini-live-1' }),
    ])
  })

  it('starts a picked gateway model over a socket', async () => {
    pickGatewayModel()

    const response = await start(CHAT_SLUG, { type: 'websocket' })

    expect(response.transport).toMatchObject({
      type: 'websocket',
      protocols: ['ai-gateway-realtime.v1', 'ai-gateway-auth.gateway-token'],
    })
    expect(JSON.stringify(response)).not.toContain('user-key')
    expect(mocks.googleGuard).toHaveBeenCalledWith(expect.objectContaining({
      recipient: {
        providerId: 'openai',
        gatewayId: 'vercel',
        modelId: 'openai/gpt-live-1.2',
      },
      gatewaySafeguardsSent: false,
    }))
    expect(readCalls()).toEqual([
      expect.objectContaining({
        provider: 'openai',
        gateway: 'vercel',
        model: 'vercel:openai/gpt-live-1.2',
        provider_session_id: null,
      }),
    ])

    await start(CHAT_SLUG, { type: 'websocket' })
    expect(mocks.hangUp).not.toHaveBeenCalled()
  })

  it.each<[string, VoiceCallOffer]>([
    ['gpt-live-1.2', { type: 'webrtc', sdp: SDP }],
    ['grok-voice-3.0', { type: 'websocket' }],
  ])('refuses a page that speaks for %s', async (model, transport) => {
    pickGatewayModel()

    await expect(start(CHAT_SLUG, transport, model)).rejects.toMatchObject({
      status: 409,
      code: 'voice-chat-model-changed',
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(readCalls()).toEqual([])
  })

  it('never moves to another provider when the key is missing', async () => {
    mocks.settings = { ...mocks.settings, model: 'gemini-live-1' }

    await expect(start()).rejects.toMatchObject({
      code: 'voice-chat-no-key',
    })
    expect(mocks.createSession).not.toHaveBeenCalled()
    expect(mocks.createGoogleSession).not.toHaveBeenCalled()
  })

  it('leaves no row when the provider refuses', async () => {
    mocks.createSession.mockRejectedValue(new Error('offline'))

    await expect(start()).rejects.toMatchObject({
      code: 'voice-chat-provider-timeout',
    })
    expect(readCalls()).toEqual([])
  })

  it('closes and hangs up the call that was still open', async () => {
    await start()
    mocks.createSession.mockResolvedValue({
      sessionId: 'live_2',
      answer: { type: 'webrtc', sdp: 'v=0' },
    })
    await start()

    expect(readCalls()).toEqual([
      expect.objectContaining({ end_reason: 'replaced', cost: 0.0125 }),
      expect.objectContaining({ ended_at: null }),
    ])
    expect(mocks.hangUp).toHaveBeenCalledExactlyOnceWith({
      apiKey: 'user-key',
      sessionId: 'live_1',
    })
  })

  it.each(['user', 'organization'] as const)(
    'hangs up with a key of the owner it started on: %s',
    async (owner) => {
      mocks.keyOwner = owner

      const { call: { id } } = await start()

      expect(readCalls()[0]!.key_owner_type).toBe(owner)

      mocks.keyOwner = owner === 'user' ? 'organization' : 'user'
      await call('end', {
        reason: 'hangup', activeSeconds: 1, standbySeconds: 0,
      }, id)

      expect(mocks.readKeyToEndWork).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ provider: 'openai', ownerType: owner }),
      )
    },
  )

  it('hangs up its session when another start won meanwhile', async () => {
    mocks.createSession.mockImplementationOnce(async () => {
      await start()

      return {
        sessionId: 'live_late',
        answer: { type: 'webrtc', sdp: 'v=0' },
      }
    })

    await expect(start()).rejects.toMatchObject({
      status: 409,
      code: 'voice-chat-call-conflict',
    })
    expect(mocks.hangUp).toHaveBeenCalledWith({
      apiKey: 'user-key',
      sessionId: 'live_late',
    })
    expect(readCalls().filter(row => row.ended_at === null)).toHaveLength(1)
  })
})

describe('POST /voice-chat/calls/:id/usage and /end', () => {
  it('stores seconds within the time of the call and its cost', async () => {
    await start()
    shiftCallStart(120)

    expect(await call('usage', {
      activeSeconds: 60,
      standbySeconds: 30,
    }, 'pub-1')).toEqual({
      activeSeconds: 60,
      standbySeconds: 30,
      cost: 0.06,
      endReason: null,
    })

    const lower = await call('usage', {
      activeSeconds: 10,
      standbySeconds: 0,
    }, 'pub-1')

    expect(lower).toMatchObject({ activeSeconds: 60, standbySeconds: 30 })

    const higher = await call('usage', {
      activeSeconds: 9_000,
      standbySeconds: 0,
    }, 'pub-1')

    expect(higher.activeSeconds).toBeLessThan(130)
  })

  it('prices the tokens of a provider that bills tokens', async () => {
    await startWithGoogle()

    const first = await call('usage', {
      activeSeconds: 0,
      standbySeconds: 0,
      tokens: { inputAudioTokens: 10_000, outputAudioTokens: 5_000 },
    }, 'pub-1')

    expect(first.cost).toBe(0.09)

    const ended = await call('end', {
      activeSeconds: 0,
      standbySeconds: 0,
      tokens: { inputAudioTokens: 9_000, outputTextTokens: 1_000 },
      reason: 'hangup',
    }, 'pub-1')

    expect(ended.cost).toBe(0.0945)
    expect(mocks.hangUp).not.toHaveBeenCalled()
    expect(JSON.parse(String(readCalls()[0]!.usage))).toEqual({
      inputAudioTokens: 10_000,
      outputAudioTokens: 5_000,
      outputTextTokens: 1_000,
    })
  })

  it('ends once, hangs up once and keeps the first reason', async () => {
    await start()
    shiftCallStart(120)

    const body = { activeSeconds: 100, standbySeconds: 0, reason: 'idle' }

    expect(await call('end', body, 'pub-1'))
      .toMatchObject({ endReason: 'idle' })
    expect(await call('end', { ...body, reason: 'error' }, 'pub-1'))
      .toMatchObject({ endReason: 'idle' })
    expect(mocks.hangUp).toHaveBeenCalledOnce()
    expect(readCalls()[0]).toMatchObject({
      end_reason: 'idle',
      active_seconds: 100,
    })
    expect(readCalls()[0]!.ended_at).not.toBeNull()
  })

  it('tells what all calls of the chat cost', async () => {
    const body = { activeSeconds: 60, standbySeconds: 0, reason: 'hangup' }

    await start()
    shiftCallStart(120)

    expect(await call('end', body, 'pub-1')).toMatchObject({
      cost: 0.05,
      chatCost: 0.05,
    })

    await start()
    shiftCallStart(120)

    expect(await call('end', body, 'pub-2')).toMatchObject({
      cost: 0.05,
      chatCost: 0.1,
    })

    await start(null)
    shiftCallStart(120)

    expect(await call('end', body, 'pub-3')).toMatchObject({ chatCost: 0.05 })
  })

  it('ends even when the provider cannot be reached', async () => {
    await start()
    mocks.hangUp.mockRejectedValue(new Error('offline'))

    expect(await call('end', {
      activeSeconds: 1,
      standbySeconds: 0,
      reason: 'hangup',
    }, 'pub-1')).toMatchObject({ endReason: 'hangup' })
  })

  it('hides the call of another user and a broken id', async () => {
    await start()

    const body = { activeSeconds: 1, standbySeconds: 0 }

    await expect(call('usage', body, 'nonsense'))
      .rejects.toMatchObject({ status: 404 })

    mocks.userId = '8'

    await expect(call('usage', body, 'pub-1'))
      .rejects.toMatchObject({ status: 404 })
    await expect(call('end', { ...body, reason: 'hangup' }, 'pub-1'))
      .rejects.toMatchObject({ status: 404 })
    await expect(call('turns', {
      chatSlug: OTHER_USER_SLUG,
      turns: [turn(1)],
    }, 'pub-1')).rejects.toMatchObject({ status: 404 })
  })
})

describe('POST /voice-chat/calls/:id/turns', () => {
  it('saves pairs in order, marks them and is safe to repeat', async () => {
    await start()

    const body = { chatSlug: CHAT_SLUG, turns: [turn(1), turn(2)] }

    expect(await call('turns', body, 'pub-1')).toEqual({ saved: 2 })
    expect(await call('turns', body, 'pub-1')).toEqual({ saved: 0 })

    const added = readMessages().slice(2)

    expect(added.map(message => message.role))
      .toEqual(['user', 'assistant', 'user', 'assistant'])
    expect(added.every(message => message.voice_call_id === 1)).toBe(true)
    expect(JSON.parse(added[0]!.parts as string))
      .toEqual([{ type: 'text', text: 'SECRET hello 1' }])
    expect(mocks.indexMessages.mock.calls[0]![0].messages).toHaveLength(4)
    expect(JSON.stringify(mocks.loggerSet.mock.calls)).not.toContain('SECRET')
  })

  it('links a call that started before the chat, once', async () => {
    await start(null)

    await call('turns', { chatSlug: CHAT_SLUG, turns: [turn(1)] }, 'pub-1')

    expect(readCalls()[0]!.chat_id).toBe(1)
    await expect(call('turns', {
      chatSlug: SECOND_SLUG,
      turns: [turn(2)],
    }, 'pub-1')).rejects.toMatchObject({ code: 'voice-chat-other-chat' })
  })

  it('waits while a reply runs or a question has no reply', async () => {
    await start()
    mocks.isGenerating = true

    const body = { chatSlug: CHAT_SLUG, turns: [turn(1)] }
    const conflict = { status: 409, code: 'voice-chat-turns-conflict' }

    await expect(call('turns', body, 'pub-1')).rejects.toMatchObject(conflict)

    mocks.isGenerating = false
    testDb.insertMessage({ id: 3, chatId: 1, role: 'user', parts: [] })

    await expect(call('turns', body, 'pub-1')).rejects.toMatchObject(conflict)
    expect(readMessages()).toHaveLength(3)
  })

  it.each([
    ['waits for an approval', [{
      type: 'tool-besidka_rename_skill',
      toolCallId: 'call-1',
      state: 'approval-requested',
      input: {},
      approval: { id: 'approval-1' },
    }]],
    ['has more tool rounds', [{
      type: TOOL_BUDGET_PART_TYPE,
      data: {
        round: 1,
        maxRounds: 3,
        reason: 'steps',
        model: 'gpt-6',
        gateway: null,
        reasoning: 'off',
        connectorIds: [],
      },
    }]],
  ])('waits while the last reply %s', async (_name, parts) => {
    await start()
    testDb.insertMessage({ id: 3, chatId: 1, role: 'user', parts: [] })
    testDb.insertMessage({ id: 4, chatId: 1, role: 'assistant', parts })

    const body = { chatSlug: CHAT_SLUG, turns: [turn(1)] }

    await expect(call('turns', body, 'pub-1')).rejects.toMatchObject({
      status: 409,
      code: 'voice-chat-turns-conflict',
    })

    testDb.insertMessage({ id: 5, chatId: 1, role: 'user', parts: [] })
    testDb.insertMessage({ id: 6, chatId: 1, role: 'assistant', parts: [] })

    expect(await call('turns', body, 'pub-1')).toEqual({ saved: 1 })
  })

  it('stores nothing when a question arrives just before', async () => {
    await start()

    const { db } = testDb
    const { batch } = db

    vi.spyOn(db, 'batch').mockImplementationOnce(async (statements) => {
      testDb.insertMessage({ id: 3, chatId: 1, role: 'user', parts: [] })

      return await batch(statements)
    })

    const body = { chatSlug: CHAT_SLUG, turns: [turn(1), turn(2)] }

    await expect(call('turns', body, 'pub-1')).rejects.toMatchObject({
      status: 409,
      code: 'voice-chat-turns-conflict',
    })
    expect(readMessages()).toHaveLength(3)
    expect(mocks.indexMessages).not.toHaveBeenCalled()
  })

  it('stores one copy when the same turns come twice at once', async () => {
    await start()

    const body = { chatSlug: CHAT_SLUG, turns: [turn(1), turn(2)] }
    const { db } = testDb
    const { batch } = db

    vi.spyOn(db, 'batch').mockImplementationOnce(async (statements) => {
      await call('turns', body, 'pub-1')

      return await batch(statements)
    })

    await call('turns', body, 'pub-1')

    expect(readMessages()).toHaveLength(6)
  })

  it('saves the first messages of an empty chat', async () => {
    await start(SECOND_SLUG)

    expect(await call('turns', {
      chatSlug: SECOND_SLUG,
      turns: [turn(1)],
    }, 'pub-1')).toEqual({ saved: 1 })
  })

  it('keeps the tools and the reasoning of the last question', async () => {
    await start()
    testDb.sqlite.exec(`
      update messages set tools = '["web_search"]', reasoning = 'high'
      where id = 1
    `)

    await call('turns', { chatSlug: CHAT_SLUG, turns: [turn(1)] }, 'pub-1')

    expect(testDb.sqlite.prepare(
      'select tools, reasoning, created_at from messages where id > 2',
    ).all()).toEqual([1, 2].map(() => {
      return {
        tools: '["web_search"]',
        reasoning: 'high',
        created_at: expect.any(Number),
      }
    }))
  })

  it('refuses a message id that another chat uses', async () => {
    await start()
    testDb.insertMessage({
      id: 9,
      chatId: 2,
      role: 'user',
      parts: [],
      publicId: turn(1).assistantMessageId,
    })

    await expect(call('turns', {
      chatSlug: CHAT_SLUG,
      turns: [turn(1)],
    }, 'pub-1')).rejects.toMatchObject({ status: 400 })
  })

  it('takes late turns for two minutes after the end', async () => {
    await start()
    await call('end', {
      activeSeconds: 1,
      standbySeconds: 0,
      reason: 'hangup',
    }, 'pub-1')

    expect(await call('turns', {
      chatSlug: CHAT_SLUG,
      turns: [turn(1)],
    }, 'pub-1')).toEqual({ saved: 1 })

    testDb.sqlite.exec('update voice_calls set ended_at = ended_at - 300')

    await expect(call('turns', {
      chatSlug: CHAT_SLUG,
      turns: [turn(2)],
    }, 'pub-1')).rejects.toMatchObject({ code: 'voice-chat-call-ended' })
  })
})

describe('a question of a call in the send route', () => {
  async function resolve(voiceCallId: string | undefined, chatId = 'pub-1') {
    const { resolveSendVoiceCall } = await import(
      '~~/server/utils/voice-chat/send'
    )

    return await resolveSendVoiceCall({
      db: testDb.db,
      userId: Number(mocks.userId),
      chat: { id: chatId, organizationId: null },
      voiceCallId,
      logger: { set: mocks.loggerSet },
    })
  }

  it('marks the message and links a call from before the chat', async () => {
    await start(null)

    expect((await resolve('pub-1'))?.id).toBe('pub-1')
    expect(readCalls()[0]).toMatchObject({ chat_id: 1 })
  })

  it('drops the mark, never the question, for any other call', async () => {
    await start()

    expect(await resolve(undefined)).toBeNull()
    expect(await resolve('broken')).toBeNull()
    expect(await resolve('pub-1', 'pub-3')).toBeNull()

    mocks.userId = '8'

    expect(await resolve('pub-1', 'pub-2')).toBeNull()

    mocks.userId = '7'
    testDb.sqlite.exec(
      'update voice_calls set ended_at = started_at - 300',
    )

    expect(await resolve('pub-1')).toBeNull()
    expect(mocks.loggerSet).toHaveBeenLastCalledWith({
      attributes: {
        voiceChatSend: {
          outcome: 'ignored',
          errorCode: 'voice-chat-call-ended',
        },
      },
    })
  })
})

describe('voice call log entries', () => {
  it('names the provider and the model on every report', async () => {
    await start()
    shiftCallStart(120)

    const seconds = { activeSeconds: 60, standbySeconds: 0 }

    await call('usage', seconds, 'pub-1')
    await call('end', { ...seconds, reason: 'hangup' }, 'pub-1')

    const logged = mocks.loggerSet.mock.calls
      .map(([fields]) => fields.attributes?.voiceChat)
      .filter(entry => entry && entry.action !== 'start')

    expect(logged).toHaveLength(2)

    for (const entry of logged) {
      expect(entry).toMatchObject({
        outcome: 'ok',
        provider: 'openai',
        gateway: null,
        model: 'gpt-live-1.2',
        activeSeconds: 60,
      })
      expect(entry).not.toHaveProperty('voice')
    }
  })
})

describe('voice call cleanup', () => {
  it('deletes the calls of deleted chats and accounts only', async () => {
    const {
      deleteVoiceCallsForChats,
      deleteVoiceCallsForUser,
    } = await import('~~/server/utils/voice-chat/calls')

    await start(SECOND_SLUG)
    await start()
    mocks.userId = '8'
    await start(OTHER_USER_SLUG)

    mocks.hangUp.mockClear()
    await deleteVoiceCallsForChats(
      testDb.db, 7, ['pub-1', 'pub-2'], { set: vi.fn() },
    )

    expect(readCalls().map(row => row.chat_id)).toEqual([3, 2])
    expect(mocks.hangUp).toHaveBeenCalledOnce()

    await deleteVoiceCallsForUser(testDb.db, 7)

    expect(readCalls().map(row => row.user_id)).toEqual([8])
  })
})
