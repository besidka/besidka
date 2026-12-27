import type { KeyUsage } from '~~/server/utils/keys/usage'
import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import { addUsageMonths, toUsageMonth } from '#shared/utils/key-usage'
import {
  ORGANIZATION_LIMIT_REACHED_CODE,
} from '#shared/utils/organization-usage'
import * as schema from '~~/server/db/schema'
import {
  listAvailableKeys,
  personalKeyScope,
  resolveKey,
  spaceKeyScope,
  withoutKeyLimit,
} from '~~/server/utils/keys/resolver'
import { recordKeyUsage } from '~~/server/utils/keys/usage'
import { isLimitReachedError } from '~~/server/utils/keys/usage-limit'
import {
  purgeUserOrganizations,
} from '~~/server/utils/organizations/cleanup'
import { assertSpaceHasKeys } from '~~/server/utils/spaces/keys'
import {
  attachVoiceCallSession,
  saveVoiceCallUsage,
} from '~~/server/utils/voice-chat/calls'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const THIS_MONTH = toUsageMonth(new Date())

const routes = {
  usage: () => {
    return import('~~/server/api/v1/organizations/[slug]/usage/index.get')
  },
  mine: () => {
    return import('~~/server/api/v1/organizations/[slug]/usage/mine.get')
  },
  history: () => {
    return import('~~/server/api/v1/organizations/[slug]/usage/history.get')
  },
  limit: () => {
    return import('~~/server/api/v1/organizations/[slug]/usage/limit.put')
  },
  memberLimit: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/usage/members/[userId].put'
    )
  },
  policyHistory: () => {
    return import('~~/server/api/v1/organizations/[slug]/policy/history.get')
  },
}

interface Person {
  id: number
}

interface RequestOptions {
  params?: Record<string, string>
  query?: Record<string, string>
  body?: unknown
}

vi.mock('cloudflare:workers', () => ({ env: {} }))

