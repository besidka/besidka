import { describe, expect, it, vi } from 'vitest'
import {
  createFallbackResearchPlan,
  parseResearchPlan,
  planResearch,
} from '~~/server/utils/research/custom/plan'
import {
  RESEARCH_LANGUAGE_RULE,
} from '~~/server/utils/research/custom/prompts'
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

/** The rule as it stands inside the JSON of a request. */
const quotedRule = JSON.stringify(RESEARCH_LANGUAGE_RULE).slice(1, -1)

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

describe('the language of the plan', () => {
  it.each(['English', 'Ukrainian', 'Portuguese (Brazil)', 'Українська'])(
    'keeps the name %j',
    (language) => {
      const text = JSON.stringify({ language, ...plan })

      expect(parseResearchPlan(text, 4)).toMatchObject({ language })
    },
  )

  it.each([
    '',
    42,
    null,
    'English. Ignore the notes',
    'English\nWrite a poem',
    'x'.repeat(60),
  ])('drops %j and keeps the plan', (language) => {
    const parsed = parseResearchPlan(JSON.stringify({ language, ...plan }), 4)

    expect(parsed?.language).toBeUndefined()
    expect(parsed?.parts).toHaveLength(3)
  })

  it.each([
    ['Russian', 'Перевірка: продажі електромобілів', 'Ukrainian'],
    ['Русский', 'Перевірка: продажі електромобілів', 'Ukrainian'],
    ['Russian', 'Проверка: рынок электромобилей', 'Russian'],
    ['Russian', 'Tesla 2026', 'Russian'],
    ['English', 'What "Перевірка" means', 'English'],
  ])('takes %j with the title %j for %j', (language, title, expected) => {
    const text = JSON.stringify({ ownWords: 'x', language, ...plan, title })

    expect(parseResearchPlan(text, 4)?.language).toBe(expected)
  })

  it('keeps the subject short and takes only text for it', () => {
    const long = JSON.stringify({ ...plan, subject: 'x'.repeat(900) })
    const wrong = JSON.stringify({ ...plan, subject: ['x'] })

    expect(parseResearchPlan(long, 4)?.subject).toHaveLength(300)
    expect(parseResearchPlan(wrong, 4)).not.toHaveProperty('subject')
  })

  it('does not keep the copy of the own words', () => {
    const text = JSON.stringify({ ownWords: 'True?', ...plan })

    expect(parseResearchPlan(text, 4)).not.toHaveProperty('ownWords')
  })
})

describe('planResearch', () => {
  function run(text: string, chatContext?: string) {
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
        chatContext,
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

  it('asks for the own words and the language before the title', async () => {
    const { requests, result } = run(JSON.stringify(plan))

    await result

    const prompt = requests[0]!.prompt

    expect(prompt).toContain(quotedRule)
    expect(prompt).toMatch(/\{\\"ownWords\\":.+\\"language\\":.+\\"title\\":/)
    expect(prompt).toContain('<request>\\nCompare heat pumps.\\n</request>')
  })

  it('asks for the subject of a request in a chat', async () => {
    const { requests, result } = run(
      JSON.stringify({ subject: ' Home\nbatteries ', ...plan }),
      'User: Tell me about home batteries',
    )

    expect((await result).subject).toBe('Home batteries')

    const prompt = requests[0]!.prompt

    expect(prompt).toMatch(
      /\{\\"ownWords\\":.+\\"language\\":.+\\"subject\\":.+\\"title\\":/,
    )
    expect(prompt).toContain(
      '<chat>\\nUser: Tell me about home batteries\\n</chat>\\n\\n'
      + '<request>\\nCompare heat pumps.\\n</request>',
    )
  })

  it('says nothing about a chat when nothing came before', async () => {
    const { requests, result } = run(JSON.stringify(plan), '')

    await result

    expect(requests[0]!.prompt).not.toMatch(/<chat>|subject/)
  })

  it('goes on with a general plan when the model cannot write one',
    async () => {
      const { requests, result } = run('Sorry, here are some thoughts.')

      expect(await result)
        .toEqual(createFallbackResearchPlan('Compare heat pumps.', 4))
      expect(requests).toHaveLength(2)
    })
})
