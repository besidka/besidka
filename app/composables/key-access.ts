import type { KeyAdder } from '#shared/types/organization-keys.d'
import type { OrganizationSummary } from '#shared/types/organizations.d'
import { buildOrganizationKeysPath } from '#shared/utils/organization-keys'
import { isOrganizationManagerRole } from '#shared/utils/organizations'
import { providerMeta } from '#shared/utils/provider-meta'

const PERSONAL_KEYS_PATH = '/profile/keys'

export interface KeysTarget {
  /** Id of a provider or a gateway, or of its key. */
  provider?: string | null
  tab?: string
}

/**
 * Where a key is added and whose key pays, for every hint about keys outside
 * the key pages. In an organization the person's own keys do not count unless
 * the organization allows them, so a link to `/profile/keys` there would lead
 * to a page that does not help.
 */
export function useKeyAccess() {
  const spaceId = useSpaceId()
  const { features } = useFeatures()
  const {
    getSpaceKeyOwner,
    isPaidByOrganization,
    isMemberKeyAllowed,
  } = useUserKeys()

  const organization = computed<OrganizationSummary | null>(() => {
    if (!spaceId.value) {
      return null
    }

    return features.value?.spaces.find((space) => {
      return space.id === spaceId.value
    }) ?? null
  })

  const askedPeople = computed<string>(() => {
    return `an owner or admin of ${organization.value?.name}`
  })

  function isOrganizationKey(providerId?: string | null): boolean {
    return !!organization.value
      && !!providerId
      && isPaidByOrganization(
        providerMeta[providerId]?.keyProviderId ?? providerId,
      )
  }

  /** The person's own key in an organization, where the other keys are not. */
  function isOwnKeyInOrganization(providerId?: string | null): boolean {
    return !!organization.value
      && !!providerId
      && getSpaceKeyOwner(
        providerMeta[providerId]?.keyProviderId ?? providerId,
      ) === 'you'
  }

  /** Null in the personal space, where nobody else can pay. */
  function getPayer(providerId?: string | null): string | null {
    if (isOrganizationKey(providerId)) {
      return organization.value?.name ?? null
    }

    return isOwnKeyInOrganization(providerId)
      ? 'You, on your own key'
      : null
  }

  /** A member never changes a key of the organization, only their own. */
  function getKeyAdder(providerId?: string | null): KeyAdder {
    if (!organization.value) {
      return 'own'
    }

    if (isOrganizationManagerRole(organization.value.role)) {
      return 'organization'
    }

    return isMemberKeyAllowed.value && !isOrganizationKey(providerId)
      ? 'own'
      : 'nobody'
  }

  /** Null when the person cannot add or change that key. */
  function getKeysPath(target: KeysTarget = {}): string | null {
    const adder = getKeyAdder(target.provider)

    if (adder === 'nobody') {
      return null
    }

    const path = adder === 'organization' && organization.value
      ? buildOrganizationKeysPath(organization.value.slug)
      : PERSONAL_KEYS_PATH

    if (target.provider) {
      return `${path}?provider=${target.provider}`
    }

    return target.tab ? `${path}?tab=${target.tab}` : path
  }

  /** Where providers and models are chosen. Null for who cannot do it. */
  function getFeaturesPath(): string | null {
    return organization.value
      && isOrganizationManagerRole(organization.value.role)
      ? `/organizations/${organization.value.slug}/features`
      : null
  }

  /** "Add your OpenAI key to use it", in the words of this space. */
  function describeMissingKey(keyName: string, purpose: string): string {
    switch (getKeyAdder()) {
      case 'organization':
        return `Add the organization's ${keyName} ${purpose}`
      case 'nobody':
        return `Ask ${askedPeople.value} to add the ${keyName} ${purpose}`
      default:
        return `Add your ${keyName} ${purpose}`
    }
  }

  /** "your own key" or "the organization's key", for a price or a notice. */
  function describeKeyOwner(
    providerId?: string | null,
    noun: string = 'key',
  ): string {
    return isOrganizationKey(providerId)
      ? `the organization's ${noun}`
      : `your own ${noun}`
  }

  return {
    organization,
    askedPeople,
    isOrganizationKey,
    isOwnKeyInOrganization,
    getPayer,
    getKeyAdder,
    getKeysPath,
    getFeaturesPath,
    describeMissingKey,
    describeKeyOwner,
  }
}
