import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  cachedStats: vi.fn(),
  loggerSet: vi.fn(),
  loadFeatureRules: vi.fn(),
}))

vi.mock('evlog', () => ({
  useLogger: () => ({ set: mocks.loggerSet }),
}))

vi.mock('~~/server/utils/landing/stats', async (importOriginal) => {
  vi.stubGlobal('defineCachedFunction', (handler: unknown) => handler)

  const original = await importOriginal<
    typeof import('~~/server/utils/landing/stats')
  >()

  return { ...original, cachedStats: mocks.cachedStats }
})

vi.mock('~~/server/utils/features/evaluate', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/features/evaluate')
    >(),
    loadFeatureRules: mocks.loadFeatureRules,
  }
})

const ORGANIZATIONS_RULE = {
  flag: 'organizations',
  enabled: true,
  rolloutBps: 0,
  allowRoles: null,
  variants: null,
  salt: 'salt',
}

function createEvent() {
  return { res: { headers: new Headers() } }
}

async function getHandler() {
  const module = await import('../../../server/api/v1/stats/index.get')

  return module.default
}

describe('landing stats API', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('useDb', () => ({}))
    vi.stubGlobal('useKV', () => ({}))
    vi.stubGlobal('useRuntimeConfig', () => ({ featuresRolloutEnabled: 'on' }))
    mocks.loadFeatureRules.mockResolvedValue({})
  })

  it('returns and logs aggregate file provenance counts', async () => {
    const stats = {
      users: 111,
      chats: 1300,
      messages: 7200,
      files: 245,
      uploadedFiles: 205,
      generatedImages: 40,
      sharedChats: 5,
      researches: 12,
      changes: {},
      updatedAt: '2026-07-15T12:00:00.000Z',
    }

    mocks.cachedStats.mockResolvedValue(stats)

    const handler = await getHandler()
    const result = await handler(createEvent() as never)

    expect(result).toEqual({ ...stats, source: 'cache' })
    expect(mocks.loggerSet).toHaveBeenCalledWith({
      stats: {
        source: 'cache',
        updatedAt: stats.updatedAt,
        files: 245,
        uploadedFiles: 205,
        generatedImages: 40,
      },
    })
  })

  it('keeps every count defined when the aggregate query fails', async () => {
    mocks.cachedStats.mockRejectedValue(new Error('D1 unavailable'))

    const handler = await getHandler()
    const result = await handler(createEvent() as never)

    expect(result).toMatchObject({
      files: 0,
      uploadedFiles: 0,
      generatedImages: 0,
      researches: 0,
      source: 'fallback',
    })
  })

  it('excludes query-bearing stats requests from session enrichment',
    async () => {
      const getSession = vi.fn()

      vi.stubGlobal('useServerAuth', vi.fn(() => ({
        api: { getSession },
      })))

      const module = await import('../../../server/middleware/evlog-auth')

      await module.default({
        req: {
          headers: new Headers({
            cookie: 'better-auth.session_token=secret',
          }),
        },
        url: new URL('http://localhost/api/v1/stats?v=feature-stats-2'),
      } as never)

      expect(getSession).not.toHaveBeenCalled()
    })

  it('returns the cached stats including the researches count', async () => {
    mocks.cachedStats.mockResolvedValue({
      users: 1,
      chats: 2,
      messages: 3,
      files: 4,
      sharedChats: 5,
      researches: 6,
      changes: {},
      updatedAt: '2026-07-08T00:00:00.000Z',
    })

    const handler = await getHandler()
    const result = await handler(createEvent() as any)

    expect(result).toEqual({
      users: 1,
      chats: 2,
      messages: 3,
      files: 4,
      sharedChats: 5,
      researches: 6,
      changes: {},
      updatedAt: '2026-07-08T00:00:00.000Z',
      source: 'cache',
    })
  })

  it('falls back to a zeroed researches count when the cache read fails', async () => {
    mocks.cachedStats.mockRejectedValue(new Error('D1 unavailable'))

    const handler = await getHandler()
    const result = await handler(createEvent() as any)

    expect(result).toMatchObject({
      users: 0,
      chats: 0,
      messages: 0,
      files: 0,
      sharedChats: 0,
      researches: 0,
      source: 'fallback',
    })
  })

  it('zeroes every new feature metric and returns no changes on fallback',
    async () => {
      mocks.cachedStats.mockRejectedValue(new Error('D1 unavailable'))

      const handler = await getHandler()
      const result = await handler(createEvent() as never)

      expect(result).toMatchObject({
        projects: 0,
        documents: 0,
        artifacts: 0,
        connectors: 0,
        skills: 0,
        changes: {},
        source: 'fallback',
      })
    })

  describe('the number of organizations', () => {
    const stats = {
      users: 1,
      organizations: 0,
      changes: {
        users: { recent: 1, previous: 0 },
        organizations: { recent: 0, previous: 0 },
      },
      updatedAt: '2026-12-28T00:00:00.000Z',
    }

    beforeEach(() => {
      mocks.cachedStats.mockResolvedValue(stats)
    })

    it.each([
      ['there is no rule', {}],
      ['only admins have them', { organizations: ORGANIZATIONS_RULE }],
      ['a part of the people has them', {
        organizations: { ...ORGANIZATIONS_RULE, rolloutBps: 9_999 },
      }],
      ['they are off', {
        organizations: {
          ...ORGANIZATIONS_RULE, enabled: false, rolloutBps: 10_000,
        },
      }],
    ])('is left out while %s', async (_name, rules) => {
      mocks.loadFeatureRules.mockResolvedValue(rules)

      const handler = await getHandler()
      const result = await handler(createEvent() as never)

      expect(result).toEqual({
        users: 1,
        changes: { users: { recent: 1, previous: 0 } },
        updatedAt: stats.updatedAt,
        source: 'cache',
      })
    })

    it('is given, a zero too, once everyone has them', async () => {
      mocks.loadFeatureRules.mockResolvedValue({
        organizations: { ...ORGANIZATIONS_RULE, rolloutBps: 10_000 },
      })

      const handler = await getHandler()
      const result = await handler(createEvent() as never)

      expect(result).toEqual({ ...stats, source: 'cache' })
    })

    it('is left out when the rules cannot be read', async () => {
      mocks.loadFeatureRules.mockRejectedValue(new Error('D1 unavailable'))

      const handler = await getHandler()
      const result = await handler(createEvent() as never)

      expect(result).not.toHaveProperty('organizations')
      expect(result).toMatchObject({ users: 1, source: 'cache' })
    })
  })
})
