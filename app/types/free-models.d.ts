/** How the site pays for one model right now (BES-804). */
export interface FreeUse {
  /** A limit of today is reached, so the next message needs another key. */
  isUsedUp: boolean
  /** The last free day in UTC, such as `2027-01-31`. */
  endsOn: string | null
}
