import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
  SharedV4ProviderMetadata,
} from '@ai-sdk/provider'
import type { LanguageModel, LanguageModelUsage } from 'ai'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { KeyScope, ResolvedKey } from '~~/server/utils/keys/resolver'
import { wrapLanguageModel } from 'ai'
import { estimateGatewayMessageCost } from '#shared/utils/gateway-pricing'
import { getModel } from '#shared/utils/model'
import { buildMessageUsage } from '~~/server/utils/ai/message-usage'
import { withOmittedCacheWrites } from '~~/server/utils/ai/prompt-cache-control'
import {
  resolveSearchRates,
  resolveSearchUsage,
} from '~~/server/utils/ai/search-usage'
import {
  readOpenRouterCost,
  readVercelGatewayCost,
} from '~~/server/utils/gateways/reported-cost'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'
import {
  getNativeSearchCostUsd,
  resolveNativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'
import { startSiteRequest } from '~~/server/utils/site/started-request'

/**
 * Counts every request of a language model on the key of an organization
 * (BES-765) or of the site, where it also keeps the limits (BES-802). Each
 * builder of a provider or a gateway wraps its model here, so a new feature
 * that uses a builder is counted without any code of its own.
 */

/** Close enough for a request that ended without a count of the provider. */
const CHARACTERS_PER_TOKEN = 4

/** These two name their search in the answer and report no price for it. */
const COUNTED_SEARCH_PROVIDERS = ['xai', 'qwen'] as const

export interface MeterLanguageModelInput {
  scope: KeyScope
  key: Pick<ResolvedKey, 'provider' | 'owner'>
  modelId: string
  gatewayId?: GatewayId
  /** The prices of the catalog, when the gateway reports no cost. */
  pricing?: GatewayModel['pricing']
  /** When it differs from the one of the scope. */
  feature?: KeyUsageFeature
}

export interface FinishedRequest {
  params: LanguageModelV4CallOptions
  usage: LanguageModelV4Usage | undefined
  providerMetadata: SharedV4ProviderMetadata | undefined
  /** The searches that the provider ran inside the answer. */
  toolResults: LanguageModelV4Content[]
  outputCharacters: number
}

export interface PricedRequest {
  cost: number | null
  isEstimated: boolean
  inputTokens: number
  outputTokens: number
}

/** A request that may leave now. Exactly one of `finish` and `drop` ends it. */
export interface StartedRequest {
  /** What the model gets: a key of the site limits the answer. */
  params: LanguageModelV4CallOptions
  finish: (request: FinishedRequest) => Promise<void>
  /** Each error once, also one after a part of the answer. */
  fail: (exception: unknown) => Promise<void>
  /** An error came in place of an answer. */
  drop: (exception: unknown) => Promise<void>
}

function readLength(value: unknown): number {
  return typeof value === 'string'
    ? value.length
    : JSON.stringify(value ?? '').length
}

/** The files are left out, because their size says little about tokens. */
function countPromptCharacters(
  { prompt }: LanguageModelV4CallOptions,
): number {
  let characters = 0

  for (const { content } of prompt) {
    if (typeof content === 'string') {
      characters += content.length

      continue
    }

    for (const part of content) {
      if (part.type === 'text' || part.type === 'reasoning') {
        characters += part.text.length
      } else if (part.type === 'tool-call') {
        characters += readLength(part.input)
      } else if (part.type === 'tool-result') {
        characters += part.output.type === 'content'
          ? 0
          : readLength(part.output)
      }
    }
  }

  return characters
}

function toLanguageModelUsage(
  { inputTokens, outputTokens }: LanguageModelV4Usage,
): LanguageModelUsage {
  return {
    inputTokens: inputTokens.total,
    inputTokenDetails: {
      noCacheTokens: inputTokens.noCache,
      cacheReadTokens: inputTokens.cacheRead,
      cacheWriteTokens: inputTokens.cacheWrite,
    },
    outputTokens: outputTokens.total,
    outputTokenDetails: {
      textTokens: outputTokens.text,
      reasoningTokens: outputTokens.reasoning,
    },
    totalTokens: (inputTokens.total ?? 0) + (outputTokens.total ?? 0),
  }
}

function isReported(
  usage: LanguageModelV4Usage | undefined,
): usage is LanguageModelV4Usage {
  return usage !== undefined
    && (usage.inputTokens.total !== undefined
      || usage.outputTokens.total !== undefined)
}

/** Without a count of the provider the text itself is measured. */
function readRequestUsage(
  request: FinishedRequest,
): { usage: LanguageModelUsage, isMeasured: boolean } {
  if (isReported(request.usage)) {
    return { usage: toLanguageModelUsage(request.usage), isMeasured: false }
  }

  return {
    usage: toLanguageModelUsage({
      inputTokens: {
        total: Math.ceil(
          countPromptCharacters(request.params) / CHARACTERS_PER_TOKEN,
        ),
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: Math.ceil(request.outputCharacters / CHARACTERS_PER_TOKEN),
        text: undefined,
        reasoning: undefined,
      },
    }),
    isMeasured: true,
  }
}

function getSearchCost(
  { modelId, key }: MeterLanguageModelInput,
  { providerMetadata, toolResults }: FinishedRequest,
): number {
  const config = useRuntimeConfig().public
  const providerId = COUNTED_SEARCH_PROVIDERS.find((provider) => {
    return provider === key.provider
  })

  if (providerId) {
    const searches = toolResults.filter((part) => {
      return part.type === 'tool-result'
        && part.toolName.startsWith('web_search')
    }).length

    return getNativeSearchCostUsd(
      resolveNativeSearchPrice(config, { providerId, modelId }),
      searches,
    ) ?? 0
  }

  return resolveSearchUsage({
    providerId: key.provider,
    modelId,
    steps: [{ providerMetadata, content: toolResults }],
    rates: resolveSearchRates(config),
  })?.cost ?? 0
}

function hasCacheWritesOff({ providerOptions }: LanguageModelV4CallOptions) {
  const cacheControl = providerOptions?.google?.cacheControl as
    | { mode?: unknown }
    | undefined

  return cacheControl?.mode === 'OFF'
}

/**
 * A gateway can report a cost of 0 for a request that is not free, so then
 * the price of the catalog decides, which is also 0 for a free model.
 */
function priceGatewayRequest(
  input: MeterLanguageModelInput,
  request: FinishedRequest,
): PricedRequest {
  const { isMeasured, usage } = readRequestUsage(request)
  const inputTokens = usage.inputTokens ?? 0
  const outputTokens = usage.outputTokens ?? 0
  const reportedCost = readOpenRouterCost(request.providerMetadata)
    ?? readVercelGatewayCost(request.providerMetadata)
  const hasTokens = inputTokens + outputTokens > 0

  if (reportedCost !== undefined && (reportedCost > 0 || !hasTokens)) {
    return {
      cost: reportedCost,
      isEstimated: false,
      inputTokens: isMeasured ? 0 : inputTokens,
      outputTokens: isMeasured ? 0 : outputTokens,
    }
  }

  return {
    cost: estimateGatewayMessageCost(
      { pricing: input.pricing },
      { inputTokens, outputTokens },
    ) ?? null,
    isEstimated: true,
    inputTokens,
    outputTokens,
  }
}

/** Many models cost more from a number of tokens in the prompt. */
function getLongPromptFactors(
  modelId: string,
  inputTokens: number,
): { input: number, output: number } {
  const { model } = getModel(modelId)
  const steps = (model?.price.longPrompt ?? []).filter(({ from }) => {
    return from <= inputTokens
  })

  return {
    input: Math.max(1, ...steps.map(step => step.inputFactor)),
    output: Math.max(1, ...steps.map(step => step.outputFactor)),
  }
}

/**
 * The price of one request, with the same prices and rules as the cost under
 * a message, and the higher price of a long prompt on top. A gateway already
 * has its own web search in its cost.
 */
function priceRequest(
  input: MeterLanguageModelInput,
  request: FinishedRequest,
): PricedRequest {
  if (input.gatewayId) {
    return priceGatewayRequest(input, request)
  }

  const { isMeasured, usage: rawUsage } = readRequestUsage(request)
  const usage = hasCacheWritesOff(request.params)
    ? withOmittedCacheWrites(rawUsage, input.modelId)
    : rawUsage
  const priced = buildMessageUsage(usage, input.modelId, input.key.provider)
  const factors = getLongPromptFactors(input.modelId, usage.inputTokens ?? 0)
  const tokenCost = priced?.inputCost === undefined
    ? null
    : priced.inputCost * factors.input
      + (priced.outputCost ?? 0) * factors.output

  return {
    cost: tokenCost === null
      ? null
      : tokenCost + getSearchCost(input, request),
    isEstimated: isMeasured || priced?.costEstimated === true,
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
  }
}

function tryPriceRequest(
  input: MeterLanguageModelInput,
  request: FinishedRequest,
): PricedRequest {
  try {
    return priceRequest(input, request)
  } catch {
    return { cost: null, isEstimated: true, inputTokens: 0, outputTokens: 0 }
  }
}

async function recordRequest(
  input: MeterLanguageModelInput,
  request: FinishedRequest,
): Promise<void> {
  const { feature, key, modelId, scope } = input

  await recordKeyUsage({
    ...tryPriceRequest(input, request),
    scope,
    feature,
    provider: key.provider,
    model: modelId,
    ownerType: key.owner.type,
  })
}

async function recordFailure(
  { feature, key, modelId, scope }: MeterLanguageModelInput,
  exception: unknown,
): Promise<void> {
  await recordKeyError({
    scope,
    feature,
    provider: key.provider,
    model: modelId,
    ownerType: key.owner.type,
  }, exception)
}

async function startRequest(
  input: MeterLanguageModelInput,
  params: LanguageModelV4CallOptions,
): Promise<StartedRequest> {
  if (input.key.owner.type === 'site') {
    return await startSiteRequest(input, params, (request) => {
      return tryPriceRequest(input, request)
    })
  }

  return {
    params,
    finish: request => recordRequest(input, request),
    fail: exception => recordFailure(input, exception),
    drop: async () => {},
  }
}

/**
 * Passes every part on and records the request once: before the last part, so
 * that the count is there when the answer is, or when the stream breaks or is
 * canceled, because a provider also bills an answer that nobody waited for.
 */
function meterStream(
  stream: ReadableStream<LanguageModelV4StreamPart>,
  { drop, fail, finish: record, params }: StartedRequest,
): ReadableStream<LanguageModelV4StreamPart> {
  const reader = stream.getReader()
  const toolResults: LanguageModelV4Content[] = []
  let outputCharacters = 0
  let isRecorded = false
  let hasFailed = false
  let failure: unknown

  async function recordFirstError(exception: unknown): Promise<void> {
    if (hasFailed) {
      return
    }

    hasFailed = true
    failure = exception

    await fail(exception)
  }

  async function settle(
    finish?: Extract<LanguageModelV4StreamPart, { type: 'finish' }>,
  ): Promise<void> {
    if (isRecorded) {
      return
    }

    isRecorded = true

    if (hasFailed && outputCharacters === 0 && !isReported(finish?.usage)) {
      await drop(failure)

      return
    }

    await record({
      params,
      usage: finish?.usage,
      providerMetadata: finish?.providerMetadata,
      toolResults,
      outputCharacters,
    })
  }

  return new ReadableStream<LanguageModelV4StreamPart>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()

        if (done) {
          await settle()
          controller.close()

          return
        }

        if (
          value.type === 'text-delta'
          || value.type === 'reasoning-delta'
          || value.type === 'tool-input-delta'
        ) {
          outputCharacters += value.delta.length
        } else if (value.type === 'error') {
          await recordFirstError(value.error)
        } else if (value.type === 'tool-result') {
          toolResults.push(value)
        } else if (value.type === 'finish') {
          await settle(value)
        }

        controller.enqueue(value)
      } catch (exception) {
        await recordFirstError(exception)
        await settle()
        controller.error(exception)
      }
    },
    async cancel(reason) {
      await Promise.all([settle(), reader.cancel(reason)])
    },
  })
}

