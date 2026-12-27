import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { GOOGLE_DRIVE_LIST_TOOL_NAME, GOOGLE_DRIVE_READ_TOOL_NAME, GOOGLE_DRIVE_SAVE_TOOL_NAME } from '#shared/utils/google-drive-tools'
import { GOOGLE_TOOL_CATALOG } from '#shared/utils/google-tool-catalog'
import * as schema from '~~/server/db/schema'
import { GOOGLE_CALLBACKS_PER_WINDOW } from '~~/server/utils/google/route'
import { loadGoogleToolPermissionModes } from '~~/server/utils/google/tool-permissions'
import {
  createMemoryExtractionTestDb,
  seedSession,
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
  BYO_CLIENT_ID,
  BYO_CLIENT_SECRET,
  createFakeBucket,
  createFakeGoogle,
  defaultTokenReply,
  GOOGLE_CLIENT_ID,
  GOOGLE_EMAIL,
  makeIdToken,
  seedGoogleByoAccess,
  useGoogleRuntimeConfig, loseGoogleByoFlags,
} from '../../setup/helpers/google-connections'
import type {
  FakeBucket,
  FakeGoogle,
} from '../../setup/helpers/google-connections'

const SESSION_TOKEN = 'session-token'
const ORIGIN = 'https://pr-12-besidka.chernenko.workers.dev'
const CALLBACK_LIMIT = GOOGLE_CALLBACKS_PER_WINDOW
const AUTH = 'https://www.googleapis.com/auth/'
const DRIVE_READONLY = `${AUTH}drive.readonly`
const GMAIL_READONLY = `${AUTH}gmail.readonly`
const GMAIL_COMPOSE = `${AUTH}gmail.compose`
const DRIVE_FILE = `${AUTH}drive.file`
const EMAIL_SCOPE = `${AUTH}userinfo.email`

const mocks = vi.hoisted(() => ({
  flags: new Set<string>(['google.drive']),
  logged: [] as unknown[],
  beforeConnectionSave: null as (() => Promise<unknown>) | null,
  afterConnectionSave: null as (() => Promise<unknown>) | null,
}))

vi.mock('~~/server/utils/google/tokens', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/google/tokens')
  >()

  return {
    ...original,
    saveGoogleConnection: async (
      ...parameters: Parameters<typeof original.saveGoogleConnection>
    ) => {
      await mocks.beforeConnectionSave?.()

      const connectionId = await original.saveGoogleConnection(...parameters)

      await mocks.afterConnectionSave?.()

      return connectionId
    },
  }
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

vi.mock('~~/server/utils/features/context', () => ({
  evaluateFeatureForEvent: async (_event: unknown, flag: string) => {
    const isOn = mocks.flags.has(flag)

    return { value: isOn, active: isOn }
  },
  useFeatureContext: async () => ({ userId: null, isAdmin: false }),
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({
    set: (values: unknown) => {
      mocks.logged.push(values)
    },
  }),
}))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://pr-12-besidka.chernenko.workers.dev',
}))

type Handler = (event: SkillsRouteEvent) => Promise<any>

const ROUTES = {
  save: '~~/server/api/v1/profiles/keys/google-oauth-client/index.post',
  remove: '~~/server/api/v1/profiles/keys/google-oauth-client/index.delete',
  start: '~~/server/api/v1/google/byo/start.post',
  callback: '~~/server/api/v1/google/byo/callback.get',
  besidkaStart: '~~/server/api/v1/google/oauth/start.post',
  besidkaCallback: '~~/server/api/v1/google/oauth/callback.get',
  status: '~~/server/api/v1/google/connections/index.get',
  disconnect: '~~/server/api/v1/google/connections/disconnect.post',
  keys: '~~/server/api/v1/profiles/keys/index.get',
} as const

const GATED_ROUTES = ['save', 'start'] as const

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number, message?: string, why?: string }
  }

  throw new Error('Expected a rejection')
}

