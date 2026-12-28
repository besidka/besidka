import type { GatewayId } from '#shared/types/gateways.d'
import type { ModelPriceTier } from '#shared/types/providers.d'
import { getModel } from '#shared/utils/model'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import {
  parseModelSelection,
  serializeModelSelection,
} from '#shared/utils/model-selection'
import { MODEL_PRICE_TIERS } from '#shared/utils/organization-models'
import { providerMeta } from '#shared/utils/provider-meta'
import { getReplacementModelId } from '#shared/utils/replacement-model'

/**
 * The names of models in the list that an organization allows (BES-763). A
 * direct model is its id in the catalog, and a model of a gateway is the
 * serialized selection, so the same model over a gateway is a choice of its
 * own.
 */

export interface AllowedModelInput {
  gatewayId?: GatewayId | null
  modelId: string
}

/** A model that its provider replaced counts as the one after it. */
export function toAllowedModelKey(
  { gatewayId, modelId }: AllowedModelInput,
): string {
  if (gatewayId) {
    return serializeModelSelection({ source: 'gateway', gatewayId, modelId })
  }

  const { model } = getModel(modelId)

  if (!model) {
    return modelId
  }

  return isModelLegacy(model)
    ? getReplacementModelId(model) ?? model.id
    : model.id
}

export function readAllowedModelKey(key: string): AllowedModelInput {
  const selection = parseModelSelection(key, '')

  return selection.source === 'gateway'
    ? { gatewayId: selection.gatewayId, modelId: selection.modelId }
    : { modelId: selection.modelId }
}

/** The key as it counts today. */
export function normalizeAllowedModelKey(key: string): string {
  return toAllowedModelKey(readAllowedModelKey(key))
}

/**
 * Whether a key can be saved: a model of the catalog, or a selection of a
 * gateway exactly as the app writes it. The list of a gateway changes all the
 * time, so its models are not checked.
 */
export function isKnownAllowedModelKey(key: string): boolean {
  const { gatewayId, modelId } = readAllowedModelKey(key)

  return normalizeAllowedModelKey(key) === key
    && (Boolean(gatewayId) || getModel(modelId).model !== null)
}

/** What an organization leaves its members of all models. */
export interface ModelLimits {
  /** Keys from `toAllowedModelKey`. Null allows every model. */
  allowedModels: ReadonlySet<string> | null
  /** Ids of keys, such as `openai` and `vercel-gateway` (BES-848). */
  hiddenProviders: ReadonlySet<string>
  /** Counts only while every model is allowed. Null allows any price. */
  highestPrice: ModelPriceTier | null
}

export interface PricedModelInput extends AllowedModelInput {
  /**
   * For a model of a gateway, whose price is only in the list of the gateway.
   * Without it the model does not fit under a highest price.
   */
  priceTier?: ModelPriceTier | null
}

export function areModelsLimited(limits: ModelLimits): boolean {
  return limits.allowedModels !== null
    || limits.highestPrice !== null
    || limits.hiddenProviders.size > 0
}

function isPriceAllowed(
  highestPrice: ModelPriceTier,
  { gatewayId, modelId, priceTier }: PricedModelInput,
): boolean {
  const tier = gatewayId
    ? priceTier
    : getModel(toAllowedModelKey({ modelId })).model?.priceTier

  return Boolean(tier)
    && MODEL_PRICE_TIERS.indexOf(tier!)
    <= MODEL_PRICE_TIERS.indexOf(highestPrice)
}

/** Null is for the personal space, which allows every model. */
export function isAllowedModel(
  limits: ModelLimits | null,
  model: PricedModelInput,
): boolean {
  if (!limits) {
    return true
  }

  const providerId = model.gatewayId ?? getModel(model.modelId).provider?.id
  const keyProviderId = providerId && providerMeta[providerId]?.keyProviderId

  if (keyProviderId && limits.hiddenProviders.has(keyProviderId)) {
    return false
  }

  if (limits.allowedModels) {
    return limits.allowedModels.has(toAllowedModelKey(model))
  }

  return limits.highestPrice === null
    || isPriceAllowed(limits.highestPrice, model)
}
