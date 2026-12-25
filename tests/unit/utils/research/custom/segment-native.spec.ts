import { describe, expect, it, vi } from 'vitest'
import type { ResearchStepProgress } from '~~/server/utils/research/custom/types.d'
import {
  createNativeResearchSearch,
} from '~~/server/utils/research/custom/native-search'
import {
  researchSegment,
  type ResearchSegmentInput,
} from '~~/server/utils/research/custom/segment'
import { createResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  createResearchJob,
  createScriptedResearchModel,
  type ScriptedAnswer,
  type ScriptedRequest,
} from '../../../../setup/helpers/research-run'

const part = { title: 'Prices', questions: ['What does one cost?'] }
const pricePerMillion = { input: 1, output: 5 }

function setUp(
  answer: (request: ScriptedRequest) => ScriptedAnswer,
  changes: Partial<ResearchSegmentInput> = {},
) {
  const model = createScriptedResearchModel(answer)
  const abortController = new AbortController()
  const state = { isActive: true }
  const saved: ResearchStepProgress[] = []
  const tracker = createResearchTracker({
    job: createResearchJob({ searchProvider: 'native' }),
    abort: () => abortController.abort(),
    save: async (progress) => {
      saved.push(structuredClone(progress))

      return { isActive: state.isActive, stopRequested: false }
    },
  })
  const search = createNativeResearchSearch({
    providerId: 'anthropic',
    price: { usd: 0.01, unit: 'search' },
    pricePerMillion,
    tokenFamily: 'default',
  })
  const createRequest = vi.fn(search.createRequest)
  const input: ResearchSegmentInput = {
    model: model.model,
    client: { ...search, createRequest },
    tracker,
    signal: abortController.signal,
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
    ...changes,
  }

  return { createRequest, input, model, saved, state, tracker }
}

function getPages(...names: string[]) {
  return names.map(name => ({ url: `https://${name}.com/a`, title: name }))
}

