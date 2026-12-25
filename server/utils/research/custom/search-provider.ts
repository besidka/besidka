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
import { executeBraveSearch } from '~~/server/utils/search/brave'
import { executeExaSearch } from '~~/server/utils/search/exa'
import { readExaPage } from '~~/server/utils/search/exa-contents'

/** What the report gets from one page that a segment reads. */
export const RESEARCH_PAGE_CHARACTERS = 8000

/** Brave gives longer extracts here because it has no page reads. */
const BRAVE_RESEARCH_SIZE = { maxTokens: 6144, maxTokensPerUrl: 1024 }

/** The lowest Brave plan allows one search a second. */
const RATE_LIMIT_RETRY_MS = 1200

export interface ResearchSearchOutput extends ExternalSearchToolOutput {
  /** `null` when the price of a search is unknown. */
  costUsd: number | null
}

export interface ResearchPageOutput {
  title: string
  /** `null` when the page was withheld as a possible prompt injection. */
  text: string | null
  costUsd: number | null
}

export interface ResearchSearchClient {
  provider: ResearchKeySearchProvider
  search: (input: {
    query: string
    freshness: SearchFreshness | undefined
    resultCount: number
    signal: AbortSignal
  }) => Promise<ResearchSearchOutput>
  /** Only Exa can read a whole page. */
  readPage: ((input: {
    url: string
    title: string
    signal: AbortSignal
  }) => Promise<ResearchPageOutput>) | null
}

export interface CreateResearchSearchClientInput {
  provider: ResearchKeySearchProvider
  apiKey: string
  searchLevel: ExaSearchLevel
  rates: ExternalSearchRates
  pageReadUsd: number | undefined
  screenResults: ExternalSearchScreener | null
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
  try {
    return await request()
  } catch (exception) {
    if (getSearchErrorStatus(exception) !== 429 || signal.aborted) {
      throw exception
    }

    await new Promise((resolve) => {
      setTimeout(resolve, RATE_LIMIT_RETRY_MS)
    })

    return await request()
  }
}

/**
 * The search side of one run: one provider, the user's own key, and the same
 * screening for prompt injections as in a chat. Besidka runs every search
 * itself. For the search of the model's provider see `native-search.ts`.
 */
export function createResearchSearchClient(
  input: CreateResearchSearchClientInput,
): ResearchSearchClient {
  const { apiKey, logger, provider, rates, screenResults, searchLevel } = input

  async function screen(
    output: ExternalSearchToolOutput,
    signal: AbortSignal,
  ): Promise<ExternalSearchToolOutput> {
    return screenResults ? await screenResults(output, signal) : output
  }

  return {
    provider,
    search: async ({ query, freshness, resultCount, signal }) => {
      const output = await withRateLimitRetry(signal, async () => {
        return provider === 'brave'
          ? await executeBraveSearch(apiKey, query, freshness, signal, logger, {
            ...BRAVE_RESEARCH_SIZE,
            resultCount,
          })
          : await executeExaSearch(
            apiKey,
            query,
            searchLevel,
            freshness,
            signal,
            logger,
            resultCount,
          )
      })
      const perSearchUsd = provider === 'brave'
        ? rates.bravePerSearchUsd
        : rates.exaPerSearchUsdByLevel[searchLevel]

      return {
        ...await screen(output, signal),
        costUsd: output.costDollars ?? perSearchUsd ?? null,
      }
    },
    readPage: provider === 'brave'
      ? null
      : async ({ url, title, signal }) => {
        const page = await withRateLimitRetry(signal, async () => {
          return await readExaPage({
            apiKey,
            url,
            maxCharacters: RESEARCH_PAGE_CHARACTERS,
            abortSignal: signal,
          })
        })
        const pageTitle = page.title || title
        const screened = await screen({
          provider: 'exa',
          results: [{ title: pageTitle, url, snippet: page.text }],
        }, signal)

        return {
          title: pageTitle,
          text: screened.results[0]?.snippet ?? null,
          costUsd: page.costDollars ?? input.pageReadUsd ?? null,
        }
      },
  }
}
