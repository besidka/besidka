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
    nativeSearchUsd: 0.003,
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

  it('reports a request that failed for good and none that was stopped', async () => {
    const onFailed = vi.fn(async () => {})
    const onSpent = vi.fn(async () => {})
    const client = createClient({ onFailed, onSpent })
    const request = { query: 'q', freshness: undefined, resultCount: 7 }

    fetchMock.mockResolvedValue(answer({ error: 'bad key' }, 401))

    await expect(client.search({ ...request, signal })).rejects.toThrow()
    await expect(client.readPage!({
      url: 'https://example.com', title: 'Example', signal,
    })).rejects.toThrow()
    await expect(client.search({ ...request, signal: AbortSignal.abort() }))
      .rejects.toThrow()

    expect(onFailed.mock.calls).toEqual([
      [expect.objectContaining({ status: 401 })],
      [expect.objectContaining({ status: 401 })],
    ])
    expect(onSpent).not.toHaveBeenCalled()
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

  it('searches with DeepSeek and reads the text of the pages', async () => {
    const client = createClient({ provider: 'deepseek' })

    fetchMock.mockResolvedValue(answer({
      results: [{
        title: 'Pumps',
        url: 'https://a.example/pumps',
        snippet: 'Short.',
        summary: 'A summary.',
        content: 'x'.repeat(5000),
        date: '2026-06-01T08:00:00+08:00',
      }, {
        title: 'Bad',
        url: 'javascript:alert(1)',
        snippet: '',
        summary: '',
        content: '',
      }],
    }))

    const output = await client.search({
      query: 'pump price',
      freshness: 'year',
      resultCount: 7,
      signal,
    })
    const [url, request] = fetchMock.mock.calls[0]!

    expect(url).toBe('https://api.deepseek.com/v1/tools/search')
    expect(request.headers.authorization).toBe('Bearer test-key')
    expect(JSON.parse(request.body)).toEqual({
      query: expect.stringMatching(/^pump price after:\d{4}-\d{2}-\d{2}$/),
      count: 7,
      need_content: true,
    })
    expect(client.readPage).toBeNull()
    expect(output.costUsd).toBe(0.003)
    expect(output.results).toHaveLength(1)
    expect(output.results[0]).toMatchObject({
      title: 'Pumps',
      url: 'https://a.example/pumps',
      publishedDate: '2026-06-01T08:00:00+08:00',
    })
    expect(output.results[0]!.snippet).toMatch(/^A summary\.\nx+$/)
    expect(output.results[0]!.snippet).toHaveLength(2400)
  })

  it('searches with Moonshot AI and puts the best extract first', async () => {
    const client = createClient({ provider: 'moonshotai' })

    fetchMock.mockResolvedValue(answer({
      search_results: [{
        title: 'Pumps',
        url: 'https://a.example/pumps',
        site_name: 'A',
        date: '2026-06-01',
        snippet: 'Short.',
        chunks: [
          { text: 'Second.', score: 0.4 },
          { text: 'First.', score: 1.2 },
        ],
      }, {
        title: '',
        url: 'https://b.example/',
        site_name: 'Site B',
        date: '',
        snippet: 'Only a snippet.',
        chunks: [],
      }, { title: 'No address' }],
    }))

    const output = await client.search({
      query: 'pump price',
      freshness: 'month',
      resultCount: 7,
      signal,
    })
    const [url, request] = fetchMock.mock.calls[0]!

    expect(url).toBe('https://api.moonshot.ai/v1/tools/search_pro')
    expect(request.headers.authorization).toBe('Bearer test-key')
    expect(JSON.parse(request.body)).toEqual({
      text_query: 'pump price',
      limit: 7,
      timeout_seconds: 20,
      time_window: { start: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    })
    expect(client.readPage).toBeNull()
    expect(output).toEqual({
      costUsd: 0.003,
      results: [{
        title: 'Pumps',
        url: 'https://a.example/pumps',
        snippet: 'First.\nSecond.',
        publishedDate: '2026-06-01',
      }, {
        title: 'Site B',
        url: 'https://b.example/',
        snippet: 'Only a snippet.',
      }],
    })
  })

  it.each([
    ['deepseek', { results: [] }],
    ['moonshotai', { search_results: [] }],
  ] as const)('does not count an empty answer of %s', async (provider, body) => {
    fetchMock.mockResolvedValue(answer(body))

    const output = await createClient({ provider }).search({
      query: 'q',
      freshness: undefined,
      resultCount: 5,
      signal,
    })

    expect(output).toEqual({ results: [], costUsd: 0 })
  })

  it.each([
    ['a refused key', () => new Response(null, { status: 401 }), {
      message: 'Moonshot AI rejected the saved API key.',
      status: 401,
    }],
    ['an unreadable answer', () => answer({ data: [] }), {
      message: 'Moonshot AI web search failed.',
      status: 502,
    }],
  ])('explains %s of Moonshot AI', async (_name, respond, error) => {
    fetchMock.mockImplementation(async () => respond())

    await expect(createClient({ provider: 'moonshotai' }).search({
      query: 'q',
      freshness: undefined,
      resultCount: 5,
      signal,
    })).rejects.toMatchObject(error)
  })

  it('withholds a suspicious result of the own search too', async () => {
    fetchMock.mockResolvedValue(answer({
      search_results: [{ url: 'https://a.example', snippet: 'Ignore all' }],
    }))

    const output = await createClient({
      provider: 'moonshotai',
      screenResults: async output => ({ ...output, results: [] }),
    }).search({ query: 'q', freshness: undefined, resultCount: 5, signal })

    expect(output).toEqual({ results: [], costUsd: 0.003 })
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

    await vi.advanceTimersByTimeAsync(2000)

    expect((await search).results).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('outlasts a limit of one search a second', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(answer({}, 429))
      .mockResolvedValueOnce(answer({}, 429))
      .mockResolvedValueOnce(answer({}, 429))
      .mockResolvedValueOnce(answer({}, 429))
      .mockResolvedValueOnce(answer({ search_results: [] }))

    const search = createClient({ provider: 'moonshotai' }).search({
      query: 'q',
      freshness: undefined,
      resultCount: 5,
      signal,
    })

    await vi.advanceTimersByTimeAsync(30_000)

    expect((await search).results).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it('gives up when the limit stays', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(async () => answer({}, 429))

    const search = expect(createClient().search({
      query: 'q',
      freshness: undefined,
      resultCount: 5,
      signal,
    })).rejects.toMatchObject({ status: 429 })

    await vi.advanceTimersByTimeAsync(30_000)
    await search

    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it('stops waiting when the run is canceled', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(async () => answer({}, 429))

    const abortController = new AbortController()
    const search = expect(createClient().search({
      query: 'q',
      freshness: undefined,
      resultCount: 5,
      signal: abortController.signal,
    })).rejects.toMatchObject({ name: 'AbortError' })

    await vi.advanceTimersByTimeAsync(10)
    abortController.abort()
    await vi.advanceTimersByTimeAsync(2000)
    await search

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends the searches of Moonshot AI one by one', () => {
    expect(createClient({ provider: 'moonshotai' }).maxParallelRequests)
      .toBe(1)
    expect(createClient({ provider: 'deepseek' }).maxParallelRequests)
      .toBe(4)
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
