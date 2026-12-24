import { describe, expect, it, vi } from 'vitest'
import {
  createFallbackResearchPlan,
  parseResearchPlan,
  planResearch,
} from '~~/server/utils/research/custom/plan'
import { createResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  createResearchJob,
  createScriptedResearchModel,
} from '../../../../setup/helpers/research-run'

const plan = {
  title: 'Heat pumps',
  parts: [
    { title: 'Prices', questions: ['How much?'] },
    { title: 'Noise', questions: [] },
    { title: 'Third', questions: ['Why?'] },
  ],
}

describe('parseResearchPlan', () => {
  it('reads JSON inside a code fence and keeps the limit of parts', () => {
    const text = `Here it is:\n\`\`\`json\n${JSON.stringify(plan)}\n\`\`\``

    expect(parseResearchPlan(text, 2)).toEqual({
      title: 'Heat pumps',
      parts: [
        { title: 'Prices', questions: ['How much?'] },
        { title: 'Noise', questions: ['Noise'] },
      ],
    })
  })

  it.each(['', 'No JSON', '{"parts":[]}', '{broken}'])(
    'has no plan in %j',
    (text) => {
      expect(parseResearchPlan(text, 4)).toBeNull()
    },
  )
})

describe('planResearch', () => {
  function run(text: string) {
    const scripted = createScriptedResearchModel(() => text)

    return {
      requests: scripted.requests,
      result: planResearch({
        model: scripted.model,
        tracker: createResearchTracker({
          job: createResearchJob(),
          abort: vi.fn(),
          save: async () => ({ isActive: true, stopRequested: false }),
        }),
        signal: new AbortController().signal,
        brief: 'Compare heat pumps.',
        maxParts: 4,
        now: Date.now(),
      }),
    }
  }

  it('returns the plan of the model', async () => {
    const { requests, result } = run(JSON.stringify(plan))

    expect((await result).parts).toHaveLength(3)
    expect(requests).toHaveLength(1)
  })

  it('goes on with a general plan when the model cannot write one',
    async () => {
      const { requests, result } = run('Sorry, here are some thoughts.')

      expect(await result)
        .toEqual(createFallbackResearchPlan('Compare heat pumps.', 4))
      expect(requests).toHaveLength(2)
    })
})
