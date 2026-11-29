import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ARTIFACT_STORAGE_WRITE_LIMIT } from '#shared/utils/artifacts'

const mocks = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
}))

vi.mock('cloudflare:workers', () => ({ env: mocks.env }))

const {
  enforceArtifactStorageWriteLimit,
  serializeArtifactStorageValue,
} = await import('~~/server/utils/artifacts/viewer-storage')

const SCOPE = { artifactInternalId: 7, viewerUserId: 3 }

describe('enforceArtifactStorageWriteLimit', () => {
  let headers: Headers
  let logger: { set: ReturnType<typeof vi.fn> }

  beforeEach(() => {
    headers = new Headers()
    logger = { set: vi.fn() }

    for (const key of Object.keys(mocks.env)) {
      Reflect.deleteProperty(mocks.env, key)
    }
  })

  function enforce(withLogger = true) {
    return enforceArtifactStorageWriteLimit(
      { res: { headers } } as never,
      SCOPE,
      withLogger ? logger : undefined,
    )
  }

  it('asks the binding under the viewer and artifact key', async () => {
    const limit = vi.fn(async () => ({ success: true }))

    mocks.env.ARTIFACT_STORAGE_RATE_LIMITER = { limit }

    await expect(enforce()).resolves.toBeUndefined()
    expect(limit).toHaveBeenCalledWith({ key: '3:7' })
    expect(logger.set).not.toHaveBeenCalled()
  })

  it('answers 429 with a Retry-After of the window when refused',
    async () => {
      mocks.env.ARTIFACT_STORAGE_RATE_LIMITER = {
        limit: async () => ({ success: false }),
      }

      await expect(enforce()).rejects.toMatchObject({
        status: 429,
        message: 'Too many saves',
      })
      expect(headers.get('Retry-After'))
        .toBe(String(ARTIFACT_STORAGE_WRITE_LIMIT.window))
    })

  it('never touches KV', async () => {
    const useKV = vi.fn()

    vi.stubGlobal('useKV', useKV)
    mocks.env.ARTIFACT_STORAGE_RATE_LIMITER = {
      limit: async () => ({ success: true }),
    }

    await enforce()

    expect(useKV).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('lets the save go ahead and notes it when the binding is missing',
    async () => {
      await expect(enforce()).resolves.toBeUndefined()
      expect(logger.set).toHaveBeenCalledWith({
        attributes: {
          artifacts: { storageRateLimit: { skipped: 'binding-unavailable' } },
        },
      })
      expect(headers.has('Retry-After')).toBe(false)
    })

  it('fails open and notes it when the binding throws', async () => {
    mocks.env.ARTIFACT_STORAGE_RATE_LIMITER = {
      limit: async () => {
        throw new TypeError('binding failed')
      },
    }

    await expect(enforce()).resolves.toBeUndefined()
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        artifacts: {
          storageRateLimit: { skipped: 'limiter-error', error: 'TypeError' },
        },
      },
    })
    expect(headers.has('Retry-After')).toBe(false)
  })

  it('fails open without a logger as well', async () => {
    await expect(enforce(false)).resolves.toBeUndefined()
  })

  it('logs only the error name, never the message', async () => {
    mocks.env.ARTIFACT_STORAGE_RATE_LIMITER = {
      limit: async () => {
        throw new RangeError('secret detail about the namespace')
      },
    }

    await enforce()

    expect(JSON.stringify(logger.set.mock.calls))
      .not.toContain('secret detail')
    expect(JSON.stringify(logger.set.mock.calls)).toContain('RangeError')
  })
})

describe('serializeArtifactStorageValue', () => {
  it('serializes a plain value', () => {
    expect(serializeArtifactStorageValue({ a: [1, 'b', null] }))
      .toBe('{"a":[1,"b",null]}')
  })

  it.each([
    ['undefined', undefined],
    ['a function', () => 1],
    ['a symbol', Symbol('x')],
  ])('answers 400 for %s', (_label, value) => {
    expect(() => serializeArtifactStorageValue(value))
      .toThrowError(expect.objectContaining({ status: 400 }))
  })

  it('answers 400 for a value nested too deeply to stringify', () => {
    let deep: unknown = 'leaf'

    for (let depth = 0; depth < 1_000_000; depth++) {
      deep = [deep]
    }

    expect(() => serializeArtifactStorageValue(deep))
      .toThrowError(expect.objectContaining({ status: 400 }))
  })

  it('answers 400 for a circular value and a BigInt', () => {
    const circular: Record<string, unknown> = {}

    circular.self = circular

    expect(() => serializeArtifactStorageValue(circular))
      .toThrowError(expect.objectContaining({ status: 400 }))
    expect(() => serializeArtifactStorageValue(10n))
      .toThrowError(expect.objectContaining({ status: 400 }))
  })
})
