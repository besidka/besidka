import type { LanguageModel } from 'ai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createXai } from '@ai-sdk/xai'
import { describe, expect, it } from 'vitest'
import type {
  NativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'
import {
  createNativeResearchSearch,
  type HostedSearchProviderId,
} from '~~/server/utils/research/custom/native-search'
import { researchSegment } from '~~/server/utils/research/custom/segment'
import { createResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  createProviderFetch,
  toGeminiEvents,
  toResponsesEvents,
} from '../../../../setup/helpers/research-providers'
import {
  createResearchJob,
} from '../../../../setup/helpers/research-run'

type Fetch = typeof globalThis.fetch

const part = { title: 'Prices', questions: ['What does one cost?'] }

const MODELS: Record<
  HostedSearchProviderId,
  (fetch: Fetch) => LanguageModel
> = {
  anthropic: fetch => createAnthropic({ apiKey: 'k', fetch })('claude'),
  google: (fetch) => {
    return createGoogleGenerativeAI({ apiKey: 'k', fetch })('gemini-3-flash')
  },
  openai: fetch => createOpenAI({ apiKey: 'k', fetch }).responses('gpt-5.4'),
  qwen: (fetch) => {
    return createOpenAI({
      name: 'qwen',
      apiKey: 'k',
      baseURL: 'https://qwen.example/v1',
      fetch,
    }).responses('qwen4-max')
  },
  xai: fetch => createXai({ apiKey: 'k', fetch }).responses('grok-4'),
}

function setUp(
  providerId: HostedSearchProviderId,
  events: object[],
  price: NativeSearchPrice = { usd: 0.01, unit: 'search' },
) {
  const { fetch, requests } = createProviderFetch(events)
  const model = {
    model: MODELS[providerId](fetch as Fetch),
    reasoning: undefined,
    reasoningLevel: 'off' as const,
    providerOptions: {},
    outputLimit: 20_000,
  }
  const tracker = createResearchTracker({
    job: createResearchJob({ searchProvider: 'native' }),
    abort: () => undefined,
    save: async () => ({ isActive: true, stopRequested: false }),
  })

  function run() {
    return researchSegment({
      model,
      client: createNativeResearchSearch({
        providerId,
        price,
        pricePerMillion: { input: 1, output: 5 },
        tokenFamily: 'default',
      }),
      tracker,
      signal: new AbortController().signal,
      brief: 'Compare heat pumps.',
      plan: { title: 'Heat pumps', parts: [part] },
      part,
      priorNotes: [],
      allowance: { searchCalls: 3, pageReads: 0, sources: 15 },
      costShareUsd: null,
      pricePerMillion: { input: 1, output: 5 },
      tokenFamily: 'default',
      searchMs: 10_000,
      now: Date.now(),
    })
  }

  return { requests, run, tracker }
}

function getSources(...names: string[]) {
  return names.map((name) => {
    return { type: 'url' as const, url: `https://${name}.com/a` }
  })
}

describe('the search of OpenAI', () => {
  it('keeps an address with brackets, in a link and on its own', async () => {
    const url = 'https://en.wikipedia.org/wiki/Heat_pump_(device)'
    const { run } = setUp('openai', toResponsesEvents('gpt-5.4', [
      {
        action: {
          type: 'search',
          query: 'heat pump',
          queries: ['heat pump'],
          sources: [{ type: 'url', url }],
        },
      },
      { text: `- It moves heat (${url}).\n- It cools too [wiki](${url}).` },
    ]))
    const notes = await run()

    expect(notes.sources.map(source => source.url)).toEqual([url])
    expect(notes.notes).toContain('- It moves heat [S1].')
    expect(notes.notes).toContain('[S1].')
    expect(notes.notes).not.toContain('http')
  })

  it('turns its links into sources and drops an address it made up', async () => {
    const { requests, run, tracker } = setUp('openai', toResponsesEvents(
      'gpt-5.4',
      [
        { text: 'I will look for prices.' },
        {
          action: {
            type: 'search',
            query: 'pump price',
            queries: ['pump price'],
            sources: getSources('one', 'two'),
          },
        },
        { action: { type: 'open_page', url: 'https://two.com/a' } },
        {
          text: '- A pump costs $900. ([two.com](https://two.com/a'
            + '?utm_source=openai))\n'
            + '- [Heat pumps in 2026](https://one.com/a) last 20 years.\n'
            + '- Taxes differ ([law](https://invented.com/a)).',
          citations: [{ url: 'https://two.com/a', title: 'Two' }],
        },
      ],
    ))
    const notes = await run()

    expect(notes.notes).toBe(
      '- A pump costs $900. [S1]\n'
      + '- Heat pumps in 2026 [S2] last 20 years.\n'
      + '- Taxes differ (law).',
    )
    expect(notes.sources).toEqual([
      { id: 'S1', url: 'https://two.com/a', title: '' },
      { id: 'S2', url: 'https://one.com/a', title: 'Heat pumps in 2026' },
    ])

    const { usage } = tracker.getProgress()

    expect(usage.searchCalls).toBe(1)
    expect(usage.pageReads).toBe(1)
    expect(usage.searchCostUsd).toBeCloseTo(0.01)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.body).toMatchObject({
      max_tool_calls: 3,
      tools: [{ type: 'web_search' }],
    })
  })
})