describe('usage and limits of an organization', () => {
  let testDb: MemoryExtractionTestDb
  let kvValues: Map<string, string>
  let viewer: Person | null
  let alice: Person
  let adam: Person
  let bob: Person
  let eve: Person
  let acme: number
  let other: number

  function db() {
    return testDb.db
  }

  async function createPerson(name: string, isSteppedUp = true) {
    const id = await seedUser(db())

    await db().update(schema.users)
      .set({ name, email: `${name}@example.test`, twoFactorEnabled: true })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: isSteppedUp ? new Date() : null,
    })
    await db().insert(schema.featureGrants).values({
      userId: id, flag: 'organizations', effect: 'allow',
    })

    return { id }
  }

  async function createOrganization(
    slug: string,
    members: [Person, OrganizationRole][],
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug, slug })
      .returning()

    for (const [person, role] of members) {
      await db().insert(schema.organizationMembers).values({
        organizationId: organization!.id, userId: person.id, role,
      })
    }

    return organization!.id
  }

  function saveKey(organizationId: number, provider: 'openai' | 'anthropic') {
    return db().insert(schema.organizationKeys).values({
      organizationId, provider, apiKey: 'encrypted', keyHint: 'abcd',
    } as typeof schema.organizationKeys.$inferInsert)
  }

  async function request(
    person: Person | null,
    route: keyof typeof routes,
    options: RequestOptions = {},
  ) {
    viewer = person
    kvValues.clear()

    const url = new URL('https://besidka.com/')

    for (const [name, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(name, value)
    }

    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const headers = new Headers({
      'content-type': 'application/json',
      'origin': url.origin,
      'sec-fetch-site': 'same-origin',
      ...body ? { 'content-length': String(body.length) } : {},
    })
    const method = body ? 'POST' : 'GET'
    const path = `/${url.search}`
    const event = {
      method,
      context: {
        params: { slug: 'acme', ...options.params },
        log: { set: vi.fn() },
      },
      path,
      url,
      headers,
      req: new Request(url, { method, headers, body }),
      res: { headers: new Headers() },
      node: {
        req: { headers: Object.fromEntries(headers), method, url: path },
        res: {},
      },
      waitUntil: vi.fn(),
    } as any

    vi.stubGlobal('useEvent', () => event)

    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    try {
      return { status: 200, payload: await handler(event) as any }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return { status: failure.status, payload: failure as any }
    }
  }

  function setLimit(person: Person, limit: unknown) {
    return request(person, 'limit', { body: { limit } })
  }

  function setMemberLimit(person: Person, member: Person, limit: unknown) {
    return request(person, 'memberLimit', {
      params: { userId: String(member.id) },
      body: { limit },
    })
  }

  function spend(
    person: Person,
    cost: number | null,
    usage: Partial<KeyUsage> = {},
    organizationId = acme,
  ) {
    return recordKeyUsage({
      scope: spaceKeyScope(person.id, organizationId, 'chat'),
      provider: 'openai',
      model: 'gpt-test',
      inputTokens: 100,
      outputTokens: 10,
      cost,
      ownerType: 'organization',
      ...usage,
    }, db())
  }

  function rows() {
    return db().select().from(schema.keyUsageDaily)
  }

  function resolveOpenAiKey(person: Person) {
    return resolveKey({
      db: db(),
      scope: spaceKeyScope(person.id, acme),
      provider: 'openai',
    })
  }

  beforeEach(async () => {
    vi.stubEnv('CI', '')
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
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
    vi.stubGlobal('useFileStorage', () => ({}))
    vi.stubGlobal('useDecryptText', async (text: string) => `plain-${text}`)
    vi.stubGlobal('assertNotCrossSiteRequest', () => undefined)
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
    acme = await createOrganization('acme', [
      [alice, 'owner'], [adam, 'admin'], [bob, 'member'],
    ])
    other = await createOrganization('other', [
      [eve, 'owner'], [bob, 'member'],
    ])
    await saveKey(acme, 'openai')
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  describe('counting', () => {
    it('adds the requests of one day and model up', async () => {
      await spend(bob, 0.5)
      await spend(bob, 0.25, { isEstimated: true })
      await spend(bob, null)
      await spend(bob, 1, { feature: 'images' })

      const saved = await rows()

      expect(saved).toHaveLength(2)
      expect(saved.find(row => row.feature === 'chat')).toMatchObject({
        payerType: 'organization',
        payerId: acme,
        userId: bob.id,
        provider: 'openai',
        model: 'gpt-test',
        requests: 3,
        inputTokens: 300,
        outputTokens: 30,
        cost: 0.75,
        estimatedRequests: 1,
        unpricedRequests: 1,
      })
    })

    it('counts nothing on a person\'s own key', async () => {
      await recordKeyUsage({
        scope: personalKeyScope(bob.id),
        provider: 'openai',
        model: 'gpt-test',
        cost: 1,
      }, db())
      await spend(bob, 1, { ownerType: 'user' })

      expect(await rows()).toHaveLength(0)
    })

    it('asks whose key it is when the caller does not know', async () => {
      await db().insert(schema.keys).values({
        userId: bob.id, provider: 'anthropic', apiKey: 'own',
      } as typeof schema.keys.$inferInsert)
      await db().update(schema.organizations)
        .set({ allowsMemberKeys: true })
        .where(eq(schema.organizations.id, acme))
      await spend(bob, 1, { ownerType: undefined })
      await spend(bob, 1, { ownerType: undefined, provider: 'anthropic' })

      expect(await rows()).toMatchObject([{ provider: 'openai' }])
    })

    it('counts a voice call once, whatever its reports overlap', async () => {
      const [call] = await db().insert(schema.voiceCalls).values({
        userId: bob.id,
        organizationId: acme,
        provider: 'openai',
        model: 'gpt-live-1.2',
        voice: 'gleam',
        startedAt: new Date(),
      } as typeof schema.voiceCalls.$inferInsert).returning()

      function report(activeSeconds: number) {
        return saveVoiceCallUsage(
          db(),
          { ...call!, startedAt: new Date(Date.now() - 10 * 60 * 1000) },
          { activeSeconds, standbySeconds: 0 },
          null,
        )
      }

      await attachVoiceCallSession(db(), call!, 'session-1')
      await report(60)
      await report(60)
      await report(120)

      const [saved] = await db().select().from(schema.voiceCalls)
      const counted = await rows()

      expect(saved!.cost).toBeGreaterThan(0)
      expect(counted).toMatchObject([{
        feature: 'voice-chat', model: 'gpt-live-1.2', requests: 1,
      }])
      expect(counted[0]!.cost).toBeCloseTo(saved!.cost, 8)
    })

    it('never throws', async () => {
      await expect(recordKeyUsage({
        scope: spaceKeyScope(bob.id, acme),
        provider: 'openai',
        model: 'gpt-test',
        cost: 1,
        ownerType: 'organization',
      }, {} as any)).resolves.toBeUndefined()
    })
  })

  describe('who sees what', () => {
    beforeEach(async () => {
      await spend(bob, 2)
      await spend(alice, 1, { feature: 'images', model: 'image-test' })
      await spend(bob, 5, {}, other)
    })

    it('shows owners and admins the totals of their organization', async () => {
      const { payload } = await request(adam, 'usage')

      expect(payload).toMatchObject({
        month: THIS_MONTH,
        months: [THIS_MONTH],
        member: null,
        totals: { cost: 3, requests: 2, inputTokens: 200, outputTokens: 20 },
        features: [
          { feature: 'chat', cost: 2 },
          { feature: 'images', cost: 1 },
        ],
        models: [
          { provider: 'openai', model: 'gpt-test', cost: 2 },
          { provider: 'openai', model: 'image-test', cost: 1 },
        ],
        memberMonthlyLimit: null,
      })
      expect(payload.members).toMatchObject([
        { name: 'bob', cost: 2, role: 'member', isYou: false },
        { name: 'alice', cost: 1, role: 'owner' },
        { name: 'adam', cost: 0, requests: 0, isYou: true },
      ])
    })

    it('narrows the totals to one person', async () => {
      const { payload } = await request(alice, 'usage', {
        query: { member: String(alice.id) },
      })

      expect(payload.totals.cost).toBe(1)
      expect(payload.features).toMatchObject([{ feature: 'images' }])
      expect(payload.members).toHaveLength(3)
    })

    it('does not tell anything about a stranger', async () => {
      const { payload } = await request(alice, 'usage', {
        query: { member: String(eve.id) },
      })

      expect(payload.totals.requests).toBe(0)
      expect(JSON.stringify(payload)).not.toContain('eve')
    })

    it('shows another month', async () => {
      const lastMonth = addUsageMonths(THIS_MONTH, -1)

      await db().update(schema.keyUsageDaily)
        .set({ day: `${lastMonth}-28` })
        .where(eq(schema.keyUsageDaily.userId, alice.id))

      expect((await request(alice, 'usage', {
        query: { month: lastMonth },
      })).payload).toMatchObject({
        months: [THIS_MONTH, lastMonth],
        totals: { cost: 1 },
      })
      expect((await request(alice, 'usage')).payload.totals.cost).toBe(2)
    })

    it('refuses a wrong month', async () => {
      expect(await request(alice, 'usage', { query: { month: '2026-13' } }))
        .toMatchObject({ status: 400 })
    })

    it('gives a member only their own numbers', async () => {
      await setLimit(alice, 20)

      expect(await request(bob, 'usage')).toMatchObject({ status: 403 })
      expect(await request(bob, 'history')).toMatchObject({ status: 403 })
      expect((await request(bob, 'mine')).payload).toEqual({
        month: THIS_MONTH,
        cost: 2,
        requests: 1,
        unpricedRequests: 0,
        monthlyLimit: 20,
      })
    })

    it('hides everything from other people', async () => {
      expect(await request(eve, 'usage')).toMatchObject({ status: 404 })
      expect(await request(eve, 'mine')).toMatchObject({ status: 404 })
      expect(await request(null, 'usage')).toMatchObject({ status: 401 })
    })

    it('keeps the numbers of a person who left', async () => {
      await db().delete(schema.organizationMembers)
        .where(eq(schema.organizationMembers.userId, bob.id))

      const { payload } = await request(alice, 'usage')

      expect(payload.totals.cost).toBe(3)
      expect(payload.members[0]).toMatchObject({
        name: 'bob', role: null, cost: 2, monthlyLimit: null,
      })
    })
  })

  describe('limits', () => {
    it('is for owners and admins with a fresh code', async () => {
      const late = await createPerson('late', false)

      await db().insert(schema.organizationMembers).values({
        organizationId: acme, userId: late.id, role: 'admin',
      })

      expect(await setLimit(bob, 20)).toMatchObject({ status: 403 })
      expect(await setMemberLimit(bob, bob, null))
        .toMatchObject({ status: 403 })
      expect(await setLimit(eve, 20)).toMatchObject({ status: 404 })
      expect(await setLimit(late, 20)).toMatchObject({
        status: 403, payload: { code: ADMIN_STEP_UP_REQUIRED },
      })
      expect(await setLimit(adam, 20)).toMatchObject({ status: 200 })
    })

    it.each([0, -1, 0.001, 100_001, '20', undefined])(
      'refuses %s as a limit',
      async (limit) => {
        expect(await setLimit(alice, limit)).toMatchObject({ status: 400 })
      },
    )

    it.each([0.07, 12.5, 19.99, 4.35, 100_000])(
      'saves %s',
      async (limit) => {
        expect(await setLimit(alice, limit)).toMatchObject({ status: 200 })
      },
    )

    it('lets only an owner change the limit of an owner', async () => {
      expect(await setMemberLimit(adam, alice, 1))
        .toMatchObject({ status: 403 })
      expect(await setMemberLimit(alice, alice, 1))
        .toMatchObject({ status: 200 })
      expect(await setMemberLimit(alice, eve, 1))
        .toMatchObject({ status: 404 })
    })

    it('writes every change once, apart from the features', async () => {
      await setLimit(alice, 20)
      await setLimit(alice, 20)
      await setMemberLimit(adam, bob, 5)
      await setMemberLimit(adam, bob, 5)
      await setMemberLimit(adam, bob, null)
      await setMemberLimit(adam, bob, 'default')
      await setMemberLimit(adam, bob, 'default')
      await setLimit(alice, null)

      expect((await request(alice, 'history')).payload.events).toMatchObject([
        { action: 'limit-removed', amount: null, memberName: null },
        { action: 'member-limit-default', memberName: 'bob' },
        { action: 'member-limit-none', memberName: 'bob' },
        {
          action: 'member-limit-set',
          amount: 5,
          memberName: 'bob',
          actorName: 'adam',
        },
        { action: 'limit-set', amount: 20, actorName: 'alice' },
      ])
      expect((await request(alice, 'policyHistory')).payload.events)
        .toEqual([])
    })

    it('stops the keys of the organization at the limit', async () => {
      await setLimit(alice, 2)
      await spend(bob, 1.99)

      expect(await resolveOpenAiKey(bob)).toMatchObject({
        owner: { type: 'organization' },
      })

      await spend(bob, 0.01)

      await expect(resolveOpenAiKey(bob)).rejects.toMatchObject({
        status: 429, code: ORGANIZATION_LIMIT_REACHED_CODE,
      })
      expect(await resolveOpenAiKey(adam)).not.toBeNull()
    })

    it('starts again in the next month', async () => {
      await setLimit(alice, 2)
      await spend(bob, 5)
      await db().update(schema.keyUsageDaily)
        .set({ day: `${addUsageMonths(THIS_MONTH, -1)}-28` })

      expect(await resolveOpenAiKey(bob)).not.toBeNull()
    })

    it('counts only the organization itself', async () => {
      await setLimit(alice, 2)
      await spend(bob, 5, {}, other)

      expect(await resolveOpenAiKey(bob)).not.toBeNull()
    })

    it('follows the own limit of a member first', async () => {
      await setLimit(alice, 2)
      await spend(bob, 5)
      await setMemberLimit(alice, bob, 10)

      expect(await resolveOpenAiKey(bob)).not.toBeNull()

      await setMemberLimit(alice, bob, 5)

      await expect(resolveOpenAiKey(bob)).rejects.toThrow()

      await setMemberLimit(alice, bob, null)

      expect(await resolveOpenAiKey(bob)).not.toBeNull()

      await setMemberLimit(alice, bob, 'default')

      await expect(resolveOpenAiKey(bob)).rejects.toThrow()
    })

    it('does not stop what costs nothing or already runs', async () => {
      const scope = spaceKeyScope(bob.id, acme)

      await setLimit(alice, 2)
      await spend(bob, 5)

      expect(await resolveKey({
        db: db(), scope: withoutKeyLimit(scope), provider: 'openai',
      })).not.toBeNull()
      expect(await listAvailableKeys({ db: db(), scope }))
        .toMatchObject([{ provider: 'openai', reachedLimit: 2 }])
    })

    it('leaves the personal space and own keys alone', async () => {
      await db().insert(schema.keys).values([
        { userId: bob.id, provider: 'openai', apiKey: 'own' },
        { userId: bob.id, provider: 'anthropic', apiKey: 'own' },
      ] as (typeof schema.keys.$inferInsert)[])
      await db().update(schema.organizations)
        .set({ allowsMemberKeys: true })
        .where(eq(schema.organizations.id, acme))
      await setLimit(alice, 2)
      await spend(bob, 5)

      expect(await resolveKey({
        db: db(), scope: personalKeyScope(bob.id), provider: 'openai',
      })).toMatchObject({ owner: { type: 'user' } })
      expect(await resolveKey({
        db: db(),
        scope: spaceKeyScope(bob.id, acme),
        provider: 'anthropic',
      })).toMatchObject({ owner: { type: 'user' } })
      await expect(resolveOpenAiKey(bob)).rejects.toThrow()
    })

    it('stops a new chat before it is made', async () => {
      const scope = spaceKeyScope(bob.id, acme)

      await expect(assertSpaceHasKeys(scope)).resolves.toBeUndefined()

      await setLimit(alice, 2)
      await spend(bob, 5)

      await expect(assertSpaceHasKeys(scope)).rejects
        .toSatisfy(isLimitReachedError)
    })
  })

  describe('what goes', () => {
    it('adds a deleted account up without the person', async () => {
      await setMemberLimit(alice, adam, 5)
      await spend(adam, 1)
      await spend(bob, 2)
      await purgeUserOrganizations(db(), adam.id)
      await purgeUserOrganizations(db(), bob.id)

      expect(await rows()).toMatchObject([
        { userId: 0, cost: 3, requests: 2 },
      ])
      expect((await request(alice, 'usage')).payload.members[0])
        .toMatchObject({ userId: '0', name: null, email: null, cost: 3 })
      expect((await request(alice, 'history')).payload.events)
        .toMatchObject([{ memberName: null, amount: 5 }])
      expect(await db().select().from(schema.organizationPolicyEvents))
        .toMatchObject([{ memberUserId: null, actorUserId: alice.id }])
    })

    it('goes with the organization of the only member', async () => {
      const zoe = await createPerson('zoe')
      const solo = await createOrganization('solo', [[zoe, 'owner']])

      await spend(zoe, 1, {}, solo)
      await spend(bob, 1)
      await purgeUserOrganizations(db(), zoe.id)

      expect(await rows()).toMatchObject([{ payerId: acme }])
    })

    it('deletes old months and organizations that are gone', async () => {
      await spend(bob, 1)
      await spend(bob, 1, { model: 'old' })
      await spend(bob, 1, { model: 'kept' })
      await spend(bob, 1, {}, 9_999)
      await db().update(schema.keyUsageDaily)
        .set({ day: `${addUsageMonths(THIS_MONTH, -13)}-28` })
        .where(eq(schema.keyUsageDaily.model, 'old'))
      await db().update(schema.keyUsageDaily)
        .set({ day: `${addUsageMonths(THIS_MONTH, -12)}-01` })
        .where(eq(schema.keyUsageDaily.model, 'kept'))

      vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

      const { runOrganizationDataSweep } = await import(
        '~~/server/plugins/organization-data-sweep'
      )

      await runOrganizationDataSweep({
        controller: { cron: '0 * * * *', scheduledTime: Date.now() },
        db: db(),
        shipWideEvent: vi.fn(),
      })

      const saved = await rows()

      expect(saved.map(row => row.model).toSorted())
        .toEqual(['gpt-test', 'kept'])
      expect(saved.every(row => row.payerId === acme)).toBe(true)
    })
  })
})
