import type { SiteKeyProviderId } from '#shared/utils/site-keys'

/** Whether a key is saved. Never a key or a part of one. */
export interface SiteKeyItem {
  provider: SiteKeyProviderId
  hasKey: boolean
  /** Only for `google`. */
  paidTierConfirmed?: boolean
  /**
   * Only for `google`: made of chance, new with every saved key. A
   * confirmation names it, so it never lands on a key saved meanwhile.
   */
  version?: string | null
}
