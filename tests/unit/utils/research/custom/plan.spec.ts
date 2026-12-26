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

  it('does not keep the copy of the own words', () => {
    const text = JSON.stringify({ ownWords: 'True?', ...plan })

    expect(parseResearchPlan(text, 4)).not.toHaveProperty('ownWords')
  })
})

describe('planResearch', () => {
  function run(text: string | string[], chatContext?: string) {
    const answers = [text].flat()
    const scripted = createScriptedResearchModel(() => {
      return answers.length > 1 ? answers.shift()! : answers[0]!
    })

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

  describe('in a chat', () => {
    const chatContext = 'User: Tell me about home batteries'

    it('plans from the subject without the chat', async () => {
      const { requests, result } = run(
        ['{"subject":" Home\\nbatteries "}', JSON.stringify(plan)],
        chatContext,
      )

      expect(await result).toMatchObject({
        subject: 'Home batteries',
        title: plan.title,
      })
      expect(requests).toHaveLength(2)
      expect(requests[0]!.prompt).toContain(
        `<chat>\\n${chatContext}\\n</chat>\\n\\n`
        + '<request>\\nCompare heat pumps.\\n</request>',
      )
      expect(requests[1]!.prompt).not.toMatch(/<chat>|Tell me about/)
      expect(requests[1]!.prompt).toContain(
        'What the request is about: Home batteries\\n\\n<request>',
      )
    })

    it('asks again for a subject that cannot be read', async () => {
      const { requests, result } = run(
        ['Batteries!', '{"subject":"Batteries"}', JSON.stringify(plan)],
        chatContext,
      )

      expect((await result).subject).toBe('Batteries')
      expect(requests).toHaveLength(3)
    })

    it('makes the general plan from the subject', async () => {
      const { result } = run(['{"subject":"Batteries"}', 'Sorry.'], chatContext)

      expect(await result).toEqual({
        ...createFallbackResearchPlan('Batteries', 4),
        subject: 'Batteries',
      })
    })
  })

  it('says nothing about a chat when nothing came before', async () => {
    const { requests, result } = run(JSON.stringify(plan), '')

    await result

    expect(requests).toHaveLength(1)
    expect(requests[0]!.prompt).not.toMatch(/chat|is about/)
  })

  describe('with a short Ukrainian question', () => {
    const russian = {
      ownWords: 'Чи це правда?',
      language: 'Russian',
      ...plan,
      title: 'Проверка фактов о рынке',
    }

    it('asks once more for a Ukrainian plan', async () => {
      const { requests, result } = run([
        JSON.stringify(russian),
        JSON.stringify({
          ...russian,
          language: 'Ukrainian',
          title: 'Перевірка',
        }),
      ])

      expect(await result).toMatchObject({
        language: 'Ukrainian',
        title: 'Перевірка',
      })
      expect(requests).toHaveLength(2)
      expect(requests[0]!.prompt).toContain(quotedRule)
      expect(requests[1]!.prompt).not.toContain(quotedRule)
      expect(requests[1]!.prompt).toContain('The user writes in Ukrainian')
    })

    it('asks once more when only the text is Russian', async () => {
      const { requests, result } = run(
        JSON.stringify({ ...russian, language: 'Ukrainian' }),
      )

      await result

      expect(requests).toHaveLength(2)
    })

    it('keeps the plan and the language when that fails', async () => {
      const { requests, result } = run([JSON.stringify(russian), 'Sorry.'])

      expect(await result).toMatchObject({
        language: 'Ukrainian',
        title: russian.title,
      })
      expect(requests).toHaveLength(3)
    })

    it.each([
      ['Bulgarian', 'Проверка на фактите за пазара, които търсите'],
      ['Belarusian', 'Праверка фактаў: рынак электрамабіляў'],
      ['Serbian', 'Провера навода о тржишту'],
      ['English', 'Overview of the насос market'],
    ])('believes a plan in %s', async (language, title) => {
      const { requests, result } = run(
        JSON.stringify({ ...russian, language, title }),
      )

      expect(await result).toMatchObject({ language, title })
      expect(requests).toHaveLength(1)
    })

    it.each([
      ['Это правда?', 'Russian'],
      ['Чи це правда? Звіт російською', 'Russian'],
    ])('leaves the plan for %j in %s', async (ownWords, language) => {
      const { requests, result } = run(JSON.stringify({ ...russian, ownWords }))

      expect((await result).language).toBe(language)
      expect(requests).toHaveLength(1)
    })
  })

  it('goes on with a general plan when the model cannot write one',
    async () => {
      const { requests, result } = run('Sorry, here are some thoughts.')

      expect(await result)
        .toEqual(createFallbackResearchPlan('Compare heat pumps.', 4))
      expect(requests).toHaveLength(2)
    })
})
