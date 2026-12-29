import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SidebarDevelopment from '../../../../app/components/Sidebar/Development.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  isChatPage: false,
  isAdmin: false,
  showPinToggle: true,
  sidebarPinned: false,
  setSidebarPinned: vi.fn(),
  expandCookieSettings: vi.fn(),
  loggedIn: true,
  feedbackEnabled: false,
  activeFeatures: [] as string[],
  openFeedback: vi.fn(),
}))

mockNuxtImport('useAuth', () => {
  return () => ({ loggedIn: ref(mocks.loggedIn) })
})

mockNuxtImport('useFeature', () => {
  return (key: string) => {
    return ref(key === 'feedback'
      ? { enabled: mocks.feedbackEnabled }
      : { active: mocks.activeFeatures.includes(key) })
  }
})

mockNuxtImport('useFeedbackModal', () => {
  return () => ({ open: mocks.openFeedback })
})

mockNuxtImport('useChatRoute', () => {
  return () => ({ isChatPage: ref(mocks.isChatPage) })
})

mockNuxtImport('useIsAdmin', () => {
  return () => ref(mocks.isAdmin)
})

mockNuxtImport('useSidebarPinToggle', () => {
  return () => ({ showPinToggle: ref(mocks.showPinToggle) })
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    sidebarPinned: ref(mocks.sidebarPinned),
    setSidebarPinned: mocks.setSidebarPinned,
  })
})

mockNuxtImport('useCookieConsentUi', () => {
  return () => ({ expand: mocks.expandCookieSettings })
})

const submenuStub = {
  template: `<div>
    <slot name="trigger" /><slot /><slot name="footer" />
  </div>`,
}

const MORE = '[data-testid="sidebar-more-features"]'
const HOME = '[data-testid="sidebar-home"]'
const PIN = '[data-testid="sidebar-pin"]'
const COOKIES = '[data-testid="cookies-trigger-menu"]'

function mountDevelopment() {
  return mountSuspended(SidebarDevelopment, {
    global: {
      stubs: {
        LazySidebarSubmenu: submenuStub,
        SidebarSubmenu: submenuStub,
      },
    },
  })
}

function getRows(wrapper: Awaited<ReturnType<typeof mountDevelopment>>) {
  return wrapper.findAll('a[to], button').map((row) => {
    return row.text()
  })
}

describe('Sidebar/Development more menu', () => {
  beforeEach(() => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
      return {
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as MediaQueryList
    })
    mocks.isChatPage = false
    mocks.isAdmin = false
    mocks.activeFeatures = []
    mocks.showPinToggle = true
    mocks.sidebarPinned = false
    mocks.setSidebarPinned.mockReset()
    mocks.expandCookieSettings.mockReset()
    mocks.loggedIn = true
    mocks.feedbackEnabled = false
    mocks.openFeedback.mockReset()
  })

  it('renders the more trigger', async () => {
    const wrapper = await mountDevelopment()

    expect(wrapper.get(MORE).attributes('aria-label'))
      .toBe('More Features')
  })

  it('names every page of the library with its feature', async () => {
    const few = await mountDevelopment()

    expect(getRows(few)).toEqual([
      'Chat history', 'Projects', 'Shared', 'Pin', 'Cookie settings',
    ])

    few.unmount()
    mocks.activeFeatures = ['artifacts', 'documents', 'skills', 'connectors']
    mocks.isAdmin = true
    mocks.feedbackEnabled = true

    const all = await mountDevelopment()

    expect(getRows(all)).toEqual([
      'Chat history', 'Projects', 'Artifacts', 'Documents', 'Skills',
      'Connectors', 'Shared', 'Admin', 'Pin', 'Cookie settings', 'Feedback',
    ])
    expect(all.get('[data-testid="sidebar-admin"]').attributes('to'))
      .toBe('/admin')
  })

  it('holds Home in an open chat, where the Chat button takes its place',
    async () => {
      const elsewhere = await mountDevelopment()

      expect(elsewhere.find(HOME).exists()).toBe(false)

      elsewhere.unmount()
      mocks.isChatPage = true

      const chat = await mountDevelopment()

      expect(chat.get(HOME).attributes('to')).toBe('/')
      expect(chat.get(HOME).text()).toBe('Home')
    })

  it('pins the sidebar when the pill can hide', async () => {
    const wrapper = await mountDevelopment()

    expect(wrapper.get(PIN).text()).toBe('Pin')

    await wrapper.get(PIN).trigger('click')

    expect(mocks.setSidebarPinned).toHaveBeenCalledWith(true)
  })

  it('unpins a pinned sidebar', async () => {
    mocks.sidebarPinned = true

    const wrapper = await mountDevelopment()

    expect(wrapper.get(PIN).text()).toBe('Unpin')

    await wrapper.get(PIN).trigger('click')

    expect(mocks.setSidebarPinned).toHaveBeenCalledWith(false)
  })

  it('hides pin sidebar where the pill never hides', async () => {
    mocks.showPinToggle = false

    const wrapper = await mountDevelopment()

    expect(wrapper.find(PIN).exists()).toBe(false)
  })

  it('offers cookie settings on every page', async () => {
    const wrapper = await mountDevelopment()

    expect(wrapper.get(COOKIES).text()).toBe('Cookie settings')

    await wrapper.get(COOKIES).trigger('click')

    expect(mocks.expandCookieSettings).toHaveBeenCalledOnce()
  })

  it('ends with Send feedback when the flag is on', async () => {
    mocks.feedbackEnabled = true

    const wrapper = await mountDevelopment()
    const feedback = wrapper.get('[data-testid="sidebar-feedback"]')

    expect(feedback.text()).toBe('Feedback')

    await feedback.trigger('click')

    expect(mocks.openFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'sidebar' }),
    )
  })

  it('hides Send feedback while the flag is closed or signed out',
    async () => {
      const closed = await mountDevelopment()

      expect(closed.find('[data-testid="sidebar-feedback"]').exists())
        .toBe(false)

      mocks.feedbackEnabled = true
      mocks.loggedIn = false

      const guest = await mountDevelopment()

      expect(guest.find('[data-testid="sidebar-feedback"]').exists())
        .toBe(false)
    })
})
