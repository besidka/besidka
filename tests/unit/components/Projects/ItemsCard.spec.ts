import type {
  ProjectItem,
  ProjectItemList,
} from '#shared/types/space-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import ItemsCard from '../../../../app/components/Projects/ItemsCard.vue'

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), refresh: vi.fn() }))
const list = shallowRef<ProjectItemList | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => vi.fn())
mockNuxtImport('useSuccessMessage', () => vi.fn())
mockNuxtImport('useLegalConsent', () => {
  return () => ({ handleConsentError: async () => false })
})
mockNuxtImport('useLazyFetch', () => {
  return () => ({
    data: list, status: shallowRef('success'), refresh: mocks.refresh,
  })
})

enableAutoUnmount(afterEach)

const CountdownStub = {
  props: ['text', 'disabled'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

function itemOf(overrides: Partial<ProjectItem> = {}): ProjectItem {
  return {
    id: 'item-1',
    kind: 'document',
    format: 'docx',
    title: 'Offer',
    revision: 2,
    size: 10,
    addedByName: 'Alice',
    changedByName: 'Bob',
    updatedAt: '2026-12-28T10:00:00.000Z',
    isTakenDown: false,
    ...overrides,
  }
}

async function mountCard(value: ProjectItemList) {
  list.value = value

  return await mountSuspended(ItemsCard, {
    props: { projectId: 'project-1' },
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Projects/ItemsCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('stays away from a project without items', async () => {
    const wrapper = await mountCard({ items: [], canChange: true })

    expect(wrapper.find(byId('project-items')).exists()).toBe(false)
  })

  it('links to the item and deletes it for people who can edit', async () => {
    const wrapper = await mountCard({ items: [itemOf()], canChange: true })

    expect(wrapper.get(byId('project-item-open')).attributes('href'))
      .toBe('/chats/projects/items/item-1')
    expect(wrapper.get(byId('project-item-item-1')).text()).toContain('v2')

    mocks.fetch.mockResolvedValue({ items: [], canChange: true })
    await wrapper.get(byId('project-item-delete')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/project-items/item-1', { method: 'DELETE' },
    )
    expect(wrapper.find(byId('project-items')).exists()).toBe(false)
  })

  it('has no delete for people who only read', async () => {
    const wrapper = await mountCard({ items: [itemOf()], canChange: false })

    expect(wrapper.find(byId('project-item-delete')).exists()).toBe(false)
  })

  it('does not open what the site took down', async () => {
    const wrapper = await mountCard({
      items: [itemOf({ isTakenDown: true })], canChange: true,
    })

    expect(wrapper.find(byId('project-item-open')).exists()).toBe(false)
    expect(wrapper.find(byId('project-item-taken-down')).exists()).toBe(true)
    expect(wrapper.find(byId('project-item-delete')).exists()).toBe(true)
  })
})
