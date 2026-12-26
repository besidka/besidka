import type { KnowledgeTokenFamily } from '#shared/types/project-knowledge.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import type {
  ResearchBudgetCaps,
  ResearchCostEstimate,
  ResearchPricePerMillion,
  ResearchSearchProvider,
} from '#shared/types/research-custom.d'
import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'
import type { ExternalSearchRates } from '~~/server/utils/ai/external-search-cost'
import { resolveKnowledgeTokenFamily } from '#shared/utils/project-knowledge-budget'
import { estimateMemoryTokens } from '#shared/utils/memory-tokens'
import { DEFAULT_EXA_SEARCH_LEVEL } from '#shared/utils/exa-search-level'
import {
  getSuggestedResearchCostCapUsd,
  RESEARCH_MIN_COST_CAP_USD,
  roundUpResearchCostCapUsd,
} from '#shared/utils/research-custom'
import {
  RESEARCH_WRITING_THRESHOLD,
} from '~~/server/utils/research/custom/budget'
import {
  getNativeSearchCostUsd,
  type NativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'

const TOKENS_PER_MILLION = 1_000_000

/**
 * A run rarely uses its caps in full: the low end takes this share of the
 * searches and page reads, the high end takes all of them.
 */
const LOW_SHARE_OF_CAPS = 0.6

/** Instructions and tool descriptions that every request repeats. */
const SYSTEM_TOKENS = 1500

/** Notes of earlier segments that a segment reads. */
const PRIOR_NOTES_TOKENS = 4000

/** What the provider's own search puts into the context of the model. */
const NATIVE_SEARCH_TOKENS = 7000

/** The results of one search that Besidka runs, with their extracts. */
const SEARCH_RESULT_TOKENS: Record<ResearchSearchProvider, number> = {
  exa: 3000,
  brave: 6000,
  native: 5000,
}

const PAGE_TOKENS = 2000

const SEGMENT_REQUESTS = { low: 4, high: 7 }

const SEGMENT_OUTPUT_TOKENS = { low: 2000, high: 5000 }

const PLAN_INPUT_TOKENS = 2000

/** The sentence about the subject, which every later request repeats. */
const SUBJECT_TOKENS = 100

/** The request that writes this sentence from the end of the chat. */
const SUBJECT_INPUT_TOKENS = 500

const SUBJECT_OUTPUT_TOKENS = { low: 100, high: 300 }

const PLAN_OUTPUT_TOKENS = { low: 700, high: 2500 }

const NOTES_TOKENS_PER_SEGMENT = 1500

const TOKENS_PER_LISTED_SOURCE = 40

const REPORT_INPUT_TOKENS = 3000

const REPORT_OUTPUT_TOKENS = { low: 5000, high: 14_000 }

/**
 * What the reasoning adds to the answers of a step. Providers bill it as
 * output. The numbers above already hold what a model thinks at its lowest.
 */
const REASONING_TOKENS: Record<
  ReasoningLevel,
  Record<'plan' | 'segment' | 'report', { low: number, high: number }>
> = {
  off: {
    plan: { low: 0, high: 0 },
    segment: { low: 0, high: 0 },
    report: { low: 0, high: 0 },
  },
  low: {
    plan: { low: 200, high: 1000 },
    segment: { low: 500, high: 2000 },
    report: { low: 500, high: 2000 },
  },
  medium: {
    plan: { low: 500, high: 3000 },
    segment: { low: 1000, high: 6000 },
    report: { low: 1000, high: 6000 },
  },
  high: {
    plan: { low: 1000, high: 6000 },
    segment: { low: 2000, high: 12_000 },
    report: { low: 2000, high: 12_000 },
  },
}

/** A cap must leave at least this part of the low estimate for research. */
const MIN_RESEARCH_SHARE = 0.25

/** The plan is paid before the first round. */
const FIRST_ROUND_MARGIN = 1.15

type EstimateEnd = 'low' | 'high'

export interface EstimateResearchCostInput {
  caps: ResearchBudgetCaps
  searchProvider: ResearchSearchProvider
  /** The searches run inside the answers of the model. */
  isHostedSearch: boolean
  searchLevel?: ExaSearchLevel | null
  rates: ExternalSearchRates
  pageReadUsd: number | undefined
  /** The price of the search of the model's provider. */
  nativeSearchPrice: NativeSearchPrice
  pricePerMillion: ResearchPricePerMillion | null
  brief: string
  /** The end of the chat, which only the request before the plan reads. */
  chatContext?: string
  tokenFamily: KnowledgeTokenFamily
  /** The level of the run, when the model has levels. */
  reasoning?: ReasoningLevel | null
}

function getOutputTokens(
  step: 'plan' | 'segment' | 'report',
  end: EstimateEnd,
  reasoning: ReasoningLevel | null | undefined,
): number {
  const answerTokens = {
    plan: PLAN_OUTPUT_TOKENS,
    segment: SEGMENT_OUTPUT_TOKENS,
    report: REPORT_OUTPUT_TOKENS,
  }[step][end]

  return answerTokens + REASONING_TOKENS[reasoning ?? 'off'][step][end]
}

export function getResearchTokenFamily(
  selection: CustomResearchSelection,
): KnowledgeTokenFamily {
  const { gatewayId, modelId, providerId } = selection

  return resolveKnowledgeTokenFamily({
    providerId: gatewayId ?? providerId ?? '',
    modelId,
    gateway: gatewayId !== null,
  })
}

/**
 * The model reads everything again after each search, also when its provider
 * runs the searches inside one request.
 */
function estimateNativeSegmentInputTokens(
  searches: number,
  briefTokens: number,
): number {
  return (searches + 1) * (SYSTEM_TOKENS + PRIOR_NOTES_TOKENS + briefTokens)
    + NATIVE_SEARCH_TOKENS * searches * (searches + 1) / 2
}

/** What a segment costs with that many searches of the model's provider. */
function estimateNativeSegmentUsd(input: {
  searches: number
  briefTokens: number
  price: NativeSearchPrice
  pricePerMillion: ResearchPricePerMillion
  reasoning?: ReasoningLevel | null
}): number {
  const searchUsd = getNativeSearchCostUsd(input.price, input.searches) ?? 0

  return searchUsd + getTokenCostUsd({
    input: estimateNativeSegmentInputTokens(
      input.searches,
      input.briefTokens,
    ),
    output: getOutputTokens('segment', 'low', input.reasoning),
  }, input.pricePerMillion)
}

/**
 * The longest answer that a segment pays for next to its searches, `Infinity`
 * without a cost cap or a known price.
 */
export function getAffordableNativeOutputTokens(input: {
  shareUsd: number | null
  price: NativeSearchPrice
  pricePerMillion: ResearchPricePerMillion | null
  briefTokens: number
  searches: number
}): number {
  const { briefTokens, price, pricePerMillion, searches, shareUsd } = input

  if (shareUsd === null || !pricePerMillion || pricePerMillion.output <= 0) {
    return Number.POSITIVE_INFINITY
  }

  const searchUsd = getNativeSearchCostUsd(price, searches) ?? 0
  const readingUsd = getTokenCostUsd({
    input: estimateNativeSegmentInputTokens(searches, briefTokens),
    output: 0,
  }, pricePerMillion)

  return Math.max(Math.floor(
    (shareUsd - searchUsd - readingUsd) * 1_000_000 / pricePerMillion.output,
  ), 0)
}

/**
 * How many searches a segment may ask its provider for, 0 when its share does
 * not even pay for one. Nothing can stop the request between two searches.
 */
export function getAffordableNativeSearches(input: {
  /** `null` when the run has no cost cap. */
  shareUsd: number | null
  price: NativeSearchPrice
  pricePerMillion: ResearchPricePerMillion | null
  briefTokens: number
  limit: number
  reasoning?: ReasoningLevel | null
}): number {
  const { briefTokens, price, pricePerMillion, reasoning, shareUsd } = input
  let searches = Math.max(input.limit, 1)

  if (shareUsd === null || !pricePerMillion) {
    return searches
  }

  function getCostUsd(): number {
    return estimateNativeSegmentUsd({
      searches,
      briefTokens,
      price,
      pricePerMillion: pricePerMillion!,
      reasoning,
    })
  }

  while (searches > 0 && getCostUsd() > shareUsd) {
    searches -= 1
  }

  return searches
}

/**
 * Every request of a segment repeats what it found so far, so on average it
 * carries half of the evidence.
 */
function estimateResearchInputTokens(
  input: EstimateResearchCostInput,
  briefTokens: number,
  end: EstimateEnd,
): number {
  const { caps, isHostedSearch, searchProvider } = input
  const share = end === 'low' ? LOW_SHARE_OF_CAPS : 1

  if (isHostedSearch) {
    return caps.segments * estimateNativeSegmentInputTokens(
      Math.ceil(share * caps.searchCalls / caps.segments),
      briefTokens,
    )
  }

  const requests = SEGMENT_REQUESTS[end]
  const evidenceTokens = share * (
    caps.searchCalls * SEARCH_RESULT_TOKENS[searchProvider]
    + caps.pageReads * PAGE_TOKENS
  )

  return caps.segments * requests
    * (SYSTEM_TOKENS + PRIOR_NOTES_TOKENS + briefTokens)
    + evidenceTokens * requests / 2
}

function estimateReportInputTokens(
  caps: ResearchBudgetCaps,
  briefTokens: number,
): number {
  return REPORT_INPUT_TOKENS
    + briefTokens
    + caps.segments * NOTES_TOKENS_PER_SEGMENT
    + caps.sources * TOKENS_PER_LISTED_SOURCE
}

function estimateTokens(
  input: EstimateResearchCostInput,
  briefTokens: number,
  chatTokens: number,
  end: EstimateEnd,
): { input: number, output: number } {
  const { caps, reasoning } = input
  const researchInput = estimateResearchInputTokens(input, briefTokens, end)
  const subject = chatTokens > 0
    ? {
      input: SUBJECT_INPUT_TOKENS + briefTokens + chatTokens,
      output: SUBJECT_OUTPUT_TOKENS[end]
        + REASONING_TOKENS[reasoning ?? 'off'].plan[end],
    }
    : { input: 0, output: 0 }

  return {
    input: subject.input
      + PLAN_INPUT_TOKENS
      + briefTokens
      + researchInput
      + estimateReportInputTokens(caps, briefTokens),
    output: subject.output
      + getOutputTokens('plan', end, reasoning)
      + caps.segments * getOutputTokens('segment', end, reasoning)
      + getOutputTokens('report', end, reasoning),
  }
}

function getTokenCostUsd(
  tokens: { input: number, output: number },
  price: ResearchPricePerMillion,
): number {
  return (tokens.input * price.input + tokens.output * price.output)
    / TOKENS_PER_MILLION
}

function getSearchCostUsd(input: EstimateResearchCostInput): number | null {
  const { caps, nativeSearchPrice, rates, searchProvider } = input

  if (searchProvider === 'native' && nativeSearchPrice.unit === 'answer') {
    return nativeSearchPrice.usd === null
      ? null
      : caps.segments * nativeSearchPrice.usd
  }

  const perSearchUsd = {
    brave: rates.bravePerSearchUsd,
    exa: rates.exaPerSearchUsdByLevel[
      input.searchLevel ?? DEFAULT_EXA_SEARCH_LEVEL
    ],
    native: nativeSearchPrice.usd,
  }[searchProvider] ?? null

  if (perSearchUsd === null) {
    return null
  }

  if (caps.pageReads === 0) {
    return caps.searchCalls * perSearchUsd
  }

  if (input.pageReadUsd === undefined) {
    return null
  }

  return caps.searchCalls * perSearchUsd + caps.pageReads * input.pageReadUsd
}

/**
 * What a run can cost before it starts. The numbers above are assumptions
 * about the shape of a run, to be corrected with real runs (BES-284). An
 * unknown price gives `null`, never 0, and prompt caching is left out, so the
 * estimate is rather too high than too low.
 */
export function estimateResearchCost(
  input: EstimateResearchCostInput,
): ResearchCostEstimate {
  const chatTokens = estimateMemoryTokens(
    input.chatContext ?? '',
    input.tokenFamily,
  )
  const briefTokens = estimateMemoryTokens(input.brief, input.tokenFamily)
    + (chatTokens > 0 ? SUBJECT_TOKENS : 0)
  const low = estimateTokens(input, briefTokens, chatTokens, 'low')
  const high = estimateTokens(input, briefTokens, chatTokens, 'high')
  const searchUsd = getSearchCostUsd(input)
  const isPriceKnown = input.pricePerMillion !== null && searchUsd !== null

  return {
    lowUsd: isPriceKnown
      ? getTokenCostUsd(low, input.pricePerMillion!)
      + searchUsd * LOW_SHARE_OF_CAPS
      : null,
    highUsd: isPriceKnown
      ? getTokenCostUsd(high, input.pricePerMillion!) + searchUsd
      : null,
    searchUsd,
    inputTokens: { low: low.input, high: high.input },
    outputTokens: { low: low.output, high: high.output },
  }
}

/**
 * The part of the cost cap that stays free for the report while a run is
 * still researching. 0 when the price of the model is unknown.
 */
export function estimateResearchWritingReserveUsd(
  input: Pick<
    EstimateResearchCostInput,
    'caps' | 'pricePerMillion' | 'brief' | 'tokenFamily' | 'reasoning'
  >,
): number {
  if (!input.pricePerMillion) {
    return 0
  }

  return getTokenCostUsd(
    {
      input: estimateReportInputTokens(
        input.caps,
        estimateMemoryTokens(input.brief, input.tokenFamily),
      ),
      output: getOutputTokens('report', 'high', input.reasoning),
    },
    input.pricePerMillion,
  )
}

/**
 * One search for each segment of the first round. The model's provider runs
 * the searches, so a segment cannot start for less.
 */
export function estimateNativeFirstRoundUsd(input: {
  price: NativeSearchPrice
  pricePerMillion: ResearchPricePerMillion | null
  brief: string
  tokenFamily: KnowledgeTokenFamily
  parallelSegments: number
  reasoning?: ReasoningLevel | null
}): number {
  const { parallelSegments, price, pricePerMillion, reasoning } = input

  if (!pricePerMillion) {
    return 0
  }

  return FIRST_ROUND_MARGIN * parallelSegments
    * estimateNativeSegmentUsd({
      searches: 1,
      briefTokens: estimateMemoryTokens(input.brief, input.tokenFamily),
      price,
      pricePerMillion,
      reasoning,
    })
}

/**
 * The lowest cap that still buys some research next to the report. It is
 * never above the cap that the start card suggests.
 */
export function getMinimumResearchCostCapUsd(input: {
  estimate: Pick<ResearchCostEstimate, 'lowUsd' | 'highUsd'>
  writingReserveUsd: number
  /** What the first round needs at least, when that is known. */
  firstRoundUsd?: number
}): number {
  const suggestedUsd = getSuggestedResearchCostCapUsd(input.estimate)
  const minimumUsd = roundUpResearchCostCapUsd(
    (
      input.writingReserveUsd
      + Math.max(
        (input.estimate.lowUsd ?? 0) * MIN_RESEARCH_SHARE,
        input.firstRoundUsd ?? 0,
      )
    ) / RESEARCH_WRITING_THRESHOLD,
  )

  return Math.max(
    Math.min(minimumUsd, suggestedUsd ?? minimumUsd),
    RESEARCH_MIN_COST_CAP_USD,
  )
}
