import type { KnowledgeTokenFamily } from '#shared/types/project-knowledge.d'
import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import type {
  ResearchBudgetCaps,
  ResearchCostEstimate,
  ResearchPricePerMillion,
  ResearchSearchProvider,
} from '#shared/types/research-custom.d'
import type { ExternalSearchRates } from '~~/server/utils/ai/external-search-cost'
import { estimateMemoryTokens } from '#shared/utils/memory-tokens'
import { DEFAULT_EXA_SEARCH_LEVEL } from '#shared/utils/exa-search-level'

const TOKENS_PER_MILLION = 1_000_000

/**
 * A run rarely uses its caps in full: the low end takes this share of the
 * searches and page reads, the high end takes all of them.
 */
const LOW_SHARE_OF_CAPS = 0.6

/** Instructions and tool descriptions that every request repeats. */
const SYSTEM_TOKENS = 1500

/** Notes of earlier segments that a segment reads. */
const PRIOR_NOTES_TOKENS = 6000

/** One tool result, as a segment keeps it in its context. */
const TOOL_RESULT_TOKENS: Record<ResearchSearchProvider, number> = {
  exa: 4000,
  brave: 5000,
}

/** Older tool results are replaced by a short list of links. */
const TOOL_RESULTS_KEPT = 2

const SEGMENT_REQUESTS = { low: 4, high: 9 }

const SEGMENT_OUTPUT_TOKENS = { low: 2000, high: 5000 }

const PLAN_INPUT_TOKENS = 2000

const PLAN_OUTPUT_TOKENS = { low: 700, high: 2500 }

const NOTES_TOKENS_PER_SEGMENT = 1500

const TOKENS_PER_LISTED_SOURCE = 40

const REPORT_INPUT_TOKENS = 3000

const REPORT_OUTPUT_TOKENS = { low: 5000, high: 14_000 }

type EstimateEnd = 'low' | 'high'

export interface EstimateResearchCostInput {
  caps: ResearchBudgetCaps
  searchProvider: ResearchSearchProvider
  searchLevel?: ExaSearchLevel | null
  rates: ExternalSearchRates
  pageReadUsd: number | undefined
  pricePerMillion: ResearchPricePerMillion | null
  brief: string
  tokenFamily: KnowledgeTokenFamily
}

function estimateSegmentInputTokens(
  searchProvider: ResearchSearchProvider,
  briefTokens: number,
  end: EstimateEnd,
): number {
  let tokens = 0

  for (let request = 1; request <= SEGMENT_REQUESTS[end]; request += 1) {
    tokens += SYSTEM_TOKENS
      + PRIOR_NOTES_TOKENS
      + briefTokens
      + Math.min(request - 1, TOOL_RESULTS_KEPT)
      * TOOL_RESULT_TOKENS[searchProvider]
  }

  return tokens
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
  end: EstimateEnd,
): { input: number, output: number } {
  const { caps, searchProvider } = input
  const segmentInput = estimateSegmentInputTokens(
    searchProvider,
    briefTokens,
    end,
  )

  return {
    input: PLAN_INPUT_TOKENS
      + briefTokens
      + caps.segments * segmentInput
      + estimateReportInputTokens(caps, briefTokens),
    output: PLAN_OUTPUT_TOKENS[end]
      + caps.segments * SEGMENT_OUTPUT_TOKENS[end]
      + REPORT_OUTPUT_TOKENS[end],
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
  const { caps, rates, searchProvider } = input
  const perSearchUsd = searchProvider === 'brave'
    ? rates.bravePerSearchUsd
    : rates.exaPerSearchUsdByLevel[
      input.searchLevel ?? DEFAULT_EXA_SEARCH_LEVEL
    ]

  if (perSearchUsd === undefined) {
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
  const briefTokens = estimateMemoryTokens(input.brief, input.tokenFamily)
  const low = estimateTokens(input, briefTokens, 'low')
  const high = estimateTokens(input, briefTokens, 'high')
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
    'caps' | 'pricePerMillion' | 'brief' | 'tokenFamily'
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
      output: REPORT_OUTPUT_TOKENS.high,
    },
    input.pricePerMillion,
  )
}
