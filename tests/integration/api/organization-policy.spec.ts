import type { OrganizationRole } from '#shared/utils/organizations'
import type { FeatureKey } from '#shared/utils/features/registry'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import { FEATURE_REGISTRY } from '#shared/utils/features/registry'
import {
  ORGANIZATION_ALLOWED_MODELS_LIMIT,
  ORGANIZATION_FEATURE_GROUPS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
  ORGANIZATION_FEATURE_OFF_CODE,
  ORGANIZATION_MODEL_OFF_CODE,
  getOrganizationFeatureGroupKey,
} from '#shared/utils/organization-features'
import { ORGANIZATION_SUSPENDED_CODE } from '#shared/utils/organizations'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { PERSONAL_GOOGLE_ONLY_CODE } from '~~/server/utils/google/route'
import {
  evaluateFeatureForEvent,
} from '~~/server/utils/features/context'
import {
  requireFeature,
  requireFeatureGroup,
} from '~~/server/utils/features/guards'
import {
  assertModelAllowed,
  getOffTools,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import {
  saveOrganizationTelemetry,
} from '~~/server/utils/organizations/telemetry/store'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const GATEWAY_KEY = JSON.stringify({
  source: 'gateway',
  gatewayId: 'openrouter',
  modelId: 'vendor/model',
})

const routes = {
  policy: () => {
    return import('~~/server/api/v1/organizations/[slug]/policy/index.get')
  },
  providers: () => {
    return import('~~/server/api/v1/organizations/[slug]/policy/providers.put')
  },
  history: () => {
    return import('~~/server/api/v1/organizations/[slug]/policy/history.get')
  },
  features: () => {
    return import('~~/server/api/v1/organizations/[slug]/policy/features.put')
  },
  models: () => {
    return import('~~/server/api/v1/organizations/[slug]/policy/models.put')
  },
  appearance: () => {
    return import('~~/server/api/v1/organizations/[slug]/appearance/index.put')
  },
  appearanceHistory: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/appearance/history.get'
    )
  },
  clientFeatures: () => import('~~/server/api/v1/features/index.get'),
  documents: () => import('~~/server/api/v1/documents/index.get'),
  chatConnectors: () => {
    return import('~~/server/api/v1/chats/[slug]/connectors/index.get')
  },
  chatBesidkaTools: () => {
    return import('~~/server/api/v1/chats/[slug]/besidka-tools/index.get')
  },
  googleFiles: () => {
    return import('~~/server/api/v1/google/drive/files/refresh.post')
  },
  googleSave: () => {
    return import('~~/server/api/v1/google/drive/saved-files/index.post')
  },
  runCodePermission: () => {
    return import(
      '~~/server/api/v1/code-execution/run-code-permission/index.get'
    )
  },
  blockRunCode: () => {
    return import(
      '~~/server/api/v1/code-execution/run-code-permission/index.put'
    )
  },
  projectSkills: () => {
    return import('~~/server/api/v1/projects/[id]/skills/index.put')
  },
  projectMemory: () => {
    return import('~~/server/api/v1/projects/[id]/memory/index.patch')
  },
  memoryRefresh: () => {
    return import('~~/server/api/v1/projects/[id]/memory/refresh.post')
  },
  memoryEntry: () => import('~~/server/api/v1/memory/entries/index.post'),
}

interface Person {
  id: number
}

interface RequestOptions {
  params?: Record<string, string>
  body?: unknown
  space?: number
}

/** Without what this build does not have yet. */
function flagsOfGroups(): FeatureKey[] {
  return (Object.keys(FEATURE_REGISTRY) as FeatureKey[]).filter((flag) => {
    return FEATURE_REGISTRY[flag].available
      && getOrganizationFeatureGroupKey(flag) !== null
  })
}

vi.mock('cloudflare:workers', () => ({ env: { DOC_RENDERER: {} } }))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

/** A person with a working connection, so only the policy can refuse. */
vi.mock('~~/server/utils/google/tokens', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/google/tokens')
    >(),
    requireGoogleAccessToken: vi.fn(async () => ({ accessToken: 'token' })),
    getGoogleAccessToken: vi.fn(async () => ({ status: 'reauthorize' })),
  }
})

