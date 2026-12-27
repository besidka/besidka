import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import SidebarSpace from '../../../../app/components/Sidebar/Space.vue'
import SpaceBadge from '../../../../app/components/Space/Badge.vue'
import SpaceKeysNotice from '../../../../app/components/Space/KeysNotice.vue'
import SpaceMark from '../../../../app/components/Space/Mark.vue'
import SpaceModal from '../../../../app/components/Space/Modal.client.vue'

const acme = { id: '3', name: 'Acme', logoUrl: null }

const mocks = vi.hoisted(() => ({ switchSpace: vi.fn() }))
const spaceId = ref<string | null>(null)
const isOpen = ref<boolean>(false)

mockNuxtImport('useSpace', () => () => {
  const organization = computed(() => spaceId.value ? acme : null)

  return {
    spaces: ref([acme]),
    organization,
    spaceName: computed(() => organization.value?.name ?? 'Personal'),
    isSwitching: ref(false),
    switchSpace: mocks.switchSpace,
  }
})
mockNuxtImport('useSpaceModal', () => () => ({ isOpen }))

enableAutoUnmount(afterEach)

function option(id: string): HTMLButtonElement {
  return document.querySelector(`[data-testid="space-option-${id}"]`)!
}

describe('space components', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    spaceId.value = null
    isOpen.value = false
  })

  it.each([
    ['sidebar button', SidebarSpace, 'sidebar-space'],
    ['badge', SpaceBadge, 'space-badge'],
  ])('opens the list of spaces from the %s', async (_name, component, id) => {
    const wrapper = await mountSuspended(component)
    const button = wrapper.find(`[data-testid="${id}"]`)

    expect(button.html()).toContain('Personal')

    spaceId.value = '3'
    await nextTick()

    expect(wrapper.html()).toContain('Acme')

    await button.trigger('click')

    expect(isOpen.value).toBe(true)
  })

  it('marks the current space and changes to another one', async () => {
    await mountSuspended(SpaceModal, { attachTo: document.body })

    expect(option('personal').getAttribute('aria-current')).toBe('true')
    expect(option('3').getAttribute('aria-current')).toBeNull()

    option('3').click()
    await flushPromises()

    expect(mocks.switchSpace).toHaveBeenCalledWith('3')
  })

  it('only closes the list for the current space', async () => {
    isOpen.value = true
    await mountSuspended(SpaceModal, { attachTo: document.body })
    option('personal').click()
    await flushPromises()

    expect(mocks.switchSpace).not.toHaveBeenCalled()
    expect(isOpen.value).toBe(false)
  })

  it('explains the missing keys only in an organization', async () => {
    const wrapper = await mountSuspended(SpaceKeysNotice)

    expect(wrapper.find('[data-testid="space-keys-notice"]').exists())
      .toBe(false)

    spaceId.value = '3'
    await nextTick()

    expect(wrapper.text()).toContain('Acme has no API keys yet')

    await wrapper.find('[data-testid="space-keys-notice-switch"]')
      .trigger('click')

    expect(mocks.switchSpace).toHaveBeenCalledWith(null)
  })

  it('shows an icon when the logo does not load', async () => {
    const wrapper = await mountSuspended(SpaceMark, {
      props: { logoUrl: '/logo.webp', isPersonal: false },
    })

    expect(wrapper.find('img').exists()).toBe(true)

    await wrapper.find('img').trigger('error')

    expect(wrapper.find('img').exists()).toBe(false)
  })
})
