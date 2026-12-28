import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { GOOGLE_GMAIL_SEARCH_TOOL_NAME } from '#shared/utils/google-gmail-tools'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import * as schema from '~~/server/db/schema'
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
  fakeEncrypt,
} from '../../setup/helpers/connectors-oauth'
import type { FakeConnectorKv } from '../../setup/helpers/connectors-oauth'
import {
  BYO_CLIENT_ID,
  BYO_CLIENT_SECRET,
  createFakeBucket,
  createFakeGoogle,
  GOOGLE_SUBJECT,
  seedGoogleByoAccess,
  useGoogleRuntimeConfig,
} from '../../setup/helpers/google-connections'
import type {
  FakeBucket,
  FakeGoogle,
} from '../../setup/helpers/google-connections'

const SESSION_TOKEN = 'session-token'
const ORIGIN = 'https://besidka.com'
const KILL_SWITCH = 'google.byo'
const CHAT_SLUG = '01JX0000000000000000000000'
const ALL_FLAGS = [
  'google.drive',
  'google.byo',
  'google.gmail',
  'google.calendar',
]
const BYO_SCOPES = [
  'openid',
  GOOGLE_SCOPES.gmailReadonly,
  GOOGLE_SCOPES.driveReadonly,
]

const mocks = vi.hoisted(() => ({
  flags: new Set<string>(['google.drive']),
}))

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
  useRequestLogger: () => ({ set: () => {} }),
}))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

type Handler = (event: SkillsRouteEvent) => Promise<any>

const ROUTES = {
  save: '~~/server/api/v1/profiles/keys/google-oauth-client/index.post',
  remove: '~~/server/api/v1/profiles/keys/google-oauth-client/index.delete',
  start: '~~/server/api/v1/google/byo/start.post',
  callback: '~~/server/api/v1/google/byo/callback.get',
  status: '~~/server/api/v1/google/connections/index.get',
  disconnect: '~~/server/api/v1/google/connections/disconnect.post',
  download: '~~/server/api/v1/google/drive/created-files/download.get',
  permissionsGet: '~~/server/api/v1/google/tool-permissions/index.get',
  permissionsPut: '~~/server/api/v1/google/tool-permissions/index.put',
} as const

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number, why?: string }
  }

  throw new Error('Expected a rejection')
}

