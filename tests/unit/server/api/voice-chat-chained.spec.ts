import { createError } from 'evlog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadAloudSettings } from '#shared/types/read-aloud.d'
import type { VoiceChatSettings } from '#shared/types/voice-chat.d'
import type { VoiceInputSettings } from '#shared/types/voice-input.d'
import { resolveReadAloudSettings } from '#shared/utils/read-aloud'
import { resolveVoiceChatSettings } from '#shared/utils/voice-chat'
import { CHAINED_VOICE_CHAT_ID } from '#shared/utils/voice-chat-chained'
import { resolveVoiceInputSettings } from '#shared/utils/voice-input'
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
  features: [] as string[],
  settings: null as unknown,
  dictation: null as unknown,
  readAloud: null as unknown,
  synthesize: vi.fn(),
  googleGuard: vi.fn(),
  assertTransfer: vi.fn(),
  assertVoiceTransfer: vi.fn(),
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
    if (!mocks.features.includes(flag)) {
      throw createError({ message: 'Not found', status: 404 })
    }
  },
}))
vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: mocks.loggerSet }),
}))
vi.mock('~~/server/utils/auth-rate-limit', () => ({
  consumeMemoryRateLimit: () => ({ allowed: true, retryAfter: null }),
}))
vi.mock('~~/server/utils/legal/consent', () => ({
  requireLegalConsent: async () => 'consent',
  assertProviderTransferConsent: mocks.assertTransfer,
  assertVoiceTransferConsent: mocks.assertVoiceTransfer,
}))
vi.mock('~~/server/utils/voice-chat/settings', () => ({
  readVoiceChatSettings: async () => mocks.settings,
}))
vi.mock('~~/server/utils/voice-input/settings', () => ({
  readVoiceInputSettings: async () => mocks.dictation,
}))
vi.mock('~~/server/utils/read-aloud/settings', () => ({
  readReadAloudSettings: async () => mocks.readAloud,
}))
vi.mock('~~/server/utils/read-aloud/synthesize', () => ({
  READ_ALOUD_TIMEOUT_MS: 45_000,
  readSpeechCredentials: async () => ({ type: 'key', apiKey: 'user-key' }),
  synthesizeSpeech: mocks.synthesize,
}))
vi.mock('~~/server/utils/google/data-guard', () => ({
  assertGoogleDataRecipient: mocks.googleGuard,
}))
vi.mock('~~/server/utils/chats/generation-in-progress', () => ({
  isChatGenerating: async () => false,
}))
vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: vi.fn(),
}))
vi.mock('~~/server/utils/search/index-writer', () => ({
  indexMessagesForSearch: vi.fn(),
  safeDecodePublicId: (publicId: string) => {
    const match = /^pub-(\d+)$/.exec(publicId)

    return match ? Number(match[1]) : null
  },
}))

const CHAT_SLUG = '01JFXA0000000000000000000A'

let testDb: ChatContextTestDb

async function call(route: 'start' | 'speech' | 'end', body: unknown) {
  const routes = {
    start: () => import('~~/server/api/v1/voice-chat/calls/index.post'),
    speech: () => import('~~/server/api/v1/voice-chat/calls/[id]/speech.post'),
    end: () => import('~~/server/api/v1/voice-chat/calls/[id]/end.post'),
  }
  const handler = (await routes[route]()).default as unknown as (
    event: unknown,
  ) => Promise<any>

  return await handler({
    body,
    params: { id: 'pub-1' },
    res: { headers: new Headers() },
  })
}

function start(model = CHAINED_VOICE_CHAT_ID) {
  return call('start', {
    chatSlug: CHAT_SLUG,
    model,
    transport: { type: 'chained' },
  })
}

function speak(overrides: object = {}) {
  return call('speech', {
    text: 'SECRET answer.',
    model: 'grok-tts',
    ...overrides,
  })
}

function readCalls() {
  return testDb.sqlite.prepare('select * from voice_calls order by id')
    .all() as Record<string, unknown>[]
}

function setSettings(input: {
  voiceChat?: Partial<VoiceChatSettings>
  dictation?: Partial<VoiceInputSettings>
  readAloud?: Partial<ReadAloudSettings>
}) {
  mocks.settings = resolveVoiceChatSettings({
    noticeAckProviders: ['chained'],
    ...input.voiceChat,
  })
  mocks.dictation = resolveVoiceInputSettings({
    model: 'deepseek-asr',
    noticeAckProviders: ['deepseek'],
    ...input.dictation,
  })
  mocks.readAloud = resolveReadAloudSettings({
    model: 'grok-tts',
    noticeAckRecipients: ['xai'],
    ...input.readAloud,
  })
}

