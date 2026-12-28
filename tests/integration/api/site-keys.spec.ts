import { eq } from 'drizzle-orm'
import { readdirSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import * as schema from '~~/server/db/schema'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const SECRET = 'sk-site-secret-1234'
const CLOUDFLARE_BODY = {
  accountId: 'account-1', gatewayId: 'main', apiKey: SECRET,
}

const routes = {
  list: () => import('~~/server/api/v1/admin/site-keys/index.get'),
  save: () => import('~~/server/api/v1/admin/site-keys/[provider]/index.post'),
  delete: () => {
    return import('~~/server/api/v1/admin/site-keys/[provider]/index.delete')
  },
  cloudflare: () => {
    return import('~~/server/api/v1/admin/site-keys/[provider]/index.get')
  },
  paidTier: () => {
    return import('~~/server/api/v1/admin/site-keys/[provider]/paid-tier.post')
  },
  check: () => import('~~/server/api/v1/admin/site-keys/check/index.post'),
  personalKeys: () => import('~~/server/api/v1/profiles/keys/index.get'),
  features: () => import('~~/server/api/v1/features/index.get'),
}

type RouteName = keyof typeof routes

interface RequestOptions {
  provider?: string
  body?: unknown
  headers?: Record<string, string>
}

interface PersonOptions {
  isAdmin?: boolean
  isSteppedUp?: boolean
}

describe('keys of the site', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let viewer: number | null
  let admin: number
  let person: number
  let logs: unknown[]

  function db() {
    return testDb.db
  }

  async function createPerson(options: PersonOptions = {}): Promise<number> {
    const id = await seedUser(db())

    await db().update(schema.users)
      .set({ email: `person-${id}@example.com`, twoFactorEnabled: true })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: options.isSteppedUp === false ? null : new Date(),
    })

    if (options.isAdmin) {
      await db().insert(schema.userRoles).values({ userId: id, role: 'admin' })
    }

    return id
  }

  async function request(
    userId: number | null,
    route: RouteName,
    options: RequestOptions = {},
  ): Promise<{ status: number, payload: any }> {
    viewer = userId
    kvValues.clear()

    const url = new URL('https://besidka.com/')
    const headers = new Headers({
      'content-type': 'application/json', ...options.headers,
    })
    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const method = body ? 'POST' : 'GET'
    const { provider } = options
    const event = {
      method,
      context: {
        params: provider ? { provider } : {},
        log: { set: (entry: unknown) => logs.push(entry) },
      },
      path: '/',
      url,
      headers,
      req: new Request(url, { method, headers, body }),
      res: { headers: new Headers() },
      node: {
        req: { headers: Object.fromEntries(headers), method },
        res: {},
      },
    }

    vi.stubGlobal('useEvent', () => event)

    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    try {
      return { status: 200, payload: await handler(event) }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return { status: failure.status, payload: failure }
    }
  }

  function save(userId: number | null, provider: string, apiKey = SECRET) {
    return request(userId, 'save', { provider, body: { apiKey } })
  }

  function savedKeys() {
    return db().select().from(schema.siteKeys)
  }

  async function savedChanges() {
    const rows = await db().select().from(schema.featureAuditLog)

    return rows.map(({ action, actorUserId, after }) => {
      return { action, actorUserId, after }
    })
  }

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    logs = []
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => ({
      get: async (key: string) => kvValues.get(key) ?? null,
      put: async (key: string, value: string) => {
        kvValues.set(key, value)
      },
      delete: async (key: string) => {
        kvValues.delete(key)
      },
    }))
    vi.stubGlobal('useAnalytics', () => undefined)
    vi.stubGlobal('assertNotCrossSiteRequest', assertNotCrossSiteRequest)
    vi.stubGlobal('enforceKeysRateLimit', async () => undefined)
    vi.stubGlobal('useEncryptText', async (value: string) => {
      return `encrypted:${btoa(value)}`
    })
    vi.stubGlobal('useDecryptText', async (value: string) => {
      return atob(value.replace('encrypted:', ''))
    })
    vi.stubGlobal('useUserSession', async () => {
      return viewer === null
        ? null
        : {
          user: { id: String(viewer) },
          session: { token: `token-${viewer}`, activeOrganizationId: null },
        }
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })

    admin = await createPerson({ isAdmin: true })
    person = await createPerson()
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  it('adds, replaces and deletes a key, and records each change', async () => {
    await save(admin, 'openai')
    await save(admin, 'openai', 'sk-second')

    const [row, ...others] = await savedKeys()

    expect(others).toEqual([])
    expect(row).toMatchObject({
      provider: 'openai', apiKey: `encrypted:${btoa('sk-second')}`,
    })
    expect((await request(admin, 'list')).payload).toEqual({
      keys: SITE_KEY_PROVIDERS.map((provider) => {
        return {
          provider,
          hasKey: provider === 'openai',
          ...(provider === 'google'
            ? { paidTierConfirmed: false, version: null }
            : {}),
        }
      }),
    })

    await request(admin, 'delete', { provider: 'openai' })
    await request(admin, 'delete', { provider: 'openai' })

    expect(await savedKeys()).toEqual([])
    expect(await savedChanges()).toEqual(
      ['created', 'replaced', 'deleted'].map((change) => {
        return {
          action: 'site-key.set',
          actorUserId: admin,
          after: { provider: 'openai', change },
        }
      }),
    )
  })

  it('records two changes at the same moment as they happened', async () => {
    const database = testDb.db as unknown as {
      batch: (statements: unknown[]) => Promise<unknown[]>
    }
    const runBatch = database.batch
    let queue: Promise<unknown> = Promise.resolve()

    // D1 runs a batch as one transaction, the test database does not.
    database.batch = (statements) => {
      const result = queue.then(() => runBatch(statements))

      queue = result

      return result
    }

    await Promise.all([save(admin, 'exa'), save(admin, 'exa')])
    await Promise.all([1, 2].map(() => {
      return request(admin, 'delete', { provider: 'exa' })
    }))

    expect(await savedKeys()).toEqual([])
    expect((await savedChanges()).map(({ after }) => after?.change))
      .toEqual(['created', 'replaced', 'deleted'])
  })

  it('takes every kind of key but TypeSafe AI', async () => {
    for (const provider of SITE_KEY_PROVIDERS) {
      const body = provider === 'cloudflare-gateway'
        ? CLOUDFLARE_BODY
        : { apiKey: SECRET }

      expect((await request(admin, 'save', { provider, body })).status)
        .toBe(200)
    }

    expect((await savedKeys()).map(row => row.provider))
      .toEqual([...SITE_KEY_PROVIDERS])

    for (const provider of ['typesafe', 'google-oauth-client', 'toString']) {
      expect((await save(admin, provider)).status).toBe(404)
    }
  })

  it('has no folder that hides the routes of a provider', () => {
    const folders = readdirSync('server/api/v1/admin/site-keys')

    expect(folders.filter((folder) => {
      return (SITE_KEY_PROVIDERS as readonly string[]).includes(folder)
    })).toEqual([])
  })

  it('never repeats a key in an answer, a log or the record', async () => {
    const answers = [
      await save(admin, 'openai'),
      await save(admin, 'openai', `${SECRET}\n`),
      await request(admin, 'save', {
        provider: 'cloudflare-gateway', body: CLOUDFLARE_BODY,
      }),
      await request(admin, 'list'),
      await request(admin, 'cloudflare', { provider: 'cloudflare-gateway' }),
    ]

    expect(answers.map(({ status }) => status))
      .toEqual([200, 400, 200, 200, 200])
    expect(answers.at(-1)?.payload).toEqual({
      accountId: 'account-1', gatewayId: 'main', hasKey: true,
    })
    expect(JSON.stringify([
      answers.map(({ payload }) => {
        return [payload, payload?.message, payload?.why, payload?.fix]
      }),
      logs,
      await savedChanges(),
    ])).not.toContain(SECRET)
  })

  it('is closed to everybody but an admin', async () => {
    await save(admin, 'google')

    const calls: [RouteName, RequestOptions][] = [
      ['list', {}],
      ['save', { provider: 'openai', body: { apiKey: SECRET } }],
      ['delete', { provider: 'google' }],
      ['cloudflare', { provider: 'cloudflare-gateway' }],
      ['paidTier', {
        provider: 'google', body: { confirmed: true, version: null },
      }],
      ['check', { body: { provider: 'google' } }],
    ]

    for (const [route, options] of calls) {
      expect((await request(person, route, options)).status, route).toBe(404)
      expect((await request(null, route, options)).status, route).toBe(401)
    }

    expect(await savedKeys()).toHaveLength(1)
    expect(await savedChanges()).toHaveLength(1)
  })

  it('asks for a fresh code and this site for each change', async () => {
    await save(admin, 'google')

    const stale = await createPerson({ isAdmin: true, isSteppedUp: false })
    const changes: [RouteName, RequestOptions][] = [
      ['save', { provider: 'openai', body: { apiKey: SECRET } }],
      ['delete', { provider: 'google' }],
      ['paidTier', {
        provider: 'google', body: { confirmed: true, version: null },
      }],
      ['check', { body: { provider: 'google' } }],
    ]

    for (const [route, options] of changes) {
      const { payload } = await request(stale, route, options)

      expect(payload.data?.code ?? payload.code, route)
        .toBe(ADMIN_STEP_UP_REQUIRED)
      expect((await request(admin, route, {
        ...options, headers: { 'sec-fetch-site': 'same-site' },
      })).status, route).toBe(403)
    }

    expect(await savedKeys()).toHaveLength(1)
    expect(await savedChanges()).toHaveLength(1)
  })

  it('takes no new key while the feature is off, but deletes one', async () => {
    await save(admin, 'openai')
    await db().insert(schema.featureGrants).values({
      userId: admin, flag: 'free-access', effect: 'deny',
    })

    expect((await save(admin, 'exa')).status).toBe(409)
    expect(await savedKeys()).toHaveLength(1)

    await request(admin, 'delete', { provider: 'openai' })

    expect(await savedKeys()).toEqual([])
  })

  it('keeps the paid plan of Gemini with its key', async () => {
    async function readVersion(): Promise<string | null> {
      const { payload } = await request(admin, 'list')

      return payload.keys.find((key: { provider: string }) => {
        return key.provider === 'google'
      }).version
    }

    function confirm(version: string | null, provider = 'google') {
      return request(admin, 'paidTier', {
        provider, body: { confirmed: true, version },
      })
    }

    expect(await readVersion()).toBeNull()
    expect((await confirm(null)).status).toBe(404)

    await save(admin, 'google')

    const version = await readVersion()

    expect((await confirm(null)).status).toBe(409)
    expect((await request(admin, 'paidTier', {
      provider: 'google', body: { confirmed: true },
    })).status).toBe(400)
    expect((await savedKeys())[0]?.paidTierConfirmedAt).toBeNull()

    await confirm(version)
    await confirm(version)

    expect((await savedKeys())[0]?.paidTierConfirmedAt).toBeInstanceOf(Date)

    await save(admin, 'google', 'sk-second')

    expect(await readVersion()).not.toBe(version)
    expect((await confirm(version)).status).toBe(409)
    expect((await savedKeys())[0]?.paidTierConfirmedAt).toBeNull()
    expect((await savedChanges()).map(({ after }) => {
      return (after as { change: string }).change
    })).toEqual(['created', 'paid-tier-confirmed', 'replaced'])
    expect((await confirm(version, 'openai')).status).toBe(404)
  })

  it('checks the saved key with the provider', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 401 }))

    vi.stubGlobal('fetch', fetcher)

    expect((await request(admin, 'check', {
      body: { provider: 'openai' },
    })).status).toBe(404)

    await save(admin, 'openai')

    expect((await request(admin, 'check', {
      body: { provider: 'openai' },
    })).payload).toEqual({ status: 'rejected', reason: 'rejected' })
    expect(JSON.stringify(fetcher.mock.calls)).toContain(SECRET)
    expect(JSON.stringify(logs)).not.toContain(SECRET)
  })

  it('gives no request of a person a key of the site', async () => {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: 'Acme', slug: 'acme', allowsMemberKeys: true })
      .returning()

    for (const userId of [admin, person]) {
      await db().insert(schema.organizationMembers)
        .values({ organizationId: organization!.id, userId, role: 'owner' })
    }

    for (const provider of SITE_KEY_PROVIDERS) {
      await request(admin, 'save', {
        provider,
        body: provider === 'cloudflare-gateway'
          ? CLOUDFLARE_BODY
          : { apiKey: SECRET },
      })
    }

    const { listKeyProviders, readApiKey, spaceKeyScope } = await import(
      '~~/server/utils/keys/resolver'
    )

    for (const userId of [admin, person]) {
      for (const organizationId of [null, organization!.id]) {
        const scope = spaceKeyScope(userId, organizationId)

        expect([...await listKeyProviders({ scope })]).toEqual([])

        for (const provider of SITE_KEY_PROVIDERS) {
          expect(await readApiKey({ scope, provider })).toBeNull()
        }
      }

      const { payload } = await request(userId, 'personalKeys')

      expect(payload.keys.filter((key: { hasKey: boolean }) => key.hasKey))
        .toEqual([])
    }

    const features = await request(admin, 'features')

    expect(features.status).toBe(200)
    expect(JSON.stringify(features.payload)).not.toMatch(/free-access|site.?key/i)
  })
})
