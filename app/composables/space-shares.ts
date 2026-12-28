import { parseError } from 'evlog'
import type {
  ChatSpaceSharing,
  SpaceShareSummary,
} from '#shared/types/space-sharing.d'
import type {
  SpaceShareList,
  SpaceShareSettings,
} from '#shared/utils/space-sharing'
import { SPACE_SHARES_PAGE_SIZE } from '#shared/utils/space-sharing'

export interface ChatShareChange extends SpaceShareSettings {
  email?: string
  includeGoogleContent?: boolean
}

/** The page where a colleague reads a shared chat. */
export function getSpaceSharePath(slug: string): string {
  return `/chats/shared/${encodeURIComponent(slug)}`
}

/**
 * How the author shares a chat inside its organization (BES-825). Each change
 * answers with the new state, and resolves to true once it is saved.
 */
export function useChatSpaceSharing(chatSlug: MaybeRefOrGetter<string>) {
  const { handleConsentError } = useLegalConsent()
  const path = computed<`/api/${string}`>(() => {
    return `/api/v1/chats/${encodeURIComponent(toValue(chatSlug))}/space-share`
  })
  const isPending = shallowRef<boolean>(false)
  const { data, status, refresh } = useLazyFetch<
    ChatSpaceSharing
  >(() => path.value, {
    key: computed(() => `chat-space-share:${toValue(chatSlug)}`),
  })

  async function run(
    change: () => Promise<ChatSpaceSharing>,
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

  function save(change: ChatShareChange) {
    return run(() => $fetch<ChatSpaceSharing>(path.value, {
      method: 'PUT',
      body: change,
    }), 'The chat was not shared')
  }

  function update(includeGoogleContent: boolean) {
    return run(() => $fetch<ChatSpaceSharing>(`${path.value}/update`, {
      method: 'POST',
      body: { includeGoogleContent },
    }), 'The shared chat was not updated')
  }

  function removePerson(personId: string) {
    return run(() => $fetch<ChatSpaceSharing>(
      `${path.value}/people/${encodeURIComponent(personId)}`,
      { method: 'DELETE' },
    ), 'The person was not removed')
  }

  function stop() {
    return run(() => $fetch<ChatSpaceSharing>(path.value, {
      method: 'DELETE',
    }), 'The sharing did not stop')
  }

  return {
    sharing: data,
    status,
    isPending,
    refresh,
    save,
    update,
    removePerson,
    stop,
  }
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

/** Starts a private chat of the reader from a shared one. */
export function useSpaceShareCopy() {
  const { handleConsentError } = useLegalConsent()
  const isCopying = shallowRef<boolean>(false)

  async function copy(slug: string, messageId?: string): Promise<void> {
    if (isCopying.value) {
      return
    }

    isCopying.value = true

    try {
      const response = await $fetch(
        `/api/v1/space-shares/${encodeURIComponent(slug)}/copy`,
        { method: 'POST', body: messageId ? { messageId } : {} },
      )

      await navigateTo(`/chats/${response.slug}`)
    } catch (exception) {
      if (await handleConsentError(exception)) {
        return
      }

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'The chat was not copied',
        parsedException.why,
      )
    } finally {
      isCopying.value = false
    }
  }

  return { isCopying, copy }
}
