import { parseError } from 'evlog'
import type {
  ChatSpaceSharing,
  SpaceItemCopy,
  SpaceItemSharing,
  SpaceShareSummary,
} from '#shared/types/space-sharing.d'
import type {
  SpaceItemKind,
  SpaceShareAudience,
  SpaceShareKind,
  SpaceShareList,
  SpaceShareSettings,
} from '#shared/utils/space-sharing'
import { SPACE_SHARES_PAGE_SIZE } from '#shared/utils/space-sharing'

export interface ChatShareChange extends SpaceShareSettings {
  email?: string
  includeGoogleContent?: boolean
}

export interface SpaceItemShareChange {
  audience: SpaceShareAudience
  projectId?: string
  email?: string
  includeGoogleContent?: boolean
}

export interface SpaceItemTarget {
  kind: SpaceItemKind
  id: string
  title: string
}

/** The page where a colleague opens what is shared. */
export function getSpaceSharePath(slug: string): string {
  return `/chats/shared/${encodeURIComponent(slug)}`
}

/**
 * The changes that an author makes to a share inside an organization. Each
 * one answers with the new state, and resolves to true once it is saved.
 */
function useSpaceSharingChanges<
  Sharing extends ChatSpaceSharing | SpaceItemSharing,
  Change extends ChatShareChange | SpaceItemShareChange,
>(input: {
  path: ComputedRef<`/api/${string}`>
  /** `chat`, `artifact` or `document`. */
  noun: () => SpaceShareKind
  setSharing: (sharing: Sharing) => void
  refresh: () => Promise<void>
}) {
  const { handleConsentError } = useLegalConsent()
  const isPending = shallowRef<boolean>(false)

  async function run(
    path: string,
    options: {
      method: 'PUT' | 'POST' | 'DELETE'
      body?: Change | { includeGoogleContent: boolean }
    },
    failureMessage: string,
  ): Promise<boolean> {
    isPending.value = true

    try {
      input.setSharing(await $fetch<Sharing>(path, options) as Sharing)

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
      await input.refresh()

      return false
    } finally {
      isPending.value = false
    }
  }

  function save(change: Change) {
    return run(
      input.path.value,
      { method: 'PUT', body: change },
      `The ${input.noun()} was not shared`,
    )
  }

  function update(includeGoogleContent: boolean) {
    return run(
      `${input.path.value}/update`,
      { method: 'POST', body: { includeGoogleContent } },
      `The shared ${input.noun()} was not updated`,
    )
  }

  function removePerson(personId: string) {
    return run(
      `${input.path.value}/people/${encodeURIComponent(personId)}`,
      { method: 'DELETE' },
      'The person was not removed',
    )
  }

  function stop() {
    return run(
      input.path.value,
      { method: 'DELETE' },
      'The sharing did not stop',
    )
  }

  return { isPending, save, update, removePerson, stop }
}

/** How the author shares a chat inside its organization (BES-825). */
export function useChatSpaceSharing(chatSlug: MaybeRefOrGetter<string>) {
  const path = computed<`/api/${string}`>(() => {
    return `/api/v1/chats/${encodeURIComponent(toValue(chatSlug))}/space-share`
  })
  const { data, status, refresh } = useLazyFetch<
    ChatSpaceSharing
  >(() => path.value, {
    key: computed(() => `chat-space-share:${toValue(chatSlug)}`),
  })
  const changes = useSpaceSharingChanges<ChatSpaceSharing, ChatShareChange>({
    path,
    noun: () => 'chat',
    setSharing: (sharing) => {
      data.value = sharing
    },
    refresh,
  })

  return { sharing: data, status, refresh, ...changes }
}

