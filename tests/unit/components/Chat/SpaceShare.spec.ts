import type { ChatSpaceSharing } from '#shared/types/space-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import SpaceShare from '../../../../app/components/Chat/SpaceShare.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  confirm: vi.fn(),
  errorMessage: vi.fn(),
}))
const view = shallowRef<ChatSpaceSharing | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('useSuccessMessage', () => vi.fn())
mockNuxtImport('useLegalConsent', () => {
  return () => ({ handleConsentError: async () => false })
})
mockNuxtImport('useLazyFetch', () => {
  return () => ({
    data: view,
    status: shallowRef(view.value ? 'success' : 'error'),
    refresh: mocks.refresh,
  })
})

enableAutoUnmount(afterEach)

const PATH = '/api/v1/chats/chat-1/space-share'
const bob = { id: '7', name: 'Bob', email: 'bob@example.com' }

type Share = NonNullable<ChatSpaceSharing['share']>

function shareOf(overrides: Partial<Share> = {}): Share {
  return {
    slug: 'share-1',
    audience: 'people',
    showFiles: false,
    sharedAt: '2026-12-28T10:00:00.000Z',
    newMessagesCount: 0,
    hasChanges: false,
    holdsGoogleData: false,
    people: [bob],
    ...overrides,
  }
}

function sharingOf(
  overrides: Partial<ChatSpaceSharing> = {},
): ChatSpaceSharing {
  return {
    organizationName: 'Acme',
    project: { id: 'project-1', name: 'Launch' },
    isOff: false,
    hasFiles: false,
    usedConnector: false,
    holdsGoogleData: false,
    googleItems: [],
    share: null,
    ...overrides,
  }
}

