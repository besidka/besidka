import { useRuntimeConfig } from '#app/nuxt'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FreeAccessService } from '#shared/utils/free-access'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { toUsageDay } from '#shared/utils/key-usage'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import * as schema from '~~/server/db/schema'
import { readKeyOwnerType } from '~~/server/utils/keys/owner-copy'
import {
  hasSiteKeyInSpace,
  isGeminiKeyPaidTier,
  listAvailableKeys,
  organizationKeyScope,
  pinKeyScope,
  readApiKey,
  readApiKeyToEndWork,
  resolveKey,
  spaceKeyScope,
  withKeyFeature,
} from '~~/server/utils/keys/resolver'
import { withSiteKeys } from '~~/server/utils/site/free-access'
import { assertToolsOnSiteKey } from '~~/server/utils/site/free-access-tools'
import { assertSpaceHasKeys } from '~~/server/utils/spaces/keys'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const MODEL = 'claude-haiku-4-5'
const OTHER_MODEL = 'claude-opus-4-5'
const DAY_IN_MS = 24 * 60 * 60 * 1000

interface OfferOptions {
  provider?: SiteKeyProviderId
  isOpen?: boolean
  startsOn?: string | null
  endsOn?: string | null
  totalLimit?: number | null
  networkDailyLimit?: number | null
  minimumAccountAgeDays?: number
  items?: Array<{ service: FreeAccessService, model: string }>
}

interface OrganizationOptions {
  allowsMemberKeys?: boolean
  allowsSiteKeys?: boolean | null
  hasKey?: boolean
  isHidden?: boolean
}

type SiteKeysEvent = Parameters<typeof withSiteKeys>[0]

function daysFromNow(days: number): string {
  return toUsageDay(new Date(Date.now() + days * DAY_IN_MS))
}

