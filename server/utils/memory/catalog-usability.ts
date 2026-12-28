import type { GatewayModel } from '#shared/types/gateways.d'
import { isUsableTextModel } from '#shared/utils/default-models'

/**
 * The shared usability filter for a catalog model picked for memory work: it
 * must produce text, must not be an async deep-research agent or an
 * image-generation model, and must not be legacy (deprecated, or past its
 * retirement date), the same rule that blocks a chat send.
 */
export const isUsableMemoryCatalogModel = isUsableTextModel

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
