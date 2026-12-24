import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { effectScope, type EffectScope } from 'vue'
import {
  setHistoryChatPinned,
  setHistoryChatPinnedBySlug,
  useHistory,
} from '../../../app/composables/history'
import {
  createHistoryChat,
  createHistoryResponse,
} from '../../setup/helpers/history-fixtures'
import {
  installMockNuxtState,
  resetMockNuxtState,
} from '../../setup/helpers/nuxt-state'

function flushPromises() {
  return Promise.resolve()
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })

  return {
    promise,
    resolve,
  }
}

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
}))

mockNuxtImport('$fetch', () => fetchMock)

const scopes: EffectScope[] = []

function createHistoryComposable() {
  const scope = effectScope()
  const history = scope.run(() => useHistory())

  scopes.push(scope)

  if (!history) {
    throw new Error('Failed to create history composable')
  }

  return history
}

describe('useHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    vi.setSystemTime(new Date('2026-03-11T10:00:00.000Z'))
    resetMockNuxtState()
    installMockNuxtState()
  })

  afterEach(() => {
    scopes.splice(0).forEach((scope) => {
      scope.stop()
    })
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('hydrates cached history immediately and refreshes in the background', async () => {
    const cachedChat = createHistoryChat({ id: 'chat-cached', title: 'Cached chat' })
    const freshChat = createHistoryChat({ id: 'chat-fresh', title: 'Fresh chat' })
    const deferred = createDeferred<ReturnType<typeof createHistoryResponse>>()
    fetchMock.mockImplementation(() => deferred.promise)

    const firstHistory = createHistoryComposable()
    firstHistory.prime(createHistoryResponse({
      chats: [cachedChat],
      nextCursor: '2026-03-10T10:00:00.000Z',
    }))

    const secondHistory = createHistoryComposable()
    const refreshPromise = secondHistory.hydrateAndRefresh()

    expect(secondHistory.chats.value).toEqual([cachedChat])
    expect(secondHistory.isRefreshing.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history', {
      query: {},
    })

    deferred.resolve(createHistoryResponse({ chats: [freshChat] }))
    await refreshPromise

    expect(secondHistory.chats.value).toEqual([freshChat])
    expect(secondHistory.isRefreshing.value).toBe(false)
    expect(secondHistory.hasCachedData.value).toBe(true)
  })

  it('debounces search and caches by normalized search key', async () => {
    vi.useFakeTimers()

    const defaultChat = createHistoryChat({ id: 'chat-default', title: 'Default chat' })
    const searchChat = createHistoryChat({ id: 'chat-search', title: 'Search chat' })
    fetchMock.mockImplementation((url: string, options?: {
      query?: {
        search?: string
      }
    }) => {
      if (options?.query?.search === 'Report') {
        return Promise.resolve(createHistoryResponse({ chats: [searchChat] }))
      }

      return Promise.resolve(createHistoryResponse({ chats: [defaultChat] }))
    })

    const history = createHistoryComposable()
    await history.hydrateAndRefresh()

    history.search.value = 'Report'
    await flushPromises()
    vi.advanceTimersByTime(180)
    await flushPromises()

    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/chats/history', {
      query: { search: 'Report' },
    })
    expect(history.chats.value).toEqual([searchChat])

    history.search.value = ''
    await flushPromises()
    vi.advanceTimersByTime(180)
    await flushPromises()

    expect(history.chats.value).toEqual([defaultChat])
    expect(history.hasCachedData.value).toBe(true)
  })

  it('loads more chats using the cursor and appends the next page', async () => {
    const firstChat = createHistoryChat({ id: 'chat-1', title: 'Chat 1' })
    const secondChat = createHistoryChat({ id: 'chat-2', title: 'Chat 2' })
    fetchMock.mockImplementation(() => {
      return Promise.resolve(createHistoryResponse({
        chats: [secondChat],
        nextCursor: null,
      }))
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({
      chats: [firstChat],
      nextCursor: '2026-03-09T10:00:00.000Z',
    }))

    await history.loadMore()

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history', {
      query: { cursor: '2026-03-09T10:00:00.000Z' },
    })
    expect(history.chats.value).toEqual([firstChat, secondChat])
    expect(history.hasMore.value).toBe(false)
  })

  it('toggles pin state and re-buckets chats', async () => {
    const chat = createHistoryChat({ id: 'chat-1', title: 'Chat 1' })
    fetchMock.mockImplementation(() => {
      return Promise.resolve({
        pinnedAt: '2026-03-11T10:00:00.000Z',
      })
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({ chats: [chat] }))

    await history.togglePin(chat.id, true)

    expect(history.pinned.value).toHaveLength(1)
    expect(history.pinned.value[0]?.id).toBe(chat.id)
    expect(history.chats.value).toHaveLength(0)
  })

  it('unpins a pinned chat that search returned outside the pinned list',
    async () => {
      const chat = createHistoryChat({
        id: 'chat-1',
        title: 'Chat 1',
        pinnedAt: '2026-03-11T10:00:00.000Z',
      })

      fetchMock.mockResolvedValue({ pinnedAt: null })

      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ chats: [chat] }))
      await history.togglePin(chat.id, false)

      expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history/pin', {
        method: 'POST',
        body: { chatId: chat.id, pinned: false },
      })
      expect(history.pinned.value).toEqual([])
      expect(history.chats.value).toHaveLength(1)
      expect(history.chats.value[0]?.pinnedAt).toBeNull()
    })

  it('keeps unrelated cached searches unchanged when pinning chats', async () => {
    vi.useFakeTimers()

    const defaultChat = createHistoryChat({
      id: 'chat-default',
      title: 'Default chat',
    })
    const searchChat = createHistoryChat({
      id: 'chat-search',
      title: 'Search chat',
    })
    const searchRefresh = createDeferred<
      ReturnType<typeof createHistoryResponse>
    >()
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/history/pin') {
        return Promise.resolve({
          pinnedAt: '2026-03-11T10:00:00.000Z',
        })
      }

      return searchRefresh.promise
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({ chats: [defaultChat] }))

    history.search.value = 'invoice'
    history.prime(createHistoryResponse({ chats: [searchChat] }))

    history.search.value = ''
    await history.togglePin(defaultChat.id, true)

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history/pin', {
      method: 'POST',
      body: { chatId: defaultChat.id, pinned: true },
    })

    fetchMock.mockClear()
    await history.togglePin(defaultChat.id, false)

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history/pin', {
      method: 'POST',
      body: { chatId: defaultChat.id, pinned: false },
    })

    history.search.value = 'invoice'
    await flushPromises()
    vi.advanceTimersByTime(180)
    await flushPromises()

    expect(history.pinned.value).toEqual([])
    expect(history.chats.value).toEqual([searchChat])

    searchRefresh.resolve(createHistoryResponse({ chats: [searchChat] }))
    await flushPromises()
  })

  it('supports range selection and bulk delete chunking', async () => {
    const chats = Array.from({ length: 91 }, (_, index) => {
      return createHistoryChat({
        id: `chat-${index + 1}`,
        slug: `chat-${index + 1}`,
        title: `Chat ${index + 1}`,
      })
    })
    fetchMock.mockImplementation(() => {
      return Promise.resolve({ success: true })
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({ chats }))

    history.enterSelectionMode('chat-1', 0)
    history.handleSelect('chat-91', 90, true)

    expect(history.selectedCount.value).toBe(91)

    await history.deleteSelected()

    const deleteCalls = fetchMock.mock.calls.filter(([url]) => {
      return url === '/api/v1/chats/history/delete/bulk'
    })

    expect(deleteCalls).toHaveLength(2)
    expect(deleteCalls[0]?.[1]).toEqual({
      method: 'POST',
      body: {
        chatIds: Array.from({ length: 90 }, (_, index) => `chat-${index + 1}`),
      },
    })
    expect(deleteCalls[1]?.[1]).toEqual({
      method: 'POST',
      body: {
        chatIds: ['chat-91'],
      },
    })
    expect(history.chats.value).toHaveLength(0)
    expect(history.isSelectionMode.value).toBe(false)
  })

  it('uses the original selection snapshot when bulk delete resolves', async () => {
    const chatOne = createHistoryChat({ id: 'chat-1', title: 'Chat 1' })
    const chatTwo = createHistoryChat({ id: 'chat-2', title: 'Chat 2' })
    const chatThree = createHistoryChat({ id: 'chat-3', title: 'Chat 3' })
    const deferred = createDeferred<{ success: boolean }>()
    fetchMock.mockImplementation(() => deferred.promise)

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({
      chats: [chatOne, chatTwo, chatThree],
    }))
    history.enterSelectionMode(chatOne.id, 0)
    history.handleSelect(chatTwo.id, 1, false)

    const deletePromise = history.deleteSelected()
    await flushPromises()

    history.deselectAll()
    history.enterSelectionMode(chatThree.id, 2)

    deferred.resolve({ success: true })
    await deletePromise

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history/delete/bulk', {
      method: 'POST',
      body: {
        chatIds: ['chat-1', 'chat-2'],
      },
    })
    expect(history.chats.value.map(chat => chat.id)).toEqual(['chat-3'])
    expect(Array.from(history.selectedIds.value)).toEqual(['chat-3'])
    expect(history.isSelectionMode.value).toBe(true)
  })

  it('clears selection when the search key changes', async () => {
    const chatOne = createHistoryChat({ id: 'chat-1', title: 'Chat 1' })
    const chatTwo = createHistoryChat({ id: 'chat-2', title: 'Chat 2' })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({ chats: [chatOne, chatTwo] }))
    history.enterSelectionMode(chatOne.id, 0)
    history.handleSelect(chatTwo.id, 1, false)

    history.search.value = 'Reports'
    await flushPromises()

    expect(history.selectedCount.value).toBe(0)
    expect(history.isSelectionMode.value).toBe(false)
  })

  it('moves selected chats to a project and clears selection', async () => {
    const newestChat = createHistoryChat({
      id: 'chat-2',
      title: 'Newest chat',
      activityAt: '2026-03-11T09:00:00.000Z',
    })
    const olderChat = createHistoryChat({
      id: 'chat-1',
      title: 'Older chat',
      activityAt: '2026-03-10T09:00:00.000Z',
    })
    fetchMock.mockImplementation(() => {
      return Promise.resolve({ success: true })
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({
      chats: [newestChat, olderChat],
    }))
    history.enterSelectionMode(olderChat.id, 1)

    await history.moveSelectedToProject('project-9', 'Projects')

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history/project/bulk', {
      method: 'POST',
      body: {
        chatIds: ['chat-1'],
        projectId: 'project-9',
      },
    })
    expect(history.chats.value.map(chat => chat.id)).toEqual([
      'chat-1',
      'chat-2',
    ])
    expect(history.chats.value[0]).toMatchObject({
      projectId: 'project-9',
      projectName: 'Projects',
      activityAt: '2026-03-11T10:00:00.000Z',
    })
    expect(history.selectedCount.value).toBe(0)
  })

  it('uses the original selection snapshot when bulk move resolves', async () => {
    const chatOne = createHistoryChat({ id: 'chat-1', title: 'Chat 1' })
    const chatTwo = createHistoryChat({ id: 'chat-2', title: 'Chat 2' })
    const chatThree = createHistoryChat({ id: 'chat-3', title: 'Chat 3' })
    const deferred = createDeferred<{ success: boolean }>()
    fetchMock.mockImplementation(() => deferred.promise)

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({
      chats: [chatOne, chatTwo, chatThree],
    }))
    history.enterSelectionMode(chatOne.id, 0)
    history.handleSelect(chatTwo.id, 1, false)

    const movePromise = history.moveSelectedToProject('project-9', 'Projects')
    await flushPromises()

    history.deselectAll()
    history.enterSelectionMode(chatThree.id, 2)

    deferred.resolve({ success: true })
    await movePromise

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history/project/bulk', {
      method: 'POST',
      body: {
        chatIds: ['chat-1', 'chat-2'],
        projectId: 'project-9',
      },
    })
    expect(history.chats.value).toMatchObject([
      { id: 'chat-1', projectId: 'project-9', projectName: 'Projects' },
      { id: 'chat-2', projectId: 'project-9', projectName: 'Projects' },
      { id: 'chat-3', projectId: null, projectName: null },
    ])
    expect(Array.from(history.selectedIds.value)).toEqual(['chat-3'])
    expect(history.isSelectionMode.value).toBe(true)
  })

  it('renames chats and exits selection mode when deleting the last selected chat', async () => {
    const olderChat = createHistoryChat({
      id: 'chat-1',
      slug: 'chat-1',
      title: 'Older chat',
      activityAt: '2026-03-10T08:00:00.000Z',
    })
    const newerChat = createHistoryChat({
      id: 'chat-2',
      slug: 'chat-2',
      title: 'Newer chat',
      activityAt: '2026-03-11T09:00:00.000Z',
    })
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/rename')) {
        return Promise.resolve({ title: 'Renamed chat' })
      }

      return Promise.resolve({ success: true })
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({ chats: [newerChat, olderChat] }))

    await history.renameChat('chat-1', 'chat-1', 'Renamed chat')

    expect(history.chats.value[0]?.title).toBe('Renamed chat')

    history.enterSelectionMode('chat-2', 0)
    await history.deleteChat('chat-2', 'chat-2')

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/chat-2', {
      method: 'DELETE',
    })
    expect(history.chats.value.map(chat => chat.id)).toEqual(['chat-1'])
    expect(history.selectedCount.value).toBe(0)
    expect(history.selectedIds.value.has('chat-2')).toBe(false)
    expect(history.isSelectionMode.value).toBe(false)
  })

  it('moves a single chat into and out of a project', async () => {
    const newerChat = createHistoryChat({
      id: 'chat-2',
      slug: 'chat-2',
      activityAt: '2026-03-11T09:00:00.000Z',
    })
    const olderChat = createHistoryChat({
      id: 'chat-1',
      slug: 'chat-1',
      activityAt: '2026-03-10T09:00:00.000Z',
    })
    fetchMock.mockImplementation(() => {
      return Promise.resolve({ projectId: 'project-2' })
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({
      chats: [newerChat, olderChat],
    }))

    await history.moveChatToProject('chat-1', 'chat-1', 'project-2', 'Inbox')

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/chat-1/project', {
      method: 'PATCH',
      body: { projectId: 'project-2' },
    })
    expect(history.chats.value.map(chat => chat.id)).toEqual([
      'chat-1',
      'chat-2',
    ])
    expect(history.chats.value[0]).toMatchObject({
      projectId: 'project-2',
      projectName: 'Inbox',
      activityAt: '2026-03-11T10:00:00.000Z',
    })

    await history.moveChatToProject('chat-1', 'chat-1', null, null)

    expect(history.chats.value[0]).toMatchObject({
      projectId: null,
      projectName: null,
    })
  })

  it('keeps default and search caches in sync after mutations', async () => {
    const renameRefresh = createDeferred<
      ReturnType<typeof createHistoryResponse>
    >()
    const deleteRefresh = createDeferred<
      ReturnType<typeof createHistoryResponse>
    >()
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/rename')) {
        return Promise.resolve({ title: 'Renamed report' })
      }

      if (url.endsWith('/chat-1')) {
        return Promise.resolve({ success: true })
      }

      if (fetchMock.mock.calls.filter(([callUrl]) => {
        return callUrl === '/api/v1/chats/history'
      }).length === 1) {
        return renameRefresh.promise
      }

      return deleteRefresh.promise
    })

    const defaultChat = createHistoryChat({
      id: 'chat-1',
      slug: 'chat-1',
      title: 'Quarterly report',
    })
    const searchChat = createHistoryChat({
      id: 'chat-1',
      slug: 'chat-1',
      title: 'Quarterly report',
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({ chats: [defaultChat] }))

    history.search.value = 'report'
    history.prime(createHistoryResponse({ chats: [searchChat] }))

    await history.renameChat('chat-1', 'chat-1', 'Renamed report')

    history.search.value = ''

    const hydratePromise = history.hydrateAndRefresh()

    renameRefresh.resolve(createHistoryResponse({
      chats: [createHistoryChat({
        id: 'chat-1',
        slug: 'chat-1',
        title: 'Renamed report',
      })],
    }))
    await hydratePromise

    expect(history.chats.value[0]?.title).toBe('Renamed report')

    await history.deleteChat('chat-1', 'chat-1')

    history.search.value = 'report'

    const searchHydratePromise = history.hydrateAndRefresh()

    expect(history.chats.value).toEqual([])

    deleteRefresh.resolve(createHistoryResponse({
      chats: [],
    }))
    await searchHydratePromise
  })

  it('omits the search query param for a query shorter than MIN_SEARCH_LENGTH', async () => {
    fetchMock.mockImplementation(() => {
      return Promise.resolve(createHistoryResponse())
    })

    const history = createHistoryComposable()
    history.search.value = 'a'
    await history.hydrateAndRefresh()

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/history', {
      query: {},
    })
  })

  it('carries searchCapped through prime() and a subsequent cache round-trip', async () => {
    const chat = createHistoryChat({ id: 'chat-1', title: 'Chat 1' })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({
      chats: [chat],
      searchCapped: true,
    }))

    expect(history.searchCapped.value).toBe(true)

    const otherHistory = createHistoryComposable()

    expect(otherHistory.searchCapped.value).toBe(true)
  })

  it('resets searchCapped to false when switching back to an uncapped cached search', async () => {
    vi.useFakeTimers()

    const cappedChat = createHistoryChat({ id: 'chat-capped', title: 'Capped' })
    const plainChat = createHistoryChat({ id: 'chat-plain', title: 'Plain' })

    fetchMock.mockImplementation((url: string, options?: {
      query?: {
        search?: string
      }
    }) => {
      if (options?.query?.search === 'invoice') {
        return Promise.resolve(createHistoryResponse({
          chats: [cappedChat],
          searchCapped: true,
        }))
      }

      return Promise.resolve(createHistoryResponse({
        chats: [plainChat],
        searchCapped: false,
      }))
    })

    const history = createHistoryComposable()
    history.prime(createHistoryResponse({
      chats: [plainChat],
      searchCapped: false,
    }))

    expect(history.searchCapped.value).toBe(false)

    history.search.value = 'invoice'
    await flushPromises()
    vi.advanceTimersByTime(180)
    await flushPromises()

    expect(history.searchCapped.value).toBe(true)

    history.search.value = ''
    await flushPromises()
    vi.advanceTimersByTime(180)
    await flushPromises()

    expect(history.searchCapped.value).toBe(false)
  })

  describe('setHistoryChatPinnedBySlug', () => {
    it('pins a known chat found by slug', () => {
      const chat = createHistoryChat({ id: 'chat-1', slug: 'slug-1' })
      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ chats: [chat] }))

      setHistoryChatPinnedBySlug('slug-1', '2026-03-11T09:00:00.000Z')

      expect(history.chats.value).toEqual([])
      expect(history.pinned.value).toEqual([
        expect.objectContaining({
          id: 'chat-1',
          pinnedAt: '2026-03-11T09:00:00.000Z',
        }),
      ])
    })

    it('unpins a known pinned chat found by slug', () => {
      const chat = createHistoryChat({
        id: 'chat-1',
        slug: 'slug-1',
        pinnedAt: '2026-03-01T00:00:00.000Z',
      })
      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ pinned: [chat] }))

      setHistoryChatPinnedBySlug('slug-1', null)

      expect(history.pinned.value).toEqual([])
      expect(history.chats.value).toEqual([
        expect.objectContaining({ id: 'chat-1', pinnedAt: null }),
      ])
    })

    it('leaves History alone for a chat it has not loaded', () => {
      const chat = createHistoryChat({ id: 'chat-1', slug: 'slug-1' })
      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ chats: [chat] }))

      setHistoryChatPinnedBySlug('other-slug', '2026-03-11T09:00:00.000Z')

      expect(history.pinned.value).toEqual([])
      expect(history.chats.value.map(known => known.id)).toEqual(['chat-1'])
    })
  })

  describe('setHistoryChatPinned', () => {
    it('moves a known chat into pinned across loaded entries', () => {
      const chat = createHistoryChat({ id: 'chat-1' })
      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ chats: [chat] }))

      setHistoryChatPinned({
        ...chat,
        pinnedAt: '2026-03-11T09:00:00.000Z',
        activityAt: '2026-03-11T09:30:00.000Z',
      })

      expect(history.chats.value).toEqual([])
      expect(history.pinned.value).toEqual([
        expect.objectContaining({
          id: 'chat-1',
          pinnedAt: '2026-03-11T09:00:00.000Z',
          activityAt: '2026-03-11T09:30:00.000Z',
        }),
      ])
    })

    it('moves a known pinned chat back into chats when unpinned', () => {
      const chat = createHistoryChat({
        id: 'chat-1',
        pinnedAt: '2026-03-01T00:00:00.000Z',
      })
      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ pinned: [chat] }))

      setHistoryChatPinned({
        ...chat,
        pinnedAt: null,
        activityAt: '2026-03-11T09:30:00.000Z',
      })

      expect(history.pinned.value).toEqual([])
      expect(history.chats.value).toEqual([
        expect.objectContaining({ id: 'chat-1', pinnedAt: null }),
      ])
    })

    it('prepends an unknown pinned chat to the unsearched pinned list only', () => {
      const knownChat = createHistoryChat({ id: 'chat-known' })
      const unknownChat = createHistoryChat({ id: 'chat-unknown' })
      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ chats: [knownChat] }))

      setHistoryChatPinned({
        ...unknownChat,
        pinnedAt: '2026-03-11T09:00:00.000Z',
      })

      expect(history.pinned.value.map(chat => chat.id))
        .toEqual(['chat-unknown'])
      expect(history.chats.value.map(chat => chat.id))
        .toEqual(['chat-known'])
    })

    it('strips search-only fields from an unknown chat prepended to the unsearched entry', () => {
      const history = createHistoryComposable()

      history.prime(createHistoryResponse())

      setHistoryChatPinned(createHistoryChat({
        id: 'chat-unknown',
        pinnedAt: '2026-03-11T09:00:00.000Z',
        snippet: 'a stale snippet',
        matchedIn: 'content',
      }))

      expect(history.pinned.value).toHaveLength(1)
      expect(history.pinned.value[0]).not.toHaveProperty('snippet')
      expect(history.pinned.value[0]).not.toHaveProperty('matchedIn')
      expect(history.pinned.value[0]?.id).toBe('chat-unknown')
    })

    it('does not fabricate an unknown chat when it is unpinned', () => {
      const knownChat = createHistoryChat({ id: 'chat-known' })
      const history = createHistoryComposable()

      history.prime(createHistoryResponse({ chats: [knownChat] }))

      setHistoryChatPinned(createHistoryChat({
        id: 'chat-unknown',
        pinnedAt: null,
      }))

      expect(history.pinned.value).toEqual([])
      expect(history.chats.value.map(chat => chat.id))
        .toEqual(['chat-known'])
    })

    it('does not add an unknown chat to a searched cache entry', async () => {
      vi.useFakeTimers()

      fetchMock.mockResolvedValue(createHistoryResponse())

      const history = createHistoryComposable()

      history.prime(createHistoryResponse())
      history.search.value = 'report'
      await flushPromises()
      vi.advanceTimersByTime(180)
      await flushPromises()

      setHistoryChatPinned(createHistoryChat({
        id: 'chat-unknown',
        pinnedAt: '2026-03-11T09:00:00.000Z',
      }))

      expect(history.pinned.value).toEqual([])

      fetchMock.mockImplementation(() => new Promise(() => {}))
      history.search.value = ''
      await flushPromises()
      vi.advanceTimersByTime(180)
      await flushPromises()

      expect(history.pinned.value.map(chat => chat.id))
        .toEqual(['chat-unknown'])
    })
  })
})
