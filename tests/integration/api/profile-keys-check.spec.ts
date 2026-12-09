import { beforeEach, describe, expect, it, vi } from 'vitest'
import { enforceKeysRateLimit } from '../../../server/utils/keys-rate-limit'

const mocks = vi.hoisted(() => ({
  recordKeyCheckFailedActivation: vi.fn(async () => undefined),
  checkProviderKey: vi.fn(),
  findFirst: vi.fn(),
}))

vi.mock('~~/server/utils/analytics/activation', () => ({
  recordKeyCheckFailedActivation: mocks.recordKeyCheckFailedActivation,
}))

vi.mock('~~/server/utils/keys/check', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('../../../server/utils/keys/check')
  >()

  return { ...original, checkProviderKey: mocks.checkProviderKey }
})

function createFakeKv() {
  const store = new Map<string, string>()

  return {
    async get(key: string) {
      return store.get(key) ?? null
    },
    async put(key: string, value: string) {
      store.set(key, value)
    },
    async delete(key: string) {
      store.delete(key)
    },
  }
}

function createRequestEvent(body: unknown) {
  const logger = { set: vi.fn() }

  return {
    logger,
    event: { body, context: { log: logger } },
  }
}

async function getHandler() {
  const module = await import(
    '../../../server/api/v1/profiles/keys/check/index.post'
  )

  return module.default
}

describe('POST /api/v1/profiles/keys/check', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.unstubAllGlobals()

    const fakeKv = createFakeKv()

    mocks.findFirst.mockResolvedValue({ apiKey: 'encrypted:sk-ant-typo' })
    vi.stubGlobal('defineEventHandler', (handler: any) => handler)
    vi.stubGlobal('enforceKeysRateLimit', enforceKeysRateLimit)
    vi.stubGlobal('useKV', () => fakeKv)
    vi.stubGlobal('useDecryptText', vi.fn(async (value: string) => {
      return value.replace('encrypted:', '')
    }))
    vi.stubGlobal('useUnauthorizedError', () => {
      throw new Error('Unauthorized')
    })
    vi.stubGlobal(
      'readValidatedBody',
      async (event: any, parser: (body: unknown) => unknown) => {
        return parser(event.body)
      },
    )
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '7' },
    }))
    vi.stubGlobal('useDb', () => ({
      query: { keys: { findFirst: mocks.findFirst } },
    }))
  })

  it('records a rejected key in the funnel and logs only the outcome',
    async () => {
      mocks.checkProviderKey.mockResolvedValue({
        status: 'rejected',
        reason: 'rejected',
      })

      const { event, logger } = createRequestEvent({ provider: 'anthropic' })

      vi.stubGlobal('useEvent', () => event)

      const handler = await getHandler()
      const result = await handler(event as any)

      expect(result).toEqual({ status: 'rejected', reason: 'rejected' })
      expect(mocks.checkProviderKey).toHaveBeenCalledWith(
        'anthropic',
        'sk-ant-typo',
      )
      expect(mocks.recordKeyCheckFailedActivation).toHaveBeenCalledWith(
        7,
        'anthropic',
        'rejected',
        expect.anything(),
      )
      expect(JSON.stringify(logger.set.mock.calls)).not.toContain('sk-ant')
    })

  it('records nothing when the provider accepts the key', async () => {
    mocks.checkProviderKey.mockResolvedValue({ status: 'valid' })

    const { event } = createRequestEvent({ provider: 'openai' })

    vi.stubGlobal('useEvent', () => event)

    const handler = await getHandler()

    expect(await handler(event as any)).toEqual({ status: 'valid' })
    expect(mocks.recordKeyCheckFailedActivation).not.toHaveBeenCalled()
  })

  it('does not check gateways or search keys', async () => {
    const { event } = createRequestEvent({ provider: 'vercel-gateway' })

    vi.stubGlobal('useEvent', () => event)

    const handler = await getHandler()

    expect(await handler(event as any)).toEqual({ status: 'unknown' })
    expect(mocks.findFirst).not.toHaveBeenCalled()
    expect(mocks.checkProviderKey).not.toHaveBeenCalled()
  })
})
