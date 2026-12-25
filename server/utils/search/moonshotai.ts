import type { LoggerLike } from '~~/server/utils/files/logger'
import type { SearchFreshness } from '~~/server/utils/search/freshness'
import type { ExternalSearchResult } from '~~/server/utils/search/types.d'
import { createError } from 'evlog'
import { z } from 'zod'
import { isHttpUrl } from '#shared/utils/http-url'
import { toSearchStartDate } from '~~/server/utils/search/freshness'
import { isIsoDateString } from '~~/server/utils/search/iso-date'
import { toSearchResultTitle } from '~~/server/utils/search/result-title'
import {
  buildSearchProviderNetworkError,
  buildSearchProviderStatusError,
  isUserAbortError,
} from '~~/server/utils/search/search-error'

const MOONSHOT_SEARCH_PROVIDER_LABEL = 'Moonshot AI'
const MOONSHOT_SEARCH_API_URL = 'https://api.moonshot.ai/v1/tools/search_pro'
const MOONSHOT_SEARCH_TIMEOUT_SECONDS = 20
const MOONSHOT_SEARCH_REQUEST_TIMEOUT_MS = 25_000
const MOONSHOT_SEARCH_URL_MAX_LENGTH = 2048
const MOONSHOT_SEARCH_CHUNK_SEPARATOR = '\n'

const resultSchema = z.object({
  title: z.string().catch(''),
  url: z.string().max(MOONSHOT_SEARCH_URL_MAX_LENGTH).refine(isHttpUrl),
  site_name: z.string().catch(''),
  date: z.string().catch(''),
  snippet: z.string().catch(''),
  chunks: z.array(z.object({
    text: z.string(),
    score: z.number().catch(0),
  })).catch([]),
})

const responseSchema = z.object({ search_results: z.array(z.unknown()) })

export interface MoonshotSearchInput {
  apiKey: string
  query: string
  freshness?: SearchFreshness
  resultCount: number
  /** The most text that one result may carry. */
  contentCharacters: number
  abortSignal?: AbortSignal
  logger?: LoggerLike
}

export interface MoonshotSearchOutput {
  results: ExternalSearchResult[]
  /** Moonshot AI charges only for an answer that has results. */
  billable: boolean
}

/** The parts of a page that fit the question best come first. */
function toExtract(
  result: z.infer<typeof resultSchema>,
  contentCharacters: number,
): string {
  const text = [...result.chunks]
    .sort((left, right) => right.score - left.score)
    .map(chunk => chunk.text)
    .join(MOONSHOT_SEARCH_CHUNK_SEPARATOR)

  return (text || result.snippet).slice(0, contentCharacters)
}

function toSearchResults(
  rawResults: readonly unknown[],
  input: MoonshotSearchInput,
): ExternalSearchResult[] {
  return rawResults.slice(0, input.resultCount).flatMap((rawResult) => {
    const parsed = resultSchema.safeParse(rawResult)

    if (!parsed.success) {
      return []
    }

    const { date, site_name: siteName, title, url } = parsed.data

    return [{
      title: toSearchResultTitle(title || siteName),
      url,
      snippet: toExtract(parsed.data, input.contentCharacters),
      ...(isIsoDateString(date) ? { publishedDate: date } : {}),
    }]
  })
}

/**
 * Calls the Web Search Pro service of Moonshot AI with the user's own key.
 * The chat uses another way to search (`moonshotai-web-search.ts`): its
 * results are encrypted and only a Kimi model can read them, so nothing
 * there can be cited or checked. This service returns plain results.
 * @see https://platform.kimi.ai/docs/guide/best-practices-for-web-search
 */
export async function executeMoonshotSearch(
  input: MoonshotSearchInput,
): Promise<MoonshotSearchOutput> {
  const { abortSignal, apiKey, freshness, logger, query } = input
  const timeoutSignal = AbortSignal.timeout(MOONSHOT_SEARCH_REQUEST_TIMEOUT_MS)
  let response: Response

  try {
    response = await fetch(MOONSHOT_SEARCH_API_URL, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        text_query: query,
        limit: input.resultCount,
        timeout_seconds: MOONSHOT_SEARCH_TIMEOUT_SECONDS,
        ...(freshness
          ? { time_window: { start: toSearchStartDate(freshness) } }
          : {}),
      }),
      redirect: 'manual',
      signal: abortSignal
        ? AbortSignal.any([abortSignal, timeoutSignal])
        : timeoutSignal,
    })
  } catch (exception) {
    if (isUserAbortError(exception)) {
      throw exception
    }

    throw createError(buildSearchProviderNetworkError({
      providerLabel: MOONSHOT_SEARCH_PROVIDER_LABEL,
      exception,
    }))
  }

  if (!response.ok) {
    throw createError(buildSearchProviderStatusError({
      providerLabel: MOONSHOT_SEARCH_PROVIDER_LABEL,
      status: response.status,
    }))
  }

  const body = responseSchema.safeParse(await readJson(response))

  if (!body.success) {
    throw createError({
      message: 'Moonshot AI web search failed.',
      status: 502,
      why: 'Moonshot AI returned a search response that cannot be read.',
      fix: 'Try the request again.',
    })
  }

  const rawResults = body.data.search_results
  const results = toSearchResults(rawResults, input)

  logger?.set({
    attributes: { moonshotSearch: { resultCount: results.length } },
  })

  return { results, billable: rawResults.length > 0 }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}
