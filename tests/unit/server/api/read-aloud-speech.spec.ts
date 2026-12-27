import { APICallError } from '@ai-sdk/provider'
import { createError } from 'evlog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadAloudSettings } from '#shared/types/read-aloud.d'
import { resolveReadAloudSettings } from '#shared/utils/read-aloud'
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
  isCrossSite: false,
  rateLimit: { allowed: true, retryAfter: null as number | null },
  consentError: null as unknown,
  transferError: null as unknown,
  settings: null as unknown,
  credentials: null as unknown,
  synthesize: vi.fn(),
  googleGuard: vi.fn(),
  assertTransfer: vi.fn(),
}))

vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  readValidatedBody: async (
    event: { body: unknown },
    parse: (body: unknown) => unknown,
  ) => parse(event.body),
}))
vi.mock('~~/server/utils/cross-site-guard', () => ({
  assertNotCrossSiteRequest: () => {
    if (mocks.isCrossSite) {
      throw createError({ message: 'Forbidden', status: 403 })
    }
  },
}))
vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: async (_event: unknown, flag: string) => {
    if (!mocks.featureOn || flag !== 'read-aloud') {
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

    return 'consent'
  },
  assertProviderTransferConsent: mocks.assertTransfer,
}))
vi.mock('~~/server/utils/google/data-guard', () => ({
  assertGoogleDataRecipient: mocks.googleGuard,
}))
vi.mock('~~/server/utils/read-aloud/settings', () => ({
  readReadAloudSettings: async () => mocks.settings,
}))
vi.mock('~~/server/utils/read-aloud/synthesize', () => ({
  READ_ALOUD_TIMEOUT_MS: 45_000,
  readSpeechCredentials: async () => mocks.credentials,
  synthesizeSpeech: mocks.synthesize,
}))

const CHAT_SLUG = '01JFXA0000000000000000000A'
const OTHER_USER_SLUG = '01JFXA0000000000000000000B'
const MODEL_ID = 'grok-tts'

let testDb: ChatContextTestDb

async function read(overrides: object = {}) {
  const handler = (await import(
    '~~/server/api/v1/read-aloud/speech/index.post'
  )).default as unknown as (event: unknown) => Promise<Response>

  return await handler({
    body: {
      chatSlug: CHAT_SLUG,
      messageId: 'message-2',
      piece: 0,
      model: MODEL_ID,
      ...overrides,
    },
    res: { headers: new Headers() },
  })
}

function readUsage() {
  const row = testDb.sqlite.prepare(
    'select read_aloud from messages where id = 2',
  ).get() as { read_aloud: string | null }

  return row.read_aloud ? JSON.parse(row.read_aloud) : null
}