describe('Google own client kill switch', () => {
  let testDb: MemoryExtractionTestDb
  let kv: FakeConnectorKv
  let bucket: FakeBucket
  let google: FakeGoogle
  let userId: number
  let restoreRuntimeConfig: () => void = () => {}

  async function turnKillSwitchOn() {
    restoreRuntimeConfig()
    restoreRuntimeConfig = await useGoogleRuntimeConfig({
      featuresDisabled: KILL_SWITCH,
    })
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

  function saveBody() {
    return {
      clientId: BYO_CLIENT_ID,
      clientSecret: BYO_CLIENT_SECRET,
      acknowledged: true,
    }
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

  async function seedByoConnection(scopes: string[] = BYO_SCOPES) {
    const { saveGoogleConnection } = await import(
      '~~/server/utils/google/tokens'
    )

    await saveGoogleConnection(testDb.db, {
      userId,
      clientMode: 'byo',
      subject: GOOGLE_SUBJECT,
      email: 'person@example.test',
      scopes,
      accessToken: 'byo-access-token',
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
      refreshToken: 'refresh-stored',
    })
  }

  async function byoConnectionRow() {
    const [row] = await testDb.db
      .select()
      .from(schema.googleConnections)
      .where(and(
        eq(schema.googleConnections.userId, userId),
        eq(schema.googleConnections.clientMode, 'byo'),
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

  function toolNames(result: { tools: Array<{ name: string }> }) {
    return result.tools.map(tool => tool.name)
  }

  async function sweep() {
    const { endUngatedGoogleByoConnections } = await import(
      '~~/server/utils/google/byo-sweep'
    )

    return await endUngatedGoogleByoConnections({
      db: testDb.db,
      kv: kv as never,
      logger: { set: vi.fn() },
      storage: bucket,
      fetchOptions: { fetchImpl: google.fetch },
    })
  }

  beforeEach(async () => {
    mocks.flags = new Set(['google.drive'])
    testDb = createMemoryExtractionTestDb()
    kv = createFakeConnectorKv()
    bucket = createFakeBucket()
    google = createFakeGoogle()
    userId = await seedUser(testDb.db)
    await seedSession(testDb.db, userId, { token: SESSION_TOKEN })
    restoreRuntimeConfig = await useGoogleRuntimeConfig()
    vi.stubGlobal('fetch', google.fetch)
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useFileStorage', () => bucket)
    vi.stubGlobal('useEncryptText', async (plain: string) => fakeEncrypt(plain))
    vi.stubGlobal('useDecryptText', async (cipher: string) => {
      return cipher.replace(/^enc:/, '')
    })
    vi.stubGlobal('useUserSession', async () => {
      return {
        user: { id: String(userId) },
        session: { token: SESSION_TOKEN },
      }
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      return Object.assign(new Error('Unauthorized'), { status: 401 })
    })
    await seedGoogleByoAccess(testDb.db, userId, {
      admin: true,
      calendar: true,
    })
  })

  afterEach(() => {
    restoreRuntimeConfig()
    testDb.close()
    vi.unstubAllGlobals()
  })

  describe('before the switch is set', () => {
    it('lets an admin save a client and see the own client in the status',
      async () => {
        const { result } = await call('save', { body: saveBody() })

        expect(result).toEqual({ saved: true, connectionEnded: false })
        expect((await call('status')).result.byo.canManage).toBe(true)
      })

    it('lists the own mode in the MCP status', async () => {
      await seedStoredClient()
      await seedByoConnection()

      const { listMcpGoogleConnections } = await import(
        '~~/server/utils/mcp/private/google'
      )
      const result = await listMcpGoogleConnections({
        db: testDb.db,
        userId,
        logger: { set: vi.fn() },
      })

      expect(result.connections.map(connection => connection.clientMode))
        .toEqual(['besidka', 'byo'])
    })
  })

  describe('with google.byo in NUXT_FEATURES_DISABLED, even for an admin',
    () => {
      beforeEach(async () => {
        await turnKillSwitchOn()
      })

      it('refuses to save a client', async () => {
        const failure = await failureOf(call('save', { body: saveBody() }))

        expect(failure.status).toBe(404)
        expect(failure.why).toBe('feature_unavailable')
        expect(await storedClientRows()).toEqual([])
      })

      it('refuses to start a connection', async () => {
        await seedStoredClient()

        const failure = await failureOf(call('start', {
          body: { capabilities: ['drive-read'] },
        }))

        expect(failure.status).toBe(404)
        expect(google.tokenRequests()).toHaveLength(0)
      })

      it('sends a callback back with an error and exchanges no code',
        async () => {
          await seedStoredClient()

          const { event } = await call('callback', {
            query: { state: 'a'.repeat(43), code: 'auth-code' },
            headers: { 'origin': '', 'sec-fetch-site': 'cross-site' },
          })

          expect(event.res.headers.get('location'))
            .toBe('/chats/connectors?google-byo=error')
          expect(google.tokenRequests()).toHaveLength(0)
        })

      it('hides the own client from the status', async () => {
        expect((await call('status')).result.byo).toBeNull()
      })

      it('hides the own mode from the MCP status', async () => {
        await seedStoredClient()
        await seedByoConnection()

        const { listMcpGoogleConnections } = await import(
          '~~/server/utils/mcp/private/google'
        )
        const result = await listMcpGoogleConnections({
          db: testDb.db,
          userId,
          logger: { set: vi.fn() },
        })

        expect(result.connections.map(connection => connection.clientMode))
          .toEqual(['besidka'])
      })

      it('hands out no token, even from a stored connection', async () => {
        await seedStoredClient()
        await seedByoConnection()

        const { getGoogleAccessToken } = await import(
          '~~/server/utils/google/tokens'
        )
        const failure = await failureOf(getGoogleAccessToken(
          { userId, clientMode: 'byo' },
          {
            db: testDb.db,
            kv: kv as never,
            storage: bucket,
            logger: { set: vi.fn() },
            fetchOptions: { fetchImpl: google.fetch },
          },
        ))

        expect(failure.status).toBe(404)
        expect(google.requests).toHaveLength(0)
      })

      it('resolves no own client for the picked-file Drive tools', async () => {
        await seedStoredClient()
        await seedByoConnection()

        const { resolveGoogleToolClients } = await import(
          '~~/server/utils/google/tool-client'
        )
        const clients = await resolveGoogleToolClients({
          db: testDb.db,
          userId,
        })

        expect(clients.ownClient).toBe('flag-off')
      })

      it('offers no Gmail or Drive search tool in a send', async () => {
        await seedStoredClient()
        await seedByoConnection()

        const { buildGoogleSendToolCandidates } = await import(
          '~~/server/utils/tool-approval/google-send-candidates'
        )
        const built = await buildGoogleSendToolCandidates({
          userId,
          organizationId: null,
          chatPublicId: 'chat-1',
          priorCalls: 0,
          driveActive: false,
          byoActive: true,
          gmailActive: true,
          logger: { set: () => {} },
        })

        expect(built.entries.size).toBe(0)
        expect(Object.keys(built.tools)).toEqual([])
      })

      it('lists no own-client tool and refuses to set one', async () => {
        mocks.flags = new Set(ALL_FLAGS)
        await seedStoredClient()
        await seedByoConnection()

        const listed = (await call('permissionsGet')).result

        expect(toolNames(listed)).not.toContain(GOOGLE_GMAIL_SEARCH_TOOL_NAME)
        expect(listed.tools.every((tool: { client: string }) => {
          return tool.client === 'besidka'
        })).toBe(true)

        const failure = await failureOf(call('permissionsPut', {
          body: { tool: GOOGLE_GMAIL_SEARCH_TOOL_NAME, mode: 'allow' },
        }))

        expect(failure.status).toBe(404)
      })

      it('refuses to download a created file', async () => {
        await seedStoredClient()
        await seedByoConnection()

        const failure = await failureOf(call('download', {
          query: {
            chatSlug: CHAT_SLUG,
            fileId: 'file-id-12345',
            format: 'docx',
          },
        }))

        expect(failure.status).toBe(404)
        expect(google.requests).toHaveLength(0)
      })

      it('lets the hourly sweep end the connection', async () => {
        await seedStoredClient()
        await seedByoConnection()

        expect(await sweep()).toEqual({ checked: 1, ended: 1, failed: 0 })
        expect(await byoConnectionRow()).toBeNull()
        expect(google.revokeRequests()).toHaveLength(1)
      })

      it('keeps the stored client until the user deletes it', async () => {
        await seedStoredClient()
        await sweep()

        expect(await storedClientRows()).toHaveLength(1)

        const { result } = await call('remove')

        expect(result.deleted).toBe(true)
        expect(await storedClientRows()).toEqual([])
      })

      it('still lets the user disconnect', async () => {
        await seedStoredClient()
        await seedByoConnection()

        await call('disconnect', { body: { clientMode: 'byo' } })

        expect(await byoConnectionRow()).toBeNull()
      })
    })

  describe('a non-admin with the flags and a verified email', () => {
    beforeEach(async () => {
      await testDb.db
        .delete(schema.userRoles)
        .where(eq(schema.userRoles.userId, userId))
      await testDb.db
        .delete(schema.featureOptIns)
        .where(eq(schema.featureOptIns.userId, userId))
      await seedGoogleByoAccess(testDb.db, userId, {
        admin: false,
        grant: true,
        calendar: true,
      })
      mocks.flags = new Set(ALL_FLAGS)
    })

    it('lists the own-client tools and can set Always allow', async () => {
      await seedStoredClient()
      await seedByoConnection()

      const listed = (await call('permissionsGet')).result

      expect(toolNames(listed)).toContain(GOOGLE_GMAIL_SEARCH_TOOL_NAME)

      const { result } = await call('permissionsPut', {
        body: { tool: GOOGLE_GMAIL_SEARCH_TOOL_NAME, mode: 'allow' },
      })
      const gmailSearch = result.tools.find((tool: { name: string }) => {
        return tool.name === GOOGLE_GMAIL_SEARCH_TOOL_NAME
      })

      expect(gmailSearch.mode).toBe('allow')
    })

    it('can no longer set Always allow once the switch is set', async () => {
      await seedStoredClient()
      await seedByoConnection()
      await turnKillSwitchOn()

      const failure = await failureOf(call('permissionsPut', {
        body: { tool: GOOGLE_GMAIL_SEARCH_TOOL_NAME, mode: 'allow' },
      }))

      expect(failure.status).toBe(404)
    })
  })
})
