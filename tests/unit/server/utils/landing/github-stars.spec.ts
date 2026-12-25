import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('defineCachedFunction', (handler: unknown) => handler)

const LAST_GOOD_KEY = 'landing:github-stars-last-good:besidka/besidka.json'
const LAST_GOOD = {
  repo: 'besidka/besidka',
  stars: 40,
  forks: 3,
  watchers: 2,
  htmlUrl: 'https://github.com/besidka/besidka',
  updatedAt: '2026-12-24T03:00:00.000Z',
}

const store = new Map<string, unknown>()
const fetchMock = vi.fn()

async function load() {
  const { loadGithubStars } = await import(
    '~~/server/utils/landing/github-stars'
  )

  return loadGithubStars()
}

describe('loadGithubStars', () => {
  beforeEach(() => {
    store.clear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('useStorage', () => ({
      getItem: async (key: string) => store.get(key) ?? null,
      setItem: async (key: string, value: unknown) => {
        store.set(key, value)
      },
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('defineCachedFunction', (handler: unknown) => handler)
  })

  it('stores new numbers as the last good ones', async () => {
    store.set(LAST_GOOD_KEY, LAST_GOOD)
    fetchMock.mockResolvedValue(Response.json({
      stargazers_count: 41,
      forks_count: 3,
      subscribers_count: 2,
      html_url: 'https://github.com/besidka/besidka',
    }))

    const stars = await load()

    expect(stars).toMatchObject({ stars: 41 })
    expect(stars).not.toHaveProperty('refusal')
    expect(store.get(LAST_GOOD_KEY)).toEqual(stars)
  })

  it('answers the last good numbers when GitHub refuses', async () => {
    store.set(LAST_GOOD_KEY, LAST_GOOD)
    fetchMock.mockResolvedValue(Response.json(
      { message: 'API rate limit exceeded for 203.0.113.1.' },
      { status: 403 },
    ))

    expect(await load()).toEqual({ ...LAST_GOOD, refusal: 'github-403' })
    expect(store.get(LAST_GOOD_KEY)).toEqual(LAST_GOOD)
  })

  it('answers the last good numbers when GitHub does not answer', async () => {
    store.set(LAST_GOOD_KEY, LAST_GOOD)
    fetchMock.mockRejectedValue(new Error('timed out'))

    expect(await load()).toEqual({ ...LAST_GOOD, refusal: 'unreachable' })
  })

  it('throws when GitHub refuses and there are no numbers yet', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 403 }))

    await expect(load()).rejects.toMatchObject({
      status: 502,
      code: 'github-403',
    })
  })
})
