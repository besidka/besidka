import type {
  ResearchKeySearchProvider,
} from '#shared/types/research-custom.d'
import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { ExternalSearchRates } from '~~/server/utils/ai/external-search-cost'
import type { ExternalSearchToolOutput } from '~~/server/utils/search/types.d'
import type { SearchFreshness } from '~~/server/utils/search/freshness'
import type {
  ExternalSearchScreener,
} from '~~/server/utils/search/injection-screening'
import {
  executeDeepSeekSearch,
} from '~~/server/utils/providers/deepseek-web-search'
import {
  RESEARCH_MAX_PARALLEL_REQUESTS,
} from '~~/server/utils/research/custom/limiter'
import { executeBraveSearch } from '~~/server/utils/search/brave'
import { executeExaSearch } from '~~/server/utils/search/exa'
import { readExaPage } from '~~/server/utils/search/exa-contents'
import { toSearchStartDate } from '~~/server/utils/search/freshness'
import { executeMoonshotSearch } from '~~/server/utils/search/moonshotai'

/** What the report gets from one page that a segment reads. */
export const RESEARCH_PAGE_CHARACTERS = 8000

/** Brave gives longer extracts here because it has no page reads. */
const BRAVE_RESEARCH_SIZE = { maxTokens: 6144, maxTokensPerUrl: 1024 }

/** The page text of one result of DeepSeek or Moonshot AI. */
const NATIVE_CONTENT_CHARACTERS = 2400

/**
 * The lowest plans of Brave and Moonshot AI allow one search a second, and two
 * segments search at the same time.
 */
const RATE_LIMIT_RETRY_DELAYS_MS = [1200, 2400, 4800, 9600]

/** The random part of a wait, so that two segments do not collide again. */
const RATE_LIMIT_JITTER = 0.5

/** The providers whose searches Besidka runs itself. */
export type ResearchClientProvider
  = | ResearchKeySearchProvider
    | 'deepseek'
    | 'moonshotai'

type ResearchResults = Pick<ExternalSearchToolOutput, 'results' | 'notice'>

export interface ResearchSearchOutput extends ResearchResults {
  /** `null` when the price of a search is unknown. */
  costUsd: number | null
}

export interface ResearchPageOutput {
  title: string
  /** `null` when the page was withheld as a possible prompt injection. */
  text: string | null
  costUsd: number | null
}

interface ResearchSearchInput {
  query: string
  freshness: SearchFreshness | undefined
  resultCount: number
  signal: AbortSignal
}

export interface ResearchSearchClient {
  provider: ResearchClientProvider
  /** How many requests one segment may send at the same time. */
  maxParallelRequests: number
  search: (input: ResearchSearchInput) => Promise<ResearchSearchOutput>
  /** Only Exa can read a whole page. */
  readPage: ((input: {
    url: string
    title: string
    signal: AbortSignal
  }) => Promise<ResearchPageOutput>) | null
}

export interface CreateResearchSearchClientInput {
  provider: ResearchClientProvider
  apiKey: string
  searchLevel: ExaSearchLevel
  rates: ExternalSearchRates
  /** The price of a search of DeepSeek or Moonshot AI, `null` if unknown. */
  nativeSearchUsd: number | null
  pageReadUsd: number | undefined
  screenResults: ExternalSearchScreener | null
  /** Called after every request that the provider bills. */
  onSpent?: (costUsd: number | null) => Promise<void>
  /** Called when the provider refused or failed a request for good. */
  onFailed?: (exception: unknown) => Promise<void>
  logger?: LoggerLike
}

export function getSearchErrorStatus(exception: unknown): number | undefined {
  const status = (exception as { status?: unknown } | null)?.status

  return typeof status === 'number' ? status : undefined
}

async function withRateLimitRetry<Result>(
  signal: AbortSignal,
  request: () => Promise<Result>,
): Promise<Result> {
  for (const delayMs of RATE_LIMIT_RETRY_DELAYS_MS) {
    try {
      return await request()
    } catch (exception) {
      if (getSearchErrorStatus(exception) !== 429 || signal.aborted) {
        throw exception
      }
    }

    await new Promise((resolve) => {
      setTimeout(resolve, delayMs * (1 + Math.random() * RATE_LIMIT_JITTER))
    })
    signal.throwIfAborted()
  }

  return await request()
}

