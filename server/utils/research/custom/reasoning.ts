import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import { APICallError } from '@ai-sdk/provider'
import type { LanguageModel } from 'ai'
import { wrapLanguageModel } from 'ai'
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

/**
 * OpenRouter holds back the price of the whole limit before a request starts,
 * so the room for the reasoning can cost more than a small balance has, while
 * the answer needs far less. A request refused for that goes out once more
 * without the extra room.
 */
export function fitToSmallBalance(
  model: LanguageModel,
  reasoningLevel: ReasoningLevel,
): LanguageModel {
  const factor = OUTPUT_FACTORS[reasoningLevel]

  if (typeof model === 'string' || factor === 1) {
    return model
  }

  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapStream: async ({ doStream, model: wrapped, params }) => {
        try {
          return await doStream()
        } catch (exception) {
          const isRefusedForMoney = APICallError.isInstance(exception)
            && exception.statusCode === 402

          if (!isRefusedForMoney || !params.maxOutputTokens) {
            throw exception
          }

          return await wrapped.doStream({
            ...params,
            maxOutputTokens: Math.ceil(params.maxOutputTokens / factor),
          })
        }
      },
    },
  })
}

/**
 * The limit of a request with the reasoning as far as the money allows. The
 * answer alone always fits, as it does without reasoning.
 */
export function fitReasoningRoom(input: {
  answerTokens: number
  reasoningLevel: ReasoningLevel
  affordableTokens: number
}): number {
  const { affordableTokens, answerTokens, reasoningLevel } = input

  return Math.max(
    Math.min(addReasoningRoom(answerTokens, reasoningLevel), affordableTokens),
    answerTokens,
  )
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
