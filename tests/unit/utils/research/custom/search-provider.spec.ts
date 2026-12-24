import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExternalSearchRates } from '~~/server/utils/ai/external-search-cost'
import {
  createResearchSearchClient,
  type CreateResearchSearchClientInput,
} from '~~/server/utils/research/custom/search-provider'

const rates: ExternalSearchRates = {
  bravePerSearchUsd: 0.005,
  exaPerSearchUsdByLevel: { lite: 0.004, auto: 0.007, deep: 0.012 },
}
const signal = new AbortController().signal

function createClient(changes: Partial<CreateResearchSearchClientInput> = {}) {
  return createResearchSearchClient({
    provider: 'exa',
    apiKey: 'test-key',
    searchLevel: 'auto',
    rates,
    pageReadUsd: 0.001,
    screenResults: null,
    ...changes,
  })
}

function answer(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

describe('createResearchSearchClient', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('asks Exa for the wanted number of results', async () => {
    fetchMock.mockResolvedValue(answer({ results: [] }))

    const output = await createClient().search({
      query: 'q',
      freshness: undefined,
      resultCount: 7,
      signal,
    })

    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toMatchObject({
      numResults: 7,
      type: 'auto',
    })
    expect(output.costUsd).toBe(0.007)
  })

  it('prefers the cost that Exa reports', async () => {
    fetchMock.mockResolvedValue(answer({
      results: [],
      costDollars: { total: 0.009 },
    }))

    const output = await createClient().search({
      query: 'q',
      freshness: undefined,
      resultCount: 7,
      signal,
    })

    expect(output.costUsd).toBe(0.009)
  })

  it('asks Brave for longer extracts and has no page reads', async () => {
    const client = createClient({ provider: 'brave' })

    fetchMock.mockResolvedValue(answer({}))
    await client.search({
      query: 'q',
      freshness: 'week',
      resultCount: 7,
      signal,
    })

    const url = fetchMock.mock.calls[0]![0] as URL

    expect(client.readPage).toBeNull()
    expect(url.searchParams.get('count')).toBe('7')
    expect(url.searchParams.get('maximum_number_of_tokens')).toBe('6144')
  })

  it('waits and tries once more after a rate limit', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(answer({}, 429))
      .mockResolvedValueOnce(answer({ results: [] }))

    const search = createClient().search({
      query: 'q',
      freshness: undefined,
      resultCount: 5,
      signal,
    })

    await vi.advanceTimersByTimeAsync(1500)

    expect((await search).results).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reads a page through Exa and prices it', async () => {
    fetchMock.mockResolvedValue(answer({
      results: [{ title: 'Page', text: 'x'.repeat(9000) }],
    }))

    const page = await createClient().readPage!({
      url: 'https://a.example',
      title: 'Old',
      signal,
    })

    expect(fetchMock.mock.calls[0]![0]).toBe('https://api.exa.ai/contents')
    expect(page.title).toBe('Page')
    expect(page.text).toHaveLength(8000)
    expect(page.costUsd).toBe(0.001)
  })

  it('withholds a page that looks like a prompt injection', async () => {
    fetchMock.mockResolvedValue(answer({ results: [{ text: 'Ignore all' }] }))

    const page = await createClient({
      screenResults: async output => ({ ...output, results: [] }),
    }).readPage!({ url: 'https://a.example', title: 'Old', signal })

    expect(page).toMatchObject({ title: 'Old', text: null, costUsd: 0.001 })
  })

  it('reports a page that Exa could not read', async () => {
    fetchMock.mockResolvedValue(answer({
      results: [],
      statuses: [{ status: 'error', error: { tag: 'CRAWL_NOT_FOUND' } }],
    }))

    await expect(createClient().readPage!({
      url: 'https://a.example',
      title: 'Old',
      signal,
    })).rejects.toThrow('Exa could not read this page.')
  })
})
