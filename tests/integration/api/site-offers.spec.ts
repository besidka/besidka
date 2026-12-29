import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { useRuntimeConfig } from '#app/nuxt'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import { readOfferTools } from '#shared/utils/site-offer-tools'
import { providers } from '~~/providers'
import * as schema from '~~/server/db/schema'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'
import {
  findKeyPayer,
  personalKeyScope,
} from '~~/server/utils/keys/resolver'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const HAIKU = 'claude-haiku-5-5'
const SONNET = 'claude-sonnet-5-6'
const SECRET = 'sk-site-secret-1234'
const NOW = new Date('2027-01-10T12:00:00Z')
const TOOLS = readOfferTools(null)
const LIMITS = {
  personDailyLimit: 0.5,
  networkDailyLimit: 1,
  siteDailyLimit: 2,
  totalLimit: 20,
  minimumAccountAgeDays: null,
  showsBanner: false,
}

const mocks = vi.hoisted(() => ({
  gatewayCatalog: vi.fn(async (): Promise<unknown[]> => []),
  cloudflareCatalog: vi.fn(async (): Promise<unknown[]> => []),
}))

vi.mock('~~/server/utils/gateways/catalog', async importOriginal => ({
  ...await importOriginal<object>(),
  getCachedGatewayCatalog: mocks.gatewayCatalog,
  getCachedCloudflareGatewayCatalog: mocks.cloudflareCatalog,
}))

const routes = {
  list: () => import('~~/server/api/v1/admin/free-access/index.get'),
  create: () => import('~~/server/api/v1/admin/free-access/index.post'),
  update: () => import('~~/server/api/v1/admin/free-access/[id]/index.put'),
  delete: () => import('~~/server/api/v1/admin/free-access/[id]/index.delete'),
  state: () => import('~~/server/api/v1/admin/free-access/[id]/state.put'),
  models: () => {
    return import('~~/server/api/v1/admin/free-access/models/[provider].get')
  },
  saveKey: () => {
    return import('~~/server/api/v1/admin/site-keys/[provider]/index.post')
  },
  deleteKey: () => {
    return import('~~/server/api/v1/admin/site-keys/[provider]/index.delete')
  },
  features: () => import('~~/server/api/v1/features/index.get'),
  gatewayModels: () => {
    return import('~~/server/api/v1/gateways/[gateway]/models.get')
  },
  settings: () => import('~~/server/api/v1/profiles/settings/index.patch'),
}

interface RequestOptions {
  params?: Record<string, string>
  body?: unknown
}

