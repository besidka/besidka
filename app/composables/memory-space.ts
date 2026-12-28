import type { ClientSpace } from '#shared/types/features.d'

const MEMORY_EXPORT_PATH = '/api/v1/memory/export'

/**
 * Whose memory the pages about memory show (BES-792): the personal one, or
 * what the person keeps in the organization of this tab. The settings are
 * the same in every space. `useSpacePolicy` is empty on the pages of the
 * profile, so the switch of the organization is read here.
 */
export function useMemorySpace() {
  const { features } = useFeatures()
  const spaceId = useSpaceId()

  const organization = computed<ClientSpace | null>(() => {
    if (!spaceId.value) {
      return null
    }

    return features.value?.spaces.find(({ id }) => {
      return id === spaceId.value
    }) ?? null
  })

  const isOff = computed<boolean>(() => {
    return organization.value?.offFeatures.includes('memory') ?? false
  })

  const offText = computed<string | null>(() => {
    if (!organization.value || !isOff.value) {
      return null
    }

    const { name, blockedFeatures } = organization.value
    const verb = blockedFeatures.includes('memory') ? 'cannot use' : 'turned off'

    return `${name} ${verb} memory. Chats there do not use it. You can still `
      + 'open, export and delete what is saved.'
  })

  const keyText = computed<string>(() => {
    return organization.value
      ? 'the API keys of this space'
      : 'your own API key'
  })

  /** A plain link sends no header, so the address names the space. */
  const exportUrl = computed<string>(() => {
    return organization.value
      ? `${MEMORY_EXPORT_PATH}?space=${organization.value.id}`
      : MEMORY_EXPORT_PATH
  })

  return { organization, isOff, offText, keyText, exportUrl }
}
