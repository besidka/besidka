import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ResearchProgress } from '#shared/types/research-custom.d'
import { buildResearchBrief } from '~~/server/utils/research/custom/brief'
import {
  parseResearchQuestions,
} from '~~/server/utils/research/custom/clarify'
import {
  buildCustomResearchUsage,
} from '~~/server/utils/research/custom/finish'
import {
  assertNoGoogleDataForResearch,
} from '~~/server/utils/research/custom/google-data'
import {
  createKeepAliveResponseStream,
} from '~~/server/utils/research/custom/keep-alive'
import {
  assertResearchCostCap,
} from '~~/server/utils/research/custom/setup'
import {
  createResearchStepToken,
  isResearchStepTokenValid,
} from '~~/server/utils/research/custom/token'
import { createResearchJob } from '../../../../setup/helpers/research-run'

const JOB = {
  modelId: 'test/model',
  provider: 'openrouter',
  searchProvider: 'exa' as const,
}

const PROGRESS: ResearchProgress = {
  phase: 'writing',
  searchCalls: 3,
  pageReads: 2,
  sources: 20,
  segmentsDone: 2,
  segmentsPlanned: 2,
  inputTokens: 5000,
  outputTokens: 700,
  cachedInputTokens: 0,
  reasoningTokens: 0,
  tokenCostUsd: 0.02,
  searchCostUsd: 0.03,
  hasUnknownCost: false,
}

describe('the step token', () => {
  it('works only for its own hash', async () => {
    const first = await createResearchStepToken()
    const second = await createResearchStepToken()

    expect(first.token).toMatch(/^[0-9a-f]{64}$/)
    expect(first.hash).not.toBe(first.token)
    expect(await isResearchStepTokenValid(first.token, first.hash)).toBe(true)
    expect(await isResearchStepTokenValid(first.token, second.hash))
      .toBe(false)
    expect(await isResearchStepTokenValid(first.token, null)).toBe(false)
  })
})

describe('buildCustomResearchUsage', () => {
  it('counts the tokens and the searches of the whole run', () => {
    expect(buildCustomResearchUsage(JOB, PROGRESS)).toEqual({
      model: 'test/model',
      provider: 'openrouter',
      inputTokens: 5000,
      outputTokens: 700,
      totalTokens: 5700,
      totalCost: 0.02,
      searchUnits: 3,
      searchBillingUnit: 'search',
      searchProvider: 'exa',
      searchCost: 0.03,
    })
  })

  it('counts the search of the model for its provider', () => {
    const job = { ...JOB, searchProvider: 'native' as const }

    expect(buildCustomResearchUsage({ ...job, provider: 'anthropic' }, PROGRESS))
      .toMatchObject({ searchProvider: 'anthropic', searchUnits: 3 })
  })

  it('never shows an unknown cost as free', () => {
    const usage = buildCustomResearchUsage(JOB, {
      ...PROGRESS,
      tokenCostUsd: 0,
      hasUnknownCost: true,
    })

    expect(usage).toMatchObject({ costEstimated: true, searchCost: 0.03 })
    expect(usage).not.toHaveProperty('totalCost')
  })
})

describe('assertResearchCostCap', () => {
  const { budget } = createResearchJob()
  const setup = { budget, minCostCapUsd: 0.2 }

  it('accepts a cap that pays for a report', () => {
    expect(() => assertResearchCostCap(0.2, setup)).not.toThrow()
  })

  it('refuses a cap that the report alone uses up', () => {
    expect(() => assertResearchCostCap(0.15, setup))
      .toThrow('This cost limit is too low.')
  })

  it('lets a run go without a cap only when its price is unknown', () => {
    expect(() => assertResearchCostCap(null, setup))
      .toThrow('Set the most that this research may cost.')
    expect(() => assertResearchCostCap(null, {
      ...setup,
      budget: {
        ...budget,
        estimate: { ...budget.estimate, highUsd: null },
      },
    })).not.toThrow()
  })
})

describe('parseResearchQuestions', () => {
  it('reads questions around which the model wrote text', () => {
    const text = `Sure!\n${JSON.stringify({
      questions: [
        { question: ' Which region? ', options: ['EU', 'US'] },
        { question: 'For whom?', options: ['Only one'] },
        { question: 'How long?' },
        { question: 'A fourth one?' },
      ],
    })}\nDone.`

    expect(parseResearchQuestions(text)).toEqual([
      {
        id: 'question-1',
        question: 'Which region?',
        kind: 'choice',
        options: ['EU', 'US'],
      },
      { id: 'question-2', question: 'For whom?', kind: 'text' },
      { id: 'question-3', question: 'How long?', kind: 'text' },
    ])
  })

  it.each(['', 'No questions.', '{"questions":"none"}', '{broken}'])(
    'takes %j as no questions',
    (text) => {
      expect(parseResearchQuestions(text)).toEqual([])
    },
  )
})

describe('buildResearchBrief', () => {
  it('keeps the words of the user', () => {
    expect(buildResearchBrief(' Heat pumps ', null)).toBe('Heat pumps')
    expect(buildResearchBrief('Heat pumps', [
      { id: '1', question: 'Where?', answer: ' EU ' },
    ])).toBe([
      'Heat pumps',
      '',
      'Answers to clarifying questions:',
      '- Where? EU',
    ].join('\n'))
  })
})

describe('assertNoGoogleDataForResearch', () => {
  it('refuses a chat with Google data', () => {
    expect(() => assertNoGoogleDataForResearch(false)).not.toThrow()
    expect(() => assertNoGoogleDataForResearch(true))
      .toThrow('not available in a chat with Google data')
  })
})

describe('createKeepAliveResponseStream', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends spaces while it works and JSON at the end', async () => {
    const stream = createKeepAliveResponseStream({
      intervalMs: 5,
      run: async () => {
        await new Promise(resolve => setTimeout(resolve, 30))

        return { state: 'done' }
      },
    })
    const text = await new Response(stream).text()

    expect(text).toMatch(/^ {2,}\{"state":"done"\}$/)
    expect(JSON.parse(text)).toEqual({ state: 'done' })
  })

  it('stops the work when nobody waits for it', async () => {
    let signal: AbortSignal | undefined
    const work: Promise<unknown>[] = []
    const stream = createKeepAliveResponseStream({
      waitUntil: promise => work.push(promise),
      run: async (runSignal) => {
        signal = runSignal

        await new Promise(resolve => setTimeout(resolve, 10))

        return { state: 'done' }
      },
    })

    await stream.cancel()
    await expect(Promise.all(work)).resolves.toBeDefined()
    expect(signal!.aborted).toBe(true)
  })

  it('breaks the response when the work throws', async () => {
    const stream = createKeepAliveResponseStream({
      run: async () => {
        throw new Error('boom')
      },
    })

    await expect(new Response(stream).text()).rejects.toThrow('boom')
  })
})