const CountdownStub = {
  props: ['text', 'disabled'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

async function mountPanel(sharing: ChatSpaceSharing | null) {
  view.value = sharing

  return await mountSuspended(SpaceShare, {
    props: { chatSlug: 'chat-1' },
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Chat/SpaceShare', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('starts private and shares nothing without a choice', async () => {
    const wrapper = await mountPanel(sharingOf())
    const options = wrapper.findAll(`${byId('space-share-audience')} option`)

    expect(options.map(option => option.text())).toEqual([
      'Only you', 'People of Launch', 'Chosen people', 'Everyone in Acme',
    ])
    expect(wrapper.get(byId('space-share-save')).attributes())
      .toHaveProperty('disabled')
    expect(wrapper.find(byId('space-share-stop')).exists()).toBe(false)
    expect(wrapper.find(byId('space-share-link')).exists()).toBe(false)
  })

  it('offers no project for a chat outside a project', async () => {
    const wrapper = await mountPanel(sharingOf({ project: null }))

    expect(wrapper.get(byId('space-share-audience')).text())
      .not.toContain('People of')
  })

  it('shares with everyone and shows the link', async () => {
    const wrapper = await mountPanel(sharingOf())

    mocks.fetch.mockResolvedValue(sharingOf({
      share: shareOf({ audience: 'organization', people: [] }),
    }))
    await wrapper.get(byId('space-share-audience')).setValue('organization')
    await wrapper.get(byId('space-share-save')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(PATH, {
      method: 'PUT',
      body: {
        audience: 'organization',
        showFiles: false,
        includeGoogleContent: false,
      },
    })
    expect(wrapper.get<HTMLInputElement>(byId('space-share-link')).element.value)
      .toContain('/chats/shared/share-1')
    expect(wrapper.get(byId('space-share-save')).text()).toBe('Save')
  })

  it('shares with the first chosen person', async () => {
    const wrapper = await mountPanel(sharingOf())

    await wrapper.get(byId('space-share-audience')).setValue('people')

    expect(wrapper.get(byId('space-share-save')).attributes())
      .toHaveProperty('disabled')

    mocks.fetch.mockResolvedValue(sharingOf({ share: shareOf() }))
    await wrapper.get(byId('space-share-add-email')).setValue(bob.email)
    await wrapper.get(byId('space-share-add')).trigger('submit')
    await flushPromises()

    expect(mocks.fetch.mock.lastCall![1].body).toMatchObject({
      audience: 'people', email: bob.email,
    })
    expect(wrapper.get(byId('space-share-people')).text()).toContain('Bob')
  })

  it('removes a person and stays on the chosen people', async () => {
    const wrapper = await mountPanel(sharingOf({
      share: shareOf({ audience: 'organization' }),
    }))

    await wrapper.get(byId('space-share-audience')).setValue('people')
    mocks.fetch.mockResolvedValue(sharingOf({
      share: shareOf({ audience: 'organization', people: [] }),
    }))
    await wrapper.get(byId('space-share-person-remove-7')).trigger('click')
    await flushPromises()

    expect(mocks.fetch)
      .toHaveBeenCalledWith(`${PATH}/people/7`, { method: 'DELETE' })
    expect(wrapper.find(byId('space-share-add')).exists()).toBe(true)
  })

  it('says how many messages are new, and updates only on press', async () => {
    const wrapper = await mountPanel(sharingOf({
      share: shareOf({ newMessagesCount: 2, hasChanges: true }),
    }))

    expect(wrapper.get(byId('space-share-state')).text())
      .toContain('2 new messages stay private until you update.')

    mocks.fetch.mockResolvedValue(sharingOf({ share: shareOf() }))
    await wrapper.get(byId('space-share-update')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${PATH}/update`, {
      method: 'POST', body: { includeGoogleContent: false },
    })
    expect(wrapper.find(byId('space-share-update')).exists()).toBe(false)
  })

  it('names Google data and waits for its confirmation', async () => {
    const wrapper = await mountPanel(sharingOf({
      holdsGoogleData: true, googleItems: ['Budget 2027'],
    }))

    expect(wrapper.find(byId('space-share-google')).exists()).toBe(false)

    await wrapper.get(byId('space-share-audience')).setValue('organization')

    const save = wrapper.get<HTMLButtonElement>(byId('space-share-save'))

    expect(wrapper.get(byId('space-share-google-items')).text())
      .toContain('Budget 2027')
    expect(save.element.disabled).toBe(true)

    await wrapper.get(byId('space-share-google-opt-in')).setValue(true)

    expect(save.element.disabled).toBe(false)

    mocks.fetch.mockResolvedValue(sharingOf({
      holdsGoogleData: true,
      share: shareOf({ holdsGoogleData: true, hasChanges: true }),
    }))
    await save.trigger('click')
    await flushPromises()

    expect(mocks.fetch.mock.lastCall![1].body.includeGoogleContent).toBe(true)
    expect(wrapper.get<HTMLButtonElement>(byId('space-share-update'))
      .element.disabled).toBe(true)
  })

  it('stops only after a question', async () => {
    const wrapper = await mountPanel(sharingOf({ share: shareOf() }))

    mocks.confirm.mockResolvedValueOnce(null)
    await wrapper.get(byId('space-share-stop')).trigger('click')
    await flushPromises()
    expect(mocks.fetch).not.toHaveBeenCalled()

    mocks.confirm.mockResolvedValueOnce(true)
    mocks.fetch.mockResolvedValue(sharingOf())
    await wrapper.get(byId('space-share-stop')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(PATH, { method: 'DELETE' })
    expect(wrapper.get<HTMLSelectElement>(byId('space-share-audience'))
      .element.value).toBe('')
  })

  it('only stops while the organization has sharing off', async () => {
    const wrapper = await mountPanel(sharingOf({
      isOff: true, share: shareOf({ hasChanges: true }),
    }))
    const isDisabled = (id: string) => {
      return wrapper.get<HTMLButtonElement>(byId(id)).element.disabled
    }

    expect(wrapper.find(byId('space-share-off')).exists()).toBe(true)
    expect(isDisabled('space-share-save')).toBe(true)
    expect(isDisabled('space-share-update')).toBe(true)
    expect(isDisabled('space-share-add-submit')).toBe(true)
    expect(isDisabled('space-share-stop')).toBe(false)
  })

  it('can try again after a failure', async () => {
    const wrapper = await mountPanel(null)

    await wrapper.get('[role="alert"] button').trigger('click')

    expect(mocks.refresh).toHaveBeenCalledOnce()
  })
})
