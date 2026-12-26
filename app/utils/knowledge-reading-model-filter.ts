import type { GatewayModel } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'
import {
  isMemoryGatewayModelSelectable,
  isMemoryModelSelectable,
} from '~/utils/memory-model-filter'

/** A chat model that sees images, so it can read the pages of a scan. */
export function isKnowledgeReadingModelSelectable(model: Model): boolean {
  return isMemoryModelSelectable(model)
    && model.modalities.input.includes('image')
}

/**
 * The same for a gateway model. One whose catalog says nothing about images
 * stays in the list: the server refuses it when it cannot see them.
 */
export function isKnowledgeReadingGatewayModelSelectable(
  model: GatewayModel,
): boolean {
  return isMemoryGatewayModelSelectable(model)
    && (model.modalities?.input.includes('image') ?? true)
}
