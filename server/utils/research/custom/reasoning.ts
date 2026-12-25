import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'

/**
 * How much longer an answer may get with its reasoning, because a provider
 * counts both under one limit. At the high level a gateway can give four
 * fifths of the limit to the reasoning.
 */
const OUTPUT_FACTORS: Record<ReasoningLevel, number> = {
  off: 1,
  low: 1.5,
  medium: 2,
  high: 3,
}

const MIN_THINKING_BUDGET = 1024

/** The largest budget that every Gemini 2.5 model accepts. */
const MAX_THINKING_BUDGET = 24_576

export type ThinkingBudgetProvider = 'anthropic' | 'google'

const THINKING_BUDGET_MODELS: Record<ThinkingBudgetProvider, RegExp> = {
  anthropic: /^claude-(?:opus|sonnet|haiku)-4-5/,
  google: /^gemini-2\.5-/,
}

/**
 * The older models of these two providers take a number of tokens instead of a
 * level. The SDK derives it from the largest answer of the model, which is far
 * more than a step of a run may write or pay for.
 */
export function getThinkingBudgetProvider(
  { gatewayId, modelId, providerId }: CustomResearchSelection,
): ThinkingBudgetProvider | null {
  if (gatewayId || (providerId !== 'anthropic' && providerId !== 'google')) {
    return null
  }

  return THINKING_BUDGET_MODELS[providerId].test(modelId) ? providerId : null
}

/** The limit of a request whose answer alone may take `answerTokens`. */
export function addReasoningRoom(
  answerTokens: number,
  reasoningLevel: ReasoningLevel,
): number {
  return answerTokens * OUTPUT_FACTORS[reasoningLevel]
}

export interface ResearchOutputLimits {
  maxOutputTokens: number
  providerOptions: SharedV2ProviderOptions
}

/**
 * Keeps the reasoning of a request inside its limit. Anthropic's SDK adds the
 * budget on top of `maxOutputTokens`, Google counts it inside.
 */
export function limitResearchOutput(input: {
  maxOutputTokens: number
  reasoningLevel: ReasoningLevel
  thinkingBudgetProvider?: ThinkingBudgetProvider | null
  providerOptions: SharedV2ProviderOptions
}): ResearchOutputLimits {
  const {
    maxOutputTokens,
    providerOptions,
    reasoningLevel,
    thinkingBudgetProvider,
  } = input

  if (!thinkingBudgetProvider || reasoningLevel === 'off') {
    return { maxOutputTokens, providerOptions }
  }

  const answerTokens = Math.ceil(
    maxOutputTokens / OUTPUT_FACTORS[reasoningLevel],
  )
  const budgetTokens = Math.min(
    Math.max(maxOutputTokens - answerTokens, MIN_THINKING_BUDGET),
    MAX_THINKING_BUDGET,
  )

  if (thinkingBudgetProvider === 'google') {
    return {
      maxOutputTokens,
      providerOptions: {
        ...providerOptions,
        google: {
          ...providerOptions.google,
          thinkingConfig: {
            includeThoughts: true,
            thinkingBudget: budgetTokens,
          },
        },
      },
    }
  }

  return {
    maxOutputTokens: maxOutputTokens - budgetTokens,
    providerOptions: {
      ...providerOptions,
      anthropic: {
        ...providerOptions.anthropic,
        thinking: { type: 'enabled', budgetTokens },
      },
    },
  }
}