function useSettings(settings: Partial<ReadAloudSettings>) {
  mocks.settings = resolveReadAloudSettings(settings)
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.featureOn = true
  mocks.hasSession = true
  mocks.isCrossSite = false
  mocks.rateLimit = { allowed: true, retryAfter: null }
  mocks.consentError = null
  mocks.credentials = { type: 'key', apiKey: 'user-key' }
  mocks.googleGuard.mockResolvedValue(undefined)
  mocks.assertTransfer.mockReturnValue(undefined)
  mocks.synthesize.mockResolvedValue({
    bytes: new Uint8Array(16_000),
    mediaType: 'audio/mpeg',
  })
  useSettings({ model: MODEL_ID, noticeAckRecipients: ['xai'] })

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
    INSERT INTO keys (user_id, provider) VALUES (7, 'xai');
  `)
  testDb.insertChat({ id: 1, userId: 7, slug: CHAT_SLUG })
  testDb.insertChat({ id: 2, userId: 8, slug: OTHER_USER_SLUG })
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
    parts: [{ type: 'text', text: 'SECRET answer.' }],
  })
  testDb.insertMessage({
    id: 3,
    chatId: 2,
    role: 'assistant',
    parts: [{ type: 'text', text: 'SECRET of another user.' }],
  })

  vi.stubGlobal('useDb', () => testDb.db)
  vi.stubGlobal('useUserSession', async () => {
    return mocks.hasSession ? { user: { id: '7' } } : null
  })
  vi.stubGlobal('useUnauthorizedError', () => {
    throw createError({ message: 'Unauthorized', status: 401 })
  })
})

afterEach(() => {
  testDb.sqlite.close()
  vi.unstubAllGlobals()
})

describe('POST /read-aloud/speech', () => {
  it('reads the saved text and records the cost', async () => {
    const response = await read()

    expect(response.headers.get('Content-Type')).toBe('audio/mpeg')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(response.headers.get('X-Read-Aloud-Pieces')).toBe('1')
    expect((await response.arrayBuffer()).byteLength).toBe(16_000)
    expect(mocks.synthesize.mock.calls[0]![1]).toMatchObject({
      text: 'SECRET answer.',
      model: { id: MODEL_ID },
    })

    const usage = JSON.parse(response.headers.get('X-Read-Aloud-Usage')!)

    expect(usage).toMatchObject({ model: MODEL_ID, seconds: 1, requests: 1 })
    expect(usage.cost).toBeGreaterThan(0)
    expect(readUsage()[MODEL_ID]).toMatchObject({
      cost: usage.cost,
      route: 'xai',
    })
  })

  it('never logs the text or the key', async () => {
    await read()

    const logged = JSON.stringify(mocks.loggerSet.mock.calls)

    expect(logged).toContain('"outcome":"ok"')
    expect(logged).not.toContain('SECRET')
    expect(logged).not.toContain('user-key')
  })

  it.each([
    ['another site', () => (mocks.isCrossSite = true), 403],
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
    ['no key', () => (mocks.credentials = null), 422],
    ['key deleted', () => testDb.sqlite.exec('delete from keys'), 422],
    ['device voice', () => useSettings({ model: 'device' }), 422],
    ['notice not accepted', () => useSettings({ model: MODEL_ID }), 409],
    [
      'no transfer consent',
      () => mocks.assertTransfer.mockImplementation(() => {
        throw createError({ message: 'x', status: 403 })
      }),
      403,
    ],
    [
      'Google data refused',
      () => mocks.googleGuard.mockRejectedValue(
        createError({ message: 'x', status: 403 }),
      ),
      403,
    ],
  ])('sends nothing: %s', async (_name, arrange, status) => {
    arrange()

    await expect(read()).rejects.toMatchObject({ status })
    expect(mocks.synthesize).not.toHaveBeenCalled()
    expect(readUsage()).toBeNull()
  })

  it.each([
    ['the chat of another user', {
      chatSlug: OTHER_USER_SLUG,
      messageId: 'message-3',
    }, 404],
    ['a message of another chat', { messageId: 'message-3' }, 404],
    ['a message of the user', { messageId: 'message-1' }, 404],
    ['a piece after the end', { piece: 9 }, 404],
    ['a changed model', { model: 'gemini-3.8-flash-tts' }, 409],
    ['a wrong chat', { chatSlug: 'x' }, 400],
    ['text in the request', { text: 'Read this' }, 400],
  ])('refuses %s', async (_name, overrides, status) => {
    await expect(read(overrides)).rejects.toMatchObject({ status })
    expect(mocks.synthesize).not.toHaveBeenCalled()
  })

  it('tells the guard about Google data in the chat', async () => {
    testDb.sqlite.exec('update chats set google_data_at = 1 where id = 1')

    await read()

    expect(mocks.googleGuard).toHaveBeenCalledWith(expect.objectContaining({
      holdsGoogleData: true,
      isReadAloud: true,
      recipient: expect.objectContaining({
        providerId: 'xai',
        gatewayId: null,
      }),
    }))
  })

  it('asks for the transfer consent of DeepSeek', async () => {
    testDb.sqlite.exec(
      'INSERT INTO keys (user_id, provider) VALUES (7, \'deepseek\')',
    )
    useSettings({ model: 'deepseek-tts', noticeAckRecipients: ['deepseek'] })

    await read({ model: 'deepseek-tts' })

    expect(mocks.assertTransfer).toHaveBeenCalledWith('consent', 'deepseek')
  })

  it('asks again for another company behind an accepted gateway', async () => {
    testDb.sqlite.exec(
      'INSERT INTO keys (user_id, provider) VALUES (7, \'openrouter\')',
    )
    useSettings({
      model: 'openrouter:elevenlabs/eleven-v4-turbo',
      noticeAckRecipients: ['openrouter:google'],
    })

    await expect(read({ model: 'openrouter:elevenlabs/eleven-v4-turbo' }))
      .rejects.toMatchObject({ code: 'read-aloud-notice-required' })
    expect(mocks.synthesize).not.toHaveBeenCalled()
  })

  it('explains a refused key and records no cost', async () => {
    mocks.synthesize.mockRejectedValue(new APICallError({
      message: 'SECRET',
      url: 'https://api.x.ai',
      requestBodyValues: {},
      statusCode: 401,
    }))

    await expect(read()).rejects
      .toMatchObject({ code: 'read-aloud-key-refused' })
    expect(readUsage()).toBeNull()
    expect(JSON.stringify(mocks.loggerSet.mock.calls)).not.toContain('SECRET')
  })
})
