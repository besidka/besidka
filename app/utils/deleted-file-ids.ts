/**
 * The file ids a delete removed, read from the response of a delete that
 * asked for every document version (`versions: 'all'`, BES-562). An older
 * server answers 204 with no body, so the ids the client sent stand in.
 */
export function readDeletedFileIds(
  response: unknown,
  requested: string | readonly string[],
): string[] {
  const fallback = typeof requested === 'string'
    ? [requested]
    : [...requested]

  if (!response || typeof response !== 'object') {
    return fallback
  }

  const deleted = (response as { deleted?: unknown }).deleted

  if (!Array.isArray(deleted)) {
    return fallback
  }

  const ids = deleted.filter((id): id is string => {
    return typeof id === 'string' && id.length > 0
  })

  return [...new Set([...fallback, ...ids])]
}
