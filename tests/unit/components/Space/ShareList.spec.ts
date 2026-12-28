import type { SpaceShareSummary } from '#shared/types/space-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import SharedChatsCard from '../../../../app/components/Projects/SharedChatsCard.vue'
import ShareList from '../../../../app/components/Space/ShareList.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  openShareModal: vi.fn(),
  openItemShare: vi.fn(),
}))
const view = shallowRef<
  { items: SpaceShareSummary[], hasMore: boolean } | null
>(null)
const failure = shallowRef<Error | null>(null)
const isModalOpen = shallowRef<boolean>(false)
const isItemShareOpen = shallowRef<boolean>(false)
const requests: unknown[] = []

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLazyFetch', () => {
  return (_url: string, options: { query: unknown }) => {
    requests.push(options.query)

    return {
      data: view,
      error: failure,
      status: shallowRef('success'),
      refresh: mocks.refresh,
    }
  }
})
mockNuxtImport('useChatShare', () => {
  return () => ({ isModalOpen, openShareModal: mocks.openShareModal })
})
mockNuxtImport('useSpaceItemShareModal', () => {
  return () => ({ isOpen: isItemShareOpen, open: mocks.openItemShare })
})
mockNuxtImport('useSpace', () => {
  return () => ({ organization: shallowRef({ id: '1', name: 'Acme' }) })
})

enableAutoUnmount(afterEach)

function shareOf(
  overrides: Partial<SpaceShareSummary> = {},
): SpaceShareSummary {
  return {
    slug: 'share-1',
    kind: 'chat',
    format: null,
    title: 'Launch plan',
    authorName: 'Alice',
    audience: 'organization',
    sharedAt: '2026-12-28T10:00:00.000Z',
    chatSlug: null,
    itemId: null,
    ...overrides,
  }
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Space/ShareList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requests.length = 0
    failure.value = null
    view.value = { items: [shareOf()], hasMore: false }
  })

  it('links to the shared page and names the author', async () => {
    const wrapper = await mountSuspended(ShareList, {
      props: { list: 'with-me' },
    })

    expect(wrapper.get(byId('space-share-row-open')).attributes('href'))
      .toBe('/chats/shared/share-1')
    expect(wrapper.get(byId('space-share-row-author')).text()).toBe('Alice')
    expect(wrapper.find(byId('space-share-row-manage')).exists()).toBe(false)
  })

  it('opens the share window of an own chat', async () => {
    view.value = { items: [shareOf({ chatSlug: 'chat-1' })], hasMore: false }

    const wrapper = await mountSuspended(ShareList, {
      props: { list: 'by-me' },
    })

    expect(wrapper.get(byId('space-share-row-audience')).text())
      .toBe('Everyone')
    await wrapper.get(byId('space-share-row-manage')).trigger('click')
    expect(mocks.openShareModal).toHaveBeenCalledWith('chat-1')

    isModalOpen.value = true
    await flushPromises()
    isModalOpen.value = false
    await flushPromises()
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('opens the share window of an own document', async () => {
    view.value = {
      items: [shareOf({
        kind: 'document', format: 'docx', title: 'Offer', itemId: 'doc-1',
      })],
      hasMore: false,
    }

    const wrapper = await mountSuspended(ShareList, {
      props: { list: 'by-me' },
    })

    expect(wrapper.get(byId('space-share-row-kind')).text()).toBe('Word')
    await wrapper.get(byId('space-share-row-manage')).trigger('click')

    expect(mocks.openShareModal).not.toHaveBeenCalled()
    expect(mocks.openItemShare).toHaveBeenCalledWith({
      kind: 'document', id: 'doc-1', title: 'Offer',
    })
  })

  it('loads more from the end of the list', async () => {
    view.value = { items: [shareOf()], hasMore: true }
    mocks.fetch.mockResolvedValue({
      items: [shareOf({ slug: 'share-2' })], hasMore: false,
    })

    const wrapper = await mountSuspended(ShareList, {
      props: { list: 'with-me' },
    })

    await wrapper.get(byId('space-shares-load-more')).trigger('click')
    await flushPromises()

    expect(mocks.fetch.mock.lastCall![1].query)
      .toMatchObject({ list: 'with-me', offset: 1 })
    expect(wrapper.findAll(byId('space-share-row'))).toHaveLength(2)
    expect(wrapper.find(byId('space-shares-load-more')).exists()).toBe(false)
  })

  it('has an empty state and an error state', async () => {
    view.value = { items: [], hasMore: false }

    const empty = await mountSuspended(ShareList, {
      props: { list: 'with-me' },
    })

    expect(empty.get(byId('space-shares-empty')).text()).toContain('Acme')

    view.value = null
    failure.value = new Error('no')

    const failed = await mountSuspended(ShareList, {
      props: { list: 'with-me' },
    })

    await failed.get(byId('space-shares-retry')).trigger('click')
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })
})

describe('Projects/SharedChatsCard', () => {
  beforeEach(() => {
    requests.length = 0
    failure.value = null
  })

  it('asks for the project and stays away without chats', async () => {
    view.value = { items: [], hasMore: false }

    const wrapper = await mountSuspended(SharedChatsCard, {
      props: { projectId: 'project-1' },
    })

    expect(requests[0]).toMatchObject({
      list: 'with-me', projectId: 'project-1',
    })
    expect(wrapper.find(byId('project-shared-chats')).exists()).toBe(false)

    view.value = { items: [shareOf()], hasMore: false }
    await flushPromises()

    expect(wrapper.get(byId('project-shared-chats')).text())
      .toContain('Launch plan')
  })
})
