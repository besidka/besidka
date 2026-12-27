import type { GatewayId } from '#shared/types/gateways.d'
import { getModel } from '#shared/utils/model'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import {
  parseModelSelection,
  serializeModelSelection,
} from '#shared/utils/model-selection'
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

/** Null allows every model. */
export function isAllowedModel(
  allowedModels: ReadonlySet<string> | null,
  model: AllowedModelInput,
): boolean {
  return allowedModels === null || allowedModels.has(toAllowedModelKey(model))
}
