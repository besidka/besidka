import type { OwnerlessProject } from '#shared/types/project-sharing.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import OwnerlessProjectsCard
  from '../../../../app/components/Organization/OwnerlessProjectsCard.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  lazyFetch: vi.fn(),
  refresh: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('useSuccessMessage', () => vi.fn())
mockNuxtImport('withAdminStepUp', () => (action: () => unknown) => action())

const organization: OrganizationDetail = {
  id: '1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  seats: null,
  telemetryHost: null,
}

const hidden: OwnerlessProject = {
  id: 'project-1',
  name: null,
  audience: 'people',
  formerOwnerName: 'Bob',
  candidates: [{ userId: '3', name: 'Carol', email: 'carol@example.com' }],
}

async function mountCard(projects: OwnerlessProject[]) {
  mocks.lazyFetch.mockReturnValue({
    data: ref({ projects }),
    error: ref(null),
    refresh: mocks.refresh,
  })

  return await mountSuspended(OwnerlessProjectsCard, {
    props: { organization },
    global: {
      stubs: {
        UiCountdownButton: {
          props: ['text'],
          emits: ['confirm'],
          template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
        },
      },
    },
  })
}

describe('OrganizationOwnerlessProjectsCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('stays away while every project has an owner', async () => {
    const wrapper = await mountCard([])

    expect(wrapper.find('section').exists()).toBe(false)
  })

  it('names the next owner without the name of the project', async () => {
    const wrapper = await mountCard([hidden])

    expect(wrapper.text()).toContain('A project of Bob')
    expect(wrapper.text()).toContain('The name is hidden')

    await wrapper
      .get('[data-testid="organization-ownerless-owner-project-1"]')
      .setValue('3')
    await wrapper
      .get('[data-testid="organization-ownerless-save-project-1"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/organizations/acme/projects/project-1/owner',
      { method: 'POST', body: { userId: '3' } },
    )
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('offers only to delete a project that nobody can open', async () => {
    const wrapper = await mountCard([{ ...hidden, candidates: [] }])

    expect(wrapper.find('select').exists()).toBe(false)

    await wrapper
      .get('[data-testid="organization-ownerless-delete-project-1"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/organizations/acme/projects/project-1',
      { method: 'DELETE', body: undefined },
    )
  })
})
