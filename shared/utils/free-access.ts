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

/**
 * Tools that a provider runs and bills on top of the model, or that keep the
 * files of a person in the account of the key.
 */
export const OWN_KEY_TOOL_LABELS: Readonly<Record<string, string>> = {
  web_search: 'the web search of the model',
  image_generation: 'images',
  code_execution: 'Run code',
}

export const FREE_ACCESS_TOOL_OFF_CODE = 'free-access-tool-off'