describe('researchSegment with the search of the model', () => {
  it('marks the text with the pages that the provider cites', async () => {
    const { createRequest, input, model, tracker } = setUp(() => ({
      native: [
        { text: 'Let me search for prices.' },
        { query: 'pump price', pages: getPages('one', 'two') },
        { text: 'Now the taxes.' },
        {
          query: 'pump tax',
          pages: [{
            url: 'https://three.com/a',
            title: 'three',
            pageAge: 'March 5, 2026',
          }],
        },
        { text: '- ' },
        {
          text: 'A pump costs $900 [S9].\n',
          cites: ['https://www.two.com/a/', 'https://three.com/a'],
        },
        { text: 'Taxes differ.' },
      ],
    }))
    const notes = await researchSegment(input)

    expect(notes.notes)
      .toBe('- A pump costs $900. [S1, S2]\nTaxes differ.')
    expect(notes.sources).toEqual([
      { id: 'S1', url: 'https://two.com/a', title: 'two' },
      {
        id: 'S2',
        url: 'https://three.com/a',
        title: 'three',
        publishedDate: '2026-03-05',
      },
      { id: 'S3', url: 'https://one.com/a', title: 'one' },
    ])
    expect(createRequest).toHaveBeenCalledWith(3)
    expect(model.requests).toHaveLength(1)

    const { sources, trace, usage } = tracker.getProgress()

    expect(sources).toBe(3)
    expect(usage.searchCalls).toBe(2)
    expect(usage.searchCostUsd).toBeCloseTo(0.02)
    expect(trace).toContainEqual({ kind: 'search', text: 'pump tax' })
  })

  it('names the language of the plan', async () => {
    const { input, model } = setUp(() => ({
      native: [
        { query: 'pumps', pages: getPages('one') },
        { text: 'A fact.', cites: ['https://one.com/a'] },
      ],
    }), { plan: { language: 'Ukrainian', title: 'Pumps', parts: [part] } })

    await researchSegment(input)

    expect(model.requests[0]!.prompt)
      .toContain('Write in Ukrainian, also when')
  })

  it('keeps the cited pages when there are too many', async () => {
    const { input } = setUp(() => ({
      native: [
        { query: 'pumps', pages: getPages('one', 'two', 'three') },
        { text: 'A fact.', cites: ['https://three.com/a'] },
      ],
    }), { allowance: { searchCalls: 3, pageReads: 0, sources: 2 } })
    const notes = await researchSegment(input)

    expect(notes.sources.map(source => source.title)).toEqual(['three', 'one'])
  })

  it('asks again when the answer comes from memory', async () => {
    const { input, model } = setUp((request) => {
      return request.prompt.includes('so it was thrown away')
        ? {
          native: [
            { query: 'pumps', pages: getPages('one') },
            { text: 'A fact.', cites: ['https://one.com/a'] },
          ],
        }
        : 'I know this by heart.'
    })
    const notes = await researchSegment(input)

    expect(notes.notes).toBe('A fact. [S1]')
    expect(model.requests).toHaveLength(2)
  })

  it.each([
    ['never searches', 'did not search', ['A fact.']],
    ['cites nothing', 'gave no sources', [
      { query: 'pumps', pages: getPages('one') },
      { text: 'A fact.' },
    ]],
    ['cites a page that no search returned', 'gave no sources', [
      { query: 'pumps', pages: getPages('one') },
      { text: 'A fact.', cites: ['https://invented.com/a'] },
    ]],
  ])('gives up on a model that %s', async (_name, message, answer) => {
    const { input, model } = setUp(() => {
      return typeof answer[0] === 'string'
        ? answer[0]
        : { native: answer } as ScriptedAnswer
    })

    await expect(researchSegment(input)).rejects.toThrow(message)
    expect(model.requests).toHaveLength(2)
  })

  it('counts and pays only for the searches that worked', async () => {
    const { input, tracker } = setUp(() => ({
      native: [
        { query: 'pumps', errorCode: 'unavailable' },
        { query: 'heat pumps', pages: getPages('one') },
        { text: 'A fact.', cites: ['https://one.com/a'] },
      ],
    }))

    await researchSegment(input)

    expect(tracker.getProgress().usage.searchCalls).toBe(1)
  })

  it('gives a repeated answer only the searches that are left', async () => {
    const search = { query: 'pumps', pages: getPages('one') }
    const { createRequest, input, tracker } = setUp((request) => {
      return {
        native: request.prompt.includes('so it was thrown away')
          ? [search, { text: 'A fact.', cites: ['https://one.com/a'] }]
          : [search, search, { text: 'No source.' }],
      }
    })

    await researchSegment(input)

    expect(createRequest.mock.calls).toEqual([[3], [1]])
    expect(tracker.getProgress().usage.searchCalls).toBe(3)
  })

  it('does not ask again without a search left', async () => {
    const search = { query: 'pumps', pages: getPages('one') }
    const { input, model } = setUp(() => ({
      native: [search, search, search, { text: 'No source.' }],
    }))

    await expect(researchSegment(input)).rejects.toThrow('gave no sources')
    expect(model.requests).toHaveLength(1)
  })

  it('asks for fewer searches when the cost share is small', async () => {
    const { createRequest, input } = setUp(() => ({
      native: [
        { query: 'pumps', pages: getPages('one') },
        { text: 'A fact.', cites: ['https://one.com/a'] },
      ],
    }), { costShareUsd: 0.05 })

    await researchSegment(input)

    expect(createRequest).toHaveBeenCalledWith(1)
  })

  it('gives the reasoning no more room than the share pays for', async () => {
    async function getLimit(costShareUsd: number | null) {
      const { input, model } = setUp(() => ({
        native: [
          { query: 'prices', pages: getPages('a') },
          { text: 'Cheap.', cites: ['https://a.com/a'] },
        ],
      }), { costShareUsd })

      await researchSegment({
        ...input,
        model: { ...input.model, reasoningLevel: 'high' },
      })

      return model.limits[0]!
    }

    expect(await getLimit(null)).toBe(36_000)
    expect(await getLimit(0.2)).toBeLessThan(36_000)
    expect(await getLimit(0.2)).toBeGreaterThanOrEqual(12_000)
    expect(await getLimit(0.06)).toBe(12_000)
  })

  it('sends nothing when the share cannot pay for one search', async () => {
    const { input, model } = setUp(() => 'Never sent.', { costShareUsd: 0.001 })

    await expect(researchSegment(input)).rejects.toThrow('left no money')
    expect(model.requests).toHaveLength(0)
  })

  it('does not ask twice when the share cannot pay for it', async () => {
    const { input, model } = setUp(() => 'From memory.', {
      costShareUsd: 0.039,
    })

    await expect(researchSegment(input)).rejects.toThrow('did not search')
    expect(model.requests).toHaveLength(1)
  })

  it('explains that the account does not allow web search', async () => {
    const { input, model } = setUp(() => ({
      error: new Error('Web search is not enabled for this organization'),
    }))

    await expect(researchSegment(input)).rejects.toMatchObject({
      message: 'Web search is turned off in your Anthropic account.',
      status: 400,
    })
    expect(model.requests).toHaveLength(1)
  })

  it('stops with the run', async () => {
    const { input, model, state } = setUp(() => ({
      native: [{ query: 'pumps', pages: getPages('one') }],
    }))

    state.isActive = false

    await expect(researchSegment(input)).rejects.toThrow()
    expect(model.requests).toHaveLength(1)
  })
})
