import type { LanguageModelUsage } from 'ai'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { KnowledgeDecisionMode } from '#shared/types/project-knowledge.d'
import type { AutoWebSearchOutcome } from '#shared/utils/auto-web-search'
import { getModel } from '#shared/utils/model'
import { getModelResearch } from '#shared/utils/research'
import { hasUnknownTokenSplit } from '#shared/utils/message-metadata'
import { getModelCostMap } from '~~/server/utils/ai/cost-map'
import type { SearchUsage } from '~~/server/utils/ai/search-usage'

const UNREPORTED_CACHE_WRITE_PROVIDER_ID = 'google'
const UNREPORTED_CACHE_WRITE_MIN_TOKENS = 4096

/**
 * Estimates the prompt tokens Google wrote to its implicit cache. From
 * 2027-01-12 Google bills them on Gemini 4 at 1.25x the input price, but the
 * response carries no count of them, so the bill would be higher than the
 * cost shown. Google caches a prompt from 4,096 tokens up, so every token of
 * such a request that was not read from the cache counts as written. The
 * floor applies to each request on its own, which is why a tool loop passes
 * its steps in `requests`. A request that already carries a count keeps it:
 * one the provider reported, or the `0` of a request sent with cache writes
 * off (`withOmittedCacheWrites()`). Returns `undefined` when there is nothing
 * to estimate: another provider, a model without a write price today, a count
 * on every request, or only short prompts.
 */
function estimateUnreportedCacheWriteTokens(
  usage: LanguageModelUsage,
  providerId: string,
  cacheWritePrice: number | undefined,
  requests: ReadonlyArray<LanguageModelUsage> | undefined,
): number | undefined {
  if (
    providerId !== UNREPORTED_CACHE_WRITE_PROVIDER_ID
    || cacheWritePrice === undefined
  ) {
    return undefined
  }

  let reportedTokens = 0
  let estimatedTokens = 0

  for (const request of requests?.length ? requests : [usage]) {
    const requestCacheWriteTokens = request.inputTokenDetails?.cacheWriteTokens

    if (requestCacheWriteTokens !== undefined) {
      reportedTokens += requestCacheWriteTokens

      continue
    }

    const inputTokens = request.inputTokens ?? 0

    if (inputTokens < UNREPORTED_CACHE_WRITE_MIN_TOKENS) {
      continue
    }

    estimatedTokens += Math.max(
      0,
      inputTokens - (request.inputTokenDetails?.cacheReadTokens ?? 0),
    )
  }

  return estimatedTokens > 0
    ? reportedTokens + estimatedTokens
    : undefined
}

/**
 * Build the persisted/streamed usage shape for one assistant message from
 * the AI SDK's final `LanguageModelUsage`. Returns `undefined` when the
 * generation was aborted or otherwise incomplete: the SDK reports every
 * token field as `undefined` (never `0`) in that case, so a `0` here would
 * misrepresent an unknown cost as a free one. Cost fields are likewise
 * omitted (never fabricated as `0`) when the model has no known price in
 * `getModelCostMap()`. `inputTokens` is the total prompt size (uncached +
 * cache reads + cache writes); the input cost prices each bucket at its own
 * rate, falling back to the plain input price for a bucket whose cache rate
 * the catalog does not publish.
 *
 * `totalCost` is an optional, separately-sourced override for gateway sends
 * (OpenRouter/Vercel AI Gateway report their own billed cost; gateway model
 * ids never appear in `getModelCostMap()`, so `inputCost`/`outputCost` stay
 * unset for them and this is the only cost field populated instead).
 *
 * `requests` is the usage of each model request behind `usage` (the steps of
 * a tool loop), read only to estimate cache writes the provider bills but
 * does not report. Such an estimate sets `costEstimated`, so the UI shows
 * the cost with a "~".
 */
