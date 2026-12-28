import type {
  SharedSpaceChat,
  SharedSpaceItem,
} from '#shared/types/space-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import SharePage from '../../../../../app/pages/chats/shared/[share].vue'
import { withRouteDefaults } from '../../../../setup/helpers/mock-route'

const mocks = vi.hoisted(() => ({ copy: vi.fn(), followSpace: vi.fn() }))
const view = shallowRef<SharedSpaceChat | SharedSpaceItem | null>(null)

mockNuxtImport('useRoute', () => {
  return () => withRouteDefaults({
    path: '/chats/shared/share-1',
    params: { share: 'share-1' },
  })
})
mockNuxtImport('useFetch', () => {
  return async () => ({ data: view, error: shallowRef(null) })
})
mockNuxtImport('useSpace', () => {
  return () => ({ followSpace: mocks.followSpace })
})
mockNuxtImport('useSpaceShareCopy', () => {
  return () => ({ isCopying: shallowRef(false), copy: mocks.copy })
})

enableAutoUnmount(afterEach)

function chatOf(overrides: Partial<SharedSpaceChat> = {}): SharedSpaceChat {
  return {
    kind: 'chat',
    slug: 'share-1',
    title: 'Launch plan',
    organizationId: 3,
    authorName: 'Alice',
    chatSlug: null,
    audience: 'organization',
    showFiles: false,
    sharedAt: '2026-12-28T10:00:00.000Z',
    messages: [],
    ...overrides,
  }
}

const MessagesStub = {
  props: ['showBranch', 'artifactSource', 'shareSlug'],
  emits: ['branch'],
  template: `<button
    data-testid="messages"
    :data-branch="showBranch"
    :data-source="artifactSource"
    @click="$emit('branch', 'm1')"
  />`,
}

async function mountPage(page: SharedSpaceChat | SharedSpaceItem | null) {
  view.value = page

  return await mountSuspended(SharePage, {
    global: { stubs: { ChatSharedMessages: MessagesStub } },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('/chats/shared/[share]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows a document of a colleague, and no copy to its author', async () => {
    const page: SharedSpaceItem = {
      kind: 'document',
      slug: 'share-1',
      title: 'Offer',
      organizationId: 3,
      authorName: 'Alice',
      isOwn: false,
      audience: 'organization',
      sharedAt: '2026-12-28T10:00:00.000Z',
      content: {
        kind: 'document',
        format: 'docx',
        version: 1,
        file: { storageKey: 'offer.docx', name: 'Offer.docx', size: 10 },
        spec: null,
      },
    }
    const wrapper = await mountPage(page)

    expect(wrapper.get(byId('space-item-title')).text()).toBe('Offer')
    expect(wrapper.get(byId('space-item-about')).text()).toContain('Alice')

    await wrapper.get(byId('space-item-copy')).trigger('click')
    expect(mocks.copy).toHaveBeenCalledWith('share-1')

    const own = await mountPage({ ...page, isOwn: true })

    expect(own.find(byId('space-item-copy')).exists()).toBe(false)
  })

  it('shows a colleague the chat and a private copy to go on', async () => {
    const wrapper = await mountPage(chatOf())

    expect(mocks.followSpace).toHaveBeenCalledWith(3)
    expect(wrapper.get(byId('space-share-title')).text()).toBe('Launch plan')
    expect(wrapper.get(byId('space-share-about')).text()).toContain('Alice')

    await wrapper.get(byId('space-share-copy')).trigger('click')
    expect(mocks.copy).toHaveBeenCalledWith('share-1')

    const messages = wrapper.get(byId('messages'))

    expect(messages.attributes('data-source')).toBe('space-share')
    expect(messages.attributes('data-branch')).toBe('true')
    await messages.trigger('click')
    expect(mocks.copy).toHaveBeenCalledWith('share-1', 'm1')
  })

  it('leads the author back to the chat', async () => {
    const wrapper = await mountPage(chatOf({ chatSlug: 'chat-1' }))

    expect(wrapper.get(byId('space-share-open-own')).attributes('href'))
      .toBe('/chats/chat-1')
    expect(wrapper.find(byId('space-share-copy')).exists()).toBe(false)
    expect(wrapper.get(byId('messages')).attributes('data-branch'))
      .toBe('false')
  })

  it('says the same for a closed and an unknown share', async () => {
    const wrapper = await mountPage(null)

    expect(wrapper.get(byId('space-share-not-found')).text())
      .toContain('This is not shared with you')
  })
})
