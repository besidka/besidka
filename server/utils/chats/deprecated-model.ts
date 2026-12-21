import type { Model } from '#shared/types/providers.d'
import { createError } from 'evlog'
import { isModelLegacy } from '#shared/utils/model-lifecycle'

export function assertModelNotDeprecated(model: Model): void {
  if (!isModelLegacy(model)) {
    return
  }

  throw createError({
    message: 'This model is no longer available.',
    status: 400,
    why: model.status === 'deprecated'
      ? `${model.name} is deprecated and can no longer be used for new`
      + ' requests.'
      : `${model.name} was shut down on ${model.retiredAt} and can no`
        + ' longer be used for new requests.',
    fix: 'Choose a different model from the picker.',
  })
}
