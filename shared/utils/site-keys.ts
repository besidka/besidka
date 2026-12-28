/**
 * The keys that a site admin can save for the whole site. TypeSafe AI is not
 * here, because its terms for such a use were not checked. See "Site keys" in
 * `docs/site-keys-and-default-models.md`.
 */
export const SITE_KEY_PROVIDERS = [
  'openai',
  'anthropic',
  'google',
  'xai',
  'deepseek',
  'moonshotai',
  'qwen',
  'brave',
  'exa',
  'vercel-gateway',
  'cloudflare-gateway',
  'openrouter',
] as const

export type SiteKeyProviderId = typeof SITE_KEY_PROVIDERS[number]

export const SITE_KEY_CHANGES = [
  'created',
  'replaced',
  'deleted',
  'paid-tier-confirmed',
  'paid-tier-withdrawn',
] as const

export type SiteKeyChange = typeof SITE_KEY_CHANGES[number]

export const FREE_ACCESS_FEATURE_KEY = 'free-access'

export function isSiteKeyProvider(
  value: unknown,
): value is SiteKeyProviderId {
  return (SITE_KEY_PROVIDERS as readonly unknown[]).includes(value)
}

export function isSiteKeyChange(value: unknown): value is SiteKeyChange {
  return (SITE_KEY_CHANGES as readonly unknown[]).includes(value)
}
