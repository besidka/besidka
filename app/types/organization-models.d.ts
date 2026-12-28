import type { ModelPriceTier } from '#shared/types/providers.d'

export interface OrganizationModelOption {
  /** From `toAllowedModelKey`. */
  key: string
  name: string
  /** Null when the gateway does not tell the price. */
  priceTier: ModelPriceTier | null
}
