export function parseAdminListPage(value: unknown): number {
  const raw = Array.isArray(value) ? value[0] : value

  if (typeof raw !== 'string') {
    return 1
  }

  const page = Number.parseInt(raw, 10)

  return Number.isSafeInteger(page) && page > 0 ? page : 1
}

/** "26 to 27 of 52", or nothing for an empty page. */
export function formatAdminListRange(
  list: { page: number, pageSize: number, total: number },
  rowCount: number,
): string {
  if (!rowCount) {
    return ''
  }

  const first = (list.page - 1) * list.pageSize + 1

  return `${first} to ${first + rowCount - 1} of ${list.total}`
}

export interface AdminChangeEntry {
  action: string
  flag: string | null
  before: unknown
  after: unknown
}

export interface AdminChangeSummary {
  title: string
  details: string | null
}

export function readAdminRecord(
  value: unknown,
): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  return value as Record<string, unknown>
}

export function describeUnknownAdminChange(
  entry: AdminChangeEntry,
): AdminChangeSummary {
  const snapshot = entry.after ?? entry.before

  return {
    title: entry.action,
    details: snapshot === null || snapshot === undefined
      ? null
      : JSON.stringify(snapshot),
  }
}

export function formatAdminChangeTime(epochSeconds: number): string {
  const iso = new Date(epochSeconds * 1000).toISOString()

  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`
}
