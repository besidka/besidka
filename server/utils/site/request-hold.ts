import type {
  LanguageModelV4CallOptions,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { HighestRates } from '#shared/utils/free-access-limits'
import {
  FREE_IMAGE_TOKENS,
  FREE_INPUT_TOKENS,
  FREE_OUTPUT_TOKENS,
  getHighestCost,
  getHighestGatewayRates,
  getHighestModelRates,
} from '#shared/utils/free-access-limits'
import { getModel } from '#shared/utils/model'
import { withActivePrice } from '#shared/utils/model-lifecycle'
import {
  createFreeAccessFileError,
  createFreeAccessPriceError,
  createFreeAccessTooLongError,
} from '~~/server/utils/site/limit-errors'
import type { KeyScope } from '~~/server/utils/keys/resolver'

/**
 * The most that one request to a model can cost on a key of the site, before
 * it is sent (BES-802). Nothing here is an average: a request that costs more
 * than its hold would let people go past a limit together.
 */

/** What a provider adds of its own, such as the instructions for tools. */
const PROVIDER_TOKENS = 1000

/** No provider writes faster than this. */
const HIGHEST_TOKENS_PER_SECOND = 1000

/** Reasoning that a provider counts apart from the answer gets this half. */
const THINKING_TOKENS = FREE_OUTPUT_TOKENS / 2

/** Claude models that take a number of tokens, by any name of theirs. */
const BUDGET_MODEL_PATTERN = /claude-(?:opus|sonnet|haiku)-4[-.]5/

export interface HeldModel {
  modelId: string
  provider: string
  gatewayId?: GatewayId
  pricing?: GatewayModel['pricing']
}

export interface RequestHold {
  /** The request with a limit on its answer. Only this one may be sent. */
  params: LanguageModelV4CallOptions
  /** In USD. */
  cost: number
  /** The same without the messages of the chat, only with what Besidka adds. */
  minimumCost: number
  /** What to count when the provider did not say what it bills. */
  getUnreportedCost: (outputCharacters: number, seconds: number) => number
}

interface FileLike {
  type: 'file'
  mediaType: string
  data: { type: string, text?: string }
}

function isFile(value: unknown): value is FileLike {
  return typeof value === 'object'
    && value !== null
    && 'type' in value
    && (value.type === 'file' || value.type === 'reasoning-file')
    && 'mediaType' in value
    && 'data' in value
}

function countBytes(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

/**
 * No tokenizer makes more tokens than there are bytes of text, so the bytes
 * are the only count that holds for every provider and every text. The size
 * of an image in tokens has a known end. Nothing in a PDF, a sound or a video
 * tells how many tokens it has, so these need a key of the person.
 */
function countHighestInputTokens(
  scope: KeyScope,
  { prompt, responseFormat, tools }: LanguageModelV4CallOptions,
): number {
  let images = 0

  function withoutFiles(_key: string, value: unknown): unknown {
    if (!isFile(value)) {
      return value
    }

    if (value.data.type === 'text') {
      return value.data.text
    }

    if (!value.mediaType.startsWith('image')) {
      throw createFreeAccessFileError(scope)
    }

    images += 1

    return null
  }

  const text = JSON.stringify({ prompt, responseFormat, tools }, withoutFiles)

  return PROVIDER_TOKENS + countBytes(text) + images * FREE_IMAGE_TOKENS
}

/** The shortest message with the same instructions and tools. */
function countLowestInputTokens(
  scope: KeyScope,
  { prompt, ...params }: LanguageModelV4CallOptions,
): number {
  return countHighestInputTokens(scope, {
    ...params, prompt: prompt.filter(({ role }) => role === 'system'),
  })
}

function getHighestRates(
  { gatewayId, modelId, pricing }: HeldModel,
  inputTokens: number,
): HighestRates | null {
  if (gatewayId) {
    return getHighestGatewayRates(pricing, inputTokens)
  }

  const { model } = getModel(modelId)

  return model
    ? getHighestModelRates(withActivePrice(model).price, inputTokens)
    : null
}

function hasReasoning(
  { providerOptions, reasoning }: LanguageModelV4CallOptions,
): boolean {
  const { enable_thinking: isThinking, reasoningEffort = 'none' }
    = providerOptions?.qwen ?? {}

  return isThinking === true
    || reasoningEffort !== 'none'
    || !['none', 'provider-default'].includes(reasoning ?? 'none')
}

/**
 * The answer and its reasoning share one limit at most providers. Two take a
 * number of tokens for the reasoning on top of it: the older Claude models,
 * where the SDK adds it, and Qwen, whose limit does not cover the reasoning.
 */
function getThinkingOptions(
  { gatewayId, modelId, provider }: HeldModel,
): SharedV4ProviderOptions | null {
  if (!gatewayId && provider === 'qwen') {
    return { qwen: { thinking_budget: THINKING_TOKENS } }
  }

  const isBudgetAdded = !gatewayId || gatewayId === 'vercel'

  return isBudgetAdded && BUDGET_MODEL_PATTERN.test(modelId)
    ? {
      anthropic: {
        thinking: { type: 'enabled', budgetTokens: THINKING_TOKENS },
      },
    }
    : null
}

function limitOutput(
  model: HeldModel,
  params: LanguageModelV4CallOptions,
): { params: LanguageModelV4CallOptions, outputTokens: number } {
  const maxOutputTokens = Math.min(
    params.maxOutputTokens ?? FREE_OUTPUT_TOKENS,
    FREE_OUTPUT_TOKENS,
  )
  const thinkingOptions = hasReasoning(params)
    ? getThinkingOptions(model)
    : null

  if (!thinkingOptions) {
    return {
      params: { ...params, maxOutputTokens },
      outputTokens: maxOutputTokens,
    }
  }

  const answerTokens = Math.min(
    maxOutputTokens,
    FREE_OUTPUT_TOKENS - THINKING_TOKENS,
  )
  const providerOptions = { ...params.providerOptions }

  for (const [name, options] of Object.entries(thinkingOptions)) {
    providerOptions[name] = { ...providerOptions[name], ...options }
  }

  return {
    params: { ...params, maxOutputTokens: answerTokens, providerOptions },
    outputTokens: answerTokens + THINKING_TOKENS,
  }
}

export function holdRequest(
  scope: KeyScope,
  model: HeldModel,
  params: LanguageModelV4CallOptions,
): RequestHold {
  const inputTokens = countHighestInputTokens(scope, params)

  if (inputTokens >= FREE_INPUT_TOKENS) {
    throw createFreeAccessTooLongError(scope)
  }

  const rates = getHighestRates(model, inputTokens)
  const lowestInputTokens = countLowestInputTokens(scope, params)
  const minimumRates = getHighestRates(model, lowestInputTokens)

  if (!rates || !minimumRates) {
    throw createFreeAccessPriceError()
  }

  const { outputTokens, params: limitedParams } = limitOutput(model, params)

  return {
    params: limitedParams,
    cost: getHighestCost(rates, inputTokens, outputTokens),
    minimumCost: getHighestCost(
      minimumRates,
      lowestInputTokens,
      outputTokens,
    ),
    getUnreportedCost: (outputCharacters, seconds) => {
      return getHighestCost(rates, inputTokens, Math.min(
        outputTokens,
        Math.max(outputCharacters, seconds * HIGHEST_TOKENS_PER_SECOND),
      ))
    },
  }
}
