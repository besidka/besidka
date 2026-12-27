/** What a request was for. An owner or admin sees this and never the text. */
export const KEY_USAGE_FEATURES = [
  'chat',
  'titles',
  'web-search',
  'images',
  'research',
  'voice-chat',
  'dictation',
  'read-aloud',
  'memory',
  'files',
  'artifacts',
  'run-code',
  'checks',
  'other',
] as const

export type KeyUsageFeature = typeof KEY_USAGE_FEATURES[number]

export const KEY_USAGE_FEATURE_LABELS: Readonly<
  Record<KeyUsageFeature, string>
> = {
  'chat': 'Chats',
  'titles': 'Chat titles',
  'web-search': 'Web search',
  'images': 'Images',
  'research': 'Deep research',
  'voice-chat': 'Voice chats',
  'dictation': 'Dictation',
  'read-aloud': 'Read aloud',
  'memory': 'Memory',
  'files': 'Reading files',
  'artifacts': 'AI in artifacts',
  'run-code': 'Run code',
  'checks': 'TypeSafe AI checks',
  'other': 'Other',
}

/**
 * Who paid: an organization with its own keys. BES-802 adds the keys of the
 * site as `offer`.
 */
export const KEY_USAGE_PAYERS = ['organization', 'offer'] as const

export type KeyUsagePayerType = typeof KEY_USAGE_PAYERS[number]

/** The current month and the twelve before it. */
export const KEY_USAGE_MONTHS = 13

/** The numbers of a deleted account, added up without the person. */
export const DELETED_ACCOUNT_USER_ID = 0

export const KEY_USAGE_MONTH_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])$/

/** `2026-12-27` in UTC, like the bills of most providers. */
export function toUsageDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** `2026-12` in UTC. */
export function toUsageMonth(date: Date): string {
  return date.toISOString().slice(0, 7)
}

export function addUsageMonths(month: string, count: number): string {
  const date = new Date(`${month}-01T00:00:00.000Z`)

  date.setUTCMonth(date.getUTCMonth() + count)

  return toUsageMonth(date)
}

/** The first day of a month, and the first day after it. */
export function getUsageMonthRange(
  month: string,
): { from: string, before: string } {
  return {
    from: `${month}-01`,
    before: `${addUsageMonths(month, 1)}-01`,
  }
}

/** Newest first. Older numbers are deleted. */
export function listUsageMonths(now: Date): string[] {
  const current = toUsageMonth(now)

  return Array.from({ length: KEY_USAGE_MONTHS }, (_month, index) => {
    return addUsageMonths(current, -index)
  })
}

/** `January 1`, the day the limits start again. */
export function formatUsageResetDay(now: Date): string {
  const { before } = getUsageMonthRange(toUsageMonth(now))

  return new Date(`${before}T00:00:00.000Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatUsageMonth(month: string): string {
  return new Date(`${month}-01T00:00:00.000Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