/** On a person's own key the model comes back as it is. */
export function meterLanguageModel<Model extends LanguageModel>(
  model: Model,
  input: MeterLanguageModelInput,
): Model {
  if (typeof model === 'string' || input.key.owner.type === 'user') {
    return model
  }

  async function withFailure<Result>(
    { drop, fail }: StartedRequest,
    request: () => PromiseLike<Result>,
  ): Promise<Result> {
    try {
      return await request()
    } catch (exception) {
      await fail(exception)
      await drop(exception)

      throw exception
    }
  }

  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapGenerate: async ({ model: wrappedModel, params }) => {
        const started = await startRequest(input, params)
        const result = await withFailure(started, () => {
          return wrappedModel.doGenerate(started.params)
        })

        await started.finish({
          params: started.params,
          usage: result.usage,
          providerMetadata: result.providerMetadata,
          toolResults: result.content.filter((part) => {
            return part.type === 'tool-result'
          }),
          outputCharacters: result.content.reduce((characters, part) => {
            return characters + ('text' in part ? part.text.length : 0)
          }, 0),
        })

        return result
      },
      wrapStream: async ({ model: wrappedModel, params }) => {
        const started = await startRequest(input, params)
        const result = await withFailure(started, () => {
          return wrappedModel.doStream(started.params)
        })

        return { ...result, stream: meterStream(result.stream, started) }
      },
    },
  }) as unknown as Model
}
