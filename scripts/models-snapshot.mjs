/**
 * Pure helpers behind scripts/fetch-models-metadata.mjs: which snapshot
 * entry a curated id gets when models.dev dropped or truncated it, and the
 * Markdown that reports those ids. No top-level network calls or file
 * writes, so a spec can import it directly.
 */

export const FETCH_EXIT_CURATED_IDS_MISSING = 3

/**
 * The previous committed snapshot as an object. A missing, empty or
 * corrupt file gives an empty object, so the first run and a damaged file
 * both fall back to "no previous entries".
 */
export function parsePreviousSnapshot(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return {}
  }

  try {
    const parsed = JSON.parse(text)
    const isObject = parsed !== null
      && typeof parsed === 'object'
      && !Array.isArray(parsed)

    return isObject ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * A freshly fetched entry always wins. Without one, the entry from the
 * previous snapshot is carried over, so one retired model never stops the
 * rest of the refresh. Without either, the id is absent and the catalog
 * validation reports it.
 */
export function pickSnapshotEntry({ fetchedEntry, previousEntry }) {
  if (fetchedEntry) {
    return { entry: fetchedEntry, carried: false }
  }

  if (previousEntry) {
    return { entry: previousEntry, carried: true }
  }

  return { entry: null, carried: false }
}

/**
 * Remembers the first release date of an id whose models.dev entry moved to
 * a newer checkpoint under the same id, so the model detail can show both
 * "Added on" and "Updated on" with no hand-curated date.
 *
 * A newer date counts as a new checkpoint only when the name changed too
 * (DeepSeek V4.1 Flash 1017 to 1214), or when the id already has a first
 * date. A later date under the same name is a correction and is taken as
 * is. A date that is not newer than the first one drops the first date.
 * An entry that comes without a date keeps the remembered first date.
 */
export function withFirstReleaseDate({ entry, previousEntry }) {
  if (
    entry
    && !entry.releaseDate
    && previousEntry?.firstReleaseDate
  ) {
    return { ...entry, firstReleaseDate: previousEntry.firstReleaseDate }
  }

  if (!entry?.releaseDate || !previousEntry?.releaseDate) {
    return entry
  }

  const firstReleaseDate = previousEntry.firstReleaseDate
    ?? previousEntry.releaseDate
  const isNewCheckpoint = previousEntry.firstReleaseDate !== undefined
    || previousEntry.name !== entry.name

  if (entry.releaseDate <= firstReleaseDate || !isNewCheckpoint) {
    return entry
  }

  const result = {}

  for (const [key, value] of Object.entries(entry)) {
    if (key === 'firstReleaseDate') {
      continue
    }

    result[key] = value

    if (key === 'releaseDate') {
      result.firstReleaseDate = firstReleaseDate
    }
  }

  return result
}

/**
 * Markdown for the refresh PR. Returns an empty string when nothing is
 * missing, so the workflow can test the report file for content.
 */
export function formatMissingModelsMarkdown({
  missingIds = [],
  incompleteIds = [],
  carriedIds = [],
}) {
  if (missingIds.length === 0 && incompleteIds.length === 0) {
    return ''
  }

  const carried = new Set(carriedIds)
  const describe = (id) => {
    const note = carried.has(id)
      ? 'previous snapshot entry kept'
      : 'no previous entry, absent from the snapshot'

    return `- \`${id}\` (${note})`
  }
  const lines = []

  if (missingIds.length > 0) {
    lines.push('### No longer listed on models.dev', '')
    lines.push(...missingIds.map(describe), '')
  }

  if (incompleteIds.length > 0) {
    lines.push('### Listed without required fields on models.dev', '')
    lines.push(...incompleteIds.map(describe), '')
  }

  return lines.join('\n')
}
