import type { ModelPriceTier } from '#shared/types/providers.d'
import { enabledGateways, providerMeta } from '#shared/utils/provider-meta'

/**
 * How an organization makes the model picker of its members shorter without
 * naming every model (BES-848): it hides whole providers and gateways, and
 * models above a price. See "Features and models" in `docs/organizations.md`.
 */

/** From the cheapest to the most expensive one. */
export const MODEL_PRICE_TIERS = [
  '$',
  '$$',
  '$$$',
  '$$$+',
] as const satisfies readonly ModelPriceTier[]

/** `$$$+` has no upper bound, so it is the same as no limit. */
export const ORGANIZATION_HIGHEST_PRICES = ['$', '$$', '$$$'] as const

export type OrganizationHighestPrice
  = typeof ORGANIZATION_HIGHEST_PRICES[number]

export interface OrganizationModelProvider {
  /** The provider of a saved key, such as `vercel-gateway`. */
  keyProviderId: string
  /** The id in the catalog, for its icon and its models. */
  id: string
  label: string
  isGateway: boolean
}

/** What answers in a chat. Web search and safety checks have no switch. */
export const ORGANIZATION_MODEL_PROVIDERS: readonly OrganizationModelProvider[]
  = [
    ...Object.values(providerMeta).filter(({ kind }) => kind === 'provider'),
    ...enabledGateways.map(gatewayId => providerMeta[gatewayId]!),
  ]
    .map(({ id, keyProviderId, kind, label }) => {
      return { id, keyProviderId, label, isGateway: kind === 'gateway' }
    })

/** Only a provider that is hidden has a rule. */
export type OrganizationProviderRules = Partial<Record<string, 'off'>>

export function isOrganizationModelProvider(keyProviderId: string): boolean {
  return ORGANIZATION_MODEL_PROVIDERS.some((provider) => {
    return provider.keyProviderId === keyProviderId
  })
}

/** The ids of the keys that members cannot use. */
export function readHiddenProviders(rules: unknown): Set<string> {
  if (rules === null || typeof rules !== 'object') {
    return new Set()
  }

  return new Set(Object.entries(rules).flatMap(([keyProviderId, rule]) => {
    return rule === 'off' && isOrganizationModelProvider(keyProviderId)
      ? [keyProviderId]
      : []
  }))
}

export function readHighestPrice(
  value: unknown,
): OrganizationHighestPrice | null {
  return ORGANIZATION_HIGHEST_PRICES.find(price => price === value) ?? null
}
