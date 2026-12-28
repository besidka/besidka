import { and, eq } from 'drizzle-orm'
import { readdirSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationRole } from '#shared/utils/organizations'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import { ORGANIZATION_TWO_FACTOR_REQUIRED } from '#shared/utils/organizations'
import { ORGANIZATION_KEY_PROVIDERS } from '#shared/utils/organization-keys'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const SECRET = 'sk-organization-secret-1234'
const OWN_SECRET = 'sk-own-secret-9876'

const routes = {
  list: () => import('~~/server/api/v1/organizations/[slug]/keys/index.get'),
  setting: () => {
    return import('~~/server/api/v1/organizations/[slug]/keys/index.put')
  },
  history: () => {
    return import('~~/server/api/v1/organizations/[slug]/keys/history.get')
  },
  save: () => import(
    '~~/server/api/v1/organizations/[slug]/keys/[provider]/index.post'
  ),
  remove: () => import(
    '~~/server/api/v1/organizations/[slug]/keys/[provider]/index.delete'
  ),
  cloudflare: () => import(
    '~~/server/api/v1/organizations/[slug]/keys/[provider]/index.get'
  ),
  check: () => import(
    '~~/server/api/v1/organizations/[slug]/keys/check/index.post'
  ),
  paidTier: () => import(
    '~~/server/api/v1/organizations/[slug]/keys/[provider]/paid-tier.post'
  ),
  spaceKeys: () => import('~~/server/api/v1/spaces/keys.get'),
}

/** The provider of a request that names none. */
const ROUTE_PROVIDERS: Partial<Record<keyof typeof routes, string>> = {
  cloudflare: 'cloudflare-gateway',
  paidTier: 'google',
}

interface Person {
  id: number
}

interface PersonOptions {
  hasTwoFactor?: boolean
  isSteppedUp?: boolean
}

interface RequestOptions {
  slug?: string
  provider?: string
  body?: unknown
  space?: number
}

