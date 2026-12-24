import type { LifecycleModel } from '#shared/utils/model-lifecycle'
import { isModelRetired, utcDateToday } from '#shared/utils/model-lifecycle'

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/**
 * A `YYYY-MM-DD` day as "March 1, 2027". Built by hand, so the server and
 * every browser show the same day in any time zone.
 */
export function formatRetirementDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-')
  const monthName = MONTH_NAMES[Number(month) - 1]

  if (!year || !monthName || !day) {
    return isoDate
  }

  return `${monthName} ${Number(day)}, ${year}`
}

/**
 * The notice of a model that still works but has a shutdown day. Chat and
 * voice models show the same text.
 */
export function getRetireNotice(
  model: LifecycleModel,
  replacementName?: string,
): string {
  if (!model.retiredAt) {
    return ''
  }

  const notice
    = `Scheduled to retire on ${formatRetirementDate(model.retiredAt)}.`

  return replacementName
    ? `${notice} ${replacementName} will replace it.`
    : notice
}

/**
 * The notice of a legacy model, which can no longer be selected: deprecated
 * by its provider, or shut down because its day has come.
 */
export function getDeprecationNotice(
  model: LifecycleModel,
  replacementName?: string,
): string {
  const isShutDownOnly = model.status !== 'deprecated'
    && isModelRetired(model)
  const base = isShutDownOnly
    ? 'The provider has shut this model down, so it no longer responds '
    + 'and can no longer be selected. Pick a supported model instead.'
    : 'The provider has deprecated this model, so it can stop '
      + 'responding at any time and can no longer be selected. Pick a '
      + 'supported model instead.'

  if (replacementName) {
    return isShutDownOnly
      ? `${base} ${replacementName} replaces it.`
      : `${base} The provider now answers it with ${replacementName}.`
  }

  if (!model.retiredAt) {
    return base
  }

  const formatted = formatRetirementDate(model.retiredAt)

  return model.retiredAt > utcDateToday()
    ? `${base} It is scheduled to shut down on ${formatted}.`
    : `${base} It was shut down on ${formatted}.`
}
