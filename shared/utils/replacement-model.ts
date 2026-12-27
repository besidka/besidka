import type { Model } from '#shared/types/providers.d'
import { getModel } from '#shared/utils/model'
import { isModelLegacy } from '#shared/utils/model-lifecycle'

/**
 * The model the catalog names as the successor of a retired one, or `null`
 * when it names none or the successor has retired too.
 */
export function getReplacementModelId(model: Model | null): string | null {
  if (!model?.replacedBy) {
    return null
  }

  const { model: replacement } = getModel(model.replacedBy)

  if (!replacement || isModelLegacy(replacement)) {
    return null
  }

  return replacement.id
}
