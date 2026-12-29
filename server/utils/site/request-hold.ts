import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Message,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { HighestRates } from '#shared/utils/free-access-limits'
import {
  FREE_INPUT_TOKENS,
  FREE_OUTPUT_TOKENS,
  getHighestCost,
  getHighestGatewayRates,
  getHighestImageTokens,
  getHighestModelRates,
} from '#shared/utils/free-access-limits'
import { getModel } from '#shared/utils/model'
import { withActivePrice } from '#shared/utils/model-lifecycle'
import {
  createFreeAccessFileError,
  createFreeAccessUnknownError,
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
  data: { type: string, text?: string, data?: unknown }
  providerOptions?: SharedV4ProviderOptions
}

function isFile(value: unknown): value is FileLike {
  return typeof value === 'object'
    && value !== null
    && 'type' in value
    && (value.type === 'file' || value.type === 'reasoning-file')
    && 'mediaType' in value
    && 'data' in value
}

function isImage(value: unknown): value is FileLike {
  return isFile(value) && value.mediaType.startsWith('image')
}

/**
 * A gateway can send a moving WebP to a model that reads it as a video, whose
 * tokens have no end. The second bit of the 21st byte tells that it moves.
 */
function isMovingImage({ data: { data } }: FileLike): boolean {
  const start = typeof data === 'string'
    ? atob(data.slice(0, 28))
    : data instanceof Uint8Array
      ? String.fromCharCode(...data.subarray(0, 21))
      : ''

  return start.slice(8, 16) === 'WEBPVP8X'
    && (start.charCodeAt(20) & 2) !== 0
}

function countBytes(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

/**
 * No tokenizer makes more tokens than there are bytes of text, so the bytes
 * are the only count that holds for every provider and every text. An image
 * has a highest number of tokens at each provider. Nothing in a PDF, a sound
 * or a video tells how many tokens it has, so these need a key of the person.
 */
function countHighestInputTokens(
  scope: KeyScope,
  { gatewayId, modelId, provider }: HeldModel,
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

    if (!isImage(value) || (gatewayId && isMovingImage(value))) {
      throw createFreeAccessFileError(scope)
    }

    images += 1

    return null
  }

  const text = JSON.stringify({ prompt, responseFormat, tools }, withoutFiles)

  const imageTokens = getHighestImageTokens({
    modelId, providerId: provider, gateway: gatewayId !== undefined,
  })

  return PROVIDER_TOKENS + countBytes(text) + images * imageTokens
}

/** The shortest message with the same instructions and tools. */
function countLowestInputTokens(
  scope: KeyScope,
  model: HeldModel,
  { prompt, ...params }: LanguageModelV4CallOptions,
): number {
  return countHighestInputTokens(scope, model, {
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

/**
 * What even the shortest request to a model holds back, or 0 when its price is
 * in the list of a gateway. Less than any real request: a limit below it is
 * used up for sure.
 */
export function getLowestHold(model: HeldModel): number {
  const rates = getHighestRates(model, PROVIDER_TOKENS)

  return rates ? getHighestCost(rates, PROVIDER_TOKENS) : 0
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

function withLowerDetail<Part>(part: Part): Part {
  if (
    !isImage(part)
    || part.providerOptions?.openai?.imageDetail === 'low'
  ) {
    return part
  }

  const { providerOptions } = part

  return {
    ...part,
    providerOptions: {
      ...providerOptions,
      openai: { ...providerOptions?.openai, imageDetail: 'high' },
    },
  }
}

/** Without it a large image goes to OpenAI in full, for 12 times the tokens. */
function limitImageDetail(
  message: LanguageModelV4Message,
): LanguageModelV4Message {
  if (message.role === 'user') {
    return { ...message, content: message.content.map(withLowerDetail) }
  }

  if (message.role !== 'tool') {
    return message
  }

  return {
    ...message,
    content: message.content.map((part) => {
      return part.type === 'tool-result' && part.output.type === 'content'
        ? {
          ...part,
          output: {
            ...part.output,
            value: part.output.value.map(withLowerDetail),
          },
        }
        : part
    }),
  }
}

/**
 * OpenAI keeps the steps of an answer and takes them back by their id, which
 * hides their tokens from the count above. With `store` off each step goes in
 * full, and nothing of the person stays in the account of the site.
 */
function limitOpenAIInput(
  { gatewayId, provider }: HeldModel,
  params: LanguageModelV4CallOptions,
): LanguageModelV4CallOptions {
  if (gatewayId ? gatewayId !== 'vercel' : provider !== 'openai') {
    return params
  }

  const { prompt, providerOptions } = params

  return {
    ...params,
    prompt: prompt.map(limitImageDetail),
    providerOptions: {
      ...providerOptions,
      openai: { ...providerOptions?.openai, store: false },
    },
  }
}

export function holdRequest(
  scope: KeyScope,
  model: HeldModel,
  params: LanguageModelV4CallOptions,
): RequestHold {
  const inputTokens = countHighestInputTokens(scope, model, params)

  if (inputTokens >= FREE_INPUT_TOKENS) {
    throw createFreeAccessTooLongError(scope)
  }

  const rates = getHighestRates(model, inputTokens)
  const lowestInputTokens = countLowestInputTokens(scope, model, params)
  const minimumRates = getHighestRates(model, lowestInputTokens)

  if (!rates || !minimumRates) {
    throw createFreeAccessUnknownError()
  }

  const { outputTokens, params: limitedParams } = limitOutput(
    model,
    limitOpenAIInput(model, params),
  )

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
