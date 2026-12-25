import { describe, expect, it, vi } from 'vitest'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import {
  RESEARCH_LANGUAGE_RULE,
} from '~~/server/utils/research/custom/prompts'
import { writeResearchReport } from '~~/server/utils/research/custom/report'
import { createResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  createResearchJob,
  createScriptedResearchModel,
  type ScriptedAnswer,
} from '../../../../setup/helpers/research-run'

const notes = [{
  title: 'Prices',
  notes: 'Cheap [S1].',
  sources: [{ id: 'S1', url: 'https://a.example/one', title: 'One' }],
}]

async function write(
  answer: ScriptedAnswer,
  affordableTokens = Infinity,
  reasoningLevel: ReasoningLevel = 'off',
  language?: string,
) {
  const { limits, model, requests } = createScriptedResearchModel(() => answer)
  const report = await writeResearchReport({
    model: { ...model, reasoningLevel },
    tracker: createResearchTracker({
      job: createResearchJob(),
      abort: vi.fn(),
      save: async () => ({ isActive: true, stopRequested: false }),
    }),
    signal: new AbortController().signal,
    brief: 'Compare heat pumps.',
    plan: {
      language,
      title: 'Heat pumps',
      parts: [
        { title: 'Prices', questions: ['a'] },
        { title: 'Noise', questions: ['b'] },
      ],
    },
    notes,
    preset: 'quick',
    getAffordableTokens: () => affordableTokens,
    now: Date.now(),
  })

  return { report, prompt: requests[0]!.prompt, limit: limits[0] }
}

/** The rule as it stands inside the JSON of a request. */
const quotedRule = JSON.stringify(RESEARCH_LANGUAGE_RULE).slice(1, -1)

describe('writeResearchReport', () => {
  it('tells the model which parts are missing', async () => {
    const { prompt, report } = await write('Cheap [1].')

    expect(prompt).toContain('Not researched, say so in the report:\\n- Noise')
    expect(prompt).toContain('[1] One (a.example)')
    expect(report).toMatchObject({
      text: 'Cheap [1](https://a.example/one).',
      isTruncated: false,
    })
  })

  it('names the language of the plan, else describes how to find it',
    async () => {
      const named = await write('Cheap [1].', Infinity, 'off', 'Ukrainian')

      expect(named.prompt).toContain('Write in Ukrainian, also when')
      expect(named.prompt).toContain('Write the report now, in Ukrainian.')

      const { prompt } = await write('Cheap [1].')

      expect(prompt).toContain(quotedRule)
      expect(prompt)
        .toContain('Write the report now, in the language of the report.')
      expect(prompt).not.toContain('undefined')
    })

  it('keeps a long report that the model could not finish', async () => {
    const { report } = await write({
      text: `${'word '.repeat(600)}[1]`,
      finishReason: 'length',
    })

    expect(report.isTruncated).toBe(true)
  })

  it('writes no more than the cost cap pays for', async () => {
    expect((await write('Cheap [1].')).limit).toBe(24_000)
    expect((await write('Cheap [1].', 5000)).limit).toBe(5000)
    await expect(write('Cheap [1].', 1999))
      .rejects.toThrow('The cost limit leaves no room for the report.')
  })

  it('gives the reasoning room next to the report', async () => {
    expect((await write('Cheap [1].', Infinity, 'medium')).limit).toBe(48_000)
    expect((await write('Cheap [1].', 5000, 'medium')).limit).toBe(5000)
    await expect(write('Cheap [1].', 3999, 'medium'))
      .rejects.toThrow('The cost limit leaves no room for the report.')
  })

  it('refuses a short piece of a report', async () => {
    await expect(write({ text: 'word', finishReason: 'length' }))
      .rejects.toThrow('The model did not finish the report.')
  })

  it('refuses a report without a single source', async () => {
    await expect(write('Cheap.'))
      .rejects.toThrow('The model wrote a report without sources.')
    await expect(write('Cheap [7].'))
      .rejects.toThrow('The model wrote a report without sources.')
  })

  it('asks for the numbers of the sources last', async () => {
    expect((await write('Cheap [1].')).prompt)
      .toMatch(/without these numbers is thrown away\.[^a-z]*$/)
  })
})
