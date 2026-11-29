import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { createSkillsRouteEvent } from '../../setup/helpers/skills-route'
import type { SkillsRouteEvent } from '../../setup/helpers/skills-route'
import {
  createFakeConnectorKv,
  fakeDecrypt,
  fakeEncrypt,
} from '../../setup/helpers/connectors-oauth'
import type { FakeConnectorKv } from '../../setup/helpers/connectors-oauth'
import {
  createFakeGoogle,
  defaultTokenReply,
  DRIVE_FILE_SCOPE,
  GOOGLE_CLIENT_ID,
  GOOGLE_EMAIL,
  GOOGLE_SUBJECT,
  useGoogleRuntimeConfig,
} from '../../setup/helpers/google-connections'
import type {
  FakeGoogle,
  FakeGoogleReply,
} from '../../setup/helpers/google-connections'

const ORIGIN = 'https://besidka.com'
const CALLBACK_URI = `${ORIGIN}/api/v1/google/oauth/callback`
const FILE_A = '1PickPickPickPickPickPickPick01'
const FILE_B = '1PickPickPickPickPickPickPick02'
const PICK_CODE = 'pick-code'
const PICK_ACCESS_TOKEN = 'pick-access-token'

const mocks = vi.hoisted(() => ({
  flags: new Set<string>(['google.drive']),
  logged: [] as unknown[],
  importCalls: [] as unknown[],
}))

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('nuxt/server', async () => {
  const { connectorsNuxtServerMockFactory } = await import(
    '../../setup/helpers/connectors-oauth'
  )

  return await connectorsNuxtServerMockFactory()
})

vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: async (_event: unknown, flag: string) => {
    if (!mocks.flags.has(flag)) {
      throw Object.assign(new Error('Not found'), { status: 404 })
    }

    return { active: true }
  },
}))

vi.mock('~~/server/utils/features/context', () => ({
  evaluateFeatureForEvent: async (_event: unknown, flag: string) => {
    const isOn = mocks.flags.has(flag)

    return { value: isOn, active: isOn }
  },
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({
    set: (values: unknown) => {
      mocks.logged.push(values)
    },
  }),
}))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

vi.mock('~~/server/utils/google/drive-import', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('~~/server/utils/google/drive-import')
  >()

  return {
    ...actual,
    importDriveFiles: vi.fn(async (
      input: Parameters<typeof actual.importDriveFiles>[0],
    ) => {
      mocks.importCalls.push(input)

      return input.items.map((item, index) => {
        input.onMetadata?.({
          id: item.id,
          name: `Picked ${index + 1}.pdf`,
          mimeType: 'application/pdf',
        })

        return {
          id: item.id,
          status: 'imported' as const,
          file: {
            id: `file-${index + 1}`,
            storageKey: `key-${index + 1}`,
            name: `Picked ${index + 1}.pdf`,
            size: 1,
            type: 'application/pdf',
            source: 'upload' as const,
            expiresAt: null,
          },
        }
      })
    }),
  }
})

type Handler = (event: SkillsRouteEvent) => Promise<any>

const ROUTES = {
  connectStart: '~~/server/api/v1/google/oauth/start.post',
  callback: '~~/server/api/v1/google/oauth/callback.get',
  pickStart: '~~/server/api/v1/google/drive/pick/start.post',
  pickResult: '~~/server/api/v1/google/drive/pick/result.post',
} as const

interface IdentityReplies {
  tokenInfo?: FakeGoogleReply
  about?: FakeGoogleReply
}

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number }
  }

  throw new Error('Expected a rejection')
}

