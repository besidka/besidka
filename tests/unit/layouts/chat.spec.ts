import { nextTick } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import ChatLayout from '../../../app/layouts/chat.vue'

const { maybeShowProactivelyMock } = vi.hoisted(() => ({
  maybeShowProactivelyMock: vi.fn(),
}))

mockNuxtImport('useNotificationPrompt', () => {
  return () => ({
    isVisible: { value: false },
    dismiss: vi.fn(),
    enable: vi.fn(),
    maybeShowProactively: maybeShowProactivelyMock,
  })
})

describe('chat layout', () => {
  it('proactively checks the notification prompt on mount', async () => {
    maybeShowProactivelyMock.mockClear()

    const stubs = {
      NuxtPage: true,
    }

    await mountSuspended(ChatLayout, { global: { stubs } })
    await nextTick()

    expect(maybeShowProactivelyMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    'LegalChangeNotice',
    'FreeModelsBanner',
  ])('mounts %s above the page', async (name) => {
    const stubs = {
      NuxtPage: true,
      [name]: {
        template: '<div data-testid="banner-stub"/>',
      },
    }

    const wrapper = await mountSuspended(ChatLayout, { global: { stubs } })

    await flushPromises()

    expect(wrapper.find('[data-testid="banner-stub"]').exists()).toBe(true)
  })
})
