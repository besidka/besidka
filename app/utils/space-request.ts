import { SPACE_HEADER, SPACE_UNAVAILABLE_CODE } from '#shared/utils/spaces'

const API_PREFIX = '/api/v1/'

function getRequestUrl(input: RequestInfo | URL): string {
  return input instanceof Request ? input.url : String(input)
}

function isOwnApiRequest(input: RequestInfo | URL, origin: string): boolean {
  try {
    const url = new URL(getRequestUrl(input), origin)

    return url.origin === origin && url.pathname.startsWith(API_PREFIX)
  } catch {
    return false
  }
}

/**
 * Adds the current space to a request to our own API. Other addresses, and
 * a request that already names a space, stay as they are.
 */
export function withSpaceHeader(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  spaceId: string | null | undefined,
  origin: string,
): RequestInit | undefined {
  if (!spaceId || !isOwnApiRequest(input, origin)) {
    return init
  }

  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  )

  if (!headers.has(SPACE_HEADER)) {
    headers.set(SPACE_HEADER, spaceId)
  }

  return { ...init, headers }
}

/** The server no longer lets the person into the space of the request. */
export async function isSpaceUnavailableResponse(
  response: Response,
): Promise<boolean> {
  if (response.status !== 404) {
    return false
  }

  try {
    const body = await response.clone().json() as {
      code?: unknown
      data?: { code?: unknown }
    } | null

    return body?.code === SPACE_UNAVAILABLE_CODE
      || body?.data?.code === SPACE_UNAVAILABLE_CODE
  } catch {
    return false
  }
}
