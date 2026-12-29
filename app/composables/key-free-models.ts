import type { FreeModelOfProvider } from '~/utils/free-models'
import { isAllowedModel, readAllowedModelKey } from '#shared/utils/allowed-models'
import { readModelLimits } from '~/composables/space-policy'

/**
 * What works without a key of this provider or gateway, for its card on a key
 * page (BES-804). The page of the person shows the personal space whatever
 * space is open, and the page of an organization shows that organization. The
 * site's own page has nothing to show: its keys are the ones that pay.
 */
export function useKeyFreeModels(providerId: string) {
  const { owner } = useKeyPlace()
  const { features } = useFeatures()
  const pageSpace = usePageSpace()

  return computed<FreeModelOfProvider[]>(() => {
    if (owner === 'site') {
      return []
    }

    const models = listFreeModelsOfProvider(features.value, providerId)

    if (owner === 'person') {
      return models
    }

    const space = pageSpace.value

    if (!space?.allowsFreeModels) {
      return []
    }

    const limits = readModelLimits(space)

    return models.filter(({ key }) => {
      return isAllowedModel(limits, readAllowedModelKey(key))
    })
  })
}
