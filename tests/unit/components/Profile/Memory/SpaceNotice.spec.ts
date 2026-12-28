import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import SpaceNotice from '../../../../../app/components/Profile/Memory/SpaceNotice.vue'

const hasSpaces = shallowRef<boolean>(true)
const isOpen = shallowRef<boolean>(false)
const organization = shallowRef<{ name: string } | null>(null)

mockNuxtImport('useSpace', () => () => ({ hasSpaces }))
mockNuxtImport('useSpaceModal', () => () => ({ isOpen }))
mockNuxtImport('useMemorySpace', () => () => ({ organization }))

enableAutoUnmount(afterEach)

describe('Profile/Memory/SpaceNotice', () => {
  it('says whose memory the page shows', async () => {
    const wrapper = await mountSuspended(SpaceNotice)

    expect(wrapper.text()).toContain('This is your personal memory')

    organization.value = { name: 'Acme' }
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('This is your memory in Acme')
    expect(wrapper.text()).toContain('not even the owners and admins')

    await wrapper.get('[data-testid="memory-space-change"]').trigger('click')
    expect(isOpen.value).toBe(true)
  })

  it('is not there for a person without an organization', async () => {
    hasSpaces.value = false

    const wrapper = await mountSuspended(SpaceNotice)

    expect(wrapper.find('[data-testid="memory-space-notice"]').exists())
      .toBe(false)
  })
})
