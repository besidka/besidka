import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  cachedGithubStars: vi.fn(),
  loggerSet: vi.fn(),
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: mocks.loggerSet }),
}))

vi.mock('~~/server/utils/landing/github-stars', () => ({
  cachedGithubStars: mocks.cachedGithubStars,
  readGithubRefusal: (exception: { code: string }) => exception.code,
}))

async function callRoute() {
  const { default: handler } = await import(
    '../../../server/api/v1/github/stars/index.get'
  )

  return handler({ res: { headers: new Headers() } } as never)
}

const REFUSAL_LOG = {
  attributes: { githubStars: { refusal: 'github-403' } },
}

describe('GitHub stars API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('answers the last good numbers and logs why they are old', async () => {
    mocks.cachedGithubStars.mockResolvedValue({
      stars: 40,
      updatedAt: '2026-12-24T03:00:00.000Z',
      refusal: 'github-403',
    })

    expect(await callRoute()).toEqual({
      stars: 40,
      updatedAt: '2026-12-24T03:00:00.000Z',
      source: 'cache',
    })
    expect(mocks.loggerSet).toHaveBeenCalledWith(REFUSAL_LOG)
  })

  it('falls back to zeros only without any numbers', async () => {
    mocks.cachedGithubStars.mockRejectedValue({ code: 'github-403' })

    expect(await callRoute()).toMatchObject({ stars: 0, source: 'fallback' })
    expect(mocks.loggerSet).toHaveBeenCalledWith(REFUSAL_LOG)
  })
})
