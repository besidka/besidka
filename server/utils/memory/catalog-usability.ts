import type { GatewayModel } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'
import { isDeepResearchModel } from '#shared/utils/research'

/**
 * The shared usability filter for a catalog model picked for memory work: it
 * must produce text, must not be an async deep-research agent or an
 * image-generation model, must not be past its retirement date, and must not
 * be replaced by another model (`replacedBy`: the provider answers it with
 * that model at that model's price). A `deprecated` model that is not yet
 * retired or replaced stays usable.
 */
export function isUsableMemoryCatalogModel(model: Model): boolean {
  if (!model.modalities.output.includes('text')) {
    return false
  }

  if (isDeepResearchModel(model) || model.imageGeneration) {
    return false
  }

  if (model.replacedBy) {
    return false
  }

  if (!model.retiredAt) {
    return true
  }

  const retiredAtTime = Date.parse(model.retiredAt)

  return Number.isNaN(retiredAtTime) || retiredAtTime > Date.now()
}

/**
 * The gateway-catalog counterpart of `isUsableMemoryCatalogModel`: declared
 * output modalities must include text; when none are declared, the model is
 * text unless the catalog flags it as an image-generation model.
 */
export function isTextGatewayModel(catalogModel: GatewayModel): boolean {
  const outputModalities = catalogModel.modalities?.output

  if (outputModalities) {
    return outputModalities.includes('text')
  }

  return catalogModel.supportsImageGeneration !== true
}