/** How the author shows an artifact or a document to colleagues (BES-826). */
export function useSpaceItemSharing(item: MaybeRefOrGetter<SpaceItemTarget>) {
  const path = computed<`/api/${string}`>(() => {
    const { kind, id } = toValue(item)

    return `/api/v1/space-items/${kind}/${encodeURIComponent(id)}/share`
  })
  const { data, status, refresh } = useLazyFetch<
    SpaceItemSharing
  >(() => path.value, {
    key: computed(() => {
      return `space-item-share:${toValue(item).kind}:${toValue(item).id}`
    }),
  })
  const changes = useSpaceSharingChanges<
    SpaceItemSharing, SpaceItemShareChange
  >({
    path,
    noun: () => toValue(item).kind,
    setSharing: (sharing) => {
      data.value = sharing
    },
    refresh,
  })

  return { sharing: data, status, refresh, ...changes }
}

/**
 * What people share inside the organization on the screen: with this person,
 * or by them. With a project only the chats that are in it.
 */
export function useSpaceShares(options: {
  list: SpaceShareList
  projectId?: string
}) {
  const query = {
    list: options.list,
    ...(options.projectId ? { projectId: options.projectId } : {}),
    limit: SPACE_SHARES_PAGE_SIZE,
  }
  const { data, status, error, refresh } = useLazyFetch(
    '/api/v1/space-shares',
    {
      key: `space-shares:${options.list}:${options.projectId ?? ''}`,
      query,
    },
  )
  const extraItems = shallowRef<SpaceShareSummary[]>([])
  const hasMoreAfter = shallowRef<boolean | null>(null)
  const isLoadingMore = shallowRef<boolean>(false)

  const items = computed<SpaceShareSummary[]>(() => {
    const rows = [...(data.value?.items ?? []), ...extraItems.value]

    return [...new Map(rows.map(item => [item.slug, item])).values()]
  })
  const hasMore = computed<boolean>(() => {
    return hasMoreAfter.value ?? data.value?.hasMore ?? false
  })

  watch(data, () => {
    extraItems.value = []
    hasMoreAfter.value = null
  })

  async function loadMore() {
    if (isLoadingMore.value || !hasMore.value) {
      return
    }

    isLoadingMore.value = true

    try {
      const response = await $fetch('/api/v1/space-shares', {
        query: { ...query, offset: items.value.length },
      })

      extraItems.value = [...extraItems.value, ...response.items]
      hasMoreAfter.value = response.hasMore
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to load more',
        parsedException.why,
      )
    } finally {
      isLoadingMore.value = false
    }
  }

  return {
    data, status, error, items, hasMore, isLoadingMore, refresh, loadMore,
  }
}

/**
 * Makes a private copy of what a colleague shares: a chat that goes on from
 * the shared one, or an artifact or a document in the library of the reader.
 */
export function useSpaceShareCopy() {
  const { handleConsentError } = useLegalConsent()
  const isCopying = shallowRef<boolean>(false)

  async function run(path: string, messageId?: string): Promise<void> {
    if (isCopying.value) {
      return
    }

    isCopying.value = true

    try {
      const copied = await $fetch<
        SpaceItemCopy | { kind: 'chat', slug: string }
      >(path, { method: 'POST', body: messageId ? { messageId } : {} })

      if (copied.kind === 'chat') {
        await navigateTo(`/chats/${copied.slug}`)

        return
      }

      useSuccessMessage(`The ${copied.kind} was copied to your library`)
      await navigateTo(copied.kind === 'artifact'
        ? { path: '/chats/artifacts', query: { artifact: copied.id } }
        : '/chats/documents')
    } catch (exception) {
      if (await handleConsentError(exception)) {
        return
      }

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'The copy was not made',
        parsedException.why,
      )
    } finally {
      isCopying.value = false
    }
  }

  function copy(slug: string, messageId?: string) {
    return run(
      `/api/v1/space-shares/${encodeURIComponent(slug)}/copy`,
      messageId,
    )
  }

  function copyProjectItem(itemId: string) {
    return run(`/api/v1/project-items/${encodeURIComponent(itemId)}/copy`)
  }

  return { isCopying, copy, copyProjectItem }
}
