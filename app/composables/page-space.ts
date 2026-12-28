import type { ClientSpace } from '#shared/types/features.d'

/** Pages for signed-in people. Every other page is public. */
const APP_PATH_PATTERN = /^\/(chats|profile|organizations|admin)(\/|$)/
const ORGANIZATION_PATH_PATTERN = /^\/organizations\/([^/]+)/

/**
 * The organization whose look the page has: the one that the page manages,
 * else the one of the open space. Null in the personal space and on public
 * pages. Unlike `useSpacePolicy`, the pages of the profile count too, so the
 * colors do not change on the way from a chat to the settings.
 */
export function usePageSpace() {
  const { features } = useFeatures()
  const spaceId = useSpaceId()
  const { currentRoute } = useRouter()

  return computed<ClientSpace | null>((previousSpace) => {
    const { path } = currentRoute.value
    const spaces = features.value?.spaces

    if (!spaces || !APP_PATH_PATTERN.test(path)) {
      return null
    }

    const slug = ORGANIZATION_PATH_PATTERN.exec(path)?.[1]
    const managedSpace = spaces.find(space => space.slug === slug)

    if (managedSpace) {
      return managedSpace
    }

    // After a change of the address the features have the new slug before the
    // route does. The page keeps its organization, found by the id, until then.
    const renamedSpace = previousSpace?.slug === slug
      ? spaces.find(space => space.id === previousSpace?.id)
      : undefined

    if (slug && renamedSpace) {
      return { ...renamedSpace, slug }
    }

    return spaces.find(space => space.id === spaceId.value) ?? null
  })
}
