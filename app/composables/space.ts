import type { OrganizationSummary } from '#shared/types/organizations.d'
import { parseError } from 'evlog'
import { SPACE_HEADER } from '#shared/utils/spaces'

/** Pages that show a list of the current space and work in every space. */
const SPACE_LIST_PATHS = [
  '/chats/history',
  '/chats/projects',
  '/chats/artifacts',
  '/chats/documents',
  '/chats/shared',
]

/**
 * `undefined` until the features are loaded, `null` for the personal space,
 * else the id of an organization.
 */
export function useSpaceId() {
  return useState<string | null | undefined>('space:id', () => undefined)
}

/** For a request that does not go through `fetch`, such as an upload. */
export function getSpaceHeaders(): Record<string, string> {
  const spaceId = useSpaceId().value

  return spaceId ? { [SPACE_HEADER]: spaceId } : {}
}

/**
 * The personal space or an organization, whose chats, projects and files the
 * page shows. The server names the saved space in the features. Each request
 * names the space of its own tab (`app/plugins/11.space.ts`), so two tabs can
 * work in two spaces.
 *
 * A change of the space always loads the page again. Many lists live in
 * memory, and a chat of one space must not stay on the screen in another.
 */
export function useSpace() {
  const { features } = useFeatures()
  const spaceId = useSpaceId()
  const isSwitching = useState<boolean>('space:switching', () => false)
  const route = useRoute()

  const spaces = computed<OrganizationSummary[]>(() => {
    return features.value?.spaces ?? []
  })
  const hasSpaces = computed<boolean>(() => spaces.value.length > 0)
  const organization = computed<OrganizationSummary | null>(() => {
    return spaces.value.find(space => space.id === spaceId.value) ?? null
  })
  const spaceName = computed<string>(() => {
    return organization.value?.name ?? 'Personal'
  })

  /** Remembers the space of this tab for the next page load. */
  async function saveSpace(): Promise<void> {
    await $fetch('/api/auth/organization/set-active', {
      method: 'POST',
      body: { organizationId: spaceId.value ?? null },
    })
  }

  async function switchSpace(id: string | null): Promise<void> {
    const previousId = spaceId.value ?? null

    if (isSwitching.value || id === previousId) {
      return
    }

    isSwitching.value = true
    spaceId.value = id

    try {
      await saveSpace()
    } catch (exception) {
      const parsedException = parseError(exception)

      spaceId.value = previousId
      isSwitching.value = false
      useErrorMessage(
        parsedException.message || 'The space did not change',
        parsedException.why,
      )

      return
    }

    reloadNuxtApp({
      path: SPACE_LIST_PATHS.includes(route.path) || !isSpacePath(route.path)
        ? route.fullPath
        : '/chats/new',
      force: true,
    })
  }

  /**
   * A link can open a chat or a project of another space. The page then
   * works in the space of that chat, as the server does.
   */
  async function followSpace(
    organizationId: number | null | undefined,
  ): Promise<void> {
    if (organizationId === undefined) {
      return
    }

    const id = organizationId === null ? null : String(organizationId)
    const isKnown = id === null
      || spaces.value.some(space => space.id === id)

    if (!isKnown || id === (spaceId.value ?? null)) {
      return
    }

    spaceId.value = id

    if (import.meta.server) {
      return
    }

    try {
      await saveSpace()
    } catch {
      return
    }

    reloadNuxtApp({ path: route.fullPath, force: true })
  }

  /** The person is no longer a member of the organization of this tab. */
  function dropSpace(): void {
    spaceId.value = null
    reloadNuxtApp({
      path: isSpacePath(route.path) ? '/chats/new' : route.fullPath,
      force: true,
    })
  }

  return {
    spaceId,
    spaces,
    hasSpaces,
    organization,
    spaceName,
    isSwitching,
    saveSpace,
    switchSpace,
    followSpace,
    dropSpace,
  }
}

function isSpacePath(path: string): boolean {
  return path.startsWith('/chats/')
}

/** The window with the list of spaces, opened from several places. */
export function useSpaceModal() {
  const isOpen = useState<boolean>('space-modal:is-open', () => false)

  return { isOpen }
}