describe('Google bring-your-own client routes', () => {
  let testDb: MemoryExtractionTestDb
  let kv: FakeConnectorKv
  let bucket: FakeBucket
  let google: FakeGoogle
  let userId: number
  let sessionUserId: number
  let restoreRuntimeConfig: () => void = () => {}
  let codeChallenges: string[]
  let grantedScope: string
  let byoSubject: string | null

  function useGoogle() {
    google = createFakeGoogle({
      token: (form) => {
        if (form.get('grant_type') !== 'authorization_code') {
          return defaultTokenReply(form)
        }

        const challenge = createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest('base64url')

        if (!codeChallenges.includes(challenge)) {
          return { status: 400, body: { error: 'invalid_grant' } }
        }

        const clientId = form.get('client_id')

        return {
          status: 200,
          body: {
            access_token: `access-${clientId}`,
            refresh_token: `refresh-${clientId}`,
            expires_in: 3599,
            token_type: 'Bearer',
            scope: clientId === BYO_CLIENT_ID
              ? grantedScope
              : `openid ${EMAIL_SCOPE} ${DRIVE_FILE}`,
            id_token: makeIdToken({
              aud: clientId,
              ...(clientId === BYO_CLIENT_ID && byoSubject
                ? { sub: byoSubject, email: `${byoSubject}@example.test` }
                : {}),
            }),
          },
        }
      },
    })
    vi.stubGlobal('fetch', google.fetch)
  }

  async function seedPermissionRows() {
    await testDb.db.insert(schema.besidkaToolPermissions).values([
      { userId, toolName: 'google__gmail_search', mode: 'allow' },
      { userId, toolName: 'google__drive_rename', mode: 'allow' },
      { userId, toolName: 'google__drive_read_file', mode: 'allow' },
      { userId, toolName: 'google__gmail_read_thread', mode: 'blocked' },
      { userId, toolName: 'list_files', mode: 'allow' },
    ])
  }

  function createPermissionDeleteFailingDb() {
    return new Proxy(testDb.db, {
      get(target, property) {
        const value = Reflect.get(target, property) as unknown

        if (property === 'delete') {
          return (table: unknown) => {
            if (table === schema.besidkaToolPermissions) {
              throw new Error('D1 down')
            }

            return (target.delete as (table: unknown) => unknown)(table)
          }
        }

        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  }

  async function permissionRows() {
    const rows = await testDb.db
      .select()
      .from(schema.besidkaToolPermissions)
      .where(eq(schema.besidkaToolPermissions.userId, userId))

    return rows.map(row => `${row.toolName}:${row.mode}`).sort()
  }

  const ALL_PERMISSION_ROWS = [
    'google__drive_read_file:allow',
    'google__drive_rename:allow',
    'google__gmail_read_thread:blocked',
    'google__gmail_search:allow',
    'list_files:allow',
  ]

  const WITHOUT_OWN_CLIENT_ALLOW = [
    'google__gmail_read_thread:blocked',
    'list_files:allow',
  ]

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

  async function saveClient(
    clientId = BYO_CLIENT_ID,
    clientSecret = BYO_CLIENT_SECRET,
  ) {
    return (await call('save', {
      body: { clientId, clientSecret, acknowledged: true },
    })).result
  }

  async function startByo(capabilities: string[] = ['drive-read']) {
    const { result } = await call('start', { body: { capabilities } })
    const url = new URL(result.authorizationUrl as string)

    codeChallenges.push(url.searchParams.get('code_challenge')!)

    return url
  }

  async function startBesidka() {
    const { result } = await call('besidkaStart', { body: {} })
    const url = new URL(result.authorizationUrl as string)

    codeChallenges.push(url.searchParams.get('code_challenge')!)

    return url
  }

  async function finish(
    route: 'callback' | 'besidkaCallback',
    url: URL,
  ) {
    const { event } = await call(route, {
      query: { state: url.searchParams.get('state')!, code: 'auth-code' },
      headers: { 'origin': '', 'sec-fetch-site': 'cross-site' },
    })

    return event.res.headers.get('location') ?? ''
  }

  async function connectByo(capabilities: string[] = ['drive-read']) {
    return await finish('callback', await startByo(capabilities))
  }

  async function connectBesidka() {
    return await finish('besidkaCallback', await startBesidka())
  }

  async function connectionRow(clientMode: 'besidka' | 'byo') {
    const [row] = await testDb.db
      .select()
      .from(schema.googleConnections)
      .where(and(
        eq(schema.googleConnections.userId, userId),
        eq(schema.googleConnections.clientMode, clientMode),
      ))

    return row ?? null
  }

  async function storedClientRows() {
    return await testDb.db
      .select()
      .from(schema.keys)
      .where(and(
        eq(schema.keys.userId, userId),
        eq(schema.keys.provider, 'google-oauth-client'),
      ))
  }

  async function seedGoogleFile(storageKey: string) {
    await testDb.db.insert(schema.files).values({
      userId,
      storageKey,
      name: 'Drive.pdf',
      size: 1,
      type: 'application/pdf',
      externalSource: 'google',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    })
  }

  async function fileCount() {
    const rows = await testDb.db
      .select({ id: schema.files.id })
      .from(schema.files)
      .where(eq(schema.files.userId, userId))

    return rows.length
  }

  async function seedStoredClient() {
    await testDb.db.insert(schema.keys).values({
      userId,
      provider: 'google-oauth-client',
      apiKey: fakeEncrypt(JSON.stringify({
        clientId: BYO_CLIENT_ID,
        clientSecret: BYO_CLIENT_SECRET,
      })),
    })
  }

  async function callbackLocation() {
    const { event } = await call('callback', {
      query: { state: 'a'.repeat(43), code: 'auth-code' },
      headers: { 'origin': '', 'sec-fetch-site': 'cross-site' },
    })

    return event.res.headers.get('location') ?? ''
  }

  function changeClientDuringExchange(change: () => Promise<void>) {
    const fakeFetch = google.fetch

    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
      const response = await fakeFetch(input, init)
      const form = new URLSearchParams(String(init.body ?? ''))

      if (
        String(input).endsWith('/token')
        && form.get('grant_type') === 'authorization_code'
      ) {
        await change()
      }

      return response
    })
  }

  function revokedTokens() {
    return google.revokeRequests().map((request) => {
      return request.form.get('token')
    })
  }

  beforeEach(async () => {
    mocks.flags = new Set(['google.drive'])
    mocks.logged = []
    codeChallenges = []
    byoSubject = null
    grantedScope = `openid ${EMAIL_SCOPE} ${DRIVE_READONLY}`
    testDb = createMemoryExtractionTestDb()
    kv = createFakeConnectorKv()
    bucket = createFakeBucket()
    userId = await seedUser(testDb.db)
    sessionUserId = userId
    await seedSession(testDb.db, userId, { token: SESSION_TOKEN })
    useGoogle()
    restoreRuntimeConfig = await useGoogleRuntimeConfig()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useFileStorage', () => bucket)
    vi.stubGlobal('useEncryptText', async (plain: string) => fakeEncrypt(plain))
    vi.stubGlobal('useDecryptText', async (cipher: string) => {
      return fakeDecrypt(cipher)
    })
    vi.stubGlobal('useUserSession', async () => {
      return sessionUserId > 0
        ? {
          user: { id: String(sessionUserId) },
          session: { token: SESSION_TOKEN },
        }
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

  describe('access gate', () => {
    it.each(GATED_ROUTES)('%s refuses a signed-out request', async (route) => {
      sessionUserId = 0

      expect((await failureOf(call(route))).status).toBe(401)
    })

    it('sends a signed-out callback back to the Google tab', async () => {
      sessionUserId = 0

      expect(await callbackLocation())
        .toBe('/chats/connectors?google-byo=error')
    })

    it('counts callbacks per user before the gate and redirects over the '
      + 'limit', async () => {
      const gateReasons = () => mocks.logged.flatMap((entry) => {
        const google = (entry as {
          attributes?: { google?: { reason?: string } }
        }).attributes?.google

        return google?.reason ? [google.reason] : []
      })

      for (let attempt = 0; attempt < CALLBACK_LIMIT; attempt += 1) {
        expect(await callbackLocation())
          .toBe('/chats/connectors?google-byo=error')
      }

      expect(gateReasons()).toEqual(
        Array(GOOGLE_CALLBACKS_PER_WINDOW).fill('gate-refused'),
      )

      expect(await callbackLocation())
        .toBe('/chats/connectors?google-byo=error')
      expect(gateReasons().at(-1)).toBe('rate-limited')
      expect(gateReasons()).toHaveLength(GOOGLE_CALLBACKS_PER_WINDOW + 1)
      expect(google.tokenRequests()).toHaveLength(0)
    })

    it('keeps the callback counter per user', async () => {
      const otherUserId = await seedUser(testDb.db)

      for (let attempt = 0; attempt <= CALLBACK_LIMIT; attempt += 1) {
        await callbackLocation()
      }

      sessionUserId = otherUserId
      mocks.logged = []

      expect(await callbackLocation())
        .toBe('/chats/connectors?google-byo=error')
      expect(JSON.stringify(mocks.logged)).toContain('gate-refused')
      expect(JSON.stringify(mocks.logged)).not.toContain('rate-limited')
    })

    it('refuses a signed-out delete', async () => {
      sessionUserId = 0

      expect((await failureOf(call('remove'))).status).toBe(401)
    })

    it('lets a non-admin whose flag grants make google.byo active save a '
      + 'client', async () => {
      await seedGoogleByoAccess(testDb.db, userId, {
        admin: false,
        grant: true,
      })

      const { createBackgroundFeatureCheck } = await import(
        '~~/server/utils/features/background'
      )
      const flagCheck = createBackgroundFeatureCheck({
        flag: 'google.byo',
        spaceId: null,
        db: testDb.db,
        kv: kv as never,
      })

      expect(await flagCheck.isActiveForUser(userId)).toBe(true)
      expect(await saveClient()).toEqual({
        saved: true,
        connectionEnded: false,
      })
      expect(await storedClientRows()).toHaveLength(1)
    })

    it('lets a non-admin with the flags connect through the own client',
      async () => {
        await seedGoogleByoAccess(testDb.db, userId, {
          admin: false,
          grant: true,
        })
        await saveClient()

        expect(await connectByo())
          .toBe('/chats/connectors?google-byo=connected')
        expect((await connectionRow('byo'))!.status).toBe('active')
      })

    it.each(GATED_ROUTES)(
      '%s refuses a non-admin who has no google.byo grant',
      async (route) => {
        await seedGoogleByoAccess(testDb.db, userId, { admin: false })

        const failure = await failureOf(call(route, {
          body: route === 'save'
            ? {
              clientId: BYO_CLIENT_ID,
              clientSecret: BYO_CLIENT_SECRET,
              acknowledged: true,
            }
            : { capabilities: ['drive-read'] },
        }))

        expect(failure.status).toBe(404)
        expect(failure.why).toBe('feature_unavailable')
        expect(await storedClientRows()).toEqual([])
      },
    )

    it.each(GATED_ROUTES)(
      '%s refuses a flag-granted user whose email is not verified',
      async (route) => {
        await seedGoogleByoAccess(testDb.db, userId, {
          admin: false,
          grant: true,
        })
        await testDb.db
          .update(schema.users)
          .set({ emailVerified: false })
          .where(eq(schema.users.id, userId))

        const failure = await failureOf(call(route, {
          body: route === 'save'
            ? {
              clientId: BYO_CLIENT_ID,
              clientSecret: BYO_CLIENT_SECRET,
              acknowledged: true,
            }
            : { capabilities: ['drive-read'] },
        }))

        expect(failure.status).toBe(404)
        expect(failure.why).toBe('feature_unavailable')
        expect(await storedClientRows()).toEqual([])
      },
    )

    it('sends the callback of an unverified user back with an error',
      async () => {
        await seedGoogleByoAccess(testDb.db, userId, {
          admin: false,
          grant: true,
        })
        await saveClient()

        const url = await startByo()

        await testDb.db
          .update(schema.users)
          .set({ emailVerified: false })
          .where(eq(schema.users.id, userId))

        expect(await finish('callback', url))
          .toBe('/chats/connectors?google-byo=error')
        expect(google.tokenRequests()).toHaveLength(0)
      })

    it.each(GATED_ROUTES)(
      '%s refuses a user who did not opt in to google.byo',
      async (route) => {
        await seedGoogleByoAccess(testDb.db, userId, { optIn: false })

        const failure = await failureOf(call(route, {
          body: route === 'save'
            ? {
              clientId: BYO_CLIENT_ID,
              clientSecret: BYO_CLIENT_SECRET,
              acknowledged: true,
            }
            : { capabilities: ['drive-read'] },
        }))

        expect(failure.status).toBe(404)
        expect(failure.why).toBe('feature_unavailable')
      },
    )

    it('lets a non-admin delete a client they left behind', async () => {
      await seedGoogleByoAccess(testDb.db, userId, {
        admin: false,
        grant: true,
      })
      await seedStoredClient()

      const { result } = await call('remove')

      expect(result).toEqual({
        deleted: true,
        connectionEnded: false,
        revoked: false,
      })
      expect(await storedClientRows()).toEqual([])
    })

    it('shows a non-admin with a stored client only what removes it',
      async () => {
        await seedStoredClient()

        expect((await call('status')).result.byo).toEqual({
          canManage: false,
          redirectUri: null,
          hasClient: true,
          connection: null,
        })
      })

    it.each(['save', 'remove', 'start'] as const)(
      '%s refuses a cross-origin request',
      async (route) => {
        await seedGoogleByoAccess(testDb.db, userId)

        const failure = await failureOf(call(route, {
          headers: {
            'origin': 'https://evil.example',
            'sec-fetch-site': 'cross-site',
          },
        }))

        expect(failure.status).toBe(403)
      },
    )

    it('checks the gate again when Google calls back', async () => {
      await seedGoogleByoAccess(testDb.db, userId)
      await saveClient()

      const url = await startByo()

      await loseGoogleByoFlags(testDb.db, userId)

      expect(await finish('callback', url))
        .toBe('/chats/connectors?google-byo=error')
      expect(google.tokenRequests()).toHaveLength(0)
      expect(await connectionRow('byo')).toBeNull()
    })

    it('shows the own client to a non-admin with the flags', async () => {
      await seedGoogleByoAccess(testDb.db, userId, {
        admin: false,
        grant: true,
      })

      expect((await call('status')).result.byo).toEqual({
        canManage: true,
        redirectUri: `${ORIGIN}/api/v1/google/byo/callback`,
        hasClient: false,
        connection: null,
      })
    })

    it('hides the own client from a user without the flags', async () => {
      await seedGoogleByoAccess(testDb.db, userId, { admin: false })

      expect((await call('status')).result.byo).toBeNull()
    })
  })

  describe('recent sign-in', () => {
    const REFUSAL = {
      status: 403,
      code: 'recent_sign_in_required',
      message: 'Sign in again to continue',
    }

    async function useSessionAge(ageMinutes: number) {
      await testDb.db.delete(schema.sessions)
      await seedSession(testDb.db, userId, {
        token: SESSION_TOKEN,
        ageMinutes,
      })
    }

    beforeEach(async () => {
      await seedGoogleByoAccess(testDb.db, userId)
    })

    it('saves the first client after a sign-in from the last ten minutes',
      async () => {
        await useSessionAge(9)

        expect(await saveClient()).toMatchObject({ saved: true })
      })

    it('refuses to save or replace the client after an older sign-in',
      async () => {
        await useSessionAge(11)

        expect(await failureOf(saveClient())).toMatchObject(REFUSAL)
        expect(await storedClientRows()).toEqual([])

        await seedStoredClient()

        const [before] = await storedClientRows()

        expect(await failureOf(saveClient(BYO_CLIENT_ID, 'GOCSPX-replaced')))
          .toMatchObject(REFUSAL)
        expect((await storedClientRows())[0]!.apiKey).toBe(before!.apiKey)
      })

    it.each([
      ['expired', { expiresInMinutes: -1 }],
      ['ended', null],
    ])('refuses a session that is %s in the database but still cached',
      async (_label, patch) => {
        await testDb.db.delete(schema.sessions)

        if (patch) {
          await seedSession(testDb.db, userId, {
            token: SESSION_TOKEN,
            ...patch,
          })
        }

        expect(await failureOf(saveClient())).toMatchObject(REFUSAL)
      })

    it.each([
      ['gmail-read', ['gmail-read']],
      ['gmail-compose', ['gmail-compose']],
      ['drive-write', ['drive-read', 'drive-write']],
    ])('refuses to start a connection with %s after an older sign-in',
      async (_label, capabilities) => {
        await seedStoredClient()
        await useSessionAge(11)

        expect(await failureOf(call('start', { body: { capabilities } })))
          .toMatchObject(REFUSAL)

        await useSessionAge(0)

        expect((await startByo(capabilities)).hostname)
          .toBe('accounts.google.com')
      })

    it('starts a connection with only read access to Drive after an older '
      + 'sign-in', async () => {
      await seedStoredClient()
      await useSessionAge(60 * 24)

      expect((await startByo(['drive-read'])).hostname)
        .toBe('accounts.google.com')
    })

    it('disconnects and deletes the client after an older sign-in',
      async () => {
        await saveClient()
        await connectByo(['drive-read'])
        await useSessionAge(60 * 24)

        await call('disconnect', { body: { clientMode: 'byo' } })

        expect(await connectionRow('byo')).toBeNull()
        expect((await call('remove')).result).toMatchObject({ deleted: true })
        expect(await storedClientRows()).toEqual([])
      })
  })

  describe('saving the client', () => {
    beforeEach(async () => {
      await seedGoogleByoAccess(testDb.db, userId)
    })

    it('stores both values encrypted and answers without either',
      async () => {
        const result = await saveClient()
        const [row] = await storedClientRows()

        expect(result).toEqual({ saved: true, connectionEnded: false })
        expect(row!.apiKey).toMatch(/^enc:/)
        expect(JSON.parse(fakeDecrypt(row!.apiKey))).toEqual({
          clientId: BYO_CLIENT_ID,
          clientSecret: BYO_CLIENT_SECRET,
          acknowledgedAt: expect.stringMatching(
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
          ),
        })

        const logged = JSON.stringify(mocks.logged)

        expect(logged).not.toContain(BYO_CLIENT_SECRET)
        expect(logged).not.toContain(BYO_CLIENT_ID)
      })

    it.each([
      ['no acknowledgement', {}],
      ['acknowledged false', { acknowledged: false }],
    ])('refuses a save with %s', async (_label, extra) => {
      const failure = await failureOf(call('save', {
        body: {
          clientId: BYO_CLIENT_ID,
          clientSecret: BYO_CLIENT_SECRET,
          ...extra,
        },
      }))

      expect(failure.status).toBe(400)
      expect(failure.message)
        .toBe('Confirm that the Google Cloud project is yours')
      expect(await storedClientRows()).toEqual([])
    })

    async function storedAcknowledgedAt() {
      const [row] = await storedClientRows()

      return JSON.parse(fakeDecrypt(row!.apiKey)).acknowledgedAt as string
    }

    it('keeps the original acknowledgement time when the same pair is '
      + 'saved again and stamps a new pair', async () => {
      await saveClient()

      const first = await storedAcknowledgedAt()

      await new Promise(resolve => setTimeout(resolve, 5))
      await saveClient()

      expect(await storedAcknowledgedAt()).toBe(first)

      await new Promise(resolve => setTimeout(resolve, 5))
      await saveClient(BYO_CLIENT_ID, 'test-rotated-secret-value-0123456')

      expect(await storedAcknowledgedAt()).not.toBe(first)
    })

    it('stamps a client stored before the acknowledgement existed when it '
      + 'is saved again', async () => {
      await seedStoredClient()
      await saveClient()

      expect(await storedAcknowledgedAt()).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    it('reads the acknowledgement time back and ignores a malformed one',
      async () => {
        await saveClient()

        const { readGoogleByoClient } = await import(
          '~~/server/utils/google/byo-client'
        )

        expect((await readGoogleByoClient(testDb.db, userId))!.acknowledgedAt)
          .toBe(await storedAcknowledgedAt())

        await testDb.db.update(schema.keys).set({
          apiKey: fakeEncrypt(JSON.stringify({
            clientId: BYO_CLIENT_ID,
            clientSecret: BYO_CLIENT_SECRET,
            acknowledgedAt: 'not a date',
          })),
        })

        expect(await readGoogleByoClient(testDb.db, userId)).toEqual({
          clientId: BYO_CLIENT_ID,
          clientSecret: BYO_CLIENT_SECRET,
        })
      })

    it('still reads a client stored before the acknowledgement existed',
      async () => {
        await seedStoredClient()

        const { readGoogleByoClient } = await import(
          '~~/server/utils/google/byo-client'
        )

        expect(await readGoogleByoClient(testDb.db, userId)).toEqual({
          clientId: BYO_CLIENT_ID,
          clientSecret: BYO_CLIENT_SECRET,
        })
      })

    it('shows the redirect URI and "saved" without decrypting', async () => {
      await saveClient()

      const decrypt = vi.fn(async (cipher: string) => fakeDecrypt(cipher))

      vi.stubGlobal('useDecryptText', decrypt)

      const { result } = await call('status')
      const serialized = JSON.stringify(result)

      expect(result.byo).toEqual({
        canManage: true,
        redirectUri: `${ORIGIN}/api/v1/google/byo/callback`,
        hasClient: true,
        connection: null,
      })
      expect(decrypt).not.toHaveBeenCalled()
      expect(serialized).not.toContain(BYO_CLIENT_SECRET)
      expect(serialized).not.toContain(BYO_CLIENT_ID)
    })

    it.each([
      ['the sign-in client', GOOGLE_CLIENT_ID, {}],
      [
        'the dedicated Drive client',
        'drive-test-client.apps.googleusercontent.com',
        {
          googleDriveClientId: 'drive-test-client.apps.googleusercontent.com',
          googleDriveClientSecret: 'drive-test-secret-value-0123456789',
        },
      ],
    ])('refuses Besidka\'s own %s', async (_label, clientId, overrides) => {
      restoreRuntimeConfig()
      restoreRuntimeConfig = await useGoogleRuntimeConfig(overrides)

      const failure = await failureOf(saveClient(clientId))

      expect(failure.status).toBe(400)
      expect(failure.message).toBe('This is Besidka\'s own Google client')
      expect(failure.why).toBeTruthy()
      expect(await storedClientRows()).toEqual([])
    })

    it('answers a clean 200 when two saves race', async () => {
      const results = await Promise.all([
        saveClient(),
        saveClient(BYO_CLIENT_ID, 'test-second-secret-value-0123456'),
      ])

      expect(results.every(result => result.saved)).toBe(true)
      expect(await storedClientRows()).toHaveLength(1)
    })

    it.each([
      ['a client id without the Google suffix', {
        clientId: 'owner-client.example.com',
        clientSecret: BYO_CLIENT_SECRET,
      }],
      ['a short secret', {
        clientId: BYO_CLIENT_ID,
        clientSecret: 'test-short',
      }],
      ['a secret with spaces', {
        clientId: BYO_CLIENT_ID,
        clientSecret: 'test owner secret value 0123456789',
      }],
      ['a missing secret', { clientId: BYO_CLIENT_ID }],
    ])('refuses %s without echoing it', async (_label, body) => {
      const failure = await failureOf(call('save', { body }))
      const serialized = JSON.stringify(failure)

      expect(failure.status).toBe(400)

      for (const value of Object.values(body)) {
        expect(serialized).not.toContain(value)
      }

      expect(await storedClientRows()).toEqual([])
    })

    it('ends the connection and clears the grants when only the secret '
      + 'changes', async () => {
      await saveClient()
      await connectByo()
      await seedPermissionRows()

      const result = await saveClient(
        BYO_CLIENT_ID,
        'test-rotated-secret-value-0123456',
      )
      const [row] = await storedClientRows()

      expect(result.connectionEnded).toBe(true)
      expect(JSON.parse(fakeDecrypt(row!.apiKey)).clientSecret)
        .toBe('test-rotated-secret-value-0123456')
      expect(await connectionRow('byo')).toBeNull()
      expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    it('keeps the connection and the grants when the same pair is saved '
      + 'again', async () => {
      await saveClient()
      await connectByo()
      await seedPermissionRows()

      const result = await saveClient()

      expect(result.connectionEnded).toBe(false)
      expect((await connectionRow('byo'))!.status).toBe('active')
      expect(google.revokeRequests()).toHaveLength(0)
      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)
    })

    it('logs a repeated same pair as no replacement and keeps the '
      + 'acknowledgement time', async () => {
      await saveClient()
      await connectByo()
      await seedPermissionRows()

      const [stored] = await storedClientRows()
      const storedAcknowledgedAt = JSON.parse(fakeDecrypt(stored!.apiKey))
        .acknowledgedAt

      mocks.logged = []
      await saveClient()
      await saveClient()

      const [restored] = await storedClientRows()

      expect(JSON.parse(fakeDecrypt(restored!.apiKey)).acknowledgedAt)
        .toBe(storedAcknowledgedAt)
      expect(JSON.stringify(mocks.logged)).toContain('"clientReplaced":false')
      expect(JSON.stringify(mocks.logged))
        .not.toContain('"clientReplaced":true')
      expect(google.revokeRequests()).toHaveLength(0)
      expect((await connectionRow('byo'))!.status).toBe('active')
      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)
    })

    it('treats a pair that differs in one character or in length as a '
      + 'replacement', async () => {
      await saveClient()
      await connectByo()

      const longer = await saveClient(
        BYO_CLIENT_ID,
        `${BYO_CLIENT_SECRET}x`,
      )

      expect(longer.connectionEnded).toBe(true)
    })

    it.each([['needs_reauth'], ['revoked']] as const)('shows no own-client '
      + 'connection in the status after the client was removed and the same '
      + 'pair is saved again over a %s row with cleared tokens',
    async (status) => {
      await saveClient()
      await connectByo()
      await testDb.db.update(schema.googleConnections)
        .set({
          status,
          accessToken: null,
          refreshToken: null,
          accessTokenExpiresAt: null,
        })
        .where(eq(schema.googleConnections.userId, userId))
      await call('remove')

      const result = await saveClient()
      const { result: afterSave } = await call('status')

      expect(result.connectionEnded).toBe(false)
      expect(afterSave.byo.hasClient).toBe(true)
      expect(afterSave.byo.connection).toBeNull()
      expect(await connectionRow('byo')).toBeNull()
    })

    it('shows a needs_reauth row as needing a reconnect and hides a '
      + 'revoked one', async () => {
      await saveClient()
      await connectByo()
      await testDb.db.update(schema.googleConnections)
        .set({ status: 'needs_reauth' })
        .where(eq(schema.googleConnections.userId, userId))

      const { result: needsReauth } = await call('status')

      expect(needsReauth.byo.connection.status).toBe('needs_reauth')

      await testDb.db.update(schema.googleConnections)
        .set({ status: 'revoked' })
        .where(eq(schema.googleConnections.userId, userId))

      const { result: revoked } = await call('status')

      expect(revoked.byo.connection).toBeNull()
    })

    it('ends the connection first when another client replaces it',
      async () => {
        await saveClient()
        await connectByo()

        const result = await saveClient(
          'other-test-client-wxyz.apps.googleusercontent.com',
        )

        expect(result.connectionEnded).toBe(true)
        expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
        expect(await connectionRow('byo')).toBeNull()
      })

    it('ends an own-client connection left without a stored client',
      async () => {
        await saveClient()
        await connectByo()
        await testDb.db.delete(schema.keys)
          .where(eq(schema.keys.provider, 'google-oauth-client'))
        await seedPermissionRows()

        const result = await saveClient()

        expect(result.connectionEnded).toBe(true)
        expect(await connectionRow('byo')).toBeNull()
        expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
        expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
        expect(await storedClientRows()).toHaveLength(1)
      })

    it('clears no grant when there is neither a client nor a connection',
      async () => {
        await seedPermissionRows()

        const result = await saveClient()

        expect(result.connectionEnded).toBe(false)
        expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)
      })

    it('keeps the own client out of the keys summary', async () => {
      await saveClient()
      vi.stubGlobal('enforceKeysRateLimit', async () => {})

      const { result } = await call('keys')
      const providers = result.keys.map((key: { provider: string }) => {
        return key.provider
      })

      expect(providers).not.toContain('google-oauth-client')
      expect(providers).toContain('google')
    })
  })

  describe('deleting the client', () => {
    beforeEach(async () => {
      await seedGoogleByoAccess(testDb.db, userId)
    })

    it('ends the connection before deleting the client', async () => {
      await saveClient()
      await connectByo()

      const { result } = await call('remove')

      expect(result).toEqual({
        deleted: true,
        connectionEnded: true,
        revoked: true,
      })
      expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
      expect(await connectionRow('byo')).toBeNull()
      expect(await storedClientRows()).toEqual([])
    })

    it('turns every Google Always allow back to ask when a client is '
      + 'deleted with no connection', async () => {
      await saveClient()
      const toolNames = new Set<string>([
        ...GOOGLE_TOOL_CATALOG.map(tool => tool.name),
        GOOGLE_DRIVE_LIST_TOOL_NAME,
        GOOGLE_DRIVE_READ_TOOL_NAME,
        GOOGLE_DRIVE_SAVE_TOOL_NAME,
        'list_files',
      ])

      await testDb.db.insert(schema.besidkaToolPermissions).values(
        [...toolNames].map((toolName) => {
          return { userId, toolName, mode: 'allow' as const }
        }),
      )

      const { result } = await call('remove')

      expect(result).toMatchObject({ deleted: true, connectionEnded: false })
      expect(await connectionRow('byo')).toBeNull()
      expect(await storedClientRows()).toEqual([])
      expect(await permissionRows()).toEqual(['list_files:allow'])
      expect((await loadGoogleToolPermissionModes(userId, testDb.db)).size)
        .toBe(0)
    })

    it('turns the grants back to ask when a client with a connection is '
      + 'deleted', async () => {
      await saveClient()
      await connectByo()
      await seedPermissionRows()

      await call('remove')

      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    it('turns Always allow on every Drive tool, the picked-file tools '
      + 'included, back to ask when the client is deleted', async () => {
      const { getGoogleServiceTools } = await import(
        '#shared/utils/google-tool-catalog'
      )
      const driveTools = getGoogleServiceTools('drive').map(tool => tool.name)

      await saveClient()
      await connectByo()
      await testDb.db.insert(schema.besidkaToolPermissions).values(
        driveTools.map(toolName => ({ userId, toolName, mode: 'allow' as const })),
      )

      await call('remove')

      expect(driveTools).toEqual(expect.arrayContaining([
        'google__drive_list_picked',
        'google__drive_read_file',
        'google__drive_save_file',
      ]))
      expect(await permissionRows()).toEqual([])
    })

    it('still clears leftover grants when there is no client and no '
      + 'connection, and answers 404', async () => {
      await seedPermissionRows()

      expect((await failureOf(call('remove'))).status).toBe(404)
      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    describe('removing the client as a whole', () => {
      async function removeClient() {
        const { removeGoogleByoClient } = await import(
          '~~/server/utils/google/connection'
        )

        return removeGoogleByoClient({
          db: testDb.db,
          userId,
          logger: { set: () => {} },
        })
      }

      it('ends the connection, deletes the client and clears the grants',
        async () => {
          await saveClient()
          await connectByo()
          await seedPermissionRows()

          expect(await removeClient()).toEqual({
            deleted: true,
            connectionEnded: true,
            revoked: true,
          })
          expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
          expect(await connectionRow('byo')).toBeNull()
          expect(await storedClientRows()).toEqual([])
          expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
        })

      it('is a no-op that still clears grants when repeated', async () => {
        await saveClient()
        await connectByo()
        await removeClient()
        await seedPermissionRows()

        expect(await removeClient()).toEqual({
          deleted: false,
          connectionEnded: false,
          revoked: false,
        })
        expect(google.revokeRequests()).toHaveLength(1)
        expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
      })

      it('throws instead of answering success when the last Always allow '
        + 'clear fails, and finishes on the next try', async () => {
        await saveClient()
        await connectByo()
        await seedPermissionRows()

        const { removeGoogleByoClient } = await import(
          '~~/server/utils/google/connection'
        )

        await expect(removeGoogleByoClient({
          db: createPermissionDeleteFailingDb(),
          userId,
          logger: { set: () => {} },
        })).rejects.toThrow('D1 down')
        expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)

        await removeClient()

        expect(await connectionRow('byo')).toBeNull()
        expect(await storedClientRows()).toEqual([])
        expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
      })

      it('keeps the client when the connection cannot be cleared, and '
        + 'finishes on the next try', async () => {
        await saveClient()
        await connectByo()

        const update = vi.spyOn(testDb.db, 'update')

        update.mockImplementationOnce(() => {
          throw new Error('D1 unavailable')
        })

        await expect(removeClient()).rejects.toThrow('D1 unavailable')
        update.mockRestore()

        expect(await storedClientRows()).toHaveLength(1)
        expect(await connectionRow('byo')).not.toBeNull()

        expect(await removeClient()).toMatchObject({
          deleted: true,
          connectionEnded: true,
        })
        expect(await connectionRow('byo')).toBeNull()
        expect(await storedClientRows()).toEqual([])
      })

      it('keeps the client while Google has not answered the revoke', async () => {
        await saveClient()
        await connectByo()

        const revokeStarted = Promise.withResolvers<void>()
        const googleFetch = google.fetch

        vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
          if (!String(url).includes('/revoke')) {
            return await googleFetch(url, init)
          }

          revokeStarted.resolve()

          return await new Promise<Response>(() => {})
        })

        removeClient().catch(() => {})
        await revokeStarted.promise

        expect(await storedClientRows()).toHaveLength(1)
        expect((await connectionRow('byo'))!.status).toBe('active')
      })

      it('leaves nothing after two removals at once', async () => {
        await saveClient()
        await connectByo()
        await Promise.allSettled([removeClient(), removeClient()])

        expect(await connectionRow('byo')).toBeNull()
        expect(await storedClientRows()).toEqual([])
      })

      it('keeps the client when the connection cannot be read', async () => {
        await saveClient()
        await connectByo()

        const select = vi.spyOn(testDb.db, 'select')

        select.mockImplementationOnce(() => {
          throw new Error('D1 unavailable')
        })

        await expect(removeClient()).rejects.toThrow('D1 unavailable')
        select.mockRestore()

        expect(await storedClientRows()).toHaveLength(1)
        expect((await connectionRow('byo'))!.status).toBe('active')
      })
    })

    it('answers 404 when nothing is saved', async () => {
      expect((await failureOf(call('remove'))).status).toBe(404)
    })

    it('fails the delete when the Always allow clear fails, and a retry '
      + 'clears them and answers 404', async () => {
      await saveClient()
      await connectByo()
      await seedPermissionRows()

      const failingDb = createPermissionDeleteFailingDb()

      vi.stubGlobal('useDb', () => failingDb)

      const failure = await failureOf(call('remove'))

      vi.stubGlobal('useDb', () => testDb.db)

      expect(failure).toBeInstanceOf(Error)
      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)

      expect((await failureOf(call('remove'))).status).toBe(404)
      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    it('deletes nothing when the connection cannot be read', async () => {
      await saveClient()
      await connectByo()

      const select = vi.spyOn(testDb.db, 'select')

      select.mockImplementationOnce(() => {
        throw new Error('D1 unavailable')
      })

      await failureOf(call('remove'))
      select.mockRestore()

      expect(await storedClientRows()).toHaveLength(1)
      expect((await connectionRow('byo'))!.status).toBe('active')
      expect(google.revokeRequests()).toHaveLength(0)
    })
  })

  describe('connecting', () => {
    beforeEach(async () => {
      await seedGoogleByoAccess(testDb.db, userId)
    })

    it('needs a saved client first', async () => {
      const failure = await failureOf(call('start', {
        body: { capabilities: ['drive-read'] },
      }))

      expect(failure.status).toBe(409)
    })

    it('asks only for the ticked capabilities on the own callback path',
      async () => {
        await saveClient()

        const url = await startByo(['gmail-read', 'gmail-compose'])
        const scopes = url.searchParams.get('scope')!.split(' ')

        expect(url.searchParams.get('client_id')).toBe(BYO_CLIENT_ID)
        expect(url.searchParams.get('redirect_uri'))
          .toBe(`${ORIGIN}/api/v1/google/byo/callback`)
        expect(scopes.sort()).toEqual(
          ['openid', EMAIL_SCOPE, GMAIL_READONLY, GMAIL_COMPOSE].sort(),
        )
        expect(scopes).not.toContain(DRIVE_FILE)
        expect(scopes).not.toContain(DRIVE_READONLY)
      })

    it('asks for the two narrow Calendar scopes only when Calendar is on '
      + 'for the owner', async () => {
      await saveClient()
      await testDb.db.insert(schema.featureOptIns).values({
        userId,
        flag: 'google.calendar',
        optedInAt: new Date('2026-11-01T00:00:00.000Z'),
      })

      const url = await startByo(['calendar'])
      const scopes = url.searchParams.get('scope')!.split(' ')

      expect(scopes.sort()).toEqual([
        'openid',
        EMAIL_SCOPE,
        `${AUTH}calendar.events.owned`,
        `${AUTH}calendar.events.freebusy`,
      ].sort())
      expect(scopes).not.toContain(`${AUTH}calendar.events`)
      expect(scopes).not.toContain(`${AUTH}calendar`)
    })

    it('refuses the Calendar capability while Calendar is off for the '
      + 'owner, without calling Google', async () => {
      await saveClient()

      const failure = await failureOf(call('start', {
        body: { capabilities: ['drive-read', 'calendar'] },
      }))

      expect(failure.status).toBe(403)
      expect(failure.message).toContain('Google Calendar is not turned on')
    })

    it('still starts a connection without Calendar while Calendar is off',
      async () => {
        await saveClient()

        const url = await startByo(['drive-read'])

        expect(url.searchParams.get('scope')).not.toContain('calendar')
      })

    it('asks for the full drive scope when drive-write comes with drive-read',
      async () => {
        await saveClient()

        const url = await startByo(['drive-read', 'drive-write'])
        const scopes = url.searchParams.get('scope')!.split(' ')

        expect(scopes.sort()).toEqual([
          'openid',
          EMAIL_SCOPE,
          DRIVE_READONLY,
          `${AUTH}drive`,
        ].sort())
        expect(scopes).not.toContain(DRIVE_FILE)
      })

    it('refuses drive-write without drive-read, without calling Google',
      async () => {
        await saveClient()

        const failure = await failureOf(call('start', {
          body: { capabilities: ['drive-write'] },
        }))

        expect(failure.status).toBe(400)
        expect(failure.message).toContain('needs Drive read access')
      })

    it('accepts drive-write alone when the stored grant already holds '
      + 'drive-read', async () => {
      await saveClient()
      await connectByo(['drive-read'])

      const url = await startByo(['drive-write'])

      expect(url.searchParams.get('scope')!.split(' '))
        .toEqual(expect.arrayContaining([DRIVE_READONLY, `${AUTH}drive`]))
    })

    it.each([
      ['no capability', { capabilities: [] }],
      ['an unknown capability', { capabilities: ['drive-picked'] }],
      ['a scope string', { capabilities: [GMAIL_READONLY] }],
    ])('refuses %s', async (_label, body) => {
      await saveClient()

      expect((await failureOf(call('start', { body }))).status).toBe(400)
    })

    it('connects with the own client and stores the granted scopes',
      async () => {
        await saveClient()

        const location = await connectByo(['drive-read'])
        const row = await connectionRow('byo')
        const [exchange] = google.tokenRequests()

        expect(location).toBe('/chats/connectors?google-byo=connected')
        expect(exchange!.form.get('client_id')).toBe(BYO_CLIENT_ID)
        expect(exchange!.form.get('client_secret')).toBe(BYO_CLIENT_SECRET)
        expect(exchange!.form.get('redirect_uri'))
          .toBe(`${ORIGIN}/api/v1/google/byo/callback`)
        expect(row!.status).toBe('active')
        expect(row!.grantedScopes).toContain(DRIVE_READONLY)
        expect(fakeDecrypt(row!.refreshToken!))
          .toBe(`refresh-${BYO_CLIENT_ID}`)

        const { result } = await call('status')

        expect(result.connection).toBeNull()
        expect(result.byo.connection).toEqual(expect.objectContaining({
          clientMode: 'byo',
          status: 'active',
          email: GOOGLE_EMAIL,
          capabilities: expect.arrayContaining(['drive-read']),
        }))
        expect(JSON.stringify(result)).not.toContain('enc:')
      })

    it.each([
      ['removed', async () => {
        await testDb.db.delete(schema.keys)
          .where(eq(schema.keys.provider, 'google-oauth-client'))
      }],
      ['replaced by another secret', async () => {
        await testDb.db.update(schema.keys)
          .set({
            apiKey: fakeEncrypt(JSON.stringify({
              clientId: BYO_CLIENT_ID,
              clientSecret: 'test-rotated-secret-value-0123456',
            })),
          })
          .where(eq(schema.keys.provider, 'google-oauth-client'))
      }],
      ['replaced by another client id', async () => {
        await testDb.db.update(schema.keys)
          .set({
            apiKey: fakeEncrypt(JSON.stringify({
              clientId: 'other-test-client-wxyz.apps.googleusercontent.com',
              clientSecret: BYO_CLIENT_SECRET,
            })),
          })
          .where(eq(schema.keys.provider, 'google-oauth-client'))
      }],
    ])('refuses a connect whose client was %s after the code exchange, '
      + 'saves nothing and revokes the fresh grant', async (_label, change) => {
      await saveClient()

      const url = await startByo(['drive-read'])

      changeClientDuringExchange(change)

      const location = await finish('callback', url)

      expect(location).toBe('/chats/connectors?google-byo=error')
      expect(await connectionRow('byo')).toBeNull()
      expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
      expect(JSON.stringify(mocks.logged)).toContain('GOOGLE_CLIENT_CHANGED')
      expect(JSON.stringify(mocks.logged))
        .not.toContain(BYO_CLIENT_SECRET)
    })

    it.each([
      ['just before', 'beforeConnectionSave'],
      ['just after', 'afterConnectionSave'],
    ] as const)('leaves no connection when the client is removed %s the '
      + 'callback saves', async (_label, moment) => {
      await saveClient()
      await testDb.db.insert(schema.besidkaToolPermissions).values({
        userId,
        toolName: 'google__gmail_search',
        mode: 'allow',
      })

      const url = await startByo(['drive-read'])

      mocks[moment] = async () => {
        mocks[moment] = null

        await call('remove')
      }

      const location = await finish('callback', url)

      expect(location).toBe('/chats/connectors?google-byo=error')
      expect(mocks[moment]).toBeNull()
      expect(await connectionRow('byo')).toBeNull()
      expect(await storedClientRows()).toEqual([])
      expect(revokedTokens()).toContain(`refresh-${BYO_CLIENT_ID}`)
      expect((await loadGoogleToolPermissionModes(userId, testDb.db)).size)
        .toBe(0)
      expect(JSON.stringify(mocks.logged)).toContain('changed-after-save')
    })

    /**
     * Holds the next clear of a connection row until `hold` is done, so a
     * test can save a connection between the read and the clear.
     */
    function holdNextClear(hold: () => Promise<unknown>) {
      const original = testDb.db.update.bind(testDb.db)
      const update = vi.spyOn(testDb.db, 'update')

      update.mockImplementation(((table: typeof schema.googleConnections) => {
        const builder = original(table)
        const set = builder.set.bind(builder)

        builder.set = ((values: { status?: string }) => {
          const query = set(values)

          if (values.status !== 'revoked') {
            return query
          }

          const where = query.where.bind(query)

          update.mockRestore()
          query.where = ((condition: Parameters<typeof where>[0]) => {
            return {
              returning: async (columns: { id: typeof table.id }) => {
                await hold()

                return await where(condition).returning(columns)
              },
            }
          }) as unknown as typeof query.where

          return query
        }) as typeof builder.set

        return builder
      }) as unknown as typeof testDb.db.update)
    }

    it.each([
      ['needs_reauth', false],
      ['revoked', false],
      ['active', false],
      ['active', true],
    ] as const)('revokes the new grant of a reconnect that lands inside the '
      + 'removal (row %s, first revoke fails: %s)', async (
      status,
      isFirstRevokeFailing,
    ) => {
      await saveClient()
      await connectByo()
      await testDb.db.update(schema.googleConnections).set(
        status === 'active'
          ? { refreshToken: fakeEncrypt('old-refresh') }
          : { status, accessToken: null, refreshToken: null },
      )

      const url = await startByo(['drive-read'])
      const revokedBefore = revokedTokens().length
      const clearReached = Promise.withResolvers<void>()
      const saved = Promise.withResolvers<void>()
      const googleFetch = google.fetch
      let isRevokeFailing = isFirstRevokeFailing
      let removal: Promise<unknown> = Promise.resolve()

      vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
        if (isRevokeFailing && String(address).includes('/revoke')) {
          isRevokeFailing = false

          throw new Error('timeout')
        }

        return await googleFetch(address, init)
      })
      mocks.beforeConnectionSave = async () => {
        mocks.beforeConnectionSave = null
        holdNextClear(async () => {
          clearReached.resolve()
          await saved.promise
        })
        removal = call('remove')
        await clearReached.promise
      }
      mocks.afterConnectionSave = async () => {
        mocks.afterConnectionSave = null
        saved.resolve()
        await removal
      }

      expect(await finish('callback', url))
        .toBe('/chats/connectors?google-byo=error')
      expect(await connectionRow('byo')).toBeNull()
      expect(await storedClientRows()).toEqual([])
      expect(revokedTokens().slice(revokedBefore))
        .toContain(`refresh-${BYO_CLIENT_ID}`)
    })

    it('ends a connection of the old client that is saved while the client '
      + 'is replaced', async () => {
      await saveClient()
      await connectByo()

      const url = await startByo(['drive-read'])
      const saveReached = Promise.withResolvers<void>()
      const connected = Promise.withResolvers<void>()
      const byoClient = await import('~~/server/utils/google/byo-client')
      const { changeGoogleByoClient } = await import(
        '~~/server/utils/google/connection'
      )
      const otherClient = {
        clientId: 'other-test-client-wxyz.apps.googleusercontent.com',
        clientSecret: 'GOCSPX-other-test-secret-value',
      }
      let replacement: Promise<unknown> = Promise.resolve()

      mocks.beforeConnectionSave = async () => {
        mocks.beforeConnectionSave = null
        replacement = changeGoogleByoClient({
          db: testDb.db,
          userId,
          logger: { set: () => {} },
        }, async () => {
          saveReached.resolve()
          await connected.promise
          await byoClient.saveGoogleByoClient(
            testDb.db,
            userId,
            otherClient,
            '2026-12-24T00:00:00.000Z',
          )
        })
        await saveReached.promise
      }

      await finish('callback', url)
      connected.resolve()

      expect(await replacement).toMatchObject({
        connectionEnded: true,
        revoked: true,
      })
      expect(await connectionRow('byo')).toBeNull()
      expect(await storedClientRows()).toHaveLength(1)
    })

    it('records a partial grant as partial, with only what was granted',
      async () => {
        await saveClient()
        grantedScope = `openid ${EMAIL_SCOPE} ${GMAIL_READONLY}`

        const location = await connectByo(['gmail-read', 'gmail-compose'])
        const row = await connectionRow('byo')
        const { result } = await call('status')

        expect(location).toBe('/chats/connectors?google-byo=partial')
        expect(row!.grantedScopes).toContain(GMAIL_READONLY)
        expect(row!.grantedScopes).not.toContain(GMAIL_COMPOSE)
        expect(result.byo.connection.capabilities).toContain('gmail-read')
        expect(result.byo.connection.capabilities)
          .not.toContain('gmail-compose')
      })

    it('stores a Calendar grant of both scopes as the Calendar capability, '
      + 'and one scope alone as a partial grant', async () => {
      await saveClient()
      await testDb.db.insert(schema.featureOptIns).values({
        userId,
        flag: 'google.calendar',
        optedInAt: new Date('2026-11-01T00:00:00.000Z'),
      })
      grantedScope = `openid ${EMAIL_SCOPE} ${AUTH}calendar.events.owned `
        + `${AUTH}calendar.events.freebusy`

      expect(await connectByo(['calendar']))
        .toBe('/chats/connectors?google-byo=connected')
      expect((await call('status')).result.byo.connection.capabilities)
        .toContain('calendar')

      await testDb.db.delete(schema.googleConnections)
      grantedScope = `openid ${EMAIL_SCOPE} ${AUTH}calendar.events.owned`

      expect(await connectByo(['calendar']))
        .toBe('/chats/connectors?google-byo=partial')

      const row = await connectionRow('byo')

      expect(row!.grantedScopes).toContain(`${AUTH}calendar.events.owned`)
      expect(row!.grantedScopes)
        .not.toContain(`${AUTH}calendar.events.freebusy`)
      expect((await call('status')).result.byo.connection.capabilities)
        .not.toContain('calendar')
    })

    it('does not ask again for a stored Calendar grant while Calendar is '
      + 'off, and asks for it while Calendar is on', async () => {
      await saveClient()
      await testDb.db.insert(schema.featureOptIns).values({
        userId,
        flag: 'google.calendar',
        optedInAt: new Date('2026-11-01T00:00:00.000Z'),
      })
      grantedScope = `openid ${EMAIL_SCOPE} ${AUTH}calendar.events.owned `
        + `${AUTH}calendar.events.freebusy ${DRIVE_READONLY}`
      await connectByo(['calendar', 'drive-read'])

      const whileOn = (await startByo(['drive-read']))
        .searchParams.get('scope')!.split(' ')

      expect(whileOn).toContain(`${AUTH}calendar.events.owned`)
      expect(whileOn).toContain(`${AUTH}calendar.events.freebusy`)

      await testDb.db.delete(schema.featureOptIns)
        .where(eq(schema.featureOptIns.flag, 'google.calendar'))

      const whileOff = (await startByo(['drive-read']))
        .searchParams.get('scope')!.split(' ')

      expect(whileOff).toContain(DRIVE_READONLY)
      expect(whileOff.some(scope => scope.includes('calendar'))).toBe(false)
    })

    it('stores only what was asked for when Google returns more',
      async () => {
        await saveClient()
        grantedScope = [
          'openid',
          EMAIL_SCOPE,
          DRIVE_READONLY,
          `${AUTH}calendar.events`,
          `${AUTH}calendar.events.owned`,
          `${AUTH}userinfo.profile`,
        ].join(' ')

        await connectByo(['drive-read'])

        const row = await connectionRow('byo')

        expect(row!.grantedScopes.sort())
          .toEqual(['openid', EMAIL_SCOPE, DRIVE_READONLY].sort())
      })

    it('adds a capability while connected and keeps the earlier one',
      async () => {
        await saveClient()
        await connectByo(['drive-read'])
        grantedScope = `openid ${EMAIL_SCOPE} ${DRIVE_READONLY} ${GMAIL_READONLY}`

        const url = await startByo(['gmail-read'])

        expect(url.searchParams.get('scope')!.split(' '))
          .toEqual(expect.arrayContaining([DRIVE_READONLY, GMAIL_READONLY]))

        const location = await finish('callback', url)
        const row = await connectionRow('byo')

        expect(location).toBe('/chats/connectors?google-byo=connected')
        expect(row!.grantedScopes)
          .toEqual(expect.arrayContaining([DRIVE_READONLY, GMAIL_READONLY]))
      })

    it('revokes a grant that holds none of the ticked capabilities',
      async () => {
        await saveClient()
        grantedScope = `openid ${EMAIL_SCOPE}`

        const location = await connectByo(['drive-read'])

        expect(location)
          .toBe('/chats/connectors?google-byo=missing_scope')
        expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
        expect(await connectionRow('byo')).toBeNull()
      })

    it('refuses a Besidka state on the own callback', async () => {
      await saveClient()

      const url = await startBesidka()
      const location = await finish('callback', url)

      expect(location).toBe('/chats/connectors?google-byo=error')
      expect(google.tokenRequests()).toHaveLength(0)
    })

    it('refuses an own-client state on Besidka\'s callback', async () => {
      await saveClient()

      const url = await startByo()
      const location = await finish('besidkaCallback', url)

      expect(location).toBe('/chats/connectors?google=error')
      expect(google.tokenRequests()).toHaveLength(0)
      expect(await connectionRow('byo')).toBeNull()
      expect(await connectionRow('besidka')).toBeNull()
    })

    it('never sends Besidka\'s client a code from the own flow', async () => {
      await saveClient()
      await connectByo()

      const clientIds = google.tokenRequests().map((request) => {
        return request.form.get('client_id')
      })

      expect(clientIds).toEqual([BYO_CLIENT_ID])
      expect(clientIds).not.toContain(GOOGLE_CLIENT_ID)
    })
  })

  describe('two connections side by side', () => {
    beforeEach(async () => {
      await seedGoogleByoAccess(testDb.db, userId)
      await saveClient()
      await connectBesidka()
      await connectByo()
      await seedGoogleFile('user/drive-a.pdf')
    })

    it('shows both connections in the status', async () => {
      const { result } = await call('status')

      expect(result.connection.clientMode).toBe('besidka')
      expect(result.byo.connection.clientMode).toBe('byo')
    })

    it('keeps Besidka\'s copies when the own client disconnects',
      async () => {
        const { result } = await call('disconnect', {
          body: { clientMode: 'byo' },
        })

        expect(result.disconnected).toBe(true)
        expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
        expect(await connectionRow('byo')).toBeNull()
        expect((await connectionRow('besidka'))!.status).toBe('active')
        expect(await fileCount()).toBe(1)
      })

    it('turns the Google Always allow settings back to ask when the own '
      + 'client disconnects, and keeps Blocked and every other row',
    async () => {
      await seedPermissionRows()

      await call('disconnect', { body: { clientMode: 'byo' } })

      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    it('clears only the picked-file Drive tools\' Always allow when '
      + 'Besidka\'s client disconnects', async () => {
      await seedPermissionRows()

      await call('disconnect')

      const kept = ALL_PERMISSION_ROWS.filter((row) => {
        return row !== 'google__drive_read_file:allow'
      })

      expect(await permissionRows()).toEqual(kept)
    })

    it('clears them at the next fresh connect when the clear failed at '
      + 'disconnect, and keeps them for the same account while active',
    async () => {
      await seedPermissionRows()

      const failingDb = createPermissionDeleteFailingDb()

      vi.stubGlobal('useDb', () => failingDb)
      await call('disconnect', { body: { clientMode: 'byo' } })
      vi.stubGlobal('useDb', () => testDb.db)

      expect(await connectionRow('byo')).toBeNull()
      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)

      byoSubject = 'third-subject'
      await connectByo()

      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)

      await testDb.db.insert(schema.besidkaToolPermissions).values({
        userId,
        toolName: 'google__gmail_search',
        mode: 'allow',
      })
      await connectByo()

      expect(await permissionRows()).toContain('google__gmail_search:allow')
    })

    it('clears the picked-file Drive tools\' Always allow that a failed '
      + 'clear left at disconnect when Besidka\'s client connects again',
    async () => {
      await seedPermissionRows()

      const failingDb = createPermissionDeleteFailingDb()

      vi.stubGlobal('useDb', () => failingDb)
      await call('disconnect')
      vi.stubGlobal('useDb', () => testDb.db)

      expect(await connectionRow('besidka')).toBeNull()
      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)

      const location = await connectBesidka()
      const kept = ALL_PERMISSION_ROWS.filter((row) => {
        return row !== 'google__drive_read_file:allow'
      })

      expect(location).toContain('=connected')
      expect(await permissionRows()).toEqual(kept)
    })

    it('refuses a new Besidka connection when that clear fails, saves '
      + 'nothing and revokes the fresh grant', async () => {
      await call('disconnect')
      await seedPermissionRows()

      const revokedBefore = revokedTokens().length
      const failingDb = createPermissionDeleteFailingDb()

      vi.stubGlobal('useDb', () => failingDb)

      const location = await connectBesidka()

      vi.stubGlobal('useDb', () => testDb.db)

      expect(location).toContain('=error')
      expect(await connectionRow('besidka')).toBeNull()
      expect(revokedTokens().slice(revokedBefore)).toHaveLength(1)
      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)
      expect(JSON.stringify(mocks.logged))
        .toContain('GOOGLE_PERMISSION_RESET_FAILED')
    })

    it('keeps the picked-file Drive tools\' Always allow when Besidka\'s '
      + 'active connection of the same account reconnects', async () => {
      await seedPermissionRows()

      await connectBesidka()

      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)
    })

    it('refuses a connect when the clear fails, saves nothing, revokes the '
      + 'new grant and keeps the stored rows', async () => {
      await connectByo()
      await seedPermissionRows()

      const before = (await connectionRow('byo'))!
      const failingDb = createPermissionDeleteFailingDb()

      byoSubject = 'second-subject'
      vi.stubGlobal('useDb', () => failingDb)

      const location = await connectByo()

      vi.stubGlobal('useDb', () => testDb.db)

      const after = (await connectionRow('byo'))!

      expect(location).toBe('/chats/connectors?google-byo=error')
      expect(after.googleSubject).toBe(before.googleSubject)
      expect(after.status).toBe('active')
      expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)
      expect(JSON.stringify(mocks.logged))
        .toContain('GOOGLE_PERMISSION_RESET_FAILED')
      expect(JSON.stringify(mocks.logged)).not.toContain('D1 down')
    })

    it('connects after the retry when the database is back', async () => {
      await connectByo()
      await seedPermissionRows()

      byoSubject = 'second-subject'
      vi.stubGlobal('useDb', () => createPermissionDeleteFailingDb())
      await connectByo()
      vi.stubGlobal('useDb', () => testDb.db)
      await connectByo()

      expect((await connectionRow('byo'))!.googleSubject)
        .toBe('second-subject')
      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    it('turns them back to ask when the own client is deleted', async () => {
      await seedPermissionRows()

      await call('remove')

      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    it('turns them back to ask when a different Google account replaces '
      + 'the own connection, and not when the same account reconnects',
    async () => {
      await seedPermissionRows()
      await connectByo()

      expect(await permissionRows()).toEqual(ALL_PERMISSION_ROWS)

      byoSubject = 'second-subject'
      await connectByo()

      expect((await connectionRow('byo'))!.googleSubject)
        .toBe('second-subject')
      expect(await permissionRows()).toEqual(WITHOUT_OWN_CLIENT_ALLOW)
    })

    it('deletes Besidka\'s copies when Besidka\'s client disconnects, '
      + 'even while the own client stays', async () => {
      await call('disconnect')

      expect(revokedTokens()).toEqual([`refresh-${GOOGLE_CLIENT_ID}`])
      expect(await connectionRow('besidka')).toBeNull()
      expect((await connectionRow('byo'))!.status).toBe('active')
      expect(await fileCount()).toBe(0)
    })

    it('lets a user who lost access to google.byo still disconnect', async () => {
      await loseGoogleByoFlags(testDb.db, userId)

      const status = (await call('status')).result

      expect(status.byo).toEqual(expect.objectContaining({
        canManage: false,
        redirectUri: null,
        hasClient: true,
      }))
      expect(status.byo.connection.clientMode).toBe('byo')

      await call('disconnect', { body: { clientMode: 'byo' } })
      await call('remove')

      expect(await connectionRow('byo')).toBeNull()
      expect(await storedClientRows()).toEqual([])
    })

    it('refuses an own-client disconnect that lost its Content-Length',
      async () => {
        const failure = await failureOf(call('disconnect', {
          body: { clientMode: 'byo' },
          headers: { 'content-length': '' },
        }))

        expect(failure.status).toBe(411)
        expect((await connectionRow('besidka'))!.status).toBe('active')
        expect((await connectionRow('byo'))!.status).toBe('active')
        expect(await fileCount()).toBe(1)
      })

    it('refuses a disconnect body that is not JSON', async () => {
      const failure = await failureOf(call('disconnect', {
        headers: { 'content-length': '24' },
      }))

      expect(failure.status).toBe(400)
      expect((await connectionRow('besidka'))!.status).toBe('active')
    })

    describe('the hourly gate sweep', () => {
      async function sweepByoGate() {
        const { endUngatedGoogleByoConnections } = await import(
          '~~/server/utils/google/byo-sweep'
        )

        return await endUngatedGoogleByoConnections({
          db: testDb.db,
          kv: kv as never,
          logger: { set: vi.fn() },
          storage: bucket,
        })
      }

      it('leaves the connection of a user who passes the gate', async () => {
        const result = await sweepByoGate()

        expect(result).toEqual({ checked: 1, ended: 0, failed: 0 })
        expect((await connectionRow('byo'))!.status).toBe('active')
        expect(google.revokeRequests()).toHaveLength(0)
      })

      it('ends the connection of a user who lost access to google.byo', async () => {
        await loseGoogleByoFlags(testDb.db, userId)

        const result = await sweepByoGate()

        expect(result).toEqual({ checked: 1, ended: 1, failed: 0 })
        expect(revokedTokens()).toEqual([`refresh-${BYO_CLIENT_ID}`])
        expect(await connectionRow('byo')).toBeNull()
        expect((await connectionRow('besidka'))!.status).toBe('active')
        expect(await fileCount()).toBe(1)
      })

      it('ends the connection when the user opted out of google.byo',
        async () => {
          await testDb.db
            .update(schema.featureOptIns)
            .set({ optedOutAt: new Date() })
            .where(and(
              eq(schema.featureOptIns.userId, userId),
              eq(schema.featureOptIns.flag, 'google.byo'),
            ))

          const result = await sweepByoGate()

          expect(result.ended).toBe(1)
          expect(await connectionRow('byo')).toBeNull()
        })
    })

    it('revokes both grants and deletes the client with the account',
      async () => {
        const { purgeUserGoogleConnections } = await import(
          '~~/server/utils/account/purge-google-connections'
        )

        const result = await purgeUserGoogleConnections(userId, testDb.db)

        expect(result.googleConnectionsDeleted).toBe(2)
        expect(revokedTokens().sort()).toEqual([
          `refresh-${BYO_CLIENT_ID}`,
          `refresh-${GOOGLE_CLIENT_ID}`,
        ].sort())

        await testDb.db.delete(schema.users).where(eq(schema.users.id, userId))

        expect(await storedClientRows()).toEqual([])
      })
  })
})
