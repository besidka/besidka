import type { SiteKeyProviderId } from '#shared/utils/site-keys'

/** Whether a key is saved. Never a key or a part of one. */
export interface SiteKeyItem {
  provider: SiteKeyProviderId
  hasKey: boolean
  /** Only for `google`. */
  paidTierConfirmed?: boolean
}
