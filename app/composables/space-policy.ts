import type { ClientSpace } from '#shared/types/features.d'
import type { AllowedModelInput } from '#shared/utils/allowed-models'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import { isAllowedModel } from '#shared/utils/allowed-models'
import { ORGANIZATION_FEATURE_GROUPS } from '#shared/utils/organization-features'

/** Pages about the person or about managing an organization. */
const PERSONAL_PATH_PATTERN = /^\/(profile|organizations)(\/|$)/

/**
 * What the organization of the open space allows (BES-763). It is null in
 * the personal space and on the pages of the profile, where a person manages
 * their own things. Everything here only shapes the page: the server refuses
 * the request on its own.
 */
export function useSpacePolicy() {
  const { features } = useFeatures()
  const spaceId = useSpaceId()
  const { currentRoute } = useRouter()

  const space = computed<ClientSpace | null>(() => {
    if (
      !spaceId.value
      || PERSONAL_PATH_PATTERN.test(currentRoute.value.path)
    ) {
      return null
    }

    return features.value?.spaces.find(({ id }) => {
      return id === spaceId.value
    }) ?? null
  })

  /** Null when every model is allowed. */
  const allowedModels = computed<ReadonlySet<string> | null>(() => {
    const keys = space.value?.allowedModels

    return keys ? new Set(keys) : null
  })

  function isFeatureGroupOff(groupKey: OrganizationFeatureGroupKey): boolean {
    return space.value?.offFeatures.includes(groupKey) ?? false
  }

  /** Turned off by the site admin, so the organization cannot change it. */
  function isFeatureGroupBlocked(
    groupKey: OrganizationFeatureGroupKey,
  ): boolean {
    return space.value?.blockedFeatures.includes(groupKey) ?? false
  }

  function isModelAllowed(model: AllowedModelInput): boolean {
    return isAllowedModel(allowedModels.value, model)
  }

  /** "Acme turned off connectors and skills. Acme cannot use voice." */
  const offNotice = computed<string | null>(() => {
    if (!space.value?.offFeatures.length) {
      return null
    }

    const { name, offFeatures, blockedFeatures } = space.value
    const ownChoices = offFeatures.filter((groupKey) => {
      return !blockedFeatures.includes(groupKey)
    })
    const sentences = [
      { verb: 'turned off', groups: ownChoices },
      { verb: 'cannot use', groups: blockedFeatures },
    ].filter(({ groups }) => groups.length)

    return sentences.map(({ verb, groups }) => {
      return `${name} ${verb} ${formatNouns(groups)}.`
    }).join(' ')
  })

  return {
    space,
    allowedModels,
    isFeatureGroupOff,
    isFeatureGroupBlocked,
    isModelAllowed,
    offNotice,
  }
}

function formatNouns(groups: readonly OrganizationFeatureGroupKey[]): string {
  const nouns = groups.map((groupKey) => {
    return ORGANIZATION_FEATURE_GROUPS[groupKey].noun
  })

  return new Intl.ListFormat('en-US', { type: 'conjunction' }).format(nouns)
}