function setKeys(...providers: string[]) {
  testDb.sqlite.exec('DELETE FROM keys')

  for (const provider of providers) {
    testDb.sqlite.prepare(
      'INSERT INTO keys (user_id, provider) VALUES (7, ?)',
    ).run(provider)
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.features = ['voice-chat', 'voice-input', 'read-aloud']
  mocks.googleGuard.mockResolvedValue(undefined)
  mocks.assertTransfer.mockReturnValue(undefined)
  mocks.assertVoiceTransfer.mockReturnValue(undefined)
  mocks.synthesize.mockResolvedValue({
    bytes: new Uint8Array(16_000),
    mediaType: 'audio/mpeg',
  })
  setSettings({ voiceChat: { model: CHAINED_VOICE_CHAT_ID } })
  testDb = createChatContextTestDb()
  Object.assign(testDb.db, {
    batch: (statements: PromiseLike<unknown>[]) => Promise.all(statements),
  })
  testDb.sqlite.exec(`
    CREATE TABLE keys (
      id integer PRIMARY KEY, user_id integer NOT NULL, provider text NOT NULL,
      paid_tier_confirmed_at integer
    );
    CREATE TABLE documents (
      id integer PRIMARY KEY, origin_chat_id integer, google_derived_at integer,
      organization_id integer
    );
  `)
  setKeys('deepseek', 'xai')

  const runNow = testDb.db.run.bind(testDb.db)

  Object.assign(testDb.db, {
    run: (query: Parameters<typeof runNow>[0]) => ({
      then: (resolve: (result: unknown) => void) => resolve(runNow(query)),
    }),
  })
  testDb.insertChat({ id: 1, userId: 7, slug: CHAT_SLUG })
  vi.stubGlobal('useDb', () => testDb.db)
  vi.stubGlobal('assertNotCrossSiteRequest', () => {})
  vi.stubGlobal('useUserSession', async () => ({ user: { id: '7' } }))
  vi.stubGlobal('useUnauthorizedError', () => {
    throw createError({ message: 'Unauthorized', status: 401 })
  })
})

afterEach(() => {
  testDb.sqlite.close()
  vi.unstubAllGlobals()
})

describe('start of a voice chat on dictation and read aloud', () => {
  it('opens a call without any provider session', async () => {
    expect(await start()).toMatchObject({
      call: {
        id: 'pub-1',
        provider: 'chained',
        model: CHAINED_VOICE_CHAT_ID,
        modelName: 'Dictation and read aloud',
      },
      transport: { type: 'chained' },
      price: null,
    })
    expect(readCalls()).toEqual([expect.objectContaining({
      provider: 'chained',
      model: CHAINED_VOICE_CHAT_ID,
      provider_session_id: null,
      chat_id: 1,
      cost: 0,
    })])
    expect(mocks.googleGuard.mock.calls[0]![0].recipient)
      .toMatchObject({ providerId: 'xai', gatewayId: null })
    expect(mocks.synthesize).not.toHaveBeenCalled()
  })

  it.each(['voice-input', 'read-aloud'])('needs %s', async (feature) => {
    mocks.features = mocks.features.filter(name => name !== feature)

    await expect(start()).rejects.toMatchObject({ status: 404 })
  })

  it('starts on its own only when no key has a live voice model', async () => {
    setSettings({})

    await expect(start()).rejects
      .toMatchObject({ status: 409, code: 'voice-chat-model-changed' })

    setKeys('deepseek')
    setSettings({ readAloud: { model: 'device', noticeAckRecipients: [] } })

    expect((await start()).call.voice).toBe('device')
  })

  it('never replaces a picked live model that lost its key', async () => {
    setKeys('deepseek')
    setSettings({ voiceChat: { model: 'gpt-live-1.2' } })

    await expect(start()).rejects.toMatchObject({ status: 409 })
  })

  it.each([
    ['no dictation model', { dictation: { model: 'gpt-transcribe' } },
      422, 'voice-chat-no-dictation'],
    ['an open notice of its own', {
      voiceChat: { model: CHAINED_VOICE_CHAT_ID, noticeAckProviders: [] },
    }, 409, 'voice-chat-notice-required'],
    ['an open dictation notice', { dictation: { noticeAckProviders: [] } },
      409, 'voice-chat-notice-required'],
    ['an open read aloud notice', { readAloud: { noticeAckRecipients: [] } },
      409, 'read-aloud-notice-required'],
    ['no key of the voice', { readAloud: { model: 'gpt-realtime-2.1-mini' } },
      422, 'read-aloud-no-key'],
  ])('refuses %s', async (_name, settings, status, code) => {
    setSettings({ voiceChat: { model: CHAINED_VOICE_CHAT_ID }, ...settings })

    await expect(start()).rejects.toMatchObject({ status, code })
    expect(readCalls()).toEqual([])
  })

  it('checks the transfer of the voice and of the text', async () => {
    mocks.assertVoiceTransfer.mockImplementation(() => {
      throw createError({ message: 'Consent is required', status: 403 })
    })

    await expect(start()).rejects.toMatchObject({ status: 403 })
    expect(mocks.assertVoiceTransfer)
      .toHaveBeenCalledWith('consent', 'deepseek')

    mocks.assertVoiceTransfer.mockReturnValue(undefined)
    mocks.assertTransfer.mockImplementation(() => {
      throw createError({ message: 'Consent is required', status: 403 })
    })

    await expect(start()).rejects.toMatchObject({ status: 403 })
    expect(readCalls()).toEqual([])
  })

  it('takes the models that the page shows with nothing saved', async () => {
    setKeys('deepseek', 'openai', 'xai')
    setSettings({
      voiceChat: { model: CHAINED_VOICE_CHAT_ID },
      dictation: { model: null },
      readAloud: { model: null },
    })
    vi.stubGlobal('useKV', () => ({
      get: async () => {
        return '{"defaultModels":{"dictation":"gpt-transcribe"},"offers":[]}'
      },
    }))

    await expect(start()).rejects
      .toMatchObject({ code: 'voice-chat-notice-required' })

    expect(await call('start', {
      chatSlug: CHAT_SLUG,
      model: CHAINED_VOICE_CHAT_ID,
      transport: {
        type: 'chained',
        dictationModel: 'deepseek-asr',
        readAloudModel: 'grok-tts',
      },
    })).toMatchObject({ transport: { type: 'chained' } })
  })

  it('names no recipient when the device speaks', async () => {
    setSettings({
      voiceChat: { model: CHAINED_VOICE_CHAT_ID },
      readAloud: { model: 'device', noticeAckRecipients: [] },
    })
    await start()

    expect(mocks.googleGuard).not.toHaveBeenCalled()
  })
})

