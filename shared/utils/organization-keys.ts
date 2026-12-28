/** The keys that an organization can have. The same as for a person. */
export const ORGANIZATION_KEY_PROVIDERS = [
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
  'typesafe',
] as const

export type OrganizationKeyProviderId
  = typeof ORGANIZATION_KEY_PROVIDERS[number]

export const ORGANIZATION_KEY_ACTIONS = [
  'created',
  'replaced',
  'deleted',
  'paid-tier-confirmed',
  'paid-tier-withdrawn',
  'member-keys-allowed',
  'member-keys-blocked',
  'site-keys-allowed',
  'site-keys-blocked',
] as const

export type OrganizationKeyAction = typeof ORGANIZATION_KEY_ACTIONS[number]

export const ORGANIZATION_KEY_EVENTS_LIMIT = 50

export const ORGANIZATION_HAS_NO_KEYS_CODE = 'organization-has-no-keys'
/** The organization has keys, but none for what the request needs. */
export const ORGANIZATION_KEY_MISSING_CODE = 'organization-key-missing'

export function isOrganizationKeyProvider(
  provider: string,
): provider is OrganizationKeyProviderId {
  return ORGANIZATION_KEY_PROVIDERS.some(known => known === provider)
}

export function buildOrganizationKeysPath(slug: string): string {
  return `/organizations/${slug}/keys`
}