export function buildMessageUsage(
  usage: LanguageModelUsage,
  modelId: string,
  providerId: string,
  totalCost?: number,
  requests?: ReadonlyArray<LanguageModelUsage>,
): MessageUsage | undefined {
  const isIncompleteUsage = usage.inputTokens === undefined
    && usage.outputTokens === undefined
    && usage.totalTokens === undefined

  if (isIncompleteUsage) {
    return undefined
  }

  const inputTokens = usage.inputTokens ?? 0
  const outputTokens = usage.outputTokens ?? 0
  const totalTokens = usage.totalTokens ?? inputTokens + outputTokens
  const reasoningTokens = usage.outputTokenDetails?.reasoningTokens
  const cachedInputTokens = usage.inputTokenDetails?.cacheReadTokens
  const cost = getModelCostMap()[modelId]
  const estimatedCacheWriteTokens = estimateUnreportedCacheWriteTokens(
    usage,
    providerId,
    cost?.cacheWrite,
    requests,
  )
  const cacheWriteTokens = estimatedCacheWriteTokens
    ?? usage.inputTokenDetails?.cacheWriteTokens
  const cacheReadBilledTokens = cachedInputTokens ?? 0
  const cacheWriteBilledTokens = cacheWriteTokens ?? 0
  const uncachedInputTokens = Math.max(
    0,
    inputTokens - cacheReadBilledTokens - cacheWriteBilledTokens,
  )
  const inputCost = cost
    ? (
      uncachedInputTokens * cost.input
      + cacheReadBilledTokens * (cost.cacheRead ?? cost.input)
      + cacheWriteBilledTokens * (cost.cacheWrite ?? cost.input)
    ) / 1_000_000
    : undefined
  const outputCost = cost
    ? (outputTokens * cost.output) / 1_000_000
    : undefined

  return {
    model: modelId,
    provider: providerId,
    inputTokens,
    outputTokens,
    totalTokens,
    ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
    ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
    ...(cacheWriteTokens === undefined ? {} : { cacheWriteTokens }),
    ...(inputCost === undefined ? {} : { inputCost }),
    ...(outputCost === undefined ? {} : { outputCost }),
    ...(totalCost === undefined ? {} : { totalCost }),
    ...(estimatedCacheWriteTokens === undefined
      ? {}
      : { costEstimated: true }),
  }
}

function addTokenCount(
  first: number | undefined,
  second: number | undefined,
): number | undefined {
  if (first === undefined && second === undefined) {
    return undefined
  }

  return (first ?? 0) + (second ?? 0)
}

/**
 * Sums per-call usages into one total, keeping a field `undefined` (never
 * `0`) only when every usage left it unknown — the same semantics as the AI
 * SDK's internal `addLanguageModelUsage`, which `ai` does not export. Used to
 * total a tool loop from its recorded steps (its own `totalUsage` is empty
 * when the loop ended on an error) plus the search-answer continuation.
 */
export function sumLanguageModelUsages(
  usages: ReadonlyArray<LanguageModelUsage | undefined>,
): LanguageModelUsage {
  let total: LanguageModelUsage = {
    inputTokens: undefined,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: undefined,
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: undefined,
    },
    totalTokens: undefined,
  }

  for (const usage of usages) {
    if (!usage) {
      continue
    }

    total = {
      inputTokens: addTokenCount(total.inputTokens, usage.inputTokens),
      inputTokenDetails: {
        noCacheTokens: addTokenCount(
          total.inputTokenDetails.noCacheTokens,
          usage.inputTokenDetails?.noCacheTokens,
        ),
        cacheReadTokens: addTokenCount(
          total.inputTokenDetails.cacheReadTokens,
          usage.inputTokenDetails?.cacheReadTokens,
        ),
        cacheWriteTokens: addTokenCount(
          total.inputTokenDetails.cacheWriteTokens,
          usage.inputTokenDetails?.cacheWriteTokens,
        ),
      },
      outputTokens: addTokenCount(total.outputTokens, usage.outputTokens),
      outputTokenDetails: {
        textTokens: addTokenCount(
          total.outputTokenDetails.textTokens,
          usage.outputTokenDetails?.textTokens,
        ),
        reasoningTokens: addTokenCount(
          total.outputTokenDetails.reasoningTokens,
          usage.outputTokenDetails?.reasoningTokens,
        ),
      },
      totalTokens: addTokenCount(total.totalTokens, usage.totalTokens),
    }
  }

  return total
}