describe('organization keys', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let viewer: Person | null
  let alice: Person
  let adam: Person
  let bob: Person
  let eve: Person
  let acme: number
  let other: number
  let logs: unknown[]

  function db() {
    return testDb.db
  }

  async function createPerson(
    name: string,
    options: PersonOptions = {},
  ): Promise<Person> {
    const id = await seedUser(db())

    await db().update(schema.users)
      .set({
        name,
        email: `${name}@example.test`,
        twoFactorEnabled: options.hasTwoFactor !== false,
      })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: options.isSteppedUp === false ? null : new Date(),
    })
    await db().insert(schema.featureGrants).values({
      userId: id, flag: 'organizations', effect: 'allow',
    })

    return { id }
  }

  async function join(
    person: Person,
    organizationId: number,
    role: OrganizationRole,
  ) {
    await db().insert(schema.organizationMembers)
      .values({ organizationId, userId: person.id, role })
  }

  async function createOrganization(slug: string): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug, slug })
      .returning()

    return organization!.id
  }

  async function leave(person: Person, organizationId: number) {
    await db().delete(schema.organizationMembers).where(and(
      eq(schema.organizationMembers.organizationId, organizationId),
      eq(schema.organizationMembers.userId, person.id),
    ))
  }

  async function request(
    person: Person | null,
    route: keyof typeof routes,
    options: RequestOptions = {},
  ): Promise<{ status: number, payload: any }> {
    viewer = person
    kvValues.clear()

    const url = new URL('https://besidka.com/')
    const headers = new Headers({ 'content-type': 'application/json' })

    if (options.space !== undefined) {
      headers.set(SPACE_HEADER, String(options.space))
    }

    const provider = options.provider ?? ROUTE_PROVIDERS[route]
    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const method = body ? 'POST' : 'GET'
    const event = {
      method,
      context: {
        params: {
          slug: options.slug ?? 'acme',
          ...(provider ? { provider } : {}),
        },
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

  function save(
    person: Person | null,
    provider: string,
    apiKey = SECRET,
    slug = 'acme',
  ) {
    return request(person, 'save', { provider, body: { apiKey }, slug })
  }

  async function readKey(
    person: Person,
    organizationId: number | null,
    provider: 'openai' | 'anthropic' | 'exa' = 'openai',
  ): Promise<string | null> {
    const { readApiKey, spaceKeyScope } = await import(
      '~~/server/utils/keys/resolver'
    )

    return await readApiKey({
      scope: spaceKeyScope(person.id, organizationId), provider,
    })
  }

  function savedKeys() {
    return db().select().from(schema.organizationKeys)
  }

  function savedEvents() {
    return db().select().from(schema.organizationKeyEvents)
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
    vi.stubGlobal('useEncryptText', async (value: string) => {
      return `encrypted:${btoa(value)}`
    })
    vi.stubGlobal('useDecryptText', async (value: string) => {
      return atob(value.replace('encrypted:', ''))
    })
    vi.stubGlobal('useUserSession', async () => {
      return viewer
        ? {
          user: { id: String(viewer.id) },
          session: { token: `token-${viewer.id}`, activeOrganizationId: null },
        }
        : null
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })

    alice = await createPerson('alice')
    adam = await createPerson('adam')
    bob = await createPerson('bob')
    eve = await createPerson('eve')
    acme = await createOrganization('acme')
    other = await createOrganization('other')
    await join(alice, acme, 'owner')
    await join(adam, acme, 'admin')
    await join(bob, acme, 'member')
    await join(eve, other, 'owner')
    await join(bob, other, 'member')
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe('managing the keys', () => {
    it('lets owners and admins add, replace and delete a key', async () => {
      await save(alice, 'openai')
      await save(adam, 'openai', 'sk-second')
      await save(adam, 'exa')

      expect(await savedKeys()).toHaveLength(2)
      expect(await readKey(bob, acme)).toBe('sk-second')

      await request(alice, 'remove', { provider: 'openai' })

      expect(await readKey(bob, acme)).toBeNull()
      expect((await request(adam, 'list')).payload).toEqual({
        keys: ORGANIZATION_KEY_PROVIDERS.map((provider) => {
          return {
            provider,
            hasKey: provider === 'exa',
            ...(provider === 'google' ? { paidTierConfirmed: false } : {}),
          }
        }),
        isMemberKeyAllowed: false,
        isSiteKeyAllowed: null,
      })
    })

    it('takes every kind of key and refuses an unknown provider', async () => {
      const kinds = ORGANIZATION_KEY_PROVIDERS.filter((provider) => {
        return !['typesafe', 'cloudflare-gateway'].includes(provider)
      })

      for (const provider of kinds) {
        await save(alice, provider)
      }

      expect((await savedKeys()).map(row => row.provider)).toEqual(kinds)

      for (const provider of ['google-oauth-client', 'toString', 'nope']) {
        expect((await save(alice, provider)).status).toBe(404)
      }
    })

    it('has no folder that hides the routes of a provider', () => {
      const folders = readdirSync('server/api/v1/organizations/[slug]/keys')

      expect(folders.filter((folder) => {
        return (ORGANIZATION_KEY_PROVIDERS as readonly string[])
          .includes(folder)
      })).toEqual([])
    })

    it('has details and a paid plan only for the provider with them',
      async () => {
        const body = { confirmed: true }

        await save(alice, 'openai')

        expect((await request(alice, 'cloudflare', { provider: 'openai' }))
          .status).toBe(404)
        expect((await request(alice, 'paidTier', { provider: 'openai', body }))
          .status).toBe(404)
      })

    it('refuses everybody else, for every request', async () => {
      await save(alice, 'openai')

      const outsiders = [
        [bob, 'a member'], [eve, 'an owner of another organization'],
        [null, 'a visitor'],
      ] as const
      const attempts: [keyof typeof routes, RequestOptions][] = [
        ['list', {}],
        ['history', {}],
        ['cloudflare', {}],
        ['setting', { body: { isMemberKeyAllowed: true } }],
        ['save', { provider: 'openai', body: { apiKey: 'sk-x' } }],
        ['remove', { provider: 'openai' }],
        ['check', { body: { provider: 'openai' } }],
        ['paidTier', { body: { confirmed: true } }],
      ]

      for (const [person, name] of outsiders) {
        for (const [route, options] of attempts) {
          const { status } = await request(person, route, options)

          expect([401, 403, 404], `${name}: ${route}`).toContain(status)
        }
      }

      expect(await readKey(bob, acme)).toBe(SECRET)
      expect(await savedEvents()).toHaveLength(1)
    })

    it('asks for two-factor authentication and a fresh code', async () => {
      const withoutCode = await createPerson('old', { isSteppedUp: false })
      const withoutFactor = await createPerson('plain', {
        hasTwoFactor: false,
      })

      await join(withoutCode, acme, 'owner')
      await join(withoutFactor, acme, 'owner')

      for (const [person, code] of [
        [withoutCode, ADMIN_STEP_UP_REQUIRED],
        [withoutFactor, ORGANIZATION_TWO_FACTOR_REQUIRED],
      ] as const) {
        for (const [route, options] of [
          ['save', { provider: 'openai', body: { apiKey: SECRET } }],
          ['remove', { provider: 'openai' }],
          ['setting', { body: { isMemberKeyAllowed: true } }],
          ['paidTier', { body: { confirmed: true } }],
        ] as const) {
          expect(await request(person, route, options))
            .toMatchObject({ status: 403, payload: { code } })
        }
      }

      expect(await savedKeys()).toEqual([])
      expect(await savedEvents()).toEqual([])
    })

    it('never repeats a key, to anybody or in a log', async () => {
      await save(alice, 'openai')
      await request(alice, 'save', {
        provider: 'cloudflare-gateway',
        body: { accountId: 'account', gatewayId: 'gate', apiKey: SECRET },
      })

      const broken = await save(alice, 'openai', `${SECRET}\n`)
      const cloudflare = await request(alice, 'cloudflare')

      expect(broken.status).toBe(400)
      expect(cloudflare.payload).toEqual({
        accountId: 'account', gatewayId: 'gate', hasKey: true,
      })

      const answers = [
        broken,
        cloudflare,
        await request(alice, 'list'),
        await request(alice, 'history'),
        await request(bob, 'spaceKeys', { space: acme }),
        logs,
      ]
      const text = answers.map((answer) => {
        return JSON.stringify(answer) + String(
          (answer as { payload?: unknown }).payload,
        )
      }).join()

      expect(text).not.toContain('secret')
      expect(text).not.toContain('1234')
      expect(text).not.toContain('encrypted')
    })

    it('stores only an encrypted key', async () => {
      await save(alice, 'openai')

      expect((await savedKeys())[0]!.apiKey)
        .toBe(`encrypted:${btoa(SECRET)}`)
    })

    it('ties the paid Gemini tier to the key', async () => {
      expect(await request(alice, 'paidTier', { body: { confirmed: true } }))
        .toMatchObject({ status: 404 })

      await save(alice, 'google')
      await request(alice, 'paidTier', { body: { confirmed: true } })

      const { isGeminiKeyPaidTier, spaceKeyScope } = await import(
        '~~/server/utils/keys/resolver'
      )
      const scope = spaceKeyScope(bob.id, acme)

      expect(await isGeminiKeyPaidTier({ scope })).toBe(true)

      await save(alice, 'google', 'another')

      expect(await isGeminiKeyPaidTier({ scope })).toBe(false)
    })
  })

  describe('history', () => {
    it('records every change once, with who made it', async () => {
      await save(alice, 'openai')
      await save(adam, 'openai', 'sk-second')
      await save(adam, 'google')
      await request(adam, 'paidTier', { body: { confirmed: true } })
      await request(adam, 'paidTier', { body: { confirmed: true } })
      await request(adam, 'paidTier', { body: { confirmed: false } })
      await request(alice, 'setting', { body: { isMemberKeyAllowed: true } })
      await request(alice, 'setting', { body: { isMemberKeyAllowed: true } })
      await request(alice, 'setting', { body: { isMemberKeyAllowed: false } })
      await request(alice, 'remove', { provider: 'openai' })
      await request(alice, 'remove', { provider: 'openai' })

      const { payload } = await request(adam, 'history')

      expect(payload.events.map((event: any) => {
        return [event.actorName, event.action, event.provider]
      })).toEqual([
        ['alice', 'deleted', 'openai'],
        ['alice', 'member-keys-blocked', null],
        ['alice', 'member-keys-allowed', null],
        ['adam', 'paid-tier-withdrawn', 'google'],
        ['adam', 'paid-tier-confirmed', 'google'],
        ['adam', 'created', 'google'],
        ['adam', 'replaced', 'openai'],
        ['alice', 'created', 'openai'],
      ])
      expect(new Date(payload.events[0].createdAt).getTime())
        .toBeGreaterThan(Date.now() - 60_000)
    })

    it('belongs to one organization', async () => {
      await save(alice, 'openai')

      const { payload } = await request(eve, 'history', { slug: 'other' })

      expect(payload.events).toEqual([])
    })
  })

  describe('using the keys', () => {
    beforeEach(async () => {
      await save(alice, 'openai')
      await save(eve, 'openai', 'sk-of-other', 'other')
      await db().insert(schema.keys).values([
        {
          userId: bob.id,
          provider: 'openai',
          apiKey: `encrypted:${btoa(OWN_SECRET)}`,
        },
        {
          userId: bob.id,
          provider: 'anthropic',
          apiKey: `encrypted:${btoa(OWN_SECRET)}`,
        },
      ])
    })

    it('gives a member the key of the space and nothing else', async () => {
      expect(await readKey(bob, acme)).toBe(SECRET)
      expect(await readKey(bob, other)).toBe('sk-of-other')
      expect(await readKey(bob, null)).toBe(OWN_SECRET)
      expect(await readKey(bob, acme, 'anthropic')).toBeNull()
      expect(await readKey(alice, null)).toBeNull()
      expect(await readKey(alice, other)).toBeNull()
    })

    it('stops for a removed member at once', async () => {
      await request(alice, 'setting', { body: { isMemberKeyAllowed: true } })
      await leave(bob, acme)

      const { listAvailableKeys, spaceKeyScope } = await import(
        '~~/server/utils/keys/resolver'
      )

      expect(await readKey(bob, acme)).toBeNull()
      expect(await readKey(bob, acme, 'anthropic')).toBeNull()
      expect(await listAvailableKeys({ scope: spaceKeyScope(bob.id, acme) }))
        .toEqual([])
      expect((await request(bob, 'spaceKeys', { space: acme })).status)
        .not.toBe(200)
      expect(await readKey(bob, null)).toBe(OWN_SECRET)
    })

    it('stops for everybody while the organization is suspended', async () => {
      await request(alice, 'setting', { body: { isMemberKeyAllowed: true } })
      await db().update(schema.organizations)
        .set({ suspendedAt: new Date() })
        .where(eq(schema.organizations.id, acme))

      for (const person of [alice, bob]) {
        expect(await readKey(person, acme)).toBeNull()
        expect(await readKey(person, acme, 'anthropic')).toBeNull()
      }

      expect((await request(alice, 'setting', {
        body: { isMemberKeyAllowed: false },
      })).status).toBe(403)

      await db().update(schema.organizations)
        .set({ suspendedAt: null })
        .where(eq(schema.organizations.id, acme))

      expect(await readKey(bob, acme)).toBe(SECRET)
      expect(await readKey(bob, acme, 'anthropic')).toBe(OWN_SECRET)
    })

    it('lets members use their own keys only when switched on', async () => {
      const { payload } = await request(alice, 'setting', {
        body: { isMemberKeyAllowed: true },
      })

      expect(payload).toEqual({ isMemberKeyAllowed: true })
      expect(await readKey(bob, acme)).toBe(SECRET)
      expect(await readKey(bob, acme, 'anthropic')).toBe(OWN_SECRET)
      expect(await readKey(alice, acme, 'anthropic')).toBeNull()
      expect(await readKey(bob, other, 'anthropic')).toBeNull()

      await request(alice, 'setting', { body: { isMemberKeyAllowed: false } })

      expect(await readKey(bob, acme, 'anthropic')).toBeNull()
    })

    it('offers the keys of the site only while the site has the feature on',
      async () => {
        const body = { isSiteKeyAllowed: true }
        const before = await savedEvents()

        expect(await request(alice, 'setting', { body }))
          .toMatchObject({ status: 404 })
        expect(await savedEvents()).toEqual(before)

        for (const person of [alice, bob]) {
          await db().insert(schema.featureGrants).values({
            userId: person.id, flag: 'free-access', effect: 'allow',
          })
        }

        expect((await request(alice, 'list')).payload.isSiteKeyAllowed)
          .toBe(false)
        expect(await request(bob, 'setting', { body }))
          .toMatchObject({ status: 403 })
        expect((await request(alice, 'setting', { body })).payload)
          .toEqual(body)
        expect(await request(alice, 'setting', {
          body: { ...body, isMemberKeyAllowed: true },
        })).toMatchObject({ status: 400 })

        await request(alice, 'setting', { body })

        const { payload } = await request(alice, 'list')

        expect(payload.isSiteKeyAllowed).toBe(true)
        expect(payload.isMemberKeyAllowed).toBe(false)

        await request(alice, 'setting', { body: { isSiteKeyAllowed: false } })

        expect((await savedEvents()).slice(before.length)
          .map(({ action }) => action))
          .toEqual(['site-keys-allowed', 'site-keys-blocked'])
      })

    it('does not check an own key as one of the organization', async () => {
      await db().insert(schema.keys).values({
        userId: alice.id, provider: 'anthropic', apiKey: 'encrypted:own',
      })
      await request(alice, 'setting', { body: { isMemberKeyAllowed: true } })

      expect(await request(alice, 'check', {
        body: { provider: 'anthropic' },
      })).toMatchObject({ status: 404 })
    })

    it('tells a member who pays, and nothing about the personal space',
      async () => {
        await request(alice, 'setting', { body: { isMemberKeyAllowed: true } })

        const { payload } = await request(bob, 'spaceKeys', { space: acme })
        const saved = payload.keys.filter((key: any) => key.hasKey)

        expect(payload.isMemberKeyAllowed).toBe(true)
        expect(payload.areModelKeysOff).toBe(false)
        expect(saved).toEqual([
          { provider: 'openai', hasKey: true, owner: 'organization' },
          { provider: 'anthropic', hasKey: true, owner: 'you' },
        ])
        expect(await request(bob, 'spaceKeys')).toMatchObject({ status: 400 })
      })

    it('lets a member send without own keys, and says when none works',
      async () => {
        const { assertSpaceHasKeys } = await import(
          '~~/server/utils/spaces/keys'
        )
        const { spaceKeyScope } = await import(
          '~~/server/utils/keys/resolver'
        )
        const scope = spaceKeyScope(adam.id, acme)

        await expect(assertSpaceHasKeys(scope)).resolves.toBeUndefined()

        await request(alice, 'remove', { provider: 'openai' })
        await save(alice, 'exa')

        await expect(assertSpaceHasKeys(scope))
          .rejects.toMatchObject({ code: 'organization-has-no-keys' })
        await expect(assertSpaceHasKeys(spaceKeyScope(adam.id, null)))
          .resolves.toBeUndefined()
      })
  })

  describe('the end of an access', () => {
    const logger = { set: vi.fn() }

    async function startWork(person: Person, organizationId: number | null) {
      const [call] = await db().insert(schema.voiceCalls).values({
        userId: person.id,
        organizationId,
        provider: 'openai',
        model: 'gpt-realtime',
        voice: 'marin',
        providerSessionId: `rtc_${person.id}`,
        startedAt: new Date(),
      }).returning()

      return call!.id
    }

    function openCalls() {
      return db().query.voiceCalls.findMany({
        where: { endedAt: { isNull: true } },
      })
    }

    it('hangs up the call of a removed person on the organization key',
      async () => {
        const fetcher = vi.fn(async () => new Response(null, { status: 200 }))

        vi.stubGlobal('fetch', fetcher)
        await save(alice, 'openai')
        await startWork(bob, acme)
        await startWork(alice, acme)
        await leave(bob, acme)

        const { endOrganizationWork } = await import(
          '~~/server/utils/organizations/end-work'
        )

        await endOrganizationWork(
          db(),
          { organizationId: acme, userId: bob.id },
          logger as never,
        )

        expect((await openCalls()).map(call => call.userId))
          .toEqual([alice.id])
        expect(fetcher).toHaveBeenCalledOnce()

        const [url, init] = fetcher.mock.calls[0] as unknown as [
          string, RequestInit,
        ]

        expect(String(url)).toContain(`rtc_${bob.id}`)
        expect(new Headers(init.headers).get('authorization'))
          .toBe(`Bearer ${SECRET}`)
      })

    it('leaves the personal space and other organizations alone', async () => {
      await startWork(bob, null)
      await startWork(eve, other)

      const { endOrganizationWork } = await import(
        '~~/server/utils/organizations/end-work'
      )

      await endOrganizationWork(db(), { organizationId: acme }, logger as never)
      await endOrganizationWork(db(), { userId: bob.id }, logger as never)

      expect(await openCalls()).toHaveLength(2)
    })
  })

  describe('a voice call when the keys change', () => {
    function stubProvider() {
      const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
        const usedKey = new Headers(init.headers).get('authorization')

        return new Response(null, { status: usedKey ? 200 : 401 })
      })

      vi.stubGlobal('fetch', fetcher)

      return () => fetcher.mock.calls.map(([, init]) => {
        return new Headers(init.headers).get('authorization')
      })
    }

    async function saveOwnKey(person: Person) {
      await db().insert(schema.keys).values({
        userId: person.id,
        provider: 'openai',
        apiKey: `encrypted:${btoa(OWN_SECRET)}`,
      })
    }

    async function startCall(person: Person, isOwnerKnown = true) {
      const { resolveKey, spaceKeyScope } = await import(
        '~~/server/utils/keys/resolver'
      )
      const { attachVoiceCallSession, claimVoiceCall } = await import(
        '~~/server/utils/voice-chat/calls'
      )
      const key = await resolveKey({
        scope: spaceKeyScope(person.id, acme), provider: 'openai',
      })
      const call = await claimVoiceCall(db(), {
        userId: person.id,
        organizationId: acme,
        chatId: null,
        model: { id: 'gpt-live-1.2', provider: 'openai' },
        voice: 'gleam',
        ...(isOwnerKnown ? { keyOwnerType: key!.owner.type } : {}),
      })

      await attachVoiceCallSession(db(), call!, 'live_1')
    }

    async function endCall(person: Person) {
      const { closeOpenVoiceCalls, hangUpVoiceCall, saveVoiceCallUsage }
        = await import('~~/server/utils/voice-chat/calls')
      const [call] = await closeOpenVoiceCalls(db(), person.id)

      await hangUpVoiceCall(call!, { set: vi.fn() } as never)
      await saveVoiceCallUsage(
        db(),
        { ...call!, startedAt: new Date(Date.now() - 10 * 60 * 1000) },
        { activeSeconds: 300, standbySeconds: 0 },
      )
    }

    function readUsage() {
      return db().select().from(schema.keyUsageDaily)
    }

    beforeEach(async () => {
      await request(alice, 'setting', { body: { isMemberKeyAllowed: true } })
    })

    it('ends on the own key after the organization added one', async () => {
      const readUsedKeys = stubProvider()

      await saveOwnKey(bob)
      await startCall(bob)
      await save(alice, 'openai')
      await endCall(bob)

      expect(readUsedKeys()).toEqual([`Bearer ${OWN_SECRET}`])
      expect(await readUsage()).toEqual([])
    })

    it('never tries the own key after the organization deleted its one',
      async () => {
        const readUsedKeys = stubProvider()

        await saveOwnKey(bob)
        await save(alice, 'openai')
        await startCall(bob)
        await request(alice, 'remove', { provider: 'openai' })
        await endCall(bob)

        const [usage] = await readUsage()

        expect(readUsedKeys()).toEqual([])
        expect(usage).toMatchObject({ payerId: acme, requests: 1 })
        expect(usage!.cost).toBeGreaterThan(0.05)
      })

    it('tries the organization first when the owner is not known', async () => {
      const readUsedKeys = stubProvider()

      await saveOwnKey(bob)
      await startCall(bob, false)
      await save(alice, 'openai')
      await endCall(bob)

      expect(readUsedKeys()).toEqual([`Bearer ${SECRET}`])
    })
  })

  describe('copies of skills at Anthropic', () => {
    async function saveCopy(providerSkillId: string) {
      const { encodePublicId } = await import(
        '~~/server/utils/custom-db-types'
      )

      await db().insert(schema.skillOrganizationCopies).values({
        skillId: encodePublicId(1),
        userId: bob.id,
        organizationId: acme,
        providerSkillId,
        providerSkillVersion: '1:1759178010',
        providerUploadedName: 'secret-plan',
      })
    }

    function stubAnthropic(status: number) {
      const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
        const apiKey = new Headers(init.headers).get('x-api-key')

        return apiKey === SECRET
          ? Response.json({}, { status })
          : Response.json({ error: { type: 'not_found_error' } }, {
            status: 404,
          })
      })

      vi.stubGlobal('fetch', fetcher)

      return fetcher
    }

    function readCopies() {
      return db().select().from(schema.skillOrganizationCopies)
    }

    it.each(['save', 'remove'] as const)(
      'deletes them with the old key: %s',
      async (route) => {
        await save(alice, 'anthropic')
        await saveCopy('skill_1')

        const fetcher = stubAnthropic(200)
        const { payload } = route === 'save'
          ? await save(alice, 'anthropic', 'sk-ant-another-one')
          : await request(alice, 'remove', { provider: 'anthropic' })

        expect(payload ?? null).toBeNull()
        expect(fetcher.mock.calls.filter(([, init]) => {
          return init.method === 'DELETE'
        })).toHaveLength(1)
        expect(await readCopies()).toEqual([])
      },
    )

    it('tells how many are left, and never whose or which', async () => {
      await save(alice, 'anthropic')
      await saveCopy('skill_1')
      stubAnthropic(401)

      expect((await save(alice, 'anthropic', 'sk-ant-another-one')).payload)
        .toEqual({ leftSkillCopies: 1 })
      expect(await readKey(bob, acme, 'anthropic')).toBe('sk-ant-another-one')
    })

    it('leaves them alone for a key of another provider or a refused change',
      async () => {
        await save(alice, 'anthropic')
        await saveCopy('skill_1')

        const fetcher = stubAnthropic(200)

        await save(alice, 'openai')
        expect((await save(bob, 'anthropic', 'sk-ant-another-one')).status)
          .toBeGreaterThanOrEqual(400)
        expect(fetcher).not.toHaveBeenCalled()
        expect(await readCopies()).toHaveLength(1)
      })
  })

  describe('cleanup', () => {
    beforeEach(async () => {
      await save(alice, 'openai')
      await save(eve, 'openai', 'sk-of-other', 'other')
    })

    it('sweeps the keys of an organization that is gone', async () => {
      const { deleteOrphanedOrganizationKeys } = await import(
        '~~/server/utils/keys/organization-store'
      )

      expect(await deleteOrphanedOrganizationKeys(db())).toBe(0)

      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, acme))

      expect(await deleteOrphanedOrganizationKeys(db())).toBe(1)
      expect((await savedKeys()).map(row => row.organizationId))
        .toEqual([other])
      expect((await savedEvents()).map(row => row.organizationId))
        .toEqual([other])
    })

    it('keeps the history of a deleted account without its id', async () => {
      const { purgeUserOrganizations } = await import(
        '~~/server/utils/organizations/cleanup'
      )

      vi.stubGlobal('useFileStorage', () => ({
        list: async () => ({ objects: [] }),
        delete: async () => {},
      }))
      await save(adam, 'exa')
      await purgeUserOrganizations(db(), adam.id)
      await leave(bob, other)
      await purgeUserOrganizations(db(), eve.id)

      expect(await savedEvents()).toMatchObject([
        { organizationId: acme, actorUserId: alice.id },
        { organizationId: acme, actorUserId: null, provider: 'exa' },
      ])
      expect((await savedKeys()).map(row => row.organizationId))
        .toEqual([acme, acme])
      expect((await request(alice, 'history')).payload.events[0].actorName)
        .toBeNull()
    })
  })
})
