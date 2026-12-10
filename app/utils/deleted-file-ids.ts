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

/**
 * Whether a delete with every document version removed the files asked for
 * but left an older version behind (`incomplete: true`). The list must then
 * load again, so the version left shows as the document's newest.
 */
export function isDeleteIncomplete(response: unknown): boolean {
  if (!response || typeof response !== 'object') {
    return false
  }

  return (response as { incomplete?: unknown }).incomplete === true
}

/**
 * The toast for a delete that left an older document version behind.
 */
export const DELETE_INCOMPLETE_TITLE
  = 'Some older versions could not be deleted'
export const DELETE_INCOMPLETE_DESCRIPTION
  = 'They still show in the list. Delete them again to remove them.'

/**
 * The success toast of a delete that took every document version along:
 * it says how many older versions went with the files the user picked.
 */
export function getDeletedFilesMessage(
  requestedCount: number,
  deletedCount: number,
): string {
  const olderVersionCount = Math.max(0, deletedCount - requestedCount)
  const files = requestedCount === 1
    ? 'File deleted'
    : `${requestedCount} files deleted`

  if (olderVersionCount === 0) {
    return `${files} successfully`
  }

  const versions = olderVersionCount === 1
    ? '1 older document version'
    : `${olderVersionCount} older document versions`

  return `${files} with ${versions}`
}
