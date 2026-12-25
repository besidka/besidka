const TRACKING_PARAMETER = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$)/

/** `%5F` and `_` are the same character, so they must give the same key. */
function normalizeEscapes(value: string): string {
  return value.replace(/%[0-9a-f]{2}/gi, (escape) => {
    const character = String.fromCharCode(parseInt(escape.slice(1), 16))

    return /[\w.~-]/.test(character) ? character : escape.toUpperCase()
  })
}

/**
 * One spelling for one page, so a page found twice counts once. `null` for
 * anything that is not a web address.
 */
export function toResearchSourceKey(url: string): string | null {
  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null
  }

  for (const name of [...parsed.searchParams.keys()]) {
    if (TRACKING_PARAMETER.test(name)) {
      parsed.searchParams.delete(name)
    }
  }

  const host = parsed.hostname.replace(/^www\./, '')
  const path = parsed.pathname.replace(/\/+$/, '')

  return `${host}${normalizeEscapes(path + parsed.search)}`
}

export function getResearchSourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
