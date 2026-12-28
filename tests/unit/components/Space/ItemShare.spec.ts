import type { SpaceItemSharing } from '#shared/types/space-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import ItemShare from '../../../../app/components/Space/ItemShare.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  confirm: vi.fn(),
}))
const view = shallowRef<SpaceItemSharing | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('useErrorMessage', () => vi.fn())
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

const PATH = '/api/v1/space-items/document/doc-1/share'
const bob = { id: '7', name: 'Bob', email: 'bob@example.com' }

type Share = NonNullable<SpaceItemSharing['share']>

function shareOf(overrides: Partial<Share> = {}): Share {
  return {
    slug: 'share-1',
    audience: 'people',
    projectId: null,
    sharedAt: '2026-12-28T10:00:00.000Z',
    version: 1,
    hasChanges: false,
    isOpen: true,
    holdsGoogleData: false,
    people: [bob],
    ...overrides,
  }
}

function sharingOf(
  overrides: Partial<SpaceItemSharing> = {},
): SpaceItemSharing {
  return {
    kind: 'document',
    title: 'Offer',
    organizationName: 'Acme',
    isOff: false,
    holdsGoogleData: false,
    version: 1,
    projects: [
      { id: 'project-1', name: 'Launch', isShared: true, canAdd: true },
      { id: 'project-2', name: 'Notes', isShared: false, canAdd: false },
    ],
    suggestedProjectId: 'project-2',
    addedItems: [],
    share: null,
    ...overrides,
  }
}

async function mountPanel(sharing: SpaceItemSharing | null) {
  view.value = sharing

  return await mountSuspended(ItemShare, {
    props: { item: { kind: 'document', id: 'doc-1', title: 'Offer' } },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Space/ItemShare', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('starts private and shares nothing without a choice', async () => {
    const wrapper = await mountPanel(sharingOf())
    const options = wrapper.findAll(`${byId('space-item-audience')} option`)

    expect(options.map(option => option.text())).toEqual([
      'Only you', 'People of a project', 'Chosen people', 'Everyone in Acme',
    ])
    expect(wrapper.text()).toContain('not even an owner')
    expect(wrapper.get<HTMLButtonElement>(byId('space-item-save'))
      .element.disabled).toBe(true)
    expect(wrapper.find(byId('space-item-stop')).exists()).toBe(false)
  })

  it('shares with the people of the chosen project', async () => {
    const wrapper = await mountPanel(sharingOf())

    await wrapper.get(byId('space-item-audience')).setValue('project')

    expect(wrapper.get<HTMLSelectElement>(byId('space-item-share-project'))
      .element.value).toBe('project-2')
    expect(wrapper.find(byId('space-item-project-private')).exists())
      .toBe(true)

    await wrapper.get(byId('space-item-share-project')).setValue('project-1')

    expect(wrapper.find(byId('space-item-project-private')).exists())
      .toBe(false)

    mocks.fetch.mockResolvedValue(sharingOf({
      share: shareOf({ audience: 'project', projectId: 'project-1' }),
    }))
    await wrapper.get(byId('space-item-save')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(PATH, {
      method: 'PUT',
      body: {
        audience: 'project',
        projectId: 'project-1',
        includeGoogleContent: false,
      },
    })
    expect(wrapper.get<HTMLButtonElement>(byId('space-item-save'))
      .element.disabled).toBe(true)

    await wrapper.get(byId('space-item-share-project')).setValue('project-2')

    expect(wrapper.get<HTMLButtonElement>(byId('space-item-save'))
      .element.disabled).toBe(false)
  })

  it('offers no project where there is none', async () => {
    const wrapper = await mountPanel(sharingOf({ projects: [] }))

    expect(wrapper.get(byId('space-item-audience')).text())
      .not.toContain('project')
  })

  it('updates only on press', async () => {
    const wrapper = await mountPanel(sharingOf({
      version: 2, share: shareOf({ hasChanges: true }),
    }))

    expect(wrapper.get(byId('space-item-state')).text())
      .toContain('Others see the older one until you update.')

    mocks.fetch.mockResolvedValue(sharingOf({
      version: 2, share: shareOf({ version: 2 }),
    }))
    await wrapper.get(byId('space-item-update')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${PATH}/update`, {
      method: 'POST', body: { includeGoogleContent: false },
    })
    expect(wrapper.find(byId('space-item-update')).exists()).toBe(false)
  })

  it('says that the shared version was deleted', async () => {
    const wrapper = await mountPanel(sharingOf({
      share: shareOf({ hasChanges: true, isOpen: false }),
    }))

    expect(wrapper.get(byId('space-item-state')).text())
      .toContain('The shared version was deleted')
  })

  it('waits for the confirmation of Google data', async () => {
    const wrapper = await mountPanel(sharingOf({ holdsGoogleData: true }))

    await wrapper.get(byId('space-item-audience')).setValue('organization')

    const save = wrapper.get<HTMLButtonElement>(byId('space-item-save'))

    expect(wrapper.get(byId('space-item-google')).text())
      .toContain('Google Drive')
    expect(save.element.disabled).toBe(true)

    await wrapper.get(byId('space-item-google-opt-in')).setValue(true)

    expect(save.element.disabled).toBe(false)
  })

  it('asks about Google data only for a wider choice', async () => {
    const wrapper = await mountPanel(sharingOf({
      holdsGoogleData: true,
      share: shareOf({ audience: 'organization', holdsGoogleData: true }),
    }))
    const isSaveDisabled = () => {
      return wrapper.get<HTMLButtonElement>(byId('space-item-save'))
        .element.disabled
    }

    expect(isSaveDisabled()).toBe(true)

    await wrapper.get(byId('space-item-audience')).setValue('project')

    expect(isSaveDisabled()).toBe(false)
  })

  it('only stops while the organization has sharing off', async () => {
    const wrapper = await mountPanel(sharingOf({
      isOff: true, share: shareOf({ hasChanges: true }),
    }))
    const isDisabled = (id: string) => {
      return wrapper.get<HTMLButtonElement>(byId(id)).element.disabled
    }

    expect(isDisabled('space-item-save')).toBe(true)
    expect(isDisabled('space-item-update')).toBe(true)
    expect(isDisabled('space-item-stop')).toBe(false)

    mocks.confirm.mockResolvedValueOnce(true)
    mocks.fetch.mockResolvedValue(sharingOf({ isOff: true }))
    await wrapper.get(byId('space-item-stop')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(PATH, { method: 'DELETE' })
  })
})
