import type {
  ProjectPerson,
  ProjectSharing,
} from '#shared/types/project-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import SharingCard from '../../../../app/components/Projects/SharingCard.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  confirm: vi.fn(),
  errorMessage: vi.fn(),
}))
const view = shallowRef<ProjectSharing | null>(null)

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

const bob: ProjectPerson = {
  id: '7',
  name: 'Bob',
  email: 'bob@example.com',
  role: 'use',
  isYou: false,
}

function sharingOf(overrides: Partial<ProjectSharing> = {}): ProjectSharing {
  return {
    role: 'owner',
    organizationName: 'Acme',
    ownerName: 'Alice',
    audience: 'people',
    everyoneRole: 'use',
    isOff: false,
    people: [bob],
    filesCount: 0,
    hasGivenFiles: true,
    ...overrides,
  }
}

const CountdownStub = {
  props: ['text', 'disabled'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

async function mountCard(sharing: ProjectSharing | null) {
  view.value = sharing

  return await mountSuspended(SharingCard, {
    props: { projectId: 'project-1', projectName: 'Launch' },
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Projects/SharingCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('says that chats stay private, also in a private project', async () => {
    const wrapper = await mountCard(sharingOf({ audience: null, people: [] }))

    expect(wrapper.get(byId('project-sharing-privacy')).text())
      .toContain('Chats stay private')
    expect(wrapper.find(byId('project-sharing-add')).exists()).toBe(false)
    expect(wrapper.find(byId('project-sharing-limits')).exists()).toBe(false)
  })

  it('shares a private project without a question', async () => {
    const wrapper = await mountCard(sharingOf({ audience: null, people: [] }))

    mocks.fetch.mockResolvedValue(sharingOf({ people: [] }))
    await wrapper.get(byId('project-sharing-audience')).setValue('people')
    await flushPromises()

    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/projects/project-1/sharing',
      { method: 'PATCH', body: { audience: 'people', givesFiles: false } },
    )
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.emitted('shared')).toHaveLength(1)
    expect(wrapper.find(byId('project-sharing-add')).exists()).toBe(true)
  })

  it('offers no notes when a shared project opens to more people',
    async () => {
      const wrapper = await mountCard(sharingOf())

      mocks.fetch.mockResolvedValue(sharingOf({ audience: 'organization' }))
      await wrapper.get(byId('project-sharing-audience'))
        .setValue('organization')
      await flushPromises()

      expect(wrapper.emitted('changed')).toHaveLength(1)
      expect(wrapper.emitted('shared')).toBeUndefined()
    })

  it('says that the files are given away before the first sharing', async () => {
    const wrapper = await mountCard(sharingOf({
      audience: null, people: [], filesCount: 0, hasGivenFiles: false,
    }))
    const select = wrapper.get(byId('project-sharing-audience'))

    mocks.refresh.mockImplementation(async () => {
      view.value = sharingOf({
        audience: null, people: [], filesCount: 2, hasGivenFiles: false,
      })
    })
    mocks.confirm.mockResolvedValueOnce(null)
    await select.setValue('people')
    await flushPromises()

    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Share Launch and give away its files?',
      subtitle: expect.stringContaining('Its 2 files and notes go to Acme.'),
      actions: ['Share'],
    }))
    expect(mocks.confirm.mock.lastCall![0].subtitle).toContain(
      'A file that you also use in your chats or other projects stays yours, '
      + 'and the project gets a copy.',
    )
    expect(mocks.fetch).not.toHaveBeenCalled()
    expect((select.element as HTMLSelectElement).value).toBe('')

    mocks.confirm.mockResolvedValueOnce('Share')
    mocks.fetch.mockResolvedValue(sharingOf({ filesCount: 2 }))
    await select.setValue('people')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/projects/project-1/sharing',
      { method: 'PATCH', body: { audience: 'people', givesFiles: true } },
    )
    expect(wrapper.get(byId('project-sharing-limits')).text())
      .toContain('The files and notes belong to Acme')
  })

  it('says whose the files are in a project that is private again', async () => {
    const wrapper = await mountCard(sharingOf({ audience: null, people: [] }))

    expect(wrapper.get(byId('project-sharing-given')).text())
      .toContain('belong to Acme, also while only you can open it')
  })

  it('asks before others lose access and keeps the choice when canceled',
    async () => {
      const wrapper = await mountCard(sharingOf())
      const select = wrapper.get(byId('project-sharing-audience'))

      mocks.confirm.mockResolvedValue(null)
      await select.setValue('')
      await flushPromises()

      expect(mocks.confirm).toHaveBeenCalledTimes(1)
      expect(mocks.fetch).not.toHaveBeenCalled()
      expect((select.element as HTMLSelectElement).value).toBe('people')
    })

  it('adds, changes and removes a person', async () => {
    const wrapper = await mountCard(sharingOf())

    mocks.fetch.mockResolvedValue(sharingOf())
    await wrapper.get(byId('project-sharing-add-email'))
      .setValue('carol@example.com')
    await wrapper.get(byId('project-sharing-add-role')).setValue('edit')
    await wrapper.get(byId('project-sharing-add')).trigger('submit')
    await flushPromises()
    await wrapper.get(byId('project-person-role-7')).setValue('edit')
    await flushPromises()
    await wrapper.get(byId('project-person-remove-7')).trigger('click')
    await flushPromises()

    expect(mocks.fetch.mock.calls).toEqual([
      ['/api/v1/projects/project-1/sharing/people', {
        method: 'POST',
        body: { email: 'carol@example.com', role: 'edit' },
      }],
      ['/api/v1/projects/project-1/sharing/people/7', {
        method: 'PATCH',
        body: { role: 'edit' },
      }],
      ['/api/v1/projects/project-1/sharing/people/7', { method: 'DELETE' }],
    ])
  })

  it('keeps the address when the person was not added', async () => {
    const wrapper = await mountCard(sharingOf())
    const input = wrapper.get(byId('project-sharing-add-email'))

    mocks.fetch.mockRejectedValue(new Error('No member'))
    await input.setValue('eve@example.com')
    await wrapper.get(byId('project-sharing-add')).trigger('submit')
    await flushPromises()

    expect(mocks.errorMessage).toHaveBeenCalledTimes(1)
    expect((input.element as HTMLInputElement).value).toBe('eve@example.com')
  })

  it('lets a person with Can edit manage people, but not the audience or '
    + 'the owner', async () => {
    const wrapper = await mountCard(sharingOf({
      role: 'edit',
      people: [bob, { ...bob, id: '8', role: 'edit', isYou: true }],
    }))

    expect(wrapper.find(byId('project-sharing-audience')).exists()).toBe(false)
    expect(wrapper.find(byId('project-person-owner-7')).exists()).toBe(false)
    expect(wrapper.find(byId('project-person-remove-7')).exists()).toBe(true)
    expect(wrapper.find(byId('project-person-remove-8')).exists()).toBe(false)
    expect(wrapper.find(byId('project-sharing-leave')).exists()).toBe(true)
  })

  it('shows a person with Can use only the owner, and lets them leave',
    async () => {
      const wrapper = await mountCard(sharingOf({ role: 'use', people: [] }))

      expect(wrapper.get(byId('project-sharing-summary')).text())
        .toBe('Alice shares this project with chosen people.')
      expect(wrapper.find(byId('project-sharing-add')).exists()).toBe(false)

      mocks.fetch.mockResolvedValue({ isYou: true })
      await wrapper.get(byId('project-sharing-leave')).trigger('click')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/projects/project-1/sharing/people/me',
        { method: 'DELETE' },
      )
      expect(mocks.refresh).not.toHaveBeenCalled()
      expect(wrapper.emitted('left')).toHaveLength(1)
    })

  it('offers no way out of a project that everyone can use', async () => {
    const wrapper = await mountCard(sharingOf({
      role: 'use',
      audience: 'organization',
      people: [],
    }))

    expect(wrapper.get(byId('project-sharing-summary')).text())
      .toContain('everyone in Acme')
    expect(wrapper.find(byId('project-sharing-leave')).exists()).toBe(false)
  })

  it('hands the project over after a question', async () => {
    const wrapper = await mountCard(sharingOf())

    mocks.confirm.mockResolvedValue({ action: 'Make owner' })
    mocks.fetch.mockResolvedValue(sharingOf({ role: 'edit' }))
    await wrapper.get(byId('project-person-owner-7')).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/projects/project-1/sharing/owner',
      { method: 'POST', body: { personId: '7' } },
    )
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('lets the owner only stop sharing while it is off', async () => {
    const wrapper = await mountCard(sharingOf({ isOff: true }))
    const options = wrapper.findAll(`${byId('project-sharing-audience')} option`)

    expect(wrapper.get(byId('project-sharing-off')).text()).toContain('Acme')
    expect(options.map(option => option.attributes('disabled') !== undefined))
      .toEqual([false, true, true])
    expect(wrapper.get(byId('project-sharing-add-submit'))
      .attributes('disabled')).toBeDefined()
  })

  it('offers to load again after an error', async () => {
    const wrapper = await mountCard(null)

    await wrapper.get('[role="alert"] button').trigger('click')

    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })
})