describe('POST /voice-chat/calls/:id/speech', () => {
  it('speaks the text and adds its cost to the call', async () => {
    await start()

    const response = await speak()
    const usage = JSON.parse(response.headers.get('X-Read-Aloud-Usage'))

    expect(response.headers.get('Content-Type')).toBe('audio/mpeg')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(usage.cost).toBeGreaterThan(0)

    await speak()

    expect(readCalls()[0]!.cost).toBeCloseTo(usage.cost * 2)
    expect(JSON.stringify(mocks.loggerSet.mock.calls)).not.toContain('SECRET')
    expect(JSON.stringify(mocks.loggerSet.mock.calls)).not.toContain('user-key')
  })

  it('keeps the cost when the call ends', async () => {
    await start()
    await speak()

    const { cost } = readCalls()[0]!

    await call('end', {
      activeSeconds: 30,
      standbySeconds: 0,
      reason: 'hangup',
    })

    expect(readCalls()[0]!.cost).toBe(cost)
    await expect(speak()).rejects
      .toMatchObject({ status: 410, code: 'voice-chat-call-ended' })
    expect(mocks.synthesize).toHaveBeenCalledOnce()
  })

  it('tells that another call replaced this one', async () => {
    await start()
    await start()

    await expect(speak()).rejects
      .toMatchObject({ status: 410, code: 'voice-chat-call-replaced' })
    expect(mocks.synthesize).not.toHaveBeenCalled()
  })

  it('refuses the call of another user and an unknown one', async () => {
    await expect(speak()).rejects.toMatchObject({ status: 404 })

    await start()
    testDb.sqlite.exec('UPDATE voice_calls SET user_id = 8')

    await expect(speak()).rejects.toMatchObject({ status: 404 })
    expect(mocks.synthesize).not.toHaveBeenCalled()
  })

  it('refuses a call of a live voice model', async () => {
    await start()
    testDb.sqlite.exec('UPDATE voice_calls SET provider = \'openai\'')

    await expect(speak()).rejects.toMatchObject({ status: 410 })
  })

  it.each([
    ['another model', { model: 'gpt-realtime-2.1-mini' }, 409],
    ['an empty text', { text: '  ' }, 400],
    ['a long text', { text: 'a'.repeat(601) }, 400],
  ])('refuses %s', async (_name, body, status) => {
    await start()

    await expect(speak(body)).rejects.toMatchObject({ status })
    expect(mocks.synthesize).not.toHaveBeenCalled()
  })

  it('keeps Google data from a voice that may not have it', async () => {
    await start()
    testDb.sqlite.exec('UPDATE chats SET google_data_at = 1')
    mocks.googleGuard.mockImplementation(async (input) => {
      if (input.holdsGoogleData) {
        throw createError({ message: 'Google data', status: 403 })
      }
    })

    await expect(speak()).rejects.toMatchObject({ status: 403 })
    expect(mocks.synthesize).not.toHaveBeenCalled()
  })
})

describe('who hears the answer of the chat model', () => {
  it('is the read aloud model, or nobody but the device', async () => {
    const { readVoiceCallRecipient } = await import(
      '~~/server/utils/voice-chat/send'
    )
    const chainedCall = {
      userId: 7,
      organizationId: null,
      provider: 'chained' as const,
      gateway: null,
      model: CHAINED_VOICE_CHAT_ID,
      voice: 'eve',
    }

    expect(await readVoiceCallRecipient(testDb.db, chainedCall))
      .toMatchObject({ providerId: 'xai', gatewayId: null })

    setSettings({ readAloud: { model: null } })
    setKeys('google', 'xai')
    expect(await readVoiceCallRecipient(testDb.db, chainedCall))
      .toMatchObject({ providerId: 'xai', gatewayId: null })
    expect(await readVoiceCallRecipient(testDb.db, {
      ...chainedCall,
      voice: 'device',
    })).toBeNull()
  })
})
