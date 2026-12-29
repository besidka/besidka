/**
 * What people may use on the keys of the site (BES-800). An offer names each
 * thing one by one: a service together with the model that answers it. See
 * "Free access" in `docs/site-keys-and-default-models.md`.
 */
export const FREE_ACCESS_SERVICES = [
  'chat',
  'web-search',
  'dictation',
  'read-aloud',
  'images',
  'voice-chat',
  'research',
] as const

export type FreeAccessService = typeof FREE_ACCESS_SERVICES[number]

/** A search has no model, so its entry in an offer has this one. */
export const NO_OFFER_MODEL = ''

export const FREE_ACCESS_TOOL_OFF_CODE = 'free-access-tool-off'
