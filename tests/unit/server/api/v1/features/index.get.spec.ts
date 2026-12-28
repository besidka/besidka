import { describe, expect, it, vi } from 'vitest'
import type { FeatureRequestContext } from '~~/server/utils/features/context'
import type { FeatureUserState } from '~~/server/utils/features/provider'
import {
  FEATURE_KEYS,
  FEATURE_REGISTRY,
} from '#shared/utils/features/registry'
import {
  holdAllFeaturesAtDefaultOff,
  markAllFeaturesAvailable,
} from '../../../../../setup/helpers/features-available'

await markAllFeaturesAvailable()
await holdAllFeaturesAtDefaultOff()

const mocks = vi.hoisted(() => ({
  context: null as FeatureRequestContext | null,
  memberships: vi.fn(async (): Promise<unknown[]> => []),
  findSettings: vi.fn(async (): Promise<unknown> => undefined),
  snapshot: vi.fn(async (): Promise<unknown> => {
    return { defaultModels: {}, offers: [] }
  }),
}))

vi.mock('~~/server/utils/organizations/queries', () => ({
  listOrganizationMemberships: mocks.memberships,
  toOrganizationSummary: (membership: unknown) => membership,
}))

vi.mock('~~/server/utils/site/snapshot', () => ({
  loadSiteSnapshot: mocks.snapshot,
}))

vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
}))

vi.mock('~~/server/utils/features/context', () => ({
  useFeatureContext: async () => mocks.context,
}))

const config = {
  featuresDisabled: '',
  featuresHostMode: 'byok' as const,
  featuresRolloutEnabled: false,
  adminEmails: 'owner@example.com',
  requireAdminTwoFactor: false,
}

function createContext(
  userState: FeatureUserState | null,
  isAdmin = false,
): FeatureRequestContext {
  return {
    userId: userState?.userId ?? null,
    rules: {},
    userState,
    config,
    isAdmin,
    exposures: new Set(),
  }
}

const adminState: FeatureUserState = {
  userId: 1,
  email: 'owner@example.com',
  emailVerified: true,
  twoFactorEnabled: true,
  roles: [],
  grants: {},
  optIns: {},
}

async function callRoute() {
  vi.stubGlobal('useDb', () => ({
    query: { userSettings: { findFirst: mocks.findSettings } },
  }))
  vi.stubGlobal('useUserSession', async () => null)

  const { default: handler } = await import(
    '~~/server/api/v1/features/index.get'
  )
  const event = {
    context: { log: { set: vi.fn() } },
    res: { headers: new Headers() },
  }
  const body = await (handler as (input: unknown) => Promise<unknown>)(event)

  return { body: body as Record<string, any>, headers: event.res.headers }
}

const exposedKeys = FEATURE_KEYS.filter((key) => {
  return FEATURE_REGISTRY[key].exposeToClient
})

describe('GET /api/v1/features', () => {
  it('answers signed-out callers with 200 defaults and no-store', async () => {
    mocks.context = createContext(null)

    const { body, headers } = await callRoute()

    expect(headers.get('Cache-Control')).toBe('private, no-store')
    expect(body.isAdmin).toBe(false)
    expect(Object.keys(body.features).sort()).toEqual([...exposedKeys].sort())
    expect(body.features.artifacts).toEqual({
      enabled: false,
      active: false,
      variant: null,
    })
  })

  it('returns only flags exposed to the client', async () => {
    mocks.context = createContext(adminState, true)

    const { body } = await callRoute()

    expect(body.features).not.toHaveProperty(['artifacts.mcp'])
    expect(body.features).not.toHaveProperty(['documents.mcp'])
    expect(body.features).not.toHaveProperty(['research.mcp'])
    expect(body.features).toHaveProperty(['ui.side-panel-demo'])
  })

  it('sends the default models of the site to everyone', async () => {
    const defaultModels = { chat: 'gpt-5.4-mini' }

    mocks.snapshot.mockResolvedValueOnce({
      defaultModels: { ...defaultModels, 'read-aloud': 'retired' },
      offers: [],
    })
    mocks.context = createContext(null)
    expect((await callRoute()).body.defaultModels).toEqual(defaultModels)

    expect((await callRoute()).body.defaultModels).toEqual({})
  })

  it('reports the admin state and enabled internal flags', async () => {
    mocks.context = createContext(adminState, true)

    const { body } = await callRoute()

    expect(body.isAdmin).toBe(true)
    expect(body.features['ui.side-panel-demo']).toEqual({
      enabled: true,
      active: true,
      variant: null,
    })
    expect(body.features['research.custom']).toEqual({
      enabled: true,
      active: false,
      variant: null,
    })
  })

  it('shows organizations to members without the feature only', async () => {
    const personState = { ...adminState, email: 'user@example.com' }

    mocks.context = createContext(personState)
    expect((await callRoute()).body.hasOrganizations).toBe(false)

    mocks.memberships.mockResolvedValueOnce([{ id: 3 }])
    expect((await callRoute()).body.hasOrganizations).toBe(true)

    mocks.context = createContext(adminState, true)
    expect((await callRoute()).body.hasOrganizations).toBe(true)

    mocks.memberships.mockClear()
    mocks.context = createContext(null)
    expect((await callRoute()).body.hasOrganizations).toBe(false)
    expect(mocks.memberships).not.toHaveBeenCalled()
  })

  it('sends the saved color theme to a person, never to a visitor', async () => {
    const besidka = { accent: 'pink', neutral: 'stone' }

    mocks.findSettings.mockClear()
    mocks.context = createContext(null)
    expect((await callRoute()).body.colorTheme).toBeNull()

    mocks.context = createContext({ ...adminState, email: 'user@example.com' })
    expect((await callRoute()).body.colorTheme).toEqual(besidka)
    expect(mocks.findSettings).not.toHaveBeenCalled()

    mocks.context = createContext(adminState, true)
    expect((await callRoute()).body.colorTheme).toEqual(besidka)

    mocks.findSettings.mockResolvedValueOnce({
      colorTheme: { accent: 'sky', neutral: 'gray' },
    })
    expect((await callRoute()).body).toMatchObject({
      colorTheme: { accent: 'sky', neutral: 'gray' },
      hasOwnColorTheme: true,
    })

    mocks.findSettings.mockResolvedValueOnce({
      colorTheme: { accent: 'crimson', neutral: 'gray' },
    })
    expect((await callRoute()).body)
      .toMatchObject({ colorTheme: besidka, hasOwnColorTheme: false })
  })

  it('records no exposure for a rollout decision', async () => {
    const writeDataPoint = vi.fn()

    vi.stubGlobal('useAnalytics', () => ({ writeDataPoint }))
    mocks.context = {
      ...createContext({ ...adminState, email: 'user@example.com' }),
      config: { ...config, featuresRolloutEnabled: true },
      rules: {
        'ui.side-panel-demo': {
          flag: 'ui.side-panel-demo',
          enabled: true,
          rolloutBps: 10_000,
          allowRoles: null,
          variants: null,
          salt: 'salt-a',
        },
      },
    }

    const { body } = await callRoute()

    expect(body.features['ui.side-panel-demo'].enabled).toBe(true)
    expect(writeDataPoint).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('leaks no bucket or reason to the client', async () => {
    mocks.context = createContext(adminState, true)

    const { body } = await callRoute()

    expect(JSON.stringify(body)).not.toMatch(/bucket|reason/)
  })
})
