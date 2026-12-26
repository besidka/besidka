import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  order: [] as string[],
  release: vi.fn(),
}))

vi.mock('~~/server/utils/analytics/activation', () => ({
  recordFirstProviderKeyActivation: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/skills/provider-upload', () => ({
  releaseProviderCopiesForNewKey: mocks.release,
}))

function createDbMock(hasExistingKey: boolean) {
  return {
    query: {
      keys: {
        findFirst: vi.fn(async () => {
          return hasExistingKey ? { apiKey: 'encrypted:old' } : undefined
        }),
      },
    },
    insert: vi.fn(() => ({ values: vi.fn(async () => undefined) })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(async () => {
          mocks.order.push('update')
        }),
      })),
    })),
  }
}

async function saveKey(hasExistingKey: boolean) {
  const event = {
    body: { apiKey: 'sk-ant-new' },
    context: { log: { set: vi.fn() } },
  }

  vi.stubGlobal('useEvent', () => event)
  vi.stubGlobal('useDb', () => createDbMock(hasExistingKey))

  const { default: handler } = await import(
    '../../../server/api/v1/profiles/keys/anthropic/index.post'
  )

  return await (handler as (event: unknown) => Promise<unknown>)(event)
}

describe('POST /api/v1/profiles/keys/anthropic', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
    mocks.order.length = 0
    mocks.release.mockImplementation(async () => {
      mocks.order.push('release')

      return []
    })
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('enforceKeysRateLimit', vi.fn(async () => undefined))
    vi.stubGlobal('setResponseStatus', vi.fn())
    vi.stubGlobal('useEncryptText', async (text: string) => {
      return `encrypted:${text}`
    })
    vi.stubGlobal('useUserSession', async () => ({ user: { id: '1' } }))
    vi.stubGlobal(
      'readValidatedBody',
      async (
        event: { body: unknown },
        parser: (body: unknown) => unknown,
      ) => parser(event.body),
    )
  })

  it('releases the skill copies with the old key before it is replaced',
    async () => {
      expect(await saveKey(true)).toBeUndefined()
      expect(mocks.release).toHaveBeenCalledWith(expect.objectContaining({
        userId: 1,
        newApiKey: 'sk-ant-new',
      }))
      expect(mocks.order).toEqual(['release', 'update'])
    })

  it('names the copies that could not be deleted', async () => {
    mocks.release.mockResolvedValue([{ skillId: 'a', name: 'data-report' }])

    expect(await saveKey(true)).toEqual({ leftSkillCopies: ['data-report'] })
  })

  it('has nothing to release for a first key', async () => {
    await saveKey(false)

    expect(mocks.release).not.toHaveBeenCalled()
  })
})
