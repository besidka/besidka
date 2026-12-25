import { describe, expect, it } from 'vitest'
import {
  addReasoningRoom,
  getThinkingBudgetProvider,
  limitResearchOutput,
} from '~~/server/utils/research/custom/reasoning'
import {
  getResearchSearchMs,
  getResearchStepTimeoutMs,
} from '~~/server/utils/research/custom/timing'
import { getResearchCaps } from '#shared/utils/research-custom'
import { createResearchJob } from '../../../../setup/helpers/research-run'

function direct(providerId: string, modelId: string) {
  return { providerId, gatewayId: null, modelId }
}

describe('getThinkingBudgetProvider', () => {
  it.each([
    ['anthropic', 'claude-haiku-4-5', 'anthropic'],
    ['anthropic', 'claude-haiku-5-5', null],
    ['google', 'gemini-2.5-flash', 'google'],
    ['google', 'gemini-3.5-flash', null],
    ['openai', 'gpt-5.4-mini', null],
  ])('answers for %s %s', (providerId, modelId, expected) => {
    expect(getThinkingBudgetProvider(direct(providerId, modelId)))
      .toBe(expected)
  })

  it('leaves the budget of a gateway model to the gateway', () => {
    expect(getThinkingBudgetProvider({
      providerId: null,
      gatewayId: 'openrouter',
      modelId: 'claude-haiku-4-5',
    })).toBeNull()
  })
})

describe('addReasoningRoom', () => {
  it('keeps the limit without reasoning and grows with the level', () => {
    const limits = (['off', 'low', 'medium', 'high'] as const).map((level) => {
      return addReasoningRoom(8000, level)
    })

    expect(limits).toEqual([8000, 12_000, 16_000, 24_000])
  })
})

describe('limitResearchOutput', () => {
  const input = {
    maxOutputTokens: 24_000,
    reasoningLevel: 'high' as const,
    providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
  }

  it('changes nothing for a model that takes a level', () => {
    expect(limitResearchOutput(input)).toEqual({
      maxOutputTokens: 24_000,
      providerOptions: input.providerOptions,
    })
  })

  it('changes nothing while the reasoning is off', () => {
    expect(limitResearchOutput({
      ...input,
      reasoningLevel: 'off',
      thinkingBudgetProvider: 'anthropic',
    })).toEqual({
      maxOutputTokens: 24_000,
      providerOptions: input.providerOptions,
    })
  })

  it('takes the budget of Claude out of the limit', () => {
    expect(limitResearchOutput({
      ...input,
      thinkingBudgetProvider: 'anthropic',
    })).toEqual({
      maxOutputTokens: 8000,
      providerOptions: {
        anthropic: {
          cacheControl: { type: 'ephemeral' },
          thinking: { type: 'enabled', budgetTokens: 16_000 },
        },
      },
    })
  })

  it('keeps the limit of Gemini, which counts the budget inside', () => {
    expect(limitResearchOutput({
      ...input,
      maxOutputTokens: 72_000,
      providerOptions: {},
      thinkingBudgetProvider: 'google',
    })).toEqual({
      maxOutputTokens: 72_000,
      providerOptions: {
        google: {
          thinkingConfig: { includeThoughts: true, thinkingBudget: 24_576 },
        },
      },
    })
  })
})

describe('the time of a step', () => {
  function createClock(reasoning?: 'low' | 'high') {
    const { budget } = createResearchJob()

    return {
      startedAt: 0,
      budget: {
        ...budget,
        caps: getResearchCaps('max', 'exa', reasoning),
        ...(reasoning ? { reasoning } : {}),
      },
    }
  }

  it('grows with the reasoning', () => {
    for (const step of ['plan', 'segment-1', 'report']) {
      const base = getResearchStepTimeoutMs(step, createClock(), 0)

      expect(getResearchStepTimeoutMs(step, createClock('low'), 0)).toBe(base)
      expect(getResearchStepTimeoutMs(step, createClock('high'), 0))
        .toBe(base * 1.5)
    }

    expect(getResearchSearchMs(createClock('high'), 0))
      .toBe(getResearchSearchMs(createClock(), 0) * 1.5)
  })

  it('never outlasts the run', () => {
    const clock = createClock('high')
    const almostOver = clock.budget.caps.hardWallClockMs - 90_000

    expect(getResearchStepTimeoutMs('report', clock, almostOver)).toBe(90_000)
  })
})
