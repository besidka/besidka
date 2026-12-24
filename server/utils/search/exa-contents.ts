import { createError } from 'evlog'
import { isIsoDateString } from '~~/server/utils/search/iso-date'
import { toSearchResultTitle } from '~~/server/utils/search/result-title'
import {
  buildSearchProviderNetworkError,
  buildSearchProviderStatusError,
  isUserAbortError,
} from '~~/server/utils/search/search-error'

const EXA_CONTENTS_API_URL = 'https://api.exa.ai/contents'
const EXA_CONTENTS_REQUEST_TIMEOUT_MS = 20_000

interface ExaContentsResponse {
  results?: Array<{
    title?: string | null
    url?: string
    text?: string
    publishedDate?: string
  }>
  statuses?: Array<{
    status?: string
    error?: { tag?: string } | null
  }>
  costDollars?: { total?: number }
}

export interface ExaPage {
  title: string
  text: string
  publishedDate?: string
  costDollars?: number
}

/**
 * Reads one page through Exa's `/contents` endpoint, so the Worker itself
 * never requests an address that came from a search result. Exa answers 200
 * also when it could not read the page and reports that in `statuses`.
 */
export async function readExaPage(input: {
  apiKey: string
  url: string
  maxCharacters: number
  abortSignal?: AbortSignal
}): Promise<ExaPage> {
  const timeoutSignal = AbortSignal.timeout(EXA_CONTENTS_REQUEST_TIMEOUT_MS)
  const signal = input.abortSignal
    ? AbortSignal.any([input.abortSignal, timeoutSignal])
    : timeoutSignal
  let response: Response

  try {
    response = await fetch(EXA_CONTENTS_API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': input.apiKey,
      },
      body: JSON.stringify({
        urls: [input.url],
        text: { maxCharacters: input.maxCharacters },
      }),
      signal,
    })
  } catch (exception) {
    if (isUserAbortError(exception)) {
      throw exception
    }

    throw createError(buildSearchProviderNetworkError({
      providerLabel: 'Exa',
      exception,
    }))
  }

  if (!response.ok) {
    throw createError(buildSearchProviderStatusError({
      providerLabel: 'Exa',
      status: response.status,
    }))
  }

  const body = await response.json() as ExaContentsResponse
  const result = body.results?.[0]
  const text = result?.text?.trim()

  if (!text) {
    const tag = body.statuses?.[0]?.error?.tag

    throw createError({
      message: 'Exa could not read this page.',
      status: 502,
      why: tag ? `Exa reported ${tag}.` : 'Exa returned no text.',
      fix: 'Use another source.',
    })
  }

  const costDollars = body.costDollars?.total

  return {
    title: toSearchResultTitle(result?.title ?? ''),
    text: text.slice(0, input.maxCharacters),
    ...(isIsoDateString(result?.publishedDate)
      ? { publishedDate: result!.publishedDate }
      : {}),
    ...(costDollars === undefined ? {} : { costDollars }),
  }
}