describe('the site as the last payer', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

  function db() {
    return testDb.db
  }

  function siteScope(
    organizationId: number | null = null,
    service: FreeAccessService = 'chat',
  ): KeyScope {
    return {
      ...spaceKeyScope(userId, organizationId, 'chat'),
      siteService: service,
    }
  }

  async function saveSiteKey(
    provider: SiteKeyProviderId = 'anthropic',
    paidTierConfirmedAt: Date | null = null,
  ) {
    await db().insert(schema.siteKeys)
      .values({ provider, apiKey: `site-${provider}`, paidTierConfirmedAt })
  }

  async function saveOwnKey(provider: SiteKeyProviderId = 'anthropic') {
    await db().insert(schema.keys)
      .values({ userId, provider, apiKey: `own-${provider}` })
  }

  async function createOffer(options: OfferOptions = {}): Promise<number> {
    const [offer] = await db().insert(schema.siteOffers).values({
      provider: options.provider ?? 'anthropic',
      isOpen: options.isOpen ?? true,
      startsOn: options.startsOn ?? null,
      endsOn: options.endsOn ?? null,
      personDailyLimit: 0.05,
      networkDailyLimit: options.networkDailyLimit === undefined
        ? 0.5
        : options.networkDailyLimit,
      minimumAccountAgeDays: options.minimumAccountAgeDays,
      siteDailyLimit: 2,
      totalLimit: options.totalLimit === undefined ? 20 : options.totalLimit,
    }).returning()

    for (const item of options.items ?? [{ service: 'chat', model: MODEL }]) {
      await db().insert(schema.siteOfferItems)
        .values({ offerId: offer!.id, ...item })
    }

    return offer!.id
  }

  async function createOrganization(
    options: OrganizationOptions = {},
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations).values({
      name: 'Acme',
      slug: 'acme',
      allowsMemberKeys: options.allowsMemberKeys ?? null,
      allowsSiteKeys: options.allowsSiteKeys === undefined
        ? true
        : options.allowsSiteKeys,
      providerRules: options.isHidden ? { anthropic: 'off' } : null,
    }).returning()

    await db().insert(schema.organizationMembers).values({
      organizationId: organization!.id, userId, role: 'member',
    })

    if (options.hasKey) {
      await db().insert(schema.organizationKeys).values({
        organizationId: organization!.id,
        provider: 'anthropic',
        apiKey: 'organization-anthropic',
      })
    }

    return organization!.id
  }

  function read(scope: KeyScope, modelId: string | undefined = MODEL) {
    return readApiKey({ scope, provider: 'anthropic', modelId })
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useDecryptText', async (value: string) => value)
    vi.stubGlobal('useKV', () => ({ get: async () => null, put: vi.fn() }))
    vi.stubGlobal('useAnalytics', () => undefined)
    userId = await seedUser(db())
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  it('pays when nobody else does, and names the offer', async () => {
    await saveSiteKey()

    const offerId = await createOffer()
    const key = await resolveKey({
      scope: siteScope(), provider: 'anthropic', modelId: MODEL,
    })

    expect(key).toMatchObject({
      provider: 'anthropic', kind: 'model', owner: { type: 'site', id: offerId },
    })
    expect(await key!.decrypt()).toBe('site-anthropic')
  })

  it.each([
    ['personal, own key', null, true, 'own-anthropic'],
    ['personal, no key', null, false, 'site-anthropic'],
    ['organization key', { hasKey: true }, true, 'organization-anthropic'],
    ['member key allowed', { allowsMemberKeys: true }, true, 'own-anthropic'],
    ['member key not allowed', {}, true, 'site-anthropic'],
    ['nobody has a key', {}, false, 'site-anthropic'],
    ['switch off', { allowsSiteKeys: false }, false, null],
    ['switch never touched', { allowsSiteKeys: null }, false, null],
    ['provider hidden', { isHidden: true }, false, null],
    [
      'provider hidden, everything saved',
      { isHidden: true, hasKey: true, allowsMemberKeys: true },
      true,
      null,
    ],
  ] as const)('%s', async (_name, organization, hasOwnKey, expected) => {
    await saveSiteKey()
    await createOffer()

    if (hasOwnKey) {
      await saveOwnKey()
    }

    const spaceId = organization
      ? await createOrganization(organization)
      : null

    expect(await read(siteScope(spaceId))).toBe(expected)
  })

  it('answers exactly as before without the service in the scope',
    async () => {
      await saveSiteKey()
      await createOffer()

      const spaceId = await createOrganization({ allowsMemberKeys: true })

      for (const organizationId of [null, spaceId]) {
        const scope = spaceKeyScope(userId, organizationId, 'chat')

        expect(await read(scope)).toBeNull()
        expect(await readKeyOwnerType(scope, 'anthropic', MODEL))
          .toBe(organizationId === null ? 'user' : 'organization')
      }

      await saveOwnKey()

      for (const organizationId of [null, spaceId]) {
        expect(await read(spaceKeyScope(userId, organizationId)))
          .toBe('own-anthropic')
      }
    })

  it('pays for the exact pair of service and model alone', async () => {
    await saveSiteKey()
    await createOffer()

    const scope = siteScope()

    for (const modelId of [OTHER_MODEL, '', `${MODEL}-x`, 'CLAUDE-HAIKU-4-5']) {
      expect(await read(scope, modelId)).toBeNull()
    }

    expect(await readApiKey({ scope, provider: 'anthropic' })).toBeNull()
    expect(await readApiKey({
      scope, provider: 'openai', modelId: MODEL,
    })).toBeNull()

    for (const service of [
      'web-search', 'dictation', 'read-aloud', 'images', 'voice-chat', 'research',
    ] as const) {
      expect(await read(siteScope(null, service))).toBeNull()
    }
  })

  it('does not mix the lists of two offers', async () => {
    await saveSiteKey()
    await saveSiteKey('openai')
    await createOffer({ items: [{ service: 'research', model: OTHER_MODEL }] })
    await createOffer({
      provider: 'openai', items: [{ service: 'chat', model: OTHER_MODEL }],
    })
    await createOffer({ isOpen: false })

    expect(await read(siteScope())).toBeNull()
    expect(await read(siteScope(), OTHER_MODEL)).toBeNull()
  })

  it.each([
    ['no dates', null, null, true],
    ['today alone', daysFromNow(0), daysFromNow(0), true],
    ['starts tomorrow', daysFromNow(1), null, false],
    ['ended yesterday', null, daysFromNow(-1), false],
  ] as const)('counts the days: %s', async (_name, startsOn, endsOn, isPaid) => {
    await saveSiteKey()
    await createOffer({ startsOn, endsOn })

    expect(await read(siteScope())).toBe(isPaid ? 'site-anthropic' : null)
  })

  it('stops at once with the offer, its item or its key', async () => {
    const { siteKeys, siteOfferItems, siteOffers } = schema

    await saveSiteKey()
    await createOffer()
    await db().update(siteOffers).set({ isOpen: false })

    expect(await read(siteScope())).toBeNull()

    await db().update(siteOffers).set({ isOpen: true })
    await db().delete(siteOfferItems)

    expect(await read(siteScope())).toBeNull()

    await createOffer()
    await db().delete(siteKeys)

    expect(await read(siteScope())).toBeNull()
  })

  it.each([{ totalLimit: null }, { networkDailyLimit: null }])(
    'pays nothing for an open offer without all limits: %j',
    async (limits) => {
      await saveSiteKey()
      await createOffer(limits)

      expect(await read(siteScope())).toBeNull()
    },
  )

  it('pays only for an account with a verified email', async () => {
    await saveSiteKey()
    await createOffer()

    const spaceId = await createOrganization()

    await db().update(schema.users).set({ emailVerified: false })
      .where(eq(schema.users.id, userId))

    for (const organizationId of [null, spaceId]) {
      expect(await read(siteScope(organizationId))).toBeNull()
    }

    expect(await hasSiteKeyInSpace({ scope: siteScope(spaceId) })).toBe(false)
  })

  it.each([
    ['new', 0, null],
    ['a minute too young', 3 * DAY_IN_MS - 60_000, null],
    ['old enough', 3 * DAY_IN_MS + 60_000, 'site-anthropic'],
  ] as const)(
    'asks for an older account when the offer does: %s',
    async (_name, age, expected) => {
      await saveSiteKey()
      await createOffer({ minimumAccountAgeDays: 3 })

      const spaceId = await createOrganization()

      await db().update(schema.users)
        .set({ createdAt: new Date(Date.now() - age) })
        .where(eq(schema.users.id, userId))

      expect(await read(siteScope())).toBe(expected)
      expect(await hasSiteKeyInSpace({ scope: siteScope(spaceId) }))
        .toBe(expected !== null)
    },
  )

  it('uses a Gemini key only after its paid plan is confirmed', async () => {
    const input = {
      scope: siteScope(), provider: 'google', modelId: MODEL,
    } as const

    await saveSiteKey('google')
    await createOffer({ provider: 'google' })

    expect(await readApiKey(input)).toBeNull()

    await db().update(schema.siteKeys)
      .set({ paidTierConfirmedAt: new Date() })

    expect(await readApiKey(input)).toBe('site-google')
    expect(await isGeminiKeyPaidTier(input)).toBe(true)
    expect(await isGeminiKeyPaidTier({ scope: input.scope })).toBe(false)
  })

  it('pays for a search without a model', async () => {
    await saveSiteKey('exa')
    await createOffer({
      provider: 'exa', items: [{ service: 'web-search', model: '' }],
    })

    expect(await readApiKey({
      scope: siteScope(null, 'web-search'), provider: 'exa',
    })).toBe('site-exa')
    expect(await readApiKey({ scope: siteScope(), provider: 'exa' }))
      .toBeNull()
  })

  it.each(['web_search', 'image_generation', 'code_execution'] as const)(
    'refuses %s, but not on an own key',
    async (tool) => {
      const input = {
        scope: siteScope(),
        provider: 'anthropic',
        modelId: MODEL,
        tools: [tool],
      } as const

      await saveSiteKey()
      await createOffer()
      await expect(resolveKey(input)).rejects.toMatchObject({ status: 400 })
      await saveOwnKey()

      expect(await readApiKey(input)).toBe('own-anthropic')
    },
  )

  it('offers no own key in an organization, which can forbid them', () => {
    const refuse = (organizationId: number | null) => {
      try {
        assertToolsOnSiteKey(siteScope(organizationId), ['web_search'])
      } catch (exception) {
        return JSON.stringify([
          (exception as Error).message, (exception as { fix?: string }).fix,
        ])
      }
    }

    expect(refuse(null)).toContain('use your own key')
    expect(refuse(1)).not.toContain('own key')
    expect(refuse(1)).toContain('choose another model')
  })

  it('gives other work of the same request no key of the site', async () => {
    await saveSiteKey()
    await createOffer()

    const spaceId = await createOrganization()

    for (const organizationId of [null, spaceId]) {
      expect(await read(withKeyFeature(siteScope(organizationId), 'memory')))
        .toBeNull()
    }

    expect(await read({
      ...organizationKeyScope(userId, spaceId), siteService: 'chat',
    })).toBeNull()
  })

  it('keeps the payer that a longer work started on', async () => {
    await saveSiteKey()
    await createOffer()

    expect(await read(pinKeyScope(siteScope(), { anthropic: 'user' })))
      .toBeNull()
    expect(await read(pinKeyScope(siteScope(), { anthropic: 'site' })))
      .toBe('site-anthropic')

    await saveOwnKey()

    expect(await read(pinKeyScope(siteScope(), { anthropic: 'site' })))
      .toBe('site-anthropic')
    expect(await readApiKeyToEndWork({
      userId, organizationId: null, provider: 'anthropic', ownerType: 'site',
    })).toBeNull()
  })

  it('stops for a removed member and a suspended organization', async () => {
    await saveSiteKey()
    await createOffer()

    const spaceId = await createOrganization()

    await db().update(schema.organizations).set({ suspendedAt: new Date() })

    expect(await read(siteScope(spaceId))).toBeNull()

    await db().update(schema.organizations).set({ suspendedAt: null })
    await db().delete(schema.organizationMembers)

    expect(await read(siteScope(spaceId))).toBeNull()
  })

  it('never lists the key of the site as a saved one', async () => {
    await saveSiteKey()
    await createOffer()

    expect(await listAvailableKeys({ scope: siteScope() })).toEqual([])
  })

  it('names the payer for the words of an error', async () => {
    await saveSiteKey()
    await createOffer()

    const read = (modelId: string) => {
      return readKeyOwnerType(siteScope(), 'anthropic', modelId)
    }

    expect(await read(MODEL)).toBe('site')
    expect(await read(OTHER_MODEL)).toBe('user')

    await saveOwnKey()

    expect(await read(MODEL)).toBe('user')
  })

  it('lets a chat start in an organization that has only free models',
    async () => {
      await saveSiteKey()

      const spaceId = await createOrganization()
      const scope = siteScope(spaceId)

      await expect(assertSpaceHasKeys(scope)).rejects.toThrow()

      await createOffer()
      await assertSpaceHasKeys(scope)
      await expect(assertSpaceHasKeys(spaceKeyScope(userId, spaceId)))
        .rejects.toThrow()

      await db().update(schema.organizations)
        .set({ providerRules: { anthropic: 'off' } })

      expect(await hasSiteKeyInSpace({ scope })).toBe(false)

      await db().update(schema.organizations)
        .set({ providerRules: null, allowsSiteKeys: false })

      expect(await hasSiteKeyInSpace({ scope })).toBe(false)
    })

  describe('withSiteKeys', () => {
    const logger = { set: vi.fn() }

    function openScope(organizationId: number | null = null) {
      vi.stubGlobal('useUserSession', async () => {
        return { user: { id: String(userId) } }
      })

      Object.assign(useRuntimeConfig(), { encryptionKey: 'made-up' })

      return withSiteKeys(
        {
          context: { log: logger },
          req: new Request('https://besidka.com', {
            headers: { 'cf-connecting-ip': '192.0.2.1' },
          }),
          headers: new Headers({ 'cf-connecting-ip': '192.0.2.1' }),
          node: { req: { headers: { 'cf-connecting-ip': '192.0.2.1' } } },
        } as unknown as SiteKeysEvent,
        spaceKeyScope(userId, organizationId, 'chat'),
        'chat',
        logger,
      )
    }

    it('returns the same scope to a person without the feature', async () => {
      const scope = spaceKeyScope(userId, null, 'chat')

      expect(await openScope()).toEqual(scope)
    })

    it('opens the service to a person with the feature', async () => {
      await db().insert(schema.featureGrants).values({
        userId, flag: FREE_ACCESS_FEATURE_KEY, effect: 'allow',
      })

      const scope = await openScope()

      expect(scope).toMatchObject({ siteService: 'chat' })
      expect(await scope.readSiteMarks!('2027-01-10')).toEqual({
        network: expect.stringMatching(/^[0-9a-f]{64}$/),
        mailbox: expect.stringMatching(/^[0-9a-f]{64}$/),
      })
      expect(JSON.stringify(scope)).not.toMatch(/192\.0\.2\.1|example/)
    })

    it('stays closed for an email that is not verified', async () => {
      await db().insert(schema.featureGrants).values({
        userId, flag: FREE_ACCESS_FEATURE_KEY, effect: 'allow',
      })
      await db().update(schema.users).set({ emailVerified: false })

      expect(await openScope()).not.toHaveProperty('siteService')
    })

    it('stays closed for an account that an admin turned it off for',
      async () => {
        await db().insert(schema.featureFlagRules).values({
          flag: FREE_ACCESS_FEATURE_KEY,
          enabled: true,
          rolloutBps: 10_000,
          salt: 'salt',
        })
        await db().insert(schema.userRoles).values({ userId, role: 'admin' })
        expect(await openScope()).toHaveProperty('siteService')

        await db().insert(schema.featureGrants).values({
          userId, flag: FREE_ACCESS_FEATURE_KEY, effect: 'deny',
        })
        expect(await openScope()).not.toHaveProperty('siteService')
      })

    it('stays closed when the flag cannot be read', async () => {
      vi.stubGlobal('useDb', () => {
        throw new Error('no database')
      })

      expect(await openScope()).not.toHaveProperty('siteService')
    })
  })
})
