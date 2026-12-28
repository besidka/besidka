import { parseError } from 'evlog'
import type { ProjectItemList } from '#shared/types/space-sharing.d'
import type { SpaceItemTarget } from '~/composables/space-shares'

/** The page of an artifact or a document that belongs to a project. */
export function getProjectItemPath(itemId: string): string {
  return `/chats/projects/items/${encodeURIComponent(itemId)}`
}

/** The window where an author shares an artifact or a document (BES-826). */
export function useSpaceItemShareModal() {
  const target = useState<SpaceItemTarget | null>(
    'space-item-share:target',
    () => null,
  )
  const isOpen = useState<boolean>('space-item-share:is-open', () => false)

  function open(item: SpaceItemTarget) {
    target.value = { kind: item.kind, id: item.id, title: item.title }
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  return { target, isOpen, open, close }
}

/** Artifacts and documents that belong to a shared project (BES-826). */
export function useProjectItems(projectId: MaybeRefOrGetter<string>) {
  const { handleConsentError } = useLegalConsent()
  const isPending = shallowRef<boolean>(false)
  const { data, status, refresh } = useLazyFetch<ProjectItemList>(
    () => `/api/v1/projects/${encodeURIComponent(toValue(projectId))}/items`,
    {
      key: computed(() => `project-items:${toValue(projectId)}`),
      immediate: Boolean(toValue(projectId)),
    },
  )

  async function run(
    change: () => Promise<ProjectItemList>,
    failureMessage: string,
  ): Promise<boolean> {
    isPending.value = true

    try {
      data.value = await change()

      return true
    } catch (exception) {
      if (await handleConsentError(exception)) {
        return false
      }

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || failureMessage,
        parsedException.why,
      )
      await refresh()

      return false
    } finally {
      isPending.value = false
    }
  }

  function add(item: SpaceItemTarget, replaces?: string) {
    return run(() => $fetch<ProjectItemList>(
      `/api/v1/projects/${encodeURIComponent(toValue(projectId))}/items`,
      {
        method: 'POST',
        body: {
          kind: item.kind,
          id: item.id,
          ...(replaces ? { replaces } : {}),
        },
      },
    ), `The ${item.kind} was not added`)
  }

  function deleteItem(itemId: string) {
    return run(() => $fetch<ProjectItemList>(
      `/api/v1/project-items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    ), 'It was not deleted')
  }

  return { list: data, status, isPending, refresh, add, deleteItem }
}