describe('the search of xAI', () => {
  it('reads its numbered links and pays for an opened page', async () => {
    const { requests, run, tracker } = setUp('xai', toResponsesEvents(
      'grok-4',
      [
        {
          action: {
            type: 'search',
            query: 'pump price',
            sources: getSources('one', 'two'),
          },
        },
        { action: { type: 'open_page', url: 'https://one.com/a' } },
        {
          text: 'A pump costs $900.[[1]](https://one.com/a)'
            + '[[2]](https://two.com/a)',
          citations: [
            { url: 'https://one.com/a', title: '1' },
            { url: 'https://two.com/a', title: '2' },
          ],
        },
      ],
    ))
    const notes = await run()

    expect(notes.notes).toMatch(/^A pump costs \$900\. ?\[S1\] ?\[S2\]$/)
    expect(notes.sources.map(source => source.url))
      .toEqual(['https://one.com/a', 'https://two.com/a'])
    expect(notes.sources.map(source => source.title)).toEqual(['', ''])

    const { usage } = tracker.getProgress()

    expect(usage.searchCalls).toBe(1)
    expect(usage.pageReads).toBe(1)
    expect(usage.searchCostUsd).toBeCloseTo(0.02)
    expect(requests[0]!.body).toMatchObject({
      max_turns: 3,
      tools: [{ type: 'web_search' }],
    })
  })
})

describe('the search of Qwen', () => {
  it('takes the pages from the search and the marks from the text', async () => {
    const { requests, run, tracker } = setUp('qwen', toResponsesEvents(
      'qwen4-max',
      [
        {
          action: {
            type: 'search',
            query: 'pump price',
            queries: ['pump price', 'pump cost'],
            sources: getSources('one', 'two'),
          },
        },
        { text: 'A pump costs $900 https://two.com/a.' },
      ],
    ))
    const notes = await run()

    expect(notes.notes).toMatch(/^A pump costs \$900 \[S1\]/)
    expect(notes.sources.map(source => source.url))
      .toEqual(['https://two.com/a', 'https://one.com/a'])
    expect(tracker.getProgress().usage.searchCalls).toBe(1)
    expect(requests[0]!.url).toBe('https://qwen.example/v1/responses')
    expect(requests[0]!.body).toMatchObject({
      tools: [{ type: 'web_search' }],
    })
  })
})

describe('the search of Gemini', () => {
  const pages = [
    { uri: 'https://vertexaisearch.example/redirect/one', title: 'one.com' },
    { uri: 'https://vertexaisearch.example/redirect/two', title: 'two.com' },
  ]

  it('marks the words that Google proves, also after other letters', async () => {
    const first = 'Ціна помпи 900 €.'
    const { requests, run, tracker } = setUp('google', toGeminiEvents(
      [first, ' It lasts long [cite: 1].\nNobody knows more.'],
      {
        queries: ['pump price', 'pump price', 'pump life'],
        pages,
        supports: [
          {
            text: first,
            endIndex: new TextEncoder().encode(first).length,
            pages: [1],
          },
          { text: 'It lasts long', pages: [0, 1, 7] },
        ],
      },
    ))
    const notes = await run()

    expect(notes.notes).toBe(
      'Ціна помпи 900 €. [S1] It lasts long [S2, S1].\nNobody knows more.',
    )
    expect(notes.sources).toEqual([
      { id: 'S1', url: pages[1]!.uri, title: 'two.com' },
      { id: 'S2', url: pages[0]!.uri, title: 'one.com' },
    ])

    const { usage } = tracker.getProgress()

    expect(usage.searchCalls).toBe(2)
    expect(usage.searchCostUsd).toBeCloseTo(0.02)
    expect(requests[0]!.body).toMatchObject({ tools: [{ googleSearch: {} }] })
  })

  it('pays once for an answer of Gemini 2.5', async () => {
    const { run, tracker } = setUp('google', toGeminiEvents(['A fact.'], {
      queries: ['one', 'two', 'three'],
      pages,
      supports: [{ text: 'A fact.', pages: [0] }],
    }), { usd: 0.035, unit: 'answer' })

    await run()

    const { usage } = tracker.getProgress()

    expect(usage.searchCalls).toBe(3)
    expect(usage.searchCostUsd).toBeCloseTo(0.035)
  })

  it('never uses an answer without a proof', async () => {
    const { requests, run } = setUp(
      'google',
      toGeminiEvents(['I know this by heart.'], null),
    )

    await expect(run()).rejects.toThrow('did not search')
    expect(requests).toHaveLength(2)
  })
})

describe('createNativeResearchSearch', () => {
  it.each(['deepseek', 'moonshotai', null] as const)(
    'refuses %s, which has no search inside an answer',
    (providerId) => {
      expect(() => createNativeResearchSearch({
        providerId,
        price: { usd: null, unit: 'search' },
        pricePerMillion: null,
        tokenFamily: 'default',
      })).toThrow('cannot search the web itself')
    },
  )
})