describe('offers of free models', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let viewer: number | null
  let admin: number
  let person: number

  function db() {
    return testDb.db
  }

  async function createPerson(
    { isAdmin = false, isSteppedUp = true } = {},
  ): Promise<number> {
    const id = await seedUser(db())

    await db().update(schema.users)
      .set({ email: `person-${id}@example.com`, twoFactorEnabled: true })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(NOW.getTime() + 365 * DAY_IN_MS),
      steppedUpAt: isSteppedUp ? new Date() : null,
    })

    if (isAdmin) {
      await db().insert(schema.userRoles).values({ userId: id, role: 'admin' })
    }

    return id
  }

  async function request(
    userId: number | null,
    route: keyof typeof routes,
    { body: value, params = {} }: RequestOptions = {},
  ): Promise<{ status: number, payload: any }> {
    viewer = userId

    const url = new URL('https://besidka.com/')
    const headers = new Headers({ 'content-type': 'application/json' })
    const body = value === undefined ? undefined : JSON.stringify(value)
    const method = body ? 'POST' : 'GET'
    const event = {
      method,
      context: { params, log: { set: () => undefined } },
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

  async function saveKey(provider = 'anthropic') {
    await request(admin, 'saveKey', {
      params: { provider }, body: { apiKey: SECRET },
    })
  }

  function toItems(models: string[]) {
    return models.map(model => ({ service: 'chat', model }))
  }

  async function createOffer(
    models: string[] = [HAIKU],
    input: Record<string, unknown> = {},
  ) {
    return await request(admin, 'create', {
      body: {
        provider: 'anthropic',
        startsOn: null,
        endsOn: null,
        items: toItems(models),
        tools: TOOLS,
        ...LIMITS,
        ...input,
      },
    })
  }

  async function setOpen(id: number, isOpen: boolean) {
    return await request(admin, 'state', {
      params: { id: String(id) }, body: { isOpen },
    })
  }

  async function openOffer(...input: Parameters<typeof createOffer>) {
    const { payload } = await createOffer(...input)

    await setOpen(payload.offer.id, true)

    return payload.offer.id as number
  }

  async function shownFreeModels(userId: number | null = admin) {
    return (await request(userId, 'features')).payload.freeModels
  }

  async function whoPays(modelId: string, provider = 'anthropic') {
    return await findPayer(modelId, provider)
      .then(payer => payer?.type ?? null)
  }

  async function findPayer(modelId = HAIKU, provider = 'anthropic') {
    return await findKeyPayer({
      scope: { ...personalKeyScope(person), siteService: 'chat' },
      provider: provider as 'anthropic',
      modelId,
    })
  }

  beforeEach(async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    previousCi = process.env.CI
    process.env.CI = ''
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    mocks.gatewayCatalog.mockResolvedValue([])
    mocks.cloudflareCatalog.mockResolvedValue([])
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { providers } }))
    Object.assign(useRuntimeConfig(), { encryptionKey: 'made-up' })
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
    vi.stubGlobal('useEncryptText', async (value: string) => btoa(value))
    vi.stubGlobal('useDecryptText', async (value: string) => atob(value))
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
    await saveKey()
  })

  afterEach(() => {
    vi.useRealTimers()
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  it('opens only what an admin chose, and only after the switch', async () => {
    const { payload } = await createOffer()

    expect(payload.offer).toMatchObject({
      provider: 'anthropic', isOpen: false, items: toItems([HAIKU]),
    })
    expect(await whoPays(HAIKU)).toBeNull()
    expect(await shownFreeModels()).toEqual({})

    await setOpen(payload.offer.id, true)

    expect(await whoPays(HAIKU)).toBe('site')
    expect(await whoPays(SONNET)).toBeNull()
    expect(await shownFreeModels()).toEqual({ chat: [HAIKU] })
  })

  it('stops at once, also while the page still shows the offer', async () => {
    const id = await openOffer()
    const shownBefore = new Map(kvValues)

    await setOpen(id, false)

    expect(await shownFreeModels()).toEqual({})

    kvValues = shownBefore

    expect(await shownFreeModels()).toEqual({})
    expect(await whoPays(HAIKU)).toBeNull()
  })

  it('stops and deletes also while the feature is off', async () => {
    const id = await openOffer()

    await db().insert(schema.featureFlagRules).values({
      flag: 'free-access', enabled: false, rolloutBps: 0, salt: 'salt',
    })
    kvValues.clear()

    expect((await createOffer()).status).toBe(409)
    expect((await setOpen(id, false)).status).toBe(200)
    expect((await setOpen(id, true)).status).toBe(409)
    expect((await request(admin, 'delete', { params: { id: String(id) } }))
      .status).toBe(200)
    expect(await db().select().from(schema.siteOffers)).toEqual([])
    expect(await db().select().from(schema.siteOfferItems)).toEqual([])
  })

  it('opens and closes by itself on its days in UTC', async () => {
    await openOffer([HAIKU], { startsOn: '2027-01-12', endsOn: '2027-01-14' })

    const days: Record<string, unknown[]> = {}

    for (const time of [
      '2027-01-11T23:59:59Z',
      '2027-01-12T00:00:00Z',
      '2027-01-14T23:59:59Z',
      '2027-01-15T00:00:00Z',
    ]) {
      vi.setSystemTime(new Date(time))
      days[time] = [await whoPays(HAIKU), await shownFreeModels()]
    }

    expect(days).toEqual({
      '2027-01-11T23:59:59Z': [null, {}],
      '2027-01-12T00:00:00Z': ['site', { chat: [HAIKU] }],
      '2027-01-14T23:59:59Z': ['site', { chat: [HAIKU] }],
      '2027-01-15T00:00:00Z': [null, {}],
    })
  })

  it('says until when a model is free and that its limit is used up', async () => {
    const id = await openOffer([HAIKU, SONNET], { endsOn: '2027-01-14' })

    await db().insert(schema.siteOfferSpending).values({
      offerId: id, period: '2027-01-10', cost: LIMITS.siteDailyLimit,
    })

    const { payload } = await request(admin, 'features')

    expect(payload).toMatchObject({
      freeModels: {},
      usedUpFreeModels: { chat: [HAIKU, SONNET] },
      freeModelEndDates: {
        chat: { [HAIKU]: '2027-01-14', [SONNET]: '2027-01-14' },
      },
    })

    vi.setSystemTime(new Date('2027-01-11T00:00:00Z'))

    expect(await shownFreeModels()).toEqual({ chat: [HAIKU, SONNET] })
  })

  it('announces an open offer on its days, without a used up model',
    async () => {
      const banners = async (userId = admin) => {
        return (await request(userId, 'features')).payload.freeModelBanners
      }
      const id = await openOffer([SONNET], {
        showsBanner: true, startsOn: '2027-01-10', endsOn: '2027-01-11',
      })

      await openOffer([HAIKU])

      const banner = {
        offerId: id,
        startsOn: '2027-01-10',
        endsOn: '2027-01-11',
        modelKeys: [SONNET],
      }

      expect(await banners()).toEqual([banner])
      expect(await banners(person)).toEqual([])

      await db().insert(schema.siteOfferSpending).values({
        offerId: id, period: '2027-01-10', cost: LIMITS.siteDailyLimit,
      })

      expect(await banners()).toEqual([])

      vi.setSystemTime(new Date('2027-01-11T23:59:59Z'))
      expect(await banners()).toEqual([banner])

      await db().insert(schema.siteOfferSpending).values({
        offerId: id, period: 'total', cost: LIMITS.totalLimit,
      })
      expect(await banners()).toEqual([])
      await db().delete(schema.siteOfferSpending)

      vi.setSystemTime(new Date('2027-01-12T00:00:00Z'))
      expect(await banners()).toEqual([])
    })

  it('remembers a closed banner on the account, by the offer', async () => {
    const first = await openOffer([HAIKU], { showsBanner: true })
    const second = await openOffer([SONNET], { showsBanner: true })
    const dismiss = async (userId: number, id: number) => {
      return await request(userId, 'settings', {
        body: { dismissOfferIds: [id] },
      })
    }

    await dismiss(admin, second)

    expect((await dismiss(admin, first)).payload)
      .toEqual({ dismissedOfferIds: [first, second] })
    expect((await dismiss(admin, 999)).payload)
      .toEqual({ dismissedOfferIds: [first, second] })
    expect((await dismiss(person, first)).status).toBe(404)

    await request(admin, 'delete', { params: { id: String(first) } })

    expect((await dismiss(admin, second)).payload)
      .toEqual({ dismissedOfferIds: [second] })
  })

  it('does not open an offer that has ended or has no paying key', async () => {
    const ended = await createOffer([HAIKU], { endsOn: '2027-01-09' })
    const { payload } = await createOffer()

    expect(await setOpen(ended.payload.offer.id, true)).toMatchObject({
      status: 409, payload: { message: 'This offer has ended' },
    })

    await request(admin, 'deleteKey', { params: { provider: 'anthropic' } })

    expect((await setOpen(payload.offer.id, true)).status).toBe(409)
  })

  it('does not open an offer without limits or with a spent total',
    async () => {
      const { payload } = await createOffer()
      const { id } = payload.offer

      for (const limit of ['totalLimit', 'networkDailyLimit'] as const) {
        await db().update(schema.siteOffers).set({ [limit]: null })

        expect(await setOpen(id, true)).toMatchObject({
          status: 409,
          payload: { message: 'This offer has no spending limits' },
        })

        await db().update(schema.siteOffers).set({ [limit]: 20 })
      }

      await db().insert(schema.siteOfferSpending)
        .values({ offerId: id, period: 'total', cost: 20 })

      expect(await setOpen(id, true)).toMatchObject({
        status: 409, payload: { message: 'The total of this offer is spent' },
      })

      await db().update(schema.siteOffers).set({ totalLimit: 21 })

      expect((await setOpen(id, true)).status).toBe(200)
    })

  it('warns the owner again only after a change of the limits', async () => {
    const id = await openOffer()

    await db().insert(schema.siteOfferSpending).values({
      offerId: id, period: 'total', cost: 17, alertedAt: NOW,
    })

    const save = async (input: Record<string, unknown>) => {
      await request(admin, 'update', {
        params: { id: String(id) },
        body: {
          startsOn: null,
          endsOn: null,
          items: toItems([HAIKU]),
          tools: TOOLS,
          ...LIMITS,
          ...input,
        },
      })

      const [row] = await db().select().from(schema.siteOfferSpending)

      return row!.alertedAt
    }

    expect(await save({ endsOn: '2027-02-01' })).toEqual(NOW)
    expect(await save({ totalLimit: 40 })).toBeNull()
  })

  it('deletes the spending of an offer with it, but not the usage of people',
    async () => {
      const id = await openOffer()

      await db().insert(schema.siteOfferSpending)
        .values({ offerId: id, period: 'total', cost: 1 })
      await db().insert(schema.siteUsageReservations).values({
        offerId: id,
        userId: person,
        day: '2027-01-10',
        feature: 'chat',
        provider: 'anthropic',
        model: HAIKU,
        cost: 0.01,
        expiresAt: NOW,
      })
      await db().insert(schema.siteUsageMarks).values({
        offerId: id, day: '2027-01-10', kind: 'network', mark: 'ab', cost: 1,
      })
      await request(admin, 'delete', { params: { id: String(id) } })

      expect(await db().select().from(schema.siteOfferSpending)).toEqual([])
      expect(await db().select().from(schema.siteUsageReservations))
        .toEqual([])
      expect(await db().select().from(schema.siteUsageMarks)).toEqual([])
    })

  it('shows an offer for older accounts only to them', async () => {
    await openOffer([HAIKU], { minimumAccountAgeDays: 7 })
    await openOffer([SONNET])

    expect(await shownFreeModels()).toEqual({ chat: [SONNET] })

    await db().update(schema.users)
      .set({ createdAt: new Date(NOW.getTime() - 7 * DAY_IN_MS) })

    expect(await shownFreeModels()).toEqual({ chat: [HAIKU, SONNET] })
  })

  it('shows nothing free for an email that is not verified', async () => {
    await openOffer()
    await db().insert(schema.featureGrants)
      .values({ userId: person, flag: 'free-access', effect: 'allow' })

    expect(await shownFreeModels(person)).toEqual({ chat: [HAIKU] })

    await db().update(schema.users).set({ emailVerified: false })
      .where(eq(schema.users.id, person))

    expect(await shownFreeModels(person)).toEqual({})
  })

  it('needs the paid tier of a Gemini key', async () => {
    await saveKey('google')

    const { payload } = await createOffer(
      ['gemini-3.5-flash-lite'],
      { provider: 'google' },
    )

    expect((await setOpen(payload.offer.id, true)).status).toBe(409)
    expect((await request(admin, 'list')).payload.payingProviders)
      .toEqual(['anthropic'])
  })

  it('shows nothing free once the key of the site is deleted', async () => {
    await openOffer()
    await request(admin, 'deleteKey', { params: { provider: 'anthropic' } })

    expect(await shownFreeModels()).toEqual({})
    expect(await whoPays(HAIKU)).toBeNull()

    await saveKey()

    expect(await shownFreeModels()).toEqual({ chat: [HAIKU] })
  })

  it('keeps the order of the admin', async () => {
    const id = await openOffer([SONNET, HAIKU])

    expect(await shownFreeModels()).toEqual({ chat: [SONNET, HAIKU] })

    await request(admin, 'update', {
      params: { id: String(id) },
      body: {
        startsOn: null,
        endsOn: null,
        items: toItems([HAIKU, SONNET]),
        tools: TOOLS,
        ...LIMITS,
      },
    })

    expect(await shownFreeModels()).toEqual({ chat: [HAIKU, SONNET] })
  })

  it('switches a tool of one offer for the server and the page', async () => {
    const readOff = async () => {
      const { payload } = await request(admin, 'features')
      const payer = await findPayer()

      expect([...payer!.offOfferTools].sort())
        .toEqual([...payload.freeModelOffTools[HAIKU]].sort())

      return payload.freeModelOffTools as Record<
        string,
        OrganizationFeatureGroupKey[]
      >
    }
    const id = await openOffer()

    await openOffer([SONNET])

    const before = await readOff()

    expect(before[HAIKU]).toEqual(expect.arrayContaining([
      'connectors', 'google', 'high-reasoning', 'web-search', 'code-execution',
    ]))
    expect(before[HAIKU]).not.toContain('skills')

    await request(admin, 'update', {
      params: { id: String(id) },
      body: {
        startsOn: null,
        endsOn: null,
        items: toItems([HAIKU]),
        tools: { ...TOOLS, connectors: true, skills: false },
        ...LIMITS,
      },
    })

    const after = await readOff()

    expect(after[HAIKU]).toContain('skills')
    expect(after[HAIKU]).not.toContain('connectors')
    expect(after[SONNET]).toEqual(before[SONNET])
  })

  it('reads an offer from before the switches, and a locked one, as off',
    async () => {
      const id = await openOffer()

      for (const tools of [null, { 'web-search': true }]) {
        await db().update(schema.siteOffers).set({ tools })
          .where(eq(schema.siteOffers.id, id))

        expect((await request(admin, 'list')).payload.offers[0].tools)
          .toEqual(TOOLS)
        expect((await findPayer())!.offOfferTools.has('web-search')).toBe(true)
      }
    })

  it('never opens a stopped offer when an old page saves it', async () => {
    const id = await openOffer()

    await setOpen(id, false)
    await request(admin, 'update', {
      params: { id: String(id) },
      body: {
        startsOn: null,
        endsOn: null,
        items: toItems([SONNET]),
        tools: TOOLS,
        ...LIMITS,
      },
    })

    expect((await request(admin, 'list')).payload.offers).toEqual([
      expect.objectContaining({ id, isOpen: false, items: toItems([SONNET]) }),
    ])
    expect((await request(admin, 'update', {
      params: { id: String(id) },
      body: {
        startsOn: null,
        endsOn: null,
        items: toItems([SONNET]),
        tools: TOOLS,
        ...LIMITS,
        isOpen: true,
      },
    })).status).toBe(400)
  })

  it.each([
    ['a model of another provider', ['gpt-5.4-mini'], {}],
    ['an unknown model', ['claude-of-tomorrow'], {}],
    ['no model', [], {}],
    ['a model twice', [HAIKU, HAIKU], {}],
    ['a last day before the first one', [HAIKU], {
      startsOn: '2027-01-12', endsOn: '2027-01-11',
    }],
    ['a day that does not exist', [HAIKU], { startsOn: '2027-02-30' }],
    ['a service that is not ready', [], {
      items: [{ service: 'images', model: HAIKU }],
    }],
    ['a search key', [''], { provider: 'brave' }],
    ['no switches', [HAIKU], { tools: undefined }],
    ['a list without a switch', [HAIKU], { tools: { connectors: true } }],
    ['a switch that is no part of an offer', [HAIKU], {
      tools: { ...TOOLS, 'voice-chat': true },
    }],
    ['a tool that has its own price', [HAIKU], {
      tools: { ...TOOLS, 'web-search': true },
    }],
    ['no total', [HAIKU], { totalLimit: null }],
    ['no limit for a network', [HAIKU], { networkDailyLimit: undefined }],
    ['a network limit that no message fits in', [HAIKU], {
      networkDailyLimit: 0.01,
    }],
    ['an account age of zero', [HAIKU], { minimumAccountAgeDays: 0 }],
    ['half a day', [HAIKU], { minimumAccountAgeDays: 0.5 }],
    ['an account age above a year', [HAIKU], { minimumAccountAgeDays: 366 }],
    ['a limit that no message fits in', [HAIKU], { personDailyLimit: 0.01 }],
    ['a limit too low for one of the models', [HAIKU, SONNET], {
      personDailyLimit: 0.05,
    }],
    ['a limit above the highest one', [HAIKU], { totalLimit: 10_001 }],
    ['Run code', [HAIKU], { tools: { ...TOOLS, 'code-execution': true } }],
  ])('refuses %s', async (_name, models, input) => {
    expect((await createOffer(models, input)).status).toBe(400)
    expect(await db().select().from(schema.siteOffers)).toEqual([])
  })

  it('takes a gateway model only with a known price', async () => {
    mocks.gatewayCatalog.mockResolvedValue([
      {
        id: 'anthropic/claude-haiku',
        name: 'Claude Haiku',
        pricing: { input: '0.000001', output: '0.000005' },
        modalities: { input: ['text'], output: ['text'] },
        hasAnswerLimit: true,
        toolCall: true,
      },
      {
        id: 'google/lyria-4',
        name: 'Lyria 4',
        pricing: { input: '0', output: '0', request: '0.1' },
        modalities: { input: ['text'], output: ['text', 'audio'] },
        hasAnswerLimit: true,
        toolCall: true,
      },
      {
        id: 'perplexity/sonar-pro',
        name: 'Sonar Pro',
        pricing: { input: '0.000003', output: '0.000015' },
        modalities: { input: ['text'], output: ['text'] },
        hasAnswerLimit: true,
        toolCall: true,
      },
      {
        id: 'openrouter/auto',
        name: 'Auto Router',
        pricing: { input: '-1', output: '-1' },
        hasAnswerLimit: true,
        toolCall: true,
      },
      { id: 'vendor/secret', name: 'No price', toolCall: true },
      {
        id: 'vendor/several-prices',
        name: 'Several prices',
        pricing: {
          input: '0.000001', output: '0.000005', variesByProvider: true,
        },
        modalities: { input: ['text'], output: ['text'] },
        hasAnswerLimit: true,
        toolCall: true,
      },
    ])
    await saveKey('openrouter')

    const { payload } = await request(admin, 'models', {
      params: { provider: 'openrouter' },
    })

    expect(payload.models).toEqual([{
      id: 'anthropic/claude-haiku',
      name: 'Claude Haiku',
      inputPrice: '$1.00',
      outputPrice: '$5.00',
      priceTier: expect.any(String),
      messageHold: 0.14,
      isAlwaysHighReasoning: false,
    }])

    for (const model of [
      'google/lyria-4',
      'perplexity/sonar-pro',
      'openrouter/auto',
      'vendor/secret',
      'vendor/several-prices',
    ]) {
      expect((await createOffer([model], { provider: 'openrouter' })).status)
        .toBe(400)
    }

    await openOffer(['anthropic/claude-haiku'], { provider: 'openrouter' })

    expect(await whoPays('anthropic/claude-haiku', 'openrouter')).toBe('site')
    expect(await whoPays(HAIKU)).toBeNull()
    expect(await shownFreeModels()).toEqual({
      chat: [JSON.stringify({
        source: 'gateway',
        gatewayId: 'openrouter',
        modelId: 'anthropic/claude-haiku',
      })],
    })
  })

  it('lists the Cloudflare models of the site account', async () => {
    expect((await request(admin, 'models', {
      params: { provider: 'cloudflare-gateway' },
    })).status).toBe(409)

    await request(admin, 'saveKey', {
      params: { provider: 'cloudflare-gateway' },
      body: { accountId: 'account-1', gatewayId: 'main', apiKey: SECRET },
    })
    await request(admin, 'models', {
      params: { provider: 'cloudflare-gateway' },
    })

    expect(mocks.cloudflareCatalog).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'account-1', apiKey: SECRET }),
      expect.anything(),
    )
  })

  it('lists only the free Cloudflare models without an own key', async () => {
    const models = ['@cf/free/model', '@cf/other/model'].map((id) => {
      return {
        id,
        name: id,
        pricing: { input: '0.0000002', output: '0.0000009' },
        modalities: { input: ['text'], output: ['text'] },
        contextLength: 24_000,
        maxOutputTokens: 4_096,
        hasAnswerLimit: true,
      }
    })

    function requestModels(userId: number) {
      return request(userId, 'gatewayModels', {
        params: { gateway: 'cloudflare' },
      })
    }

    mocks.cloudflareCatalog.mockResolvedValue(models)
    await request(admin, 'saveKey', {
      params: { provider: 'cloudflare-gateway' },
      body: { accountId: 'account-1', gatewayId: 'main', apiKey: SECRET },
    })
    expect((await requestModels(admin)).status).toBe(401)

    const id = await openOffer(['@cf/free/model'], {
      provider: 'cloudflare-gateway',
    })

    expect(await requestModels(admin)).toEqual({
      status: 200,
      payload: { gateway: 'cloudflare', models: [models[0]], isFreeOnly: true },
    })
    expect((await requestModels(person)).status).toBe(401)

    mocks.cloudflareCatalog.mockRejectedValue(new Error('account-1 is down'))

    const failure = await requestModels(admin)

    expect(failure.status).toBe(502)
    expect(JSON.stringify(failure.payload)).not.toContain('account-1')

    await setOpen(id, false)
    expect((await requestModels(admin)).status).toBe(401)
  })

  it('says so when a gateway does not answer', async () => {
    mocks.gatewayCatalog.mockRejectedValue(new Error('down'))

    expect((await request(admin, 'models', {
      params: { provider: 'vercel-gateway' },
    })).status).toBe(502)
  })

  it('records each change with what was free before and after', async () => {
    const id = await openOffer()

    await request(admin, 'update', {
      params: { id: String(id) },
      body: {
        startsOn: null,
        endsOn: '2027-01-31',
        items: toItems([SONNET]),
        tools: { ...TOOLS, 'skills': false, 'high-reasoning': true },
        ...LIMITS,
        totalLimit: 30,
      },
    })
    await setOpen(id, false)
    await request(admin, 'delete', { params: { id: String(id) } })

    const rows = await db().select().from(schema.featureAuditLog)
      .where(eq(schema.featureAuditLog.action, 'site-offer.set'))

    expect(rows.map(({ actorUserId, after }) => ({ actorUserId, ...after })))
      .toMatchObject([
        {
          change: 'created',
          id,
          isOpen: false,
          models: [HAIKU],
          tools: ['artifacts', 'documents', 'skills', 'memory'],
          ...LIMITS,
        },
        { change: 'opened', id, isOpen: true, models: [HAIKU] },
        {
          change: 'changed',
          id,
          endsOn: '2027-01-31',
          totalLimit: 30,
          models: [SONNET],
          tools: ['artifacts', 'documents', 'high-reasoning', 'memory'],
        },
        { change: 'stopped', id, isOpen: false, models: [SONNET] },
        { change: 'deleted', id, provider: 'anthropic' },
      ].map(change => ({ actorUserId: admin, ...change })))
    expect(JSON.stringify(rows)).not.toContain(SECRET)
  })

  it('answers nobody but an admin with a fresh code', async () => {
    const lateAdmin = await createPerson({ isAdmin: true, isSteppedUp: false })
    const id = await openOffer()

    for (const route of ['list', 'create', 'update', 'delete', 'state',
      'models'] as const) {
      expect((await request(person, route, {
        params: { id: String(id), provider: 'openrouter' },
        ...(['list', 'models'].includes(route) ? {} : { body: {} }),
      })).status, route).toBe(404)
    }

    expect(await request(lateAdmin, 'state', {
      params: { id: String(id) }, body: { isOpen: false },
    })).toMatchObject({
      status: 403, payload: { code: ADMIN_STEP_UP_REQUIRED },
    })
    expect(await whoPays(HAIKU)).toBe('site')
  })

  it('shows nothing to people without the feature', async () => {
    await openOffer()

    expect(await shownFreeModels(person)).toEqual({})
    expect(await shownFreeModels(null)).toEqual({})
  })

  it('tells a page which organizations let the site pay', async () => {
    for (const allowsSiteKeys of [true, false, null]) {
      const [organization] = await db().insert(schema.organizations)
        .values({
          name: `Acme ${allowsSiteKeys}`,
          slug: `acme-${allowsSiteKeys}`,
          allowsSiteKeys,
        })
        .returning()

      await db().insert(schema.organizationMembers).values({
        organizationId: organization!.id, userId: admin, role: 'owner',
      })
    }

    const { spaces } = (await request(admin, 'features')).payload as {
      spaces: { name: string, allowsFreeModels: boolean }[]
    }

    expect(Object.fromEntries(spaces.map((space) => {
      return [space.name, space.allowsFreeModels]
    }))).toEqual({ 'Acme true': true, 'Acme false': false, 'Acme null': false })
  })
})
