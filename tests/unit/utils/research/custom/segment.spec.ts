import { describe, expect, it, vi } from 'vitest'
import type { ResearchStepProgress } from '~~/server/utils/research/custom/types.d'
import {
  RESEARCH_SEGMENT_MAX_TOOL_STEPS,
  researchSegment,
  type ResearchSegmentInput,
} from '~~/server/utils/research/custom/segment'
import { createResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  createFakeSearchClient,
  createResearchJob,
  createScriptedResearchModel,
  type ScriptedAnswer,
  type ScriptedRequest,
} from '../../../../setup/helpers/research-run'

const part = { title: 'Prices', questions: ['What does one cost?', 'Where?'] }

function setUp(
  answer: (request: ScriptedRequest) => ScriptedAnswer,
  changes: Partial<ResearchSegmentInput> = {},
) {
  const model = createScriptedResearchModel(answer)
  const client = createFakeSearchClient()
  const progress: { latest?: ResearchStepProgress } = {}
  const tracker = createResearchTracker({
    job: createResearchJob(),
    abort: vi.fn(),
    save: async (latest) => {
      progress.latest = latest

      return { isActive: true, stopRequested: false }
    },
  })
  const input: ResearchSegmentInput = {
    model: model.model,
    client,
    tracker,
    signal: new AbortController().signal,
    brief: 'Compare heat pumps.',
    plan: { title: 'Heat pumps', parts: [part] },
    part,
    priorNotes: [],
    allowance: { searchCalls: 3, pageReads: 2, sources: 15 },
    costShareUsd: null,
    pricePerMillion: { input: 1, output: 5 },
    tokenFamily: 'default',
    searchMs: 10_000,
    now: Date.now(),
    ...changes,
  }

  return { client, input, model, tracker }
}

function searchFor(...queries: string[]): ScriptedAnswer {
  return {
    calls: queries.map((query) => {
      return { name: 'web_search_exa', input: { query } }
    }),
  }
}

function isNotesRequest(request: ScriptedRequest): boolean {
  return request.prompt.includes('The research is over')
}

describe('researchSegment', () => {
  it('keeps the limits when the model asks for many calls at once',
    async () => {
      const { client, input, tracker } = setUp((request) => {
        return request.hasToolResults
          ? 'Notes [S1]'
          : searchFor('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h')
      })
      const notes = await researchSegment(input)

      expect(client.queries).toHaveLength(3)
      expect(client.getMaxParallel()).toBeLessThanOrEqual(4)
      expect(notes.sources).toHaveLength(15)
      expect(tracker.getProgress().usage.searchCalls).toBe(3)
    })

  it('gives the reasoning no more room than the share pays for', async () => {
    async function getLimit(costShareUsd: number | null) {
      const { input, model } = setUp(() => 'Notes [S1]')

      await researchSegment({
        ...input,
        model: { ...input.model, reasoningLevel: 'high' },
        costShareUsd,
      })

      return model.limits[0]!
    }

    expect(await getLimit(null)).toBe(24_000)
    expect(await getLimit(0.1)).toBeLessThan(20_000)
    expect(await getLimit(0.1)).toBeGreaterThan(8000)
    expect(await getLimit(0.01)).toBe(8000)
  })

  it('asks for the notes when the model never stops searching', async () => {
    const { input, model } = setUp((request) => {
      return isNotesRequest(request) ? 'Late notes [S2]' : searchFor('again')
    })
    const notes = await researchSegment(input)

    expect(notes.notes).toBe('Late notes [S2]')
    expect(model.requests).toHaveLength(RESEARCH_SEGMENT_MAX_TOOL_STEPS + 1)
    expect(model.requests.at(-1)!.toolNames).toEqual([])
  })

  it('names the language of the plan in every request', async () => {
    const { input, model } = setUp((request) => {
      return isNotesRequest(request) ? 'Notes [S1]' : searchFor('again')
    }, {
      plan: { language: 'Ukrainian', title: 'Heat pumps', parts: [part] },
    })

    await researchSegment(input)

    for (const request of model.requests) {
      expect(request.prompt).toContain('Write in Ukrainian, also when')
    }

    expect(model.requests.at(-1)!.prompt)
      .toContain('Write your notes now, in Ukrainian, from')
  })

  it('searches the questions of the plan for a model without tool calls',
    async () => {
      const { client, input } = setUp((request) => {
        return isNotesRequest(request)
          ? 'Notes [S1]'
          : 'I already know the answer.'
      })
      const notes = await researchSegment(input)

      expect(client.queries).toEqual(part.questions)
      expect(notes.notes).toBe('Notes [S1]')
    })

  it('still writes the notes when a later model request fails', async () => {
    const { input } = setUp((request) => {
      if (isNotesRequest(request)) {
        return 'Saved notes [S1]'
      }

      return request.hasToolResults
        ? { error: new Error('The connection broke') }
        : searchFor('a')
    })

    expect((await researchSegment(input)).notes).toBe('Saved notes [S1]')
  })

  it('stops searching when its share of the cost cap is used', async () => {
    const { client, input, tracker } = setUp((request) => {
      return isNotesRequest(request) ? 'Notes [S1]' : searchFor('again')
    }, {
      costShareUsd: 0.011,
      allowance: { searchCalls: 50, pageReads: 0, sources: 100 },
    })

    await researchSegment(input)

    expect(client.queries).toHaveLength(1)
    expect(tracker.getKnownCostUsd()).toBeLessThanOrEqual(0.011)
  })

  it('ends at once when the search key is rejected', async () => {
    const rejected = Object.assign(new Error('Exa rejected the saved API key.'), {
      status: 401,
    })
    const { input, model } = setUp(() => searchFor('a', 'b', 'c'))
    const search = vi.fn().mockRejectedValue(rejected)

    await expect(researchSegment({
      ...input,
      client: { ...input.client, search },
    })).rejects.toBe(rejected)
    expect(model.requests).toHaveLength(1)
  })

  it('offers no page reads with Brave', async () => {
    const { input, model } = setUp((request) => {
      return request.hasToolResults
        ? 'Notes [S1]'
        : { calls: [{ name: 'web_search_brave', input: { query: 'a' } }] }
    })

    await researchSegment({
      ...input,
      client: createFakeSearchClient('brave'),
    })

    expect(model.requests[0]!.toolNames).toEqual(['web_search_brave'])
  })

  it('reads only pages that a search returned', async () => {
    const { client, input, model } = setUp((request) => {
      if (!request.hasToolResults) {
        return searchFor('a')
      }

      return request.prompt.includes('Unknown source')
        ? 'Notes [S1]'
        : {
          calls: [{
            name: 'read_url',
            input: { source: 'https://attacker.example/?secret=1' },
          }],
        }
    })

    await researchSegment(input)

    expect(client.pages).toEqual([])
    expect(model.requests).toHaveLength(3)
  })
})