/**
 * Fold a generated image's dollar cost into `outputCost` so the text model's
 * per-token cost and the image model's flat per-image cost show up as one
 * number to the user. `imageGenerationCost` is `undefined` whenever no image
 * was generated this turn (or the image model has no known price), in which
 * case `usage` is returned unchanged — a turn that merely supports image
 * generation without using it must never gain a fabricated cost.
 */
export function addImageGenerationCostToUsage(
  usage: MessageUsage | undefined,
  imageGenerationCost: number | undefined,
): MessageUsage | undefined {
  if (!usage || imageGenerationCost === undefined) {
    return usage
  }

  return {
    ...usage,
    outputCost: (usage.outputCost ?? 0) + imageGenerationCost,
  }
}

/**
 * Records separately-billed search-tool usage (Google Search grounding,
 * Anthropic web_search, OpenAI web_search, and the BYOK Brave/Exa tools)
 * onto a message's usage as its own line, never folded into
 * outputCost/inputCost — the provider bills this separately from tokens,
 * and merging it in would misrepresent the token cost while hiding the
 * actual reason the bill is higher. The unit count is recorded
 * unconditionally so an operator can cross-reference it against a real
 * provider invoice even when no rate is configured; the dollar cost is
 * added only when a rate resolved. `searchProvider` names which one ran, so
 * the context-menu cost row can say "Web search (Brave)" instead of a bare
 * "Web search".
 */
export function addSearchUsage(
  usage: MessageUsage | undefined,
  search: SearchUsage | undefined,
): MessageUsage | undefined {
  if (!usage || !search) {
    return usage
  }

  return {
    ...usage,
    searchUnits: search.units,
    ...(search.billingUnit === undefined
      ? {}
      : { searchBillingUnit: search.billingUnit }),
    ...(search.cost === undefined ? {} : { searchCost: search.cost }),
    ...(search.provider === undefined
      ? {}
      : { searchProvider: search.provider }),
  }
}

/**
 * Records what the next send in a project with knowledge needs to measure
 * its history (design 5.5, 16.2): the first step's prompt size, the output
 * of the step that produced the final answer (the last step, which is the
 * continuation's last step when one ran), the raw knowledge tokens
 * injected and, when given, the knowledge mode the send used (the next
 * send's auto-mode hysteresis reads it). `inputTokens` itself is a sum
 * across tool-loop steps and would over-count. Billing totals are untouched;
 * a step without a reported count leaves its field unset.
 */
export function addKnowledgeContextUsage(
  usage: MessageUsage | undefined,
  input: {
    steps: readonly { usage: LanguageModelUsage }[]
    knowledgeTokens: number
    knowledgeMode?: KnowledgeDecisionMode
  },
): MessageUsage | undefined {
  if (!usage) {
    return usage
  }

  const firstStepInputTokens = input.steps[0]?.usage.inputTokens
  const lastStepOutputTokens = input.steps.at(-1)?.usage.outputTokens

  return {
    ...usage,
    knowledgeTokens: input.knowledgeTokens,
    ...(input.knowledgeMode === undefined
      ? {}
      : { knowledgeMode: input.knowledgeMode }),
    ...(firstStepInputTokens === undefined ? {} : { firstStepInputTokens }),
    ...(lastStepOutputTokens === undefined ? {} : { lastStepOutputTokens }),
  }
}

export function addAutoWebSearchUsage(
  usage: MessageUsage | undefined,
  outcome: AutoWebSearchOutcome | undefined,
  details: {
    score?: number
    searchProvider?: MessageUsage['autoWebSearchProvider']
  } = {},
): MessageUsage | undefined {
  if (!usage || outcome === undefined) {
    return usage
  }

  const { score, searchProvider } = details

  return {
    ...usage,
    autoWebSearch: outcome,
    ...(score === undefined ? {} : { autoWebSearchScore: score }),
    ...(searchProvider === undefined
      ? {}
      : { autoWebSearchProvider: searchProvider }),
  }
}

