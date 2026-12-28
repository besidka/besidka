import type {
  ProjectItem,
  ProjectItemList,
  SpaceItemSharing,
} from '#shared/types/space-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import ItemAdd from '../../../../app/components/Space/ItemAdd.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
}))
const sharing = shallowRef<SpaceItemSharing | null>(null)
const list = shallowRef<ProjectItemList | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => vi.fn())
mockNuxtImport('useSuccessMessage', () => vi.fn())
mockNuxtImport('useLegalConsent', () => {
  return () => ({ handleConsentError: async () => false })
})
mockNuxtImport('useLazyFetch', () => {
  return (url: () => string) => ({
    data: url().includes('/items') && !url().includes('space-items')
      ? list
      : sharing,
    status: shallowRef('success'),
    refresh: mocks.refresh,
  })
})

enableAutoUnmount(afterEach)

function itemOf(overrides: Partial<ProjectItem> = {}): ProjectItem {
  return {
    id: 'item-1',
    kind: 'artifact',
    format: 'html',
    title: 'Calculator',
    revision: 1,
    size: 10,
    addedByName: 'Alice',
    changedByName: 'Alice',
    updatedAt: '2026-12-28T10:00:00.000Z',
    isTakenDown: false,
    ...overrides,
  }
}

function sharingOf(
  overrides: Partial<SpaceItemSharing> = {},
): SpaceItemSharing {
  return {
    kind: 'artifact',
    title: 'Calculator',
    organizationName: 'Acme',
    isOff: false,
    holdsGoogleData: false,
    version: 2,
    projects: [
      { id: 'project-1', name: 'Launch', isShared: true, canAdd: true },
      { id: 'project-2', name: 'Read only', isShared: true, canAdd: false },
      { id: 'project-3', name: 'Sales', isShared: true, canAdd: true },
    ],
    suggestedProjectId: 'project-3',
    addedItems: [],
    share: null,
    ...overrides,
  }
}

async function mountPanel() {
  return await mountSuspended(ItemAdd, {
    props: { item: { kind: 'artifact', id: 'art-1', title: 'Calculator' } },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Space/ItemAdd', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sharing.value = sharingOf()
    list.value = { items: [], canChange: true }
  })

  it('loads the items of the first project at once', async () => {
    await mountPanel()

    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('offers only projects that the person can change', async () => {
    const wrapper = await mountPanel()
    const select = wrapper.get<HTMLSelectElement>(
      byId('space-item-add-project'),
    )

    expect(select.findAll('option').map(option => option.text()))
      .toEqual(['Launch', 'Sales'])
    expect(select.element.value).toBe('project-3')
    expect(wrapper.find(byId('space-item-add-replaces')).exists()).toBe(false)
  })

  it('says that it gives a copy to the organization', async () => {
    const wrapper = await mountPanel()
    const note = wrapper.get(byId('space-item-add-note')).text()

    expect(note).toContain('You give a copy to Acme')
    expect(note).toContain('It stays in the project if you leave')
  })

  it('adds a new item', async () => {
    const wrapper = await mountPanel()

    mocks.fetch.mockResolvedValue({ items: [itemOf()], canChange: true })
    await wrapper.get(byId('space-item-add-submit')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/projects/project-3/items',
      { method: 'POST', body: { kind: 'artifact', id: 'art-1' } },
    )
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('suggests a new version of what was added before', async () => {
    sharing.value = sharingOf({
      addedItems: [{ projectId: 'project-3', itemId: 'item-1' }],
    })
    list.value = {
      items: [
        itemOf({ id: 'item-9', title: 'Other' }),
        itemOf(),
        itemOf({ id: 'item-2', kind: 'document', format: 'pdf' }),
      ],
      canChange: true,
    }

    const wrapper = await mountPanel()
    const select = wrapper.get<HTMLSelectElement>(
      byId('space-item-add-replaces'),
    )

    expect(select.findAll('option')).toHaveLength(3)
    expect(select.element.value).toBe('item-1')

    mocks.fetch.mockResolvedValue(list.value)
    await wrapper.get(byId('space-item-add-submit')).trigger('click')
    await flushPromises()

    expect(mocks.fetch.mock.lastCall![1].body.replaces).toBe('item-1')
  })

  it.each([
    ['Google content', { holdsGoogleData: true }, 'space-item-add-google'],
    ['no project', { projects: [] }, 'space-item-add-empty'],
    ['sharing turned off', { isOff: true }, null],
  ])('adds nothing with %s', async (_, overrides, notice) => {
    sharing.value = sharingOf(overrides)

    const wrapper = await mountPanel()

    expect(wrapper.get<HTMLButtonElement>(byId('space-item-add-submit'))
      .element.disabled).toBe(true)
    expect(wrapper.find(byId('space-item-add-project')).exists()).toBe(false)

    if (notice) {
      expect(wrapper.find(byId(notice)).exists()).toBe(true)
    }
  })
})