describe('organization policy', () => {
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

  function db() {
    return testDb.db
  }

  async function createPerson(name: string, isSteppedUp = true) {
    const id = await seedUser(db())

    await db().update(schema.users)
      .set({
        name,
        email: `${name}@example.test`,
        twoFactorEnabled: true,
      })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: isSteppedUp ? new Date() : null,
    })
    await db().insert(schema.featureGrants).values(
      ['organizations' as const, ...flagsOfGroups()].map((flag) => {
        return { userId: id, flag, effect: 'allow' as const }
      }),
    )

    return { id }
  }

  async function createOrganization(
    slug: string,
    members: [Person, OrganizationRole][],
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug === 'acme' ? 'Acme' : 'Other', slug })
      .returning()

    for (const [person, role] of members) {
      await db().insert(schema.organizationMembers).values({
        organizationId: organization!.id, userId: person.id, role,
      })
    }

    return organization!.id
  }

  function createEvent(options: RequestOptions = {}) {
    const url = new URL('https://besidka.com/')
    const headers = new Headers({
      'content-type': 'application/json',
      'origin': url.origin,
      'sec-fetch-site': 'same-origin',
    })

    if (options.space !== undefined) {
      headers.set(SPACE_HEADER, String(options.space))
    }

    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)

    if (body) {
      headers.set('content-length', String(body.length))
    }

    const method = body ? 'POST' : 'GET'

    return {
      method,
      context: {
        params: { slug: 'acme', ...options.params },
        log: { set: vi.fn() },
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
      waitUntil: vi.fn(),
    } as any
  }

  async function settle(work: () => Promise<unknown>) {
    try {
      return { status: 200, payload: await work() as any }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return { status: failure.status, payload: failure as any }
    }
  }

  async function request(
    person: Person | null,
    route: keyof typeof routes,
    options: RequestOptions = {},
  ) {
    viewer = person
    kvValues.clear()

    const event = createEvent(options)

    vi.stubGlobal('useEvent', () => event)

    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    return await settle(() => handler(event))
  }

  function setFeature(person: Person, feature: string, state: string) {
    return request(person, 'features', { body: { feature, state } })
  }

  function setModels(person: Person, allowedModels: unknown) {
    return request(person, 'models', { body: { allowedModels } })
  }

  function setProviders(person: Person, providers: string[], isShown: boolean) {
    return request(person, 'providers', { body: { providers, isShown } })
  }

  function setHighestPrice(highestPrice: unknown) {
    return request(alice, 'models', {
      body: { allowedModels: null, highestPrice },
    })
  }

  function events() {
    return db().select().from(schema.organizationPolicyEvents)
  }

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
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
    await db().insert(schema.featureOptIns).values(
      flagsOfGroups()
        .filter(flag => FEATURE_REGISTRY[flag].optIn === 'required')
        .map(flag => ({ userId: bob.id, flag, optedInAt: new Date() })),
    )
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe('the colors of an organization', () => {
    const FOREST = { accent: 'emerald', neutral: 'zinc' }
    const BESIDKA = { accent: 'pink', neutral: 'stone' }

    function setColors(person: Person | null, body: unknown) {
      return request(person, 'appearance', { body })
    }

    async function getColors(person: Person) {
      const { payload } = await request(person, 'clientFeatures')
      const { colorTheme, areMemberColorsAllowed, colorMode } = payload.spaces
        .find((space: { slug: string }) => space.slug === 'acme')

      return { colorTheme, areMemberColorsAllowed, colorMode }
    }

    beforeEach(async () => {
      await db().insert(schema.featureGrants).values(
        [alice, adam, bob, eve].map(({ id }) => {
          return {
            userId: id,
            flag: 'ui.color-themes' as const,
            effect: 'allow' as const,
          }
        }),
      )
    })

    it('starts with the Besidka colors and the choice of members', async () => {
      expect(await getColors(bob)).toEqual({
        colorTheme: BESIDKA, areMemberColorsAllowed: true, colorMode: null,
      })
    })

    it('lets an owner and an admin change them, and writes who', async () => {
      await setColors(alice, { colorTheme: BESIDKA })
      await setColors(alice, { colorTheme: FOREST })
      await setColors(adam, { colorTheme: FOREST })
      await setColors(adam, { areMemberColorsAllowed: true })
      await setColors(adam, { areMemberColorsAllowed: false })

      expect(await getColors(bob)).toEqual({
        colorTheme: FOREST, areMemberColorsAllowed: false, colorMode: null,
      })

      await setColors(alice, { areMemberColorsAllowed: true })

      expect((await getColors(bob)).areMemberColorsAllowed).toBe(true)
      expect((await request(alice, 'appearanceHistory')).payload.events)
        .toMatchObject([
          { action: 'member-colors-on', colorTheme: null, actorName: 'alice' },
          { action: 'member-colors-off', colorTheme: null, actorName: 'adam' },
          {
            action: 'color-theme-set',
            colorTheme: FOREST,
            actorName: 'alice',
          },
        ])
      expect((await request(alice, 'history')).payload.events).toEqual([])
    })

    it('can have only light or only dark', async () => {
      await setColors(alice, { colorMode: null })
      await setColors(alice, { colorMode: 'light' })
      await setColors(adam, { colorMode: 'light' })

      expect((await getColors(bob)).colorMode).toBe('light')

      await setColors(adam, { colorMode: 'dark' })

      expect((await getColors(bob)).colorMode).toBe('dark')

      await db().update(schema.organizations)
        .set({ colorMode: 'neon' as 'dark' })
        .where(eq(schema.organizations.id, acme))

      expect((await getColors(bob)).colorMode).toBeNull()

      await setColors(alice, { colorMode: null })

      expect((await getColors(bob)).colorMode).toBeNull()
      expect((await request(alice, 'appearanceHistory')).payload.events)
        .toMatchObject([
          { action: 'color-mode-both', actorName: 'alice' },
          { action: 'color-mode-dark', actorName: 'adam' },
          { action: 'color-mode-light', actorName: 'alice' },
        ])
    })

    it('leaves the other organization as it is', async () => {
      await setColors(alice, { colorTheme: FOREST })
      await setColors(alice, { colorMode: 'dark' })

      const [row] = await db().select().from(schema.organizations)
        .where(eq(schema.organizations.id, other))

      expect(row).toMatchObject({
        colorTheme: null, memberColorsOff: null, colorMode: null,
      })
    })

    it('refuses a member, a stranger and a visitor', async () => {
      for (const [person, status] of [
        [bob, 403], [eve, 404], [null, 401],
      ] as const) {
        expect((await setColors(person, { colorTheme: FOREST })).status)
          .toBe(status)
        expect((await request(person, 'appearanceHistory')).status)
          .toBe(status)
      }

      expect(await events()).toEqual([])
    })

    it('asks for a fresh authenticator code', async () => {
      await db().update(schema.sessions)
        .set({ steppedUpAt: null })
        .where(eq(schema.sessions.userId, alice.id))

      expect((await setColors(alice, { colorTheme: FOREST })).status).toBe(403)
      expect(await events()).toEqual([])
    })

    it.each([
      {},
      { colorTheme: { accent: '#f0f', neutral: 'zinc' } },
      { colorTheme: { accent: 'crimson', neutral: 'zinc' } },
      { colorTheme: null },
      { areMemberColorsAllowed: 'no' },
      { colorMode: 'system' },
      { colorMode: 'both' },
      { colorMode: 'light', areMemberColorsAllowed: false },
      { colorTheme: FOREST, areMemberColorsAllowed: false },
      { colorTheme: FOREST, extra: true },
    ])('refuses the input %j', async (body) => {
      expect((await setColors(alice, body)).status).toBe(400)
      expect(await events()).toEqual([])
    })

    it('needs the feature of the color themes', async () => {
      await setColors(alice, { colorTheme: FOREST })
      await setColors(alice, { areMemberColorsAllowed: false })
      await setColors(alice, { colorMode: 'dark' })
      await db().delete(schema.featureGrants)
        .where(eq(schema.featureGrants.flag, 'ui.color-themes'))

      expect((await setColors(alice, { colorTheme: BESIDKA })).status)
        .toBe(404)
      expect((await request(alice, 'appearanceHistory')).status).toBe(404)
      expect(await getColors(bob)).toEqual({
        colorTheme: BESIDKA, areMemberColorsAllowed: true, colorMode: null,
      })
    })
  })

  describe('who can change it', () => {
    it('starts with everything allowed', async () => {
      const { payload } = await request(alice, 'policy')

      expect(payload.allowedModels).toBeNull()
      expect(payload.isPaidByOrganization).toBe(true)
      expect(Object.keys(payload.features))
        .toEqual([...ORGANIZATION_FEATURE_GROUP_KEYS])
      expect(new Set(Object.values(payload.features)))
        .toEqual(new Set(['allowed']))
    })

    it('lets an owner and an admin change it, and writes who', async () => {
      await setFeature(alice, 'google', 'off')
      await setFeature(adam, 'research', 'on')
      await setFeature(adam, 'google', 'allowed')
      await setModels(alice, ['claude-haiku-5-5', GATEWAY_KEY])

      expect((await request(alice, 'policy')).payload).toMatchObject({
        features: { google: 'allowed', research: 'on' },
        allowedModels: ['claude-haiku-5-5', GATEWAY_KEY],
      })
      expect((await request(alice, 'history')).payload.events).toMatchObject([
        { action: 'models-chosen', models: 2, actorName: 'alice' },
        { action: 'feature-allowed', feature: 'google', actorName: 'adam' },
        { action: 'feature-on', feature: 'research', actorName: 'adam' },
        { action: 'feature-off', feature: 'google', actorName: 'alice' },
      ])
    })

    it('writes no record for a change to the same state', async () => {
      await setFeature(alice, 'google', 'allowed')
      await setModels(alice, null)
      await setFeature(alice, 'google', 'off')
      await setFeature(adam, 'google', 'off')

      expect(await events()).toHaveLength(1)
    })

    it('refuses a member, a stranger and a visitor', async () => {
      for (const [person, status] of [
        [bob, 403], [eve, 404], [null, 401],
      ] as const) {
        expect((await request(person, 'policy')).status).toBe(status)
        expect((await request(person, 'history')).status).toBe(status)
        expect((await request(person, 'features', {
          body: { feature: 'google', state: 'off' },
        })).status).toBe(status)
        expect((await request(person, 'models', {
          body: { allowedModels: null },
        })).status).toBe(status)
      }

      expect(await events()).toEqual([])
    })

    it('asks for a fresh authenticator code', async () => {
      const olga = await createPerson('olga', false)

      await db().insert(schema.organizationMembers).values({
        organizationId: acme, userId: olga.id, role: 'admin',
      })

      const result = await setFeature(olga, 'google', 'off')

      expect(result.status).toBe(403)
      expect(JSON.stringify([
        result.payload.code, result.payload.data, result.payload.why,
      ])).toContain(ADMIN_STEP_UP_REQUIRED)
      expect((await request(olga, 'policy')).status).toBe(200)
      expect(await events()).toEqual([])
    })

    it.each([
      { feature: 'nope', state: 'off' },
      { feature: '__proto__', state: 'off' },
      { feature: 'google', state: 'maybe' },
      { feature: 'google', state: 'off', extra: true },
      { feature: 'google', state: 'on' },
      { feature: 'connectors', state: 'on' },
    ])('refuses the feature input %j', async (body) => {
      expect((await request(alice, 'features', { body })).status).toBe(400)
    })

    it('has "on for everyone" only while the organization pays', async () => {
      await setFeature(alice, 'research', 'on')
      await db().update(schema.organizations)
        .set({ allowsMemberKeys: true })
        .where(eq(schema.organizations.id, acme))

      expect((await setFeature(alice, 'research', 'on')).status).toBe(409)

      const result = await evaluateFor(adam, 'research.custom', acme)

      expect(result.active).toBe(false)
    })

    it.each([
      [[]],
      [['no-such-model']],
      [['claude-haiku-5-5', 5]],
      ['claude-haiku-5-5'],
      [Array.from({ length: ORGANIZATION_ALLOWED_MODELS_LIMIT + 1 }, () => {
        return 'claude-haiku-5-5'
      })],
      [[JSON.stringify({
        source: 'gateway', modelId: 'vendor/model', gatewayId: 'openrouter',
      })]],
      [[JSON.stringify({
        source: 'gateway', gatewayId: 'nope', modelId: 'vendor/model',
      })]],
    ])('refuses the models %j', async (allowedModels) => {
      expect((await setModels(alice, allowedModels)).status).toBe(400)
      expect((await request(alice, 'policy')).payload.allowedModels).toBeNull()
    })
  })

  async function evaluateFor(
    person: Person,
    flag: string,
    spaceId: number | null,
  ) {
    viewer = person
    kvValues.clear()

    const event = createEvent()

    vi.stubGlobal('useEvent', () => event)

    return await evaluateFeatureForEvent(event, flag, spaceId)
  }

  describe('what the server refuses', () => {
    it.each(flagsOfGroups())('refuses %s only in that space', async (flag) => {
      const groupKey = getOrganizationFeatureGroupKey(flag)!

      expect((await evaluateFor(bob, flag, acme)).active).toBe(true)

      await setFeature(alice, groupKey, 'off')
      viewer = bob

      const refused = await settle(() => {
        return requireFeature(createEvent(), flag, acme)
      })

      expect(refused.status).toBe(403)
      expect(refused.payload).toMatchObject({
        code: ORGANIZATION_FEATURE_OFF_CODE,
        message: `Acme turned off ${
          ORGANIZATION_FEATURE_GROUPS[groupKey].noun
        }`,
      })
      expect((await evaluateFor(bob, flag, acme)).active).toBe(false)
      expect((await evaluateFor(bob, flag, null)).active).toBe(true)
      expect((await evaluateFor(bob, flag, other)).active).toBe(true)
      expect((await evaluateFor(alice, flag, acme)).active).toBe(false)
    })

    it('refuses what the site admin blocked, whatever is saved', async () => {
      await setFeature(alice, 'research', 'on')
      await setFeature(alice, 'documents', 'off')
      await db().update(schema.organizations)
        .set({ siteFeatureRules: { research: 'off' } })
        .where(eq(schema.organizations.id, acme))
      viewer = bob

      const refused = await settle(() => {
        return requireFeature(createEvent(), 'research.custom', acme)
      })

      expect(refused.status).toBe(403)
      expect(refused.payload).toMatchObject({
        code: ORGANIZATION_FEATURE_OFF_CODE,
        message: 'Acme cannot use deep research',
      })
      expect((await evaluateFor(bob, 'research.custom', other)).active).toBe(true)
      expect((await request(alice, 'policy')).payload).toMatchObject({
        blockedFeatures: ['research'],
        features: { research: 'on', documents: 'off' },
      })

      for (const state of ['on', 'allowed', 'off']) {
        expect((await setFeature(alice, 'research', state)).status).toBe(403)
      }

      expect((await request(bob, 'clientFeatures')).payload.spaces[0])
        .toMatchObject({
          offFeatures: ['documents', 'research'],
          blockedFeatures: ['research'],
        })

      await db().update(schema.organizations).set({ siteFeatureRules: null })

      expect((await evaluateFor(adam, 'research.custom', acme)).active).toBe(true)
    })

    it('allows nothing in a suspended organization', async () => {
      await db().update(schema.organizations)
        .set({ suspendedAt: new Date() })
        .where(eq(schema.organizations.id, acme))

      const policy = await loadOrganizationPolicy(db(), acme)

      for (const work of [
        () => requireFeature(createEvent(), 'documents', acme),
        async () => assertModelAllowed(policy, {
          modelId: 'claude-haiku-5-5', gatewayId: null,
        } as never),
        () => request(alice, 'policy').then((result) => {
          throw result.payload
        }),
      ]) {
        viewer = bob

        const { payload } = await settle(work)

        expect(payload).toMatchObject({
          status: 403,
          code: ORGANIZATION_SUSPENDED_CODE,
          message: 'Acme is suspended',
        })
      }

      expect((await setFeature(alice, 'research', 'off')).status).toBe(403)
      expect((await setModels(alice, null)).status).toBe(403)
    })

    it('never gives what the site admin did not allow', async () => {
      await db().update(schema.featureGrants)
        .set({ effect: 'deny' })
        .where(eq(schema.featureGrants.userId, bob.id))
      await setFeature(alice, 'research', 'on')
      viewer = bob

      const result = await settle(() => {
        return requireFeature(createEvent(), 'research.custom', acme)
      })

      expect((await evaluateFor(bob, 'research.custom', acme)).active).toBe(false)
      expect(result.status).toBe(404)
    })

    it('turns a Labs feature on for everyone, only there', async () => {
      for (const groupKey of ORGANIZATION_FEATURE_GROUP_KEYS) {
        const { labs } = ORGANIZATION_FEATURE_GROUPS[groupKey]

        if (!labs) {
          continue
        }

        for (const flag of labs.flags) {
          expect((await evaluateFor(adam, flag, acme)).active, flag)
            .toBe(false)
        }

        expect((await setFeature(alice, groupKey, 'on')).status).toBe(200)

        for (const flag of labs.flags) {
          expect((await evaluateFor(adam, flag, acme)).active, flag).toBe(true)
          expect((await evaluateFor(adam, flag, null)).active, flag)
            .toBe(false)
          expect((await evaluateFor(eve, flag, other)).active, flag)
            .toBe(false)
        }
      }
    })

    it('refuses the routes of a group in the space of the row', async () => {
      const projectId = await seedProject(db(), bob.id, {
        organizationId: acme, name: 'Inside',
      })
      const chat = await seedChat(db(), bob.id, {
        organizationId: acme, title: 'Inside',
      })
      const attempts: [string, keyof typeof routes, RequestOptions][] = [
        ['documents', 'documents', { space: acme }],
        ['connectors', 'chatConnectors', { params: { slug: chat.slug } }],
        ['besidka-tools', 'chatBesidkaTools', { params: { slug: chat.slug } }],
        ['google', 'googleFiles', { space: acme, body: { ids: ['a'] } }],
        ['memory', 'memoryRefresh', { params: { id: projectId }, body: {} }],
        ['memory', 'memoryEntry', {
          body: {
            projectId,
            category: 'topics',
            title: 'Tools',
            description: 'Package manager',
            body: 'Uses pnpm.',
          },
        }],
      ]

      for (const [groupKey, route, options] of attempts) {
        await setFeature(alice, groupKey, 'off')

        const result = await request(bob, route, options)

        expect(result.status, route).toBe(403)
        expect(result.payload, route).toMatchObject({
          code: ORGANIZATION_FEATURE_OFF_CODE,
        })
      }
    })

    it('refuses Google for a file of the organization, whatever space the '
      + 'request names', async () => {
      const file = { userId: bob.id, size: 1, type: 'application/pdf' }
      const [own, copy, personalCopy] = await db().insert(schema.files)
        .values([
          {
            ...file,
            name: 'own.pdf',
            storageKey: 'own.pdf',
            organizationId: acme,
          },
          {
            ...file,
            name: 'copy.pdf',
            storageKey: 'copy.pdf',
            organizationId: acme,
            externalSource: 'google' as const,
            externalId: '1PdfPdfPdfPdfPdfPdfPdfPdfPdfPdf04',
          },
          {
            ...file,
            name: 'personal.pdf',
            storageKey: 'personal.pdf',
            externalSource: 'google' as const,
            externalId: '1PdfPdfPdfPdfPdfPdfPdfPdfPdfPdf05',
          },
        ])
        .returning()

      await setFeature(alice, 'google', 'off')

      const refusals = [
        [undefined, ORGANIZATION_FEATURE_OFF_CODE],
        [other, PERSONAL_GOOGLE_ONLY_CODE],
        [undefined, PERSONAL_GOOGLE_ONLY_CODE],
      ] as const

      for (const [index, [space, code]] of refusals.entries()) {
        if (index === refusals.length - 1) {
          await setFeature(alice, 'google', 'allowed')
        }

        const attempts = [
          await request(bob, 'googleSave', {
            space, body: { storageKey: own!.storageKey },
          }),
          await request(bob, 'googleFiles', {
            space, body: { ids: [personalCopy!.id, copy!.id] },
          }),
        ]

        for (const { status, payload } of attempts) {
          expect(status).toBe(403)
          expect(payload).toMatchObject({ code })
        }
      }

      expect((await request(bob, 'googleFiles', {
        body: { ids: [personalCopy!.id] },
      })).payload.results).toMatchObject([{ code: 'reauthorize' }])
    })

    it('lets a member block code that is on for everyone', async () => {
      expect((await request(adam, 'runCodePermission', { space: acme })).status)
        .toBe(404)

      await setFeature(alice, 'code-execution', 'on')

      expect((await request(adam, 'runCodePermission', { space: acme })))
        .toEqual({ status: 200, payload: { mode: 'ask' } })
      expect((await request(adam, 'blockRunCode', {
        space: acme, body: { mode: 'blocked' },
      }))).toEqual({ status: 200, payload: { mode: 'blocked' } })
      expect((await request(adam, 'runCodePermission')).status).toBe(404)

      await setFeature(alice, 'code-execution', 'off')

      expect((await request(bob, 'runCodePermission', { space: acme })).status)
        .toBe(200)
    })

    it('refuses new skills and memory updates of a project', async () => {
      const id = await seedProject(db(), bob.id, {
        organizationId: acme, name: 'Inside',
      })
      const params = { id }

      await setFeature(alice, 'skills', 'off')
      await setFeature(alice, 'memory', 'off')

      const attempts: [keyof typeof routes, unknown, number][] = [
        ['projectSkills', { skills: [{ skillId: 'a', level: 'prefer' }] }, 403],
        ['projectSkills', { skills: [] }, 200],
        ['projectMemory', { autoUpdate: 'on' }, 403],
        ['projectMemory', { autoUpdate: 'inherit' }, 403],
        ['projectMemory', { autoUpdate: 'off' }, 200],
      ]

      for (const [route, body, status] of attempts) {
        expect((await request(bob, route, { params, body })).status, route)
          .toBe(status)
      }
    })

    it('refuses the part of a group that has no flag', async () => {
      await setFeature(alice, 'memory', 'off')

      for (const [space, status] of [
        [acme, 403], [null, 200], [other, 200],
      ] as const) {
        expect((await settle(() => {
          return requireFeatureGroup(createEvent(), 'memory', space)
        })).status).toBe(status)
      }
    })

    it('refuses a model that does only what is off', async () => {
      const gateway = {
        gatewayId: 'openrouter', modelId: 'vendor/model',
      } as const

      async function check(model: Parameters<typeof assertModelAllowed>[1]) {
        const policy = await loadOrganizationPolicy(db(), acme)

        return await settle(async () => assertModelAllowed(policy, model))
      }

      expect((await check({ modelId: 'gpt-image-2' })).status).toBe(200)

      await setFeature(alice, 'image-generation', 'off')

      const refused = await check({ modelId: 'gpt-image-2' })

      expect(refused.status).toBe(403)
      expect(refused.payload).toMatchObject({
        code: ORGANIZATION_FEATURE_OFF_CODE,
        message: 'Acme turned off image generation',
      })
      expect((await check({ modelId: 'claude-haiku-5-5' })).status).toBe(200)
      expect((await check({
        ...gateway, listed: { supportsImageGeneration: true },
      })).status).toBe(403)
      expect((await check({ ...gateway, listed: {} })).status).toBe(200)

      const unknown = await check({ ...gateway, listed: null })

      expect(unknown.payload).toMatchObject({
        code: ORGANIZATION_MODEL_OFF_CODE,
        message: 'Acme does not allow vendor/model',
      })
    })

    it('knows which tools of a chat are off, also by the site', async () => {
      await setFeature(alice, 'web-search', 'off')
      await setFeature(alice, 'high-reasoning', 'off')
      await db().update(schema.organizations)
        .set({ siteFeatureRules: { 'image-generation': 'off' } })
        .where(eq(schema.organizations.id, acme))

      const policy = await loadOrganizationPolicy(db(), acme)
      const refused = await settle(async () => {
        assertModelAllowed(policy, { modelId: 'gpt-image-2' })
      })

      expect([...getOffTools(policy)])
        .toEqual(['web-search', 'image-generation', 'high-reasoning'])
      expect(refused.payload).toMatchObject({
        message: 'Acme cannot use image generation',
      })
      expect(getOffTools(null).size).toBe(0)
    })

    it('refuses a model that is not in the list', async () => {
      await setModels(alice, ['claude-haiku-5-5', GATEWAY_KEY])

      const policy = await loadOrganizationPolicy(db(), acme)

      function check(modelId: string, gatewayId?: 'openrouter' | 'vercel') {
        return settle(async () => {
          assertModelAllowed(policy, { modelId, gatewayId })
        })
      }

      expect((await check('claude-haiku-5-5')).status).toBe(200)
      expect((await check('vendor/model', 'openrouter')).status).toBe(200)
      expect((await check('vendor/model', 'vercel')).status).toBe(403)
      expect((await check('claude-haiku-5-5', 'openrouter')).status)
        .toBe(403)

      const refused = await check('claude-opus-5-6')

      expect(refused.status).toBe(403)
      expect(refused.payload).toMatchObject({
        code: ORGANIZATION_MODEL_OFF_CODE,
        message: 'Acme does not allow Claude Opus 5.6',
      })
      expect(await loadOrganizationPolicy(db(), null)).toBeNull()
    })

    it('allows nothing for an organization that is gone', async () => {
      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, acme))

      const policy = await loadOrganizationPolicy(db(), acme)

      expect(new Set(Object.values(policy!.featureRules)))
        .toEqual(new Set(['off']))
      expect(policy!.allowedModels?.size).toBe(0)
      expect(policy!.isPaidByOrganization).toBe(false)
    })
  })

  describe('the voice switch that came before the three', () => {
    async function save(voice: string) {
      await db().update(schema.organizations)
        .set({ featureRules: { voice, google: 'off' } as never })
        .where(eq(schema.organizations.id, acme))
    }

    it('keeps dictation, voice chat and read aloud off', async () => {
      await save('off')

      for (const flag of ['voice-input', 'voice-chat', 'read-aloud']) {
        expect((await evaluateFor(bob, flag, acme)).active, flag).toBe(false)
      }

      expect((await request(alice, 'policy')).payload.features).toMatchObject({
        'dictation': 'off',
        'voice-chat': 'off',
        'read-aloud': 'off',
        'google': 'off',
      })
    })

    it('reads "on" as allowed, which voice chat now is', async () => {
      await save('on')

      expect((await request(alice, 'policy')).payload.features).toMatchObject({
        'dictation': 'allowed',
        'voice-chat': 'allowed',
        'read-aloud': 'allowed',
      })
      expect((await evaluateFor(adam, 'voice-chat', acme)).active).toBe(true)
      expect((await setFeature(alice, 'voice-chat', 'on')).status).toBe(400)
    })

    it('changes one of them and leaves the others', async () => {
      await save('off')
      await setFeature(alice, 'dictation', 'allowed')

      expect((await request(alice, 'policy')).payload.features).toMatchObject({
        'dictation': 'allowed',
        'voice-chat': 'off',
        'read-aloud': 'off',
        'google': 'off',
      })
    })
  })

  describe('everything at once', () => {
    it('turns every feature off and a few back on', async () => {
      const body = { feature: [...ORGANIZATION_FEATURE_GROUP_KEYS] }

      expect((await request(alice, 'features', {
        body: { ...body, state: 'off' },
      })).status).toBe(200)
      expect(await events())
        .toHaveLength(ORGANIZATION_FEATURE_GROUP_KEYS.length)

      await setFeature(alice, 'dictation', 'allowed')

      expect((await request(bob, 'clientFeatures')).payload.spaces[0]
        .offFeatures).toEqual(ORGANIZATION_FEATURE_GROUP_KEYS.filter((key) => {
        return key !== 'dictation'
      }))
    })

    it('changes nothing when one of the list is blocked', async () => {
      await db().update(schema.organizations)
        .set({ siteFeatureRules: { memory: 'off' } })
        .where(eq(schema.organizations.id, acme))

      expect((await request(alice, 'features', {
        body: { feature: ['google', 'memory'], state: 'off' },
      })).status).toBe(403)
      expect((await request(alice, 'features', {
        body: { feature: [], state: 'off' },
      })).status).toBe(400)
      expect((await request(alice, 'policy')).payload.features.google)
        .toBe('allowed')
      expect(await events()).toEqual([])
    })
  })

  describe('providers and gateways', () => {
    async function check(
      modelId: string,
      gatewayId?: 'openrouter' | 'vercel',
    ) {
      const policy = await loadOrganizationPolicy(db(), acme)

      return await settle(async () => {
        assertModelAllowed(policy, { modelId, gatewayId })
      })
    }

    it('hides one, refuses its models and writes who', async () => {
      await setProviders(alice, ['anthropic', 'vercel-gateway'], false)

      expect((await check('claude-haiku-5-5')).payload).toMatchObject({
        status: 403, code: ORGANIZATION_MODEL_OFF_CODE,
      })
      expect((await check('vendor/model', 'vercel')).status).toBe(403)
      expect((await check('vendor/model', 'openrouter')).status).toBe(200)
      expect((await check('deepseek-flash')).status).toBe(200)

      const { payload } = await request(bob, 'clientFeatures')

      expect(payload.spaces[0].hiddenProviders)
        .toEqual(['anthropic', 'vercel-gateway'])
      expect(payload.spaces[1].hiddenProviders).toEqual([])

      await setProviders(adam, ['anthropic', 'openai'], true)

      expect((await check('claude-haiku-5-5')).status).toBe(200)
      expect((await request(alice, 'history')).payload.events).toMatchObject([
        { action: 'provider-on', detail: 'anthropic', actorName: 'adam' },
        { action: 'provider-off', actorName: 'alice' },
        { action: 'provider-off', actorName: 'alice' },
      ])
    })

    it('leaves the saved list of models and wins over it', async () => {
      await setModels(alice, ['claude-haiku-5-5', 'deepseek-flash'])
      await setProviders(alice, ['anthropic'], false)

      expect((await check('claude-haiku-5-5')).status).toBe(403)
      expect((await check('deepseek-flash')).status).toBe(200)
      expect((await request(alice, 'policy')).payload.allowedModels)
        .toEqual(['claude-haiku-5-5', 'deepseek-flash'])
    })

    it('keeps the key of a hidden one from the members', async () => {
      await db().insert(schema.organizationKeys).values(
        ['anthropic', 'deepseek'].map((provider) => {
          return {
            organizationId: acme, provider, apiKey: 'encrypted',
          } as never
        }),
      )
      await setProviders(alice, ['anthropic'], false)

      const { listAvailableKeys, spaceKeyScope } = await import(
        '~~/server/utils/keys/resolver'
      )
      const keys = await listAvailableKeys({
        scope: spaceKeyScope(bob.id, acme),
      })

      expect(JSON.stringify(keys)).toContain('deepseek')
      expect(JSON.stringify(keys)).not.toContain('anthropic')
    })

    it('tells that the keys for models are there but off', async () => {
      const { areModelKeysOff } = await import('~~/server/utils/spaces/keys')
      const { listAvailableKeys, spaceKeyScope } = await import(
        '~~/server/utils/keys/resolver'
      )
      const scope = spaceKeyScope(bob.id, acme)
      const isOff = async () => {
        const available = await listAvailableKeys({ scope })

        return await areModelKeysOff({ scope, available })
      }
      const addKey = async (provider: string) => {
        await db().insert(schema.organizationKeys).values({
          organizationId: acme, provider, apiKey: 'encrypted',
        } as never)
      }

      await addKey('exa')
      await setProviders(alice, ['anthropic'], false)

      expect(await isOff()).toBe(false)

      await addKey('anthropic')

      expect(await isOff()).toBe(true)

      await setProviders(alice, ['deepseek'], true)

      expect(await isOff()).toBe(true)

      await setProviders(alice, ['anthropic'], true)

      expect(await isOff()).toBe(false)
    })

    it.each([
      { providers: [], isShown: false },
      { providers: ['exa'], isShown: false },
      { providers: ['__proto__'], isShown: false },
      { providers: ['openai'] },
      { providers: ['openai'], isShown: false, extra: true },
    ])('refuses the input %j', async (body) => {
      expect((await request(alice, 'providers', { body })).status).toBe(400)
      expect(await events()).toEqual([])
    })

    it('refuses a member, a stranger and a visitor', async () => {
      for (const [person, status] of [
        [bob, 403], [eve, 404], [null, 401],
      ] as const) {
        expect((await request(person, 'providers', {
          body: { providers: ['openai'], isShown: false },
        })).status).toBe(status)
      }

      expect(await events()).toEqual([])
    })
  })

  describe('the highest price', () => {
    async function check(
      model: Parameters<typeof assertModelAllowed>[1],
    ) {
      const policy = await loadOrganizationPolicy(db(), acme)

      return (await settle(async () => {
        assertModelAllowed(policy, model)
      })).status
    }

    it('refuses what costs more, also through a gateway', async () => {
      await setHighestPrice('$$$')

      const gateway = { modelId: 'vendor/model', gatewayId: 'openrouter' }

      expect(await check({ modelId: 'claude-fable-5-2' })).toBe(403)
      expect(await check({ modelId: 'claude-haiku-5-5' })).toBe(200)
      expect(await check({ ...gateway, priceTier: '$$$+' } as never)).toBe(403)
      expect(await check({ ...gateway, priceTier: '$$' } as never)).toBe(200)
      expect(await check({ ...gateway, priceTier: null } as never)).toBe(403)
      expect(await check(gateway as never)).toBe(403)

      await setHighestPrice(null)

      expect(await check({ modelId: 'claude-fable-5-2' })).toBe(200)
      expect((await request(alice, 'history')).payload.events).toMatchObject([
        { action: 'price-any' },
        { action: 'price-limited', detail: '$$$' },
      ])
    })

    it('does not count next to a list of models', async () => {
      await setHighestPrice('$')
      await setModels(alice, ['claude-fable-5-2'])

      expect(await check({ modelId: 'claude-fable-5-2' })).toBe(200)
      expect((await request(alice, 'policy')).payload.highestPrice).toBeNull()
    })

    it.each(['$$$+', 'cheap', 2])('refuses the price %j', async (price) => {
      expect((await setHighestPrice(price)).status).toBe(400)
    })
  })

  it('tells the own service of the organization what changed', async () => {
    await saveOrganizationTelemetry(
      db(),
      { organizationId: acme, actorUserId: alice.id },
      { endpoint: 'https://logs.example.com/v1/logs', headersEncrypted: 'x' },
    )

    await setProviders(alice, ['openai', 'openrouter'], false)
    await setHighestPrice('$$')
    await setHighestPrice(null)

    await vi.waitFor(async () => {
      const queue = await db().select()
        .from(schema.organizationTelemetryEvents)

      expect(queue.map(({ data }) => data)).toEqual(expect.arrayContaining([
        expect.objectContaining({
          action: 'provider-off',
          provider: 'openai,openrouter',
        }),
        expect.objectContaining({ action: 'price-limited' }),
        expect.objectContaining({ action: 'models-all' }),
      ]))
    })
  })

  it('tells the app what the space allows', async () => {
    await setFeature(alice, 'connectors', 'off')
    await setFeature(alice, 'research', 'on')
    await setModels(alice, ['claude-haiku-5-5'])

    const { payload } = await request(bob, 'clientFeatures')
    const spaces = Object.fromEntries(
      payload.spaces.map((space: any) => [space.id, space]),
    )

    expect(spaces[String(acme)]).toMatchObject({
      offFeatures: ['connectors'],
      allowedModels: ['claude-haiku-5-5'],
    })
    expect(spaces[String(acme)].activeFeatures.connectors).toBe(false)
    expect(spaces[String(other)]).toMatchObject({
      activeFeatures: {}, offFeatures: [], allowedModels: null,
    })

    const adamSpaces = (await request(adam, 'clientFeatures')).payload.spaces

    expect(adamSpaces[0].activeFeatures['research.custom']).toBe(true)
  })
})