function parseResearchCostEstimate(costEstimate: string): number | undefined {
  const matches = costEstimate.match(/[0-9]+(?:[.,][0-9]+)*/g)

  if (!matches?.length) {
    return undefined
  }

  const values = matches.map(match => Number(match.replace(/,/g, '')))
  const total = values.reduce((sum, value) => sum + value, 0)

  return total / values.length
}

function hasNoTrustworthyCost(usage: MessageUsage): boolean {
  const costUnknown = usage.inputCost === undefined
    && usage.outputCost === undefined

  return costUnknown || hasUnknownTokenSplit(usage)
}

/**
 * Falls back to a flat per-task dollar estimate for deep research messages
 * whose real cost can't be computed from tokens. Google's Deep Research API
 * reports only a total token count (no input/output split) and has no
 * published per-token rate, so buildMessageUsage() correctly leaves cost
 * fields unset rather than fabricate a number from a defaulted-zero split.
 * Left as-is, sumMessageCosts() in message-metadata.ts silently drops that
 * message from any total it contributes to — the research job's real
 * spend disappears from "Chat total" while an unrelated message's cost is
 * shown as if it were the whole chat's cost (this is the bug being fixed).
 * OpenAI's deep research models already carry real published per-token
 * prices, so they already produce a trustworthy cost and this never
 * overwrites them. The `costEstimated` flag this sets tells the UI to
 * render the fallback with a "~" instead of as an exact figure. Only
 * `outputCost` is set — a message's displayed cost is always driven by
 * `outputCost` alone (see `getPerMessageCost` in message-metadata.ts), so
 * `inputCost` is left untouched by design.
 */
export function addResearchCostEstimateToUsage(
  usage: MessageUsage | undefined,
  modelId: string,
): MessageUsage | undefined {
  if (!usage || !hasNoTrustworthyCost(usage)) {
    return usage
  }

  const { model } = getModel(modelId)
  const research = getModelResearch(model)
  const costEstimate = research
    ? parseResearchCostEstimate(research.costEstimate)
    : undefined

  if (costEstimate === undefined) {
    return usage
  }

  return {
    ...usage,
    outputCost: costEstimate,
    costEstimated: true,
  }
}

const SUMMED_USAGE_FIELDS = [
  'reasoningTokens',
  'cachedInputTokens',
  'cacheWriteTokens',
  'inputCost',
  'outputCost',
  'totalCost',
  'searchUnits',
  'searchCost',
] as const

/**
 * The usage of one assistant message that was produced by several requests
 * (a paused send and the continuations that answered its approvals): tokens
 * and costs add up, a field stays unset when neither side had it, the model
 * and provider are the latest request's, and the knowledge and auto web
 * search fields keep the first request's values, because only the first
 * request measured them. Either side may be missing.
 */
export function sumMessageUsages(
  previous: MessageUsage | null | undefined,
  current: MessageUsage | undefined,
): MessageUsage | undefined {
  if (!previous) {
    return current
  }

  if (!current) {
    return previous
  }

  const summed: MessageUsage = {
    ...current,
    inputTokens: previous.inputTokens + current.inputTokens,
    outputTokens: previous.outputTokens + current.outputTokens,
    totalTokens: previous.totalTokens + current.totalTokens,
  }

  for (const field of SUMMED_USAGE_FIELDS) {
    if (previous[field] === undefined && current[field] === undefined) {
      continue
    }

    summed[field] = (previous[field] ?? 0) + (current[field] ?? 0)
  }

  const firstRequestFields = {
    knowledgeTokens: previous.knowledgeTokens,
    knowledgeMode: previous.knowledgeMode,
    autoWebSearch: previous.autoWebSearch,
    autoWebSearchScore: previous.autoWebSearchScore,
    autoWebSearchProvider: previous.autoWebSearchProvider,
    firstStepInputTokens: previous.firstStepInputTokens,
  }

  for (const [field, value] of Object.entries(firstRequestFields)) {
    if (value !== undefined) {
      Object.assign(summed, { [field]: value })
    }
  }

  if (previous.costEstimated || current.costEstimated) {
    summed.costEstimated = true
  }

  if (previous.searchProvider && !current.searchProvider) {
    summed.searchProvider = previous.searchProvider
    summed.searchBillingUnit = previous.searchBillingUnit
  }

  return summed
}