describe('Google redirect Picker routes', () => {
  let testDb: MemoryExtractionTestDb
  let kv: FakeConnectorKv
  let google: FakeGoogle
  let userId: number
  let sessionUserId: number
  let codeChallenge: string | null
  let identity: IdentityReplies
  let restoreRuntimeConfig: () => void = () => {}

  function tokenReply(form: URLSearchParams): FakeGoogleReply {
    if (form.get('grant_type') === 'authorization_code') {
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url')

      if (challenge !== codeChallenge) {
        return { status: 400, body: { error: 'invalid_grant' } }
      }

      if (form.get('code') === PICK_CODE) {
        return {
          status: 200,
          body: {
            access_token: PICK_ACCESS_TOKEN,
            expires_in: 3599,
            token_type: 'Bearer',
            scope: DRIVE_FILE_SCOPE,
          },
        }
      }
    }

    return defaultTokenReply(form)
  }

  function stubFetch() {
    google = createFakeGoogle({ token: tokenReply })
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const reply = url.pathname === '/tokeninfo'
        ? identity.tokenInfo
        : url.pathname === '/drive/v3/about'
          ? identity.about
          : null

      if (!reply) {
        return await google.fetch(input, init)
      }

      google.requests.push({
        url: url.toString(),
        method: init.method ?? 'GET',
        form: new URLSearchParams(String(init.body ?? '')),
        redirect: init.redirect,
      })

      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'content-type': 'application/json' },
      })
    }))
  }

  async function call(
    route: keyof typeof ROUTES,
    partial: Partial<SkillsRouteEvent> = {},
  ) {
    const module = await import(ROUTES[route])
    const bodyHeaders: Record<string, string> = partial.body === undefined
      ? { 'content-length': '0' }
      : { 'content-type': 'application/json' }
    const event = createSkillsRouteEvent({
      ...partial,
      headers: {
        'origin': ORIGIN,
        'sec-fetch-site': 'same-origin',
        ...bodyHeaders,
        ...partial.headers,
      },
    })
    const result = await (module.default as Handler)(event)

    return { result, event }
  }

  async function callback(query: Record<string, string>) {
    const { event } = await call('callback', { query })

    return event.res.headers.get('location') ?? ''
  }

  async function connect() {
    const { result } = await call('connectStart', { body: {} })
    const url = new URL(result.authorizationUrl as string)

    codeChallenge = url.searchParams.get('code_challenge')

    return await callback({
      state: url.searchParams.get('state')!,
      code: 'auth-code',
    })
  }

  async function startPick(body: Record<string, unknown> = {}) {
    const { result } = await call('pickStart', {
      body: { returnTo: '/chats/new', ...body },
    })
    const url = new URL(result.url as string)

    codeChallenge = url.searchParams.get('code_challenge')

    return url
  }

  async function pick(query: Record<string, string>) {
    const url = await startPick()
    const location = await callback({
      state: url.searchParams.get('state')!,
      ...query,
    })

    return new URL(location, ORIGIN)
  }

  async function connectionRows() {
    return await testDb.db
      .select()
      .from(schema.googleConnections)
      .where(eq(schema.googleConnections.userId, userId))
  }

  function pickKeys() {
    return [...kv.values.keys()].filter((key) => {
      return key.startsWith('google:drive-pick:')
    })
  }

  beforeEach(async () => {
    mocks.flags = new Set(['google.drive'])
    mocks.logged = []
    mocks.importCalls = []
    codeChallenge = null
    identity = {
      tokenInfo: {
        status: 200,
        body: { aud: GOOGLE_CLIENT_ID, sub: GOOGLE_SUBJECT },
      },
    }
    testDb = createMemoryExtractionTestDb()
    kv = createFakeConnectorKv()
    userId = await seedUser(testDb.db)
    sessionUserId = userId
    stubFetch()
    restoreRuntimeConfig = await useGoogleRuntimeConfig()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useEncryptText', async (plain: string) => fakeEncrypt(plain))
    vi.stubGlobal('useDecryptText', async (cipher: string) => {
      return fakeDecrypt(cipher)
    })
    vi.stubGlobal('useUserSession', async () => {
      return sessionUserId > 0
        ? { user: { id: String(sessionUserId) } }
        : null
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      return Object.assign(new Error('Unauthorized'), { status: 401 })
    })
  })

  afterEach(() => {
    restoreRuntimeConfig()
    testDb.close()
    vi.unstubAllGlobals()
  })

  describe('start', () => {
    it('refuses a signed-out request', async () => {
      sessionUserId = 0

      expect((await failureOf(call('pickStart', {
        body: { returnTo: '/chats/new' },
      }))).status).toBe(401)
    })

    it('answers 404 while google.drive is not active', async () => {
      mocks.flags = new Set()

      expect((await failureOf(call('pickStart', {
        body: { returnTo: '/chats/new' },
      }))).status).toBe(404)
    })

    it('refuses a cross-origin request', async () => {
      const failure = await failureOf(call('pickStart', {
        body: { returnTo: '/chats/new' },
        headers: {
          'origin': 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      }))

      expect(failure.status).toBe(403)
    })

    it('answers 404 without a Drive connection', async () => {
      expect((await failureOf(call('pickStart', {
        body: { returnTo: '/chats/new' },
      }))).status).toBe(404)
    })

    it.each([
      '//evil.example/chats/new',
      'https://evil.example/chats/new',
      '/profile/keys',
      '/chats/new?x=a%2Fb',
      '/chats\\new',
    ])('refuses the return path %s', async (returnTo) => {
      await connect()

      expect((await failureOf(call('pickStart', {
        body: { returnTo },
      }))).status).toBe(400)
    })

    it('builds Google\'s one-pick URL on the registered callback',
      async () => {
        await connect()

        const url = await startPick({ maxItems: 3, fileIds: [FILE_A] })
        const params = url.searchParams

        expect(`${url.origin}${url.pathname}`)
          .toBe('https://accounts.google.com/o/oauth2/v2/auth')
        expect(params.get('client_id')).toBe(GOOGLE_CLIENT_ID)
        expect(params.get('redirect_uri')).toBe(CALLBACK_URI)
        expect(params.get('scope')).toBe(DRIVE_FILE_SCOPE)
        expect(params.get('prompt')).toBe('consent')
        expect(params.get('trigger_onepick')).toBe('true')
        expect(params.get('allow_multiple')).toBe('true')
        expect(params.get('access_type')).toBe('online')
        expect(params.get('login_hint')).toBe(GOOGLE_SUBJECT)
        expect(params.get('code_challenge_method')).toBe('S256')
        expect(params.get('code_challenge')).toMatch(/^[\w-]{43}$/)
        expect(params.get('file_ids')).toBe(FILE_A)
        expect(params.has('include_granted_scopes')).toBe(false)
        expect(url.toString()).not.toContain(GOOGLE_EMAIL)
      })

    it('refuses without the legal consent', async () => {
      await connect()
      vi.mocked(requireLegalConsent).mockRejectedValueOnce(
        Object.assign(new Error('Consent required'), { status: 403 }),
      )

      expect((await failureOf(startPick())).status).toBe(403)
    })

    it.each([
      ['needs_reauth', [DRIVE_FILE_SCOPE]],
      ['active', ['openid']],
    ] as const)(
      'answers 409 for a %s connection with %j',
      async (status, grantedScopes) => {
        await connect()
        await testDb.db.update(schema.googleConnections)
          .set({ status, grantedScopes: [...grantedScopes] })
          .where(eq(schema.googleConnections.userId, userId))

        expect((await failureOf(startPick())).status).toBe(409)
      },
    )

    it('asks for one file only when one slot is left', async () => {
      await connect()

      const url = await startPick({ maxItems: 1 })

      expect(url.searchParams.has('allow_multiple')).toBe(false)
    })

    it('has a rate limit of its own', async () => {
      await connect()

      for (let index = 0; index < 10; index++) {
        await startPick()
      }

      expect((await failureOf(startPick())).status).toBe(429)
    })
  })

  describe('callback', () => {
    beforeEach(async () => {
      await connect()
    })

    it('stores the picked ids and leaves the connection untouched',
      async () => {
        const before = await connectionRows()
        const location = await pick({
          code: PICK_CODE,
          picked_file_ids: `${FILE_A},bad id,${FILE_B},${FILE_A}`,
        })
        const pickId = location.searchParams.get('google-drive-pick')!

        expect(location.pathname).toBe('/chats/new')
        expect(pickId).toMatch(/^[\w-]{43}$/)
        expect(await connectionRows()).toEqual(before)
        expect(google.revokeRequests()).toHaveLength(0)

        const stored = JSON.parse(
          kv.values.get(`google:drive-pick:${pickId}`)!,
        )

        expect(stored).toMatchObject({ userId, fileIds: [FILE_A, FILE_B] })
        expect(JSON.stringify(stored)).not.toContain(PICK_ACCESS_TOKEN)
        expect(JSON.stringify(mocks.logged)).not.toContain(FILE_A)
        expect(JSON.stringify(mocks.logged)).not.toContain(pickId)
        expect(JSON.stringify(mocks.logged)).not.toContain(PICK_CODE)
      })

    it('returns to the chat page with its plain query', async () => {
      const url = await startPick({ returnTo: '/chats/new?projectId=p_1' })
      const location = new URL(await callback({
        state: url.searchParams.get('state')!,
        code: PICK_CODE,
        picked_file_ids: FILE_A,
      }), ORIGIN)

      expect(location.pathname).toBe('/chats/new')
      expect(location.searchParams.get('projectId')).toBe('p_1')
      expect(location.searchParams.get('google-drive-pick'))
        .toMatch(/^[\w-]{43}$/)
    })

    it('logs which request decided the account check', async () => {
      await pick({ code: PICK_CODE, picked_file_ids: FILE_A })

      expect(mocks.logged).toContainEqual({
        attributes: {
          googleDrivePick: {
            step: 'callback',
            outcome: 'picked',
            reason: 'picked',
            count: 1,
            accountCheck: 'tokeninfo',
          },
        },
      })
    })

    it('answers canceled when Google reports an error', async () => {
      const before = await connectionRows()
      const location = await pick({ error: 'access_denied' })

      expect(location.searchParams.get('google-drive-pick')).toBe('canceled')
      expect(await connectionRows()).toEqual(before)
      expect(google.tokenRequests()).toHaveLength(1)
      expect(pickKeys()).toHaveLength(0)
    })

    it('answers canceled when no valid id comes back', async () => {
      const location = await pick({
        code: PICK_CODE,
        picked_file_ids: 'bad id,../x',
      })

      expect(location.searchParams.get('google-drive-pick')).toBe('canceled')
      expect(pickKeys()).toHaveLength(0)
    })

    it('imports nothing when another Google account picked', async () => {
      identity.tokenInfo = {
        status: 200,
        body: { aud: GOOGLE_CLIENT_ID, sub: '999' },
      }

      const before = await connectionRows()
      const location = await pick({
        code: PICK_CODE,
        picked_file_ids: FILE_A,
      })

      expect(location.searchParams.get('google-drive-pick'))
        .toBe('other-account')
      expect(pickKeys()).toHaveLength(0)
      expect(await connectionRows()).toEqual(before)
      expect(google.revokeRequests()).toHaveLength(0)
    })

    it('checks the Drive email when tokeninfo names no subject', async () => {
      identity.tokenInfo = { status: 200, body: { aud: GOOGLE_CLIENT_ID } }
      identity.about = {
        status: 200,
        body: { user: { emailAddress: GOOGLE_EMAIL.toUpperCase() } },
      }

      const location = await pick({
        code: PICK_CODE,
        picked_file_ids: FILE_A,
      })
      const aboutRequest = google.requests.find((request) => {
        return request.url.includes('/drive/v3/about')
      })

      expect(location.searchParams.get('google-drive-pick'))
        .toMatch(/^[\w-]{43}$/)
      expect(aboutRequest?.url).not.toContain(PICK_ACCESS_TOKEN)
    })

    it('answers error when the account cannot be checked', async () => {
      identity.tokenInfo = { status: 500, body: {} }
      identity.about = { status: 500, body: {} }

      const location = await pick({
        code: PICK_CODE,
        picked_file_ids: FILE_A,
      })

      expect(location.searchParams.get('google-drive-pick')).toBe('error')
      expect(pickKeys()).toHaveLength(0)
    })

    it('answers error when the connection changed since the start',
      async () => {
        const url = await startPick()

        await testDb.db.update(schema.googleConnections)
          .set({ status: 'revoked' })
          .where(eq(schema.googleConnections.userId, userId))

        const location = new URL(await callback({
          state: url.searchParams.get('state')!,
          code: PICK_CODE,
          picked_file_ids: FILE_A,
        }), ORIGIN)

        expect(location.searchParams.get('google-drive-pick')).toBe('error')
        expect(pickKeys()).toHaveLength(0)
      })

    it('refuses a pick state of another user', async () => {
      const url = await startPick()

      sessionUserId = await seedUser(testDb.db)

      const location = await callback({
        state: url.searchParams.get('state')!,
        code: PICK_CODE,
        picked_file_ids: FILE_A,
      })

      expect(location).toContain('google=error')
      expect(location).not.toContain('google-drive-pick')
      expect(pickKeys()).toHaveLength(0)
    })

    it('refuses a pick state on the bring-your-own callback', async () => {
      const url = await startPick()
      const { handleGoogleOAuthCallback } = await import(
        '~~/server/utils/google/callback'
      )
      const event = createSkillsRouteEvent({
        query: {
          state: url.searchParams.get('state')!,
          code: PICK_CODE,
          picked_file_ids: FILE_A,
        },
      })

      await handleGoogleOAuthCallback(event as never, {
        userId,
        clientMode: 'byo',
      })

      const location = event.res.headers.get('location') ?? ''

      expect(location).toContain('google-byo=error')
      expect(location).not.toContain('google-drive-pick')
      expect(pickKeys()).toHaveLength(0)
    })

    it('never turns a connect state into a pick', async () => {
      const { result } = await call('connectStart', { body: {} })
      const url = new URL(result.authorizationUrl as string)

      codeChallenge = url.searchParams.get('code_challenge')

      const location = await callback({
        state: url.searchParams.get('state')!,
        code: 'auth-code',
        picked_file_ids: FILE_A,
      })

      expect(location).toContain('google=')
      expect(location).not.toContain('google-drive-pick')
      expect(pickKeys()).toHaveLength(0)
    })
  })

  describe('result', () => {
    async function pickId() {
      await connect()

      const location = await pick({
        code: PICK_CODE,
        picked_file_ids: `${FILE_A},${FILE_B}`,
      })

      return location.searchParams.get('google-drive-pick')!
    }

    it('copies the picked files once with the stored connection',
      async () => {
        const id = await pickId()
        const { result } = await call('pickResult', { body: { pickId: id } })

        expect(result.results).toHaveLength(2)
        expect(result.items).toEqual([
          { id: FILE_A, name: 'Picked 1.pdf', mimeType: 'application/pdf' },
          { id: FILE_B, name: 'Picked 2.pdf', mimeType: 'application/pdf' },
        ])
        expect(mocks.importCalls).toHaveLength(1)
        expect(mocks.importCalls[0]).toMatchObject({
          userId,
          items: [{ id: FILE_A }, { id: FILE_B }],
          retryFreshPick: true,
        })
        expect((mocks.importCalls[0] as { token?: unknown }).token)
          .toBeUndefined()

        expect((await failureOf(call('pickResult', {
          body: { pickId: id },
        }))).status).toBe(404)
        expect(mocks.importCalls).toHaveLength(1)
      })

    it('refuses another user\'s pick and keeps it for its owner',
      async () => {
        const id = await pickId()

        sessionUserId = await seedUser(testDb.db)

        expect((await failureOf(call('pickResult', {
          body: { pickId: id },
        }))).status).toBe(404)
        expect(mocks.importCalls).toHaveLength(0)

        sessionUserId = userId

        const { result } = await call('pickResult', { body: { pickId: id } })

        expect(result.results).toHaveLength(2)
      })

    it('refuses without the legal consent and keeps the pick', async () => {
      const id = await pickId()

      vi.mocked(requireLegalConsent).mockRejectedValueOnce(
        Object.assign(new Error('Consent required'), { status: 403 }),
      )

      expect((await failureOf(call('pickResult', {
        body: { pickId: id },
      }))).status).toBe(403)
      expect(pickKeys()).toHaveLength(1)
      expect(mocks.importCalls).toHaveLength(0)
    })

    it('refuses a malformed pick id', async () => {
      await connect()

      expect((await failureOf(call('pickResult', {
        body: { pickId: 'short' },
      }))).status).toBe(400)
    })

    it('refuses a cross-origin request', async () => {
      const id = await pickId()
      const failure = await failureOf(call('pickResult', {
        body: { pickId: id },
        headers: {
          'origin': 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      }))

      expect(failure.status).toBe(403)
      expect(pickKeys()).toHaveLength(1)
    })
  })
})