/** A query that asks DeepSeek for new pages only. */
function toDeepSeekQuery(
  query: string,
  freshness: SearchFreshness | undefined,
): string {
  return freshness ? `${query} after:${toSearchStartDate(freshness)}` : query
}

/** One request, without the retry and the screening. */
async function runSearch(
  client: CreateResearchSearchClientInput,
  input: ResearchSearchInput,
): Promise<ResearchSearchOutput> {
  const {
    apiKey, logger, nativeSearchUsd, provider, rates, searchLevel,
  } = client
  const { freshness, query, resultCount, signal } = input

  if (provider === 'brave') {
    const output = await executeBraveSearch(
      apiKey,
      query,
      freshness,
      signal,
      logger,
      { ...BRAVE_RESEARCH_SIZE, resultCount },
    )

    return { ...output, costUsd: rates.bravePerSearchUsd ?? null }
  }

  if (provider === 'exa') {
    const output = await executeExaSearch(
      apiKey,
      query,
      searchLevel,
      freshness,
      signal,
      logger,
      resultCount,
    )
    const perSearchUsd = rates.exaPerSearchUsdByLevel[searchLevel]

    return { ...output, costUsd: output.costDollars ?? perSearchUsd ?? null }
  }

  if (provider === 'deepseek') {
    const output = await executeDeepSeekSearch(
      apiKey,
      toDeepSeekQuery(query, freshness),
      signal,
      logger,
      { resultCount, contentCharacters: NATIVE_CONTENT_CHARACTERS },
    )

    return {
      results: output.results.map((result) => {
        return {
          title: result.title,
          url: result.url,
          snippet: [result.summary || result.snippet, result.content]
            .filter(Boolean)
            .join('\n')
            .slice(0, NATIVE_CONTENT_CHARACTERS),
          ...(result.date ? { publishedDate: result.date } : {}),
        }
      }),
      costUsd: output.billable ? nativeSearchUsd : 0,
    }
  }

  const output = await executeMoonshotSearch({
    apiKey,
    query,
    freshness,
    resultCount,
    contentCharacters: NATIVE_CONTENT_CHARACTERS,
    abortSignal: signal,
    logger,
  })

  return {
    results: output.results,
    costUsd: output.billable ? nativeSearchUsd : 0,
  }
}

/**
 * The search side of one run: one provider, the user's own key, and the same
 * screening for prompt injections as in a chat. Besidka runs every search
 * itself, also with DeepSeek and Moonshot AI, whose search is a separate
 * service. For a search inside the answer of the model see
 * `native-search.ts`.
 */
export function createResearchSearchClient(
  input: CreateResearchSearchClientInput,
): ResearchSearchClient {
  const { apiKey, provider, screenResults } = input

  async function screen<Output extends ResearchResults>(
    output: Output,
    signal: AbortSignal,
  ): Promise<Output> {
    return screenResults ? await screenResults(output, signal) : output
  }

  async function send<Result>(
    signal: AbortSignal,
    request: () => Promise<Result>,
  ): Promise<Result> {
    try {
      return await withRateLimitRetry(signal, request)
    } catch (exception) {
      if (!signal.aborted) {
        await input.onFailed?.(exception)
      }

      throw exception
    }
  }

  return {
    provider,
    maxParallelRequests: provider === 'moonshotai'
      ? 1
      : RESEARCH_MAX_PARALLEL_REQUESTS,
    search: async (request) => {
      const output = await send(request.signal, async () => {
        return await runSearch(input, request)
      })

      await input.onSpent?.(output.costUsd)

      return await screen(output, request.signal)
    },
    readPage: provider !== 'exa'
      ? null
      : async ({ url, title, signal }) => {
        const page = await send(signal, async () => {
          return await readExaPage({
            apiKey,
            url,
            maxCharacters: RESEARCH_PAGE_CHARACTERS,
            abortSignal: signal,
          })
        })
        const pageTitle = page.title || title
        const costUsd = page.costDollars ?? input.pageReadUsd ?? null

        await input.onSpent?.(costUsd)

        const screened = await screen({
          results: [{ title: pageTitle, url, snippet: page.text }],
        }, signal)

        return {
          title: pageTitle,
          text: screened.results[0]?.snippet ?? null,
          costUsd,
        }
      },
  }
}
