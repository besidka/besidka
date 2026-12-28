import { computed, nextTick, reactive, ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThemePreference } from '~/types/favicon.d'
import SearchModal from '../../../../app/components/Search/Modal.client.vue'
import { useSearchModal } from '../../../../app/composables/search-modal'
import { useFilesModalHandoff } from '../../../../app/composables/files-modal-handoff'
import {
  createHistoryChat,
  createHistoryResponse,
} from '../../../setup/helpers/history-fixtures'

const mocks = vi.hoisted(() => ({
  errorMessageMock: vi.fn(),
  fetchMock: vi.fn(),
  navigateToMock: vi.fn(),
  toggleThemeMock: vi.fn(),
  setSidebarPinnedMock: vi.fn(),
  expandCookieSettingsMock: vi.fn(),
  openFeedbackMock: vi.fn(),
}))

const showPinToggle = ref<boolean>(false)
const sidebarPinned = ref<boolean>(false)
const loggedIn = ref<boolean>(true)
const isAdmin = ref<boolean>(false)
const hasOrganizations = ref<boolean>(false)
const artifactsActive = ref<boolean>(false)
const documentsActive = ref<boolean>(false)
const skillsActive = ref<boolean>(false)
const besidkaToolsActive = ref<boolean>(false)
const connectorsActive = ref<boolean>(false)
const feedbackActive = ref<boolean>(false)
const canChangeMode = ref<boolean>(true)
const currentPreference = ref<ThemePreference>('light')
const mockRoute = reactive<{ name: string | undefined, path: string }>({
  name: 'chats-new',
  path: '/chats/new',
})

mockNuxtImport('$fetch', () => mocks.fetchMock)
mockNuxtImport('navigateTo', () => mocks.navigateToMock)
mockNuxtImport('useErrorMessage', () => mocks.errorMessageMock)

mockNuxtImport('useAuth', () => {
  return () => ({
    loggedIn,
    user: ref(null),
    fetchSession: async () => {},
  })
})

mockNuxtImport('useFeature', () => {
  return (key: string) => computed(() => {
    const active = key === 'documents'
      ? documentsActive.value
      : key === 'skills'
        ? skillsActive.value
        : key === 'besidka-tools'
          ? besidkaToolsActive.value
          : key === 'connectors'
            ? connectorsActive.value
            : key === 'feedback'
              ? feedbackActive.value
              : artifactsActive.value

    return { enabled: active, active, variant: null }
  })
})

mockNuxtImport('useIsAdmin', () => {
  return () => isAdmin
})

mockNuxtImport('useHasOrganizations', () => {
  return () => hasOrganizations
})

mockNuxtImport('useRoute', () => {
  return () => mockRoute
})

mockNuxtImport('useSidebarPinToggle', () => {
  return () => ({ showPinToggle })
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    sidebarPinned,
    setSidebarPinned: mocks.setSidebarPinnedMock,
  })
})

mockNuxtImport('useCookieConsentUi', () => {
  return () => ({ expand: mocks.expandCookieSettingsMock })
})

mockNuxtImport('useFeedbackModal', () => {
  return () => ({ open: mocks.openFeedbackMock })
})

mockNuxtImport('useThemeToggle', () => {
  return () => ({
    canChangeMode,
    currentPreference,
    toggle: mocks.toggleThemeMock,
  })
})

enableAutoUnmount(afterEach)

function stubMatchMedia() {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    return {
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList
  })
}

function mountModal() {
  return mountSuspended(SearchModal, { attachTo: document.body })
}

async function waitForDebouncedSearch() {
  await new Promise((resolve) => {
    setTimeout(resolve, 250)
  })
  await nextTick()
}

async function waitForRecentChatsFetch() {
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  await nextTick()
}

let showModalSpy: ReturnType<typeof vi.spyOn>
let closeSpy: ReturnType<typeof vi.spyOn>

describe('Search/Modal.client', () => {
  beforeEach(() => {
    loggedIn.value = true
    isAdmin.value = false
    hasOrganizations.value = false
    artifactsActive.value = false
    documentsActive.value = false
    skillsActive.value = false
    feedbackActive.value = false
    mocks.openFeedbackMock.mockReset()
    besidkaToolsActive.value = false
    connectorsActive.value = false
    currentPreference.value = 'light'
    canChangeMode.value = true
    mockRoute.name = 'chats-new'
    mockRoute.path = '/chats/new'

    mocks.fetchMock.mockReset()
    mocks.navigateToMock.mockReset().mockResolvedValue(undefined)
    mocks.toggleThemeMock.mockReset()
    mocks.errorMessageMock.mockReset()
    mocks.setSidebarPinnedMock.mockReset().mockResolvedValue(undefined)
    mocks.expandCookieSettingsMock.mockReset()
    showPinToggle.value = false
    sidebarPinned.value = false

    useSearchModal().isModalOpen.value = false
    useFilesModalHandoff().clearPendingOpen()

    stubMatchMedia()

    showModalSpy = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(() => {})
    closeSpy = vi.spyOn(HTMLDialogElement.prototype, 'close')
      .mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('does not call showModal while the modal is closed', async () => {
    await mountModal()

    expect(showModalSpy).not.toHaveBeenCalled()
  })

  it('opens the dialog and focuses the search input when isModalOpen becomes true', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()
    await nextTick()

    expect(showModalSpy).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(wrapper.find('input').element)
  })

  it(
    'focuses the modal panel instead of the input on coarse pointers',
    async () => {
      vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
        return {
          matches: query === '(pointer: coarse)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        } as unknown as MediaQueryList
      })

      useSearchModal().isModalOpen.value = true

      const wrapper = await mountModal()
      await nextTick()
      await nextTick()

      expect(document.activeElement).toBe(
        wrapper.find('[data-testid="search-modal"] .modal-box').element,
      )
      expect(document.activeElement).not.toBe(wrapper.find('input').element)
    },
  )

  it('sets role=listbox, an aria-label, and the js-search-modal class', async () => {
    const wrapper = await mountModal()

    expect(wrapper.find('[data-testid="search-modal-results"]')
      .attributes('role')).toBe('listbox')
    expect(wrapper.find('dialog').attributes('aria-label')).toBe('Search')
    expect(wrapper.find('dialog').classes()).toContain('js-search-modal')
  })

  it('syncs isModalOpen to false and resets local state on native dialog close (B1)', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    await wrapper.find('input').setValue('report')
    await nextTick()

    await wrapper.find('dialog').trigger('close')

    expect(useSearchModal().isModalOpen.value).toBe(false)
    expect((wrapper.find('input').element as HTMLInputElement).value)
      .toBe('')
  })

  it('renders the fourteen documented command rows in order for an empty query', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))

    expect(ids).toEqual([
      'search-option-history',
      'search-option-attachments',
      'search-option-projects',
      'search-option-security',
      'search-option-keys',
      'search-option-memory',
      'search-option-preferences',
      'search-option-storage',
      'search-option-connected-apps',
      'search-option-labs',
      'search-option-chat-tool-permissions',
      'search-option-quick-settings',
      'search-option-theme',
      'search-option-cookies',
    ])
  })

  it('has no theme row in a space with one mode', async () => {
    canChangeMode.value = false
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    await nextTick()

    expect(wrapper.find('#search-option-quick-settings').exists()).toBe(true)
    expect(wrapper.find('#search-option-theme').exists()).toBe(false)
  })

  it('adds the Organizations row before Labs for people who have them',
    async () => {
      hasOrganizations.value = true
      useSearchModal().isModalOpen.value = true

      const wrapper = await mountModal()
      await nextTick()

      const ids = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))

      expect(ids[ids.indexOf('search-option-labs') - 1])
        .toBe('search-option-organizations')

      await wrapper.find('#search-option-organizations').trigger('click')

      expect(mocks.navigateToMock)
        .toHaveBeenCalledWith('/profile/organizations')
    },
  )

  it('adds the Artifacts row after Projects only with the artifacts feature',
    async () => {
      artifactsActive.value = true
      useSearchModal().isModalOpen.value = true

      const wrapper = await mountModal()
      await nextTick()

      const ids = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))

      expect(ids.slice(0, 4)).toEqual([
        'search-option-history',
        'search-option-attachments',
        'search-option-projects',
        'search-option-artifacts',
      ])
      expect(wrapper.get('#search-option-artifacts').text()).toBe('Artifacts')
      expect(wrapper.get('#search-option-artifacts .iconify').classes())
        .toContain('i-lucide:app-window')

      await wrapper.find('#search-option-artifacts').trigger('click')

      expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/artifacts')
      expect(closeSpy).toHaveBeenCalled()
    })

  it('omits the Artifacts row without the artifacts feature', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('#search-option-artifacts').exists()).toBe(false)
  })

  it('adds the Documents row after Artifacts only with the documents feature',
    async () => {
      artifactsActive.value = true
      documentsActive.value = true
      useSearchModal().isModalOpen.value = true

      const wrapper = await mountModal()
      await nextTick()

      const ids = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))

      expect(ids.slice(0, 5)).toEqual([
        'search-option-history',
        'search-option-attachments',
        'search-option-projects',
        'search-option-artifacts',
        'search-option-documents',
      ])
      expect(wrapper.get('#search-option-documents').text()).toBe('Documents')
      expect(wrapper.get('#search-option-documents .iconify').classes())
        .toContain('i-lucide:file-text')

      await wrapper.find('#search-option-documents').trigger('click')

      expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/documents')
      expect(closeSpy).toHaveBeenCalled()
    })

  it('omits the Documents row without the documents feature', async () => {
    artifactsActive.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('#search-option-artifacts').exists()).toBe(true)
    expect(wrapper.find('#search-option-documents').exists()).toBe(false)
  })

  it('adds the Skills row to the Chat group after Documents only with the skills feature', async () => {
    skillsActive.value = true
    documentsActive.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))

    expect(ids.indexOf('search-option-skills'))
      .toBe(ids.indexOf('search-option-documents') + 1)
    expect(wrapper.get('#search-option-skills').text()).toBe('Skills')
    expect(wrapper.get('#search-option-skills .iconify').classes())
      .toContain('i-lucide:sparkles')

    await wrapper.find('#search-option-skills').trigger('click')

    expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/skills')
    expect(closeSpy).toHaveBeenCalled()
  })

  it('omits the Skills row without the skills feature', async () => {
    artifactsActive.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('#search-option-skills').exists()).toBe(false)
  })

  it('adds the Besidka tool permissions row to Settings after Labs only with the besidka-tools feature', async () => {
    besidkaToolsActive.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))

    expect(ids.indexOf('search-option-besidka-tool-permissions'))
      .toBe(ids.indexOf('search-option-chat-tool-permissions') + 1)
    expect(wrapper.get('#search-option-besidka-tool-permissions').text())
      .toBe('Besidka tool permissions')
    expect(wrapper.get('#search-option-besidka-tool-permissions .iconify')
      .classes()).toContain('i-lucide:wrench')

    await wrapper.find('#search-option-besidka-tool-permissions')
      .trigger('click')

    expect(mocks.navigateToMock)
      .toHaveBeenCalledWith('/profile/labs?panel=besidka-tool-permissions')
  })

  it('sends the Besidka tool permissions row to the Connectors page when connectors are on', async () => {
    besidkaToolsActive.value = true
    connectorsActive.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    await wrapper.find('#search-option-besidka-tool-permissions')
      .trigger('click')

    expect(mocks.navigateToMock)
      .toHaveBeenCalledWith('/chats/connectors?panel=besidka-tool-permissions')
  })

  it('omits the Besidka tool permissions row without the besidka-tools feature', async () => {
    artifactsActive.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('#search-option-besidka-tool-permissions').exists())
      .toBe(false)
  })

  it('adds the Connectors row to the Chat group right after Skills only with the connectors feature', async () => {
    connectorsActive.value = true
    skillsActive.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))

    expect(ids.indexOf('search-option-connectors'))
      .toBe(ids.indexOf('search-option-skills') + 1)
    expect(ids.indexOf('search-option-connectors'))
      .toBeLessThan(ids.indexOf('search-option-storage'))
    expect(wrapper.get('#search-option-connectors').text())
      .toBe('Connectors')
    expect(wrapper.get('#search-option-connectors .iconify').classes())
      .toContain('i-lucide:cable')

    await wrapper.find('#search-option-connectors').trigger('click')

    expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/connectors')
  })

  it('omits the Connectors row without the connectors feature', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('#search-option-connectors').exists()).toBe(false)
  })

  it('shows the Admin rows in their own group, before Interface, only to admins', async () => {
    isAdmin.value = true
    useSearchModal().isModalOpen.value = true

    let isModalOpenDuringNavigate: boolean | null = null

    mocks.navigateToMock.mockImplementation(() => {
      isModalOpenDuringNavigate = useSearchModal().isModalOpen.value

      return Promise.resolve()
    })

    const wrapper = await mountModal()
    await nextTick()

    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))

    expect(ids.slice(-6)).toEqual([
      'search-option-admin',
      'search-option-admin-organizations',
      'search-option-admin-reports',
      'search-option-quick-settings',
      'search-option-theme',
      'search-option-cookies',
    ])
    expect(wrapper.get('#search-option-admin').text()).toBe('Admin')
    expect(wrapper.get('#search-option-admin .iconify').classes())
      .toContain('i-lucide:shield-ellipsis')

    await wrapper.find('#search-option-admin').trigger('click')

    expect(isModalOpenDuringNavigate).toBe(false)
    expect(mocks.navigateToMock).toHaveBeenCalledWith('/admin')
  })

  it('opens the content reports page from its admin row', async () => {
    isAdmin.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.get('#search-option-admin-reports').text())
      .toBe('Content reports')
    expect(wrapper.get('#search-option-admin-reports .iconify').classes())
      .toContain('i-lucide:flag-triangle-right')

    await wrapper.find('#search-option-admin-reports').trigger('click')

    expect(mocks.navigateToMock)
      .toHaveBeenCalledWith('/admin/artifact-reports')
  })

  it('hides the Admin rows from non-admins', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('#search-option-admin').exists()).toBe(false)
    expect(wrapper.find('#search-option-admin-reports').exists()).toBe(false)
  })

  it('groups Projects under Chat and Memory under Settings with icons', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const rows = wrapper.findAll('[data-testid="search-command-row"]')
    const labelOf = (id: string) => {
      return wrapper.get(`#${id}`).text()
    }
    const iconOf = (id: string) => {
      return wrapper.get(`#${id} .iconify`).classes()
    }

    expect(rows).toHaveLength(14)
    expect(labelOf('search-option-projects')).toBe('Projects')
    expect(iconOf('search-option-projects')).toContain('i-lucide:folder')
    expect(labelOf('search-option-memory')).toBe('Memory')
    expect(iconOf('search-option-memory')).toContain('i-lucide:book-user')
    expect(labelOf('search-option-preferences')).toBe('Preferences')
    expect(iconOf('search-option-preferences'))
      .toContain('i-lucide:sliders-horizontal')
    expect(labelOf('search-option-storage')).toBe('Storage')
    expect(iconOf('search-option-storage')).toContain('i-lucide:hard-drive')
    expect(labelOf('search-option-connected-apps')).toBe('Connected apps')
    expect(iconOf('search-option-connected-apps'))
      .toContain('i-lucide:plug')
    expect(labelOf('search-option-labs')).toBe('Labs')
    expect(iconOf('search-option-labs')).toContain('i-lucide:flask-conical')

    const orderedIds = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))
    const chatEnd = orderedIds.indexOf('search-option-projects')
    const settingsStart = orderedIds.indexOf('search-option-security')

    expect(chatEnd).toBeLessThan(settingsStart)
    expect(orderedIds.indexOf('search-option-memory'))
      .toBeGreaterThan(settingsStart)
    expect(orderedIds.indexOf('search-option-preferences'))
      .toBeGreaterThan(orderedIds.indexOf('search-option-memory'))
    expect(orderedIds.indexOf('search-option-storage'))
      .toBe(orderedIds.indexOf('search-option-preferences') + 1)
    expect(orderedIds.indexOf('search-option-connected-apps'))
      .toBe(orderedIds.indexOf('search-option-storage') + 1)
    expect(orderedIds.indexOf('search-option-labs'))
      .toBe(orderedIds.indexOf('search-option-connected-apps') + 1)
  })

  it.each([
    ['search-option-projects', '/chats/projects'],
    ['search-option-memory', '/profile/memory'],
    ['search-option-preferences', '/profile/preferences'],
    ['search-option-storage', '/profile/storage'],
    ['search-option-connected-apps', '/profile/connected-apps'],
    ['search-option-labs', '/profile/labs'],
  ])('closes the modal and navigates from %s to %s', async (id, path) => {
    useSearchModal().isModalOpen.value = true

    let isModalOpenDuringNavigate: boolean | null = null

    mocks.navigateToMock.mockImplementation(() => {
      isModalOpenDuringNavigate = useSearchModal().isModalOpen.value

      return Promise.resolve()
    })

    const wrapper = await mountModal()

    await wrapper.find(`#${id}`).trigger('click')

    expect(isModalOpenDuringNavigate).toBe(false)
    expect(mocks.navigateToMock).toHaveBeenCalledWith(path)
    expect(closeSpy).toHaveBeenCalled()
  })

  it('offers Pin sidebar only where the pin toggle is available', async () => {
    useSearchModal().isModalOpen.value = true

    const hidden = await mountModal()

    await nextTick()

    expect(hidden.find('#search-option-pin-sidebar').exists()).toBe(false)

    hidden.unmount()
    showPinToggle.value = true

    const wrapper = await mountModal()

    await nextTick()

    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))

    expect(wrapper.get('#search-option-pin-sidebar').text())
      .toBe('Pin sidebar')
    expect(wrapper.get('#search-option-pin-sidebar .iconify').classes())
      .toContain('i-lucide:pin')
    expect(ids.indexOf('search-option-pin-sidebar'))
      .toBeGreaterThan(ids.indexOf('search-option-labs'))
  })

  it('toggles the pinned sidebar and closes the modal', async () => {
    useSearchModal().isModalOpen.value = true
    showPinToggle.value = true

    const wrapper = await mountModal()

    await wrapper.find('#search-option-pin-sidebar').trigger('click')

    expect(mocks.setSidebarPinnedMock).toHaveBeenCalledWith(true)
    expect(useSearchModal().isModalOpen.value).toBe(false)
    expect(closeSpy).toHaveBeenCalled()
  })

  it('offers Unpin sidebar while the sidebar is pinned', async () => {
    useSearchModal().isModalOpen.value = true
    showPinToggle.value = true
    sidebarPinned.value = true

    const wrapper = await mountModal()

    await nextTick()

    expect(wrapper.get('#search-option-pin-sidebar').text())
      .toBe('Unpin sidebar')
    expect(wrapper.get('#search-option-pin-sidebar .iconify').classes())
      .toContain('i-lucide:pin-off')

    await wrapper.find('#search-option-pin-sidebar').trigger('click')

    expect(mocks.setSidebarPinnedMock).toHaveBeenCalledWith(false)
  })

  it('offers Send feedback just before Cookie settings with the flag', async () => {
    feedbackActive.value = true

    const wrapper = await mountModal()

    useSearchModal().isModalOpen.value = true
    await nextTick()

    const ids = wrapper.findAll('[role="option"]').map((option) => {
      return option.attributes('id')
    })

    expect(ids.slice(-2)).toEqual([
      'search-option-feedback',
      'search-option-cookies',
    ])

    await wrapper.find('#search-option-feedback').trigger('click')
    await new Promise((resolve) => {
      requestAnimationFrame(resolve)
    })

    expect(mocks.openFeedbackMock).toHaveBeenCalledWith({ channel: 'search' })
  })

  it('leaves Send feedback out without the flag or when signed out', async () => {
    const wrapper = await mountModal()

    useSearchModal().isModalOpen.value = true
    await nextTick()

    expect(wrapper.find('#search-option-feedback').exists()).toBe(false)
  })

  it('opens the cookie settings and closes the modal', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    expect(wrapper.get('#search-option-cookies').text())
      .toBe('Cookie settings')
    expect(wrapper.get('#search-option-cookies .iconify').classes())
      .toContain('i-lucide:cookie')

    await wrapper.find('#search-option-cookies').trigger('click')

    expect(mocks.expandCookieSettingsMock).toHaveBeenCalledOnce()
    expect(useSearchModal().isModalOpen.value).toBe(false)
    expect(closeSpy).toHaveBeenCalled()
  })

  it('navigates to Labs when it is the active row and Enter is pressed', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })
    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })
    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })
    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })
    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })
    await wrapper.find('input').trigger('keydown', { key: 'Enter' })

    expect(mocks.navigateToMock)
      .toHaveBeenCalledWith('/profile/labs')
  })

  it('keeps Settings for exactly the profile pages and moves the look and consent rows to a last Interface group', async () => {
    showPinToggle.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const rowsByHeading: Record<string, string[]> = {}
    let current = ''

    for (const child of wrapper.get('[role="listbox"]').element.children) {
      if (child.getAttribute('aria-hidden') === 'true') {
        current = child.textContent?.trim() ?? ''
        rowsByHeading[current] = []
      } else if (child.getAttribute('role') === 'option') {
        rowsByHeading[current]!.push(child.id)
      }
    }

    const headings = Object.keys(rowsByHeading)
    const groupRows = (heading: string) => rowsByHeading[heading]

    expect(headings).toEqual(['Chat', 'Settings', 'Interface'])
    expect(groupRows('Settings')).toEqual([
      'search-option-security',
      'search-option-keys',
      'search-option-memory',
      'search-option-preferences',
      'search-option-storage',
      'search-option-connected-apps',
      'search-option-labs',
      'search-option-chat-tool-permissions',
    ])
    expect(groupRows('Interface')).toEqual([
      'search-option-quick-settings',
      'search-option-theme',
      'search-option-pin-sidebar',
      'search-option-cookies',
    ])
  })

  it('walks the arrow keys through the groups in order, and wraps from the first row to Cookie settings', async () => {
    showPinToggle.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const input = wrapper.find('input')
    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))
    const visited: Array<string | undefined> = []

    for (let step = 0; step < ids.length; step += 1) {
      visited.push(wrapper.get('[role="option"][aria-selected="true"]')
        .attributes('id'))
      await input.trigger('keydown', { key: 'ArrowDown' })
    }

    expect(visited).toEqual(ids)
    expect(ids.at(-1)).toBe('search-option-cookies')
    expect(ids.indexOf('search-option-pin-sidebar'))
      .toBe(ids.indexOf('search-option-theme') + 1)

    await input.trigger('keydown', { key: 'ArrowUp' })

    expect(wrapper.get('[role="option"][aria-selected="true"]')
      .attributes('id')).toBe('search-option-cookies')
  })

  it('still shows the Interface group, with Cookie settings, when signed out and the Settings rows are hidden', async () => {
    loggedIn.value = false
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const headings = wrapper.findAll('[aria-hidden="true"]')
      .map(heading => heading.text())
    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))

    expect(headings).toContain('Interface')
    expect(headings).not.toContain('Settings')
    expect(ids).not.toContain('search-option-security')
    expect(ids).toContain('search-option-theme')
    expect(ids).toContain('search-option-cookies')
  })

  it('hides the Admin group from a signed-out user even if the flag is set', async () => {
    loggedIn.value = false
    isAdmin.value = true
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('#search-option-admin').exists()).toBe(false)
  })

  it('marks section headings as aria-hidden', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const headingTexts = wrapper.findAll('[aria-hidden="true"]')
      .map(heading => heading.text())

    expect(headingTexts).toEqual(
      expect.arrayContaining(['Chat', 'Settings', 'Interface']),
    )
  })

  it('closes the modal before navigating to Manage Chat History (B6)', async () => {
    useSearchModal().isModalOpen.value = true

    let isModalOpenDuringNavigate: boolean | null = null

    mocks.navigateToMock.mockImplementation(() => {
      isModalOpenDuringNavigate = useSearchModal().isModalOpen.value

      return Promise.resolve()
    })

    const wrapper = await mountModal()

    await wrapper.find('#search-option-history').trigger('click')

    expect(isModalOpenDuringNavigate).toBe(false)
    expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/history')
    expect(closeSpy).toHaveBeenCalled()
  })

  it('calls toggle() for the theme row without closing the modal', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    await wrapper.find('#search-option-theme').trigger('click')

    expect(mocks.toggleThemeMock).toHaveBeenCalledTimes(1)
    expect(useSearchModal().isModalOpen.value).toBe(true)
  })

  it('shows the theme icon matching the current preference', async () => {
    currentPreference.value = 'dark'
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    const themeIcon = wrapper.find('#search-option-theme .iconify')

    expect(themeIcon.classes()).toContain('i-lucide:moon')
  })

  it('requests the files-modal handoff without navigating while already on a chat route', async () => {
    mockRoute.name = 'chats-slug'
    mockRoute.path = '/chats/abc123'
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    await wrapper.find('#search-option-attachments').trigger('click')

    expect(useFilesModalHandoff().pendingOpen.value).toEqual({
      tab: 'select',
      source: 'upload',
      targetPath: '/chats/abc123',
    })
    expect(mocks.navigateToMock).not.toHaveBeenCalled()
    expect(useSearchModal().isModalOpen.value).toBe(false)
  })

  it('navigates to /chats/new when requesting attachments off a chat route', async () => {
    mockRoute.name = 'profile-security'
    mockRoute.path = '/profile/security'
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    await wrapper.find('#search-option-attachments').trigger('click')

    expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/new')
    expect(useFilesModalHandoff().pendingOpen.value).toEqual({
      tab: 'select',
      source: 'upload',
      targetPath: '/chats/new',
    })
  })

  it('clears a pending files-modal request when navigating away from chat routes', async () => {
    mockRoute.name = 'chats-slug'
    mockRoute.path = '/chats/abc123'
    useFilesModalHandoff().requestOpen('select', '/chats/abc123', 'upload')

    await mountModal()

    mockRoute.name = 'profile-security'
    mockRoute.path = '/profile/security'
    await nextTick()

    expect(useFilesModalHandoff().pendingOpen.value).toBeNull()
  })

  it('keeps a pending files-modal request when the route path matches the target exactly', async () => {
    mockRoute.name = 'chats-new'
    mockRoute.path = '/chats/new'
    useFilesModalHandoff().requestOpen('select', '/chats/abc123', 'upload')

    await mountModal()

    mockRoute.name = 'chats-slug'
    mockRoute.path = '/chats/abc123'
    await nextTick()

    expect(useFilesModalHandoff().pendingOpen.value).toEqual({
      tab: 'select',
      source: 'upload',
      targetPath: '/chats/abc123',
    })
  })

  it('clears a stale attachments request when the route changes to a different chat than the target path (regression)', async () => {
    mockRoute.name = 'profile-security'
    mockRoute.path = '/profile/security'
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    await wrapper.find('#search-option-attachments').trigger('click')

    expect(useFilesModalHandoff().pendingOpen.value).toEqual({
      tab: 'select',
      source: 'upload',
      targetPath: '/chats/new',
    })

    mockRoute.name = 'chats-slug'
    mockRoute.path = '/chats/abc123'
    await nextTick()

    expect(useFilesModalHandoff().pendingOpen.value).toBeNull()
  })

  it('does not query the API or show typed results for a 1-character query', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()

    await wrapper.find('input').setValue('a')
    await waitForDebouncedSearch()

    expect(mocks.fetchMock).not.toHaveBeenCalledWith(
      '/api/v1/chats/history',
      { query: { search: 'a', limit: 5 } },
    )
    expect(wrapper.find('[data-testid="search-result-row"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="search-command-row"]').exists())
      .toBe(true)
  })

  it('runs "Find in chats" on Enter before the debounced fetch resolves', async () => {
    useSearchModal().isModalOpen.value = true
    mocks.fetchMock.mockResolvedValue(createHistoryResponse({
      chats: [createHistoryChat({ id: 'chat-1', slug: 'chat-1' })],
    }))

    const wrapper = await mountModal()

    await wrapper.find('input').setValue('report')
    await wrapper.find('input').trigger('keydown', { key: 'Enter' })

    expect(mocks.navigateToMock).toHaveBeenCalledWith({
      path: '/chats/history',
      query: { search: 'report' },
    })
  })

  it('shows fetched chat results after the debounce elapses', async () => {
    useSearchModal().isModalOpen.value = true
    mocks.fetchMock.mockResolvedValue(createHistoryResponse({
      chats: [createHistoryChat({
        id: 'chat-1',
        slug: 'chat-1',
        title: 'Growth plan',
      })],
    }))

    const wrapper = await mountModal()

    await wrapper.find('input').setValue('growth')
    await waitForDebouncedSearch()

    expect(mocks.fetchMock).toHaveBeenCalledWith('/api/v1/chats/history', {
      query: { search: 'growth', limit: 5 },
    })

    const resultRow = wrapper.find('[data-testid="search-result-row"]')

    expect(resultRow.exists()).toBe(true)
    expect(resultRow.text()).toContain('Growth plan')
  })

  it('navigates to the selected chat and closes the modal first', async () => {
    useSearchModal().isModalOpen.value = true
    mocks.fetchMock.mockResolvedValue(createHistoryResponse({
      chats: [createHistoryChat({
        id: 'chat-1',
        slug: 'chat-1',
        title: 'Growth plan',
      })],
    }))

    const wrapper = await mountModal()

    await wrapper.find('input').setValue('growth')
    await waitForDebouncedSearch()

    await wrapper.find('[data-testid="search-result-row"]').trigger('click')

    expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/chat-1')
    expect(useSearchModal().isModalOpen.value).toBe(false)
  })

  it('omits the Chats heading when the search returns no results', async () => {
    useSearchModal().isModalOpen.value = true
    mocks.fetchMock.mockResolvedValue(createHistoryResponse())

    const wrapper = await mountModal()

    await wrapper.find('input').setValue('nothing')
    await waitForDebouncedSearch()

    expect(wrapper.find('[data-testid="search-result-row"]').exists())
      .toBe(false)

    const headingTexts = wrapper.findAll('[aria-hidden="true"]')
      .map(heading => heading.text().trim())
      .filter(Boolean)

    expect(headingTexts).toEqual(['Actions'])
  })

  it('lists pinned chats before regular chats, capped at 5, without re-sorting', async () => {
    useSearchModal().isModalOpen.value = true

    const pinned = [
      createHistoryChat({ id: 'p1', slug: 'p1' }),
      createHistoryChat({ id: 'p2', slug: 'p2' }),
    ]
    const chats = [
      createHistoryChat({ id: 'c1', slug: 'c1' }),
      createHistoryChat({ id: 'c2', slug: 'c2' }),
      createHistoryChat({ id: 'c3', slug: 'c3' }),
      createHistoryChat({ id: 'c4', slug: 'c4' }),
    ]

    mocks.fetchMock.mockResolvedValue(createHistoryResponse({ pinned, chats }))

    const wrapper = await mountModal()

    await wrapper.find('input').setValue('chat')
    await waitForDebouncedSearch()

    const ids = wrapper.findAll('[role="option"]')
      .map(option => option.attributes('id'))
      .filter((id): id is string => !!id?.startsWith('search-option-chat-'))

    expect(ids).toEqual([
      'search-option-chat-p1',
      'search-option-chat-p2',
      'search-option-chat-c1',
      'search-option-chat-c2',
      'search-option-chat-c3',
    ])
  })

  it('moves the active option with ArrowDown/ArrowUp and updates aria-activedescendant', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    expect(wrapper.find('input').attributes('aria-activedescendant'))
      .toBe('search-option-history')

    await wrapper.find('input').trigger('keydown', { key: 'ArrowDown' })
    await nextTick()
    expect(wrapper.find('input').attributes('aria-activedescendant'))
      .toBe('search-option-attachments')

    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })
    await nextTick()
    expect(wrapper.find('input').attributes('aria-activedescendant'))
      .toBe('search-option-history')
  })

  it('wraps around to the last option when pressing ArrowUp at the top', async () => {
    useSearchModal().isModalOpen.value = true

    const wrapper = await mountModal()
    await nextTick()

    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })

    expect(wrapper.find('input').attributes('aria-activedescendant'))
      .toBe('search-option-cookies')
  })

  it('opens the modal on Cmd+K when logged in and no dialog is open', async () => {
    await mountModal()

    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
    }))

    expect(useSearchModal().isModalOpen.value).toBe(true)
  })

  it('ignores Cmd+K when logged out', async () => {
    loggedIn.value = false

    await mountModal()

    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
    }))

    expect(useSearchModal().isModalOpen.value).toBe(false)
  })

  it('ignores Cmd+K when a dialog is already open', async () => {
    const wrapper = await mountModal()

    wrapper.find('dialog').element.setAttribute('open', '')

    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
    }))

    expect(useSearchModal().isModalOpen.value).toBe(false)
  })

  describe('recent chats (empty-query preview)', () => {
    it('fetches recent chats with limit 3 when the modal opens with an empty query', async () => {
      useSearchModal().isModalOpen.value = true
      mocks.fetchMock.mockResolvedValue(createHistoryResponse())

      await mountModal()
      await waitForRecentChatsFetch()

      expect(mocks.fetchMock).toHaveBeenCalledWith('/api/v1/chats/history', {
        query: { limit: 3 },
      })
    })

    it('merges pinned and non-pinned chats strictly by activityAt desc, capped at 3, without hoisting an older pinned chat', async () => {
      useSearchModal().isModalOpen.value = true

      const pinnedButOlder = createHistoryChat({
        id: 'pinned-older',
        slug: 'pinned-older',
        pinnedAt: '2026-03-01T00:00:00.000Z',
        activityAt: '2026-03-01T00:00:00.000Z',
      })
      const chatNewest = createHistoryChat({
        id: 'chat-newest',
        slug: 'chat-newest',
        activityAt: '2026-03-11T00:00:00.000Z',
      })
      const chatMiddle = createHistoryChat({
        id: 'chat-middle',
        slug: 'chat-middle',
        activityAt: '2026-03-08T00:00:00.000Z',
      })
      const chatExcluded = createHistoryChat({
        id: 'chat-excluded',
        slug: 'chat-excluded',
        activityAt: '2026-02-01T00:00:00.000Z',
      })

      mocks.fetchMock.mockResolvedValue(createHistoryResponse({
        pinned: [pinnedButOlder],
        chats: [chatNewest, chatMiddle, chatExcluded],
      }))

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      const ids = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))
        .filter((id): id is string => !!id?.startsWith('search-option-recent-'))

      expect(ids).toHaveLength(3)
      expect(ids).toEqual([
        'search-option-recent-chat-newest',
        'search-option-recent-chat-middle',
        'search-option-recent-pinned-older',
      ])
      expect(ids[0]).not.toBe('search-option-recent-pinned-older')
    })

    it('shows a pin badge in place for a recent chat that is pinned, without reordering it', async () => {
      useSearchModal().isModalOpen.value = true

      const pinnedButOlder = createHistoryChat({
        id: 'pinned-older',
        slug: 'pinned-older',
        pinnedAt: '2026-03-01T00:00:00.000Z',
        activityAt: '2026-03-01T00:00:00.000Z',
      })
      const chatNewest = createHistoryChat({
        id: 'chat-newest',
        slug: 'chat-newest',
        activityAt: '2026-03-11T00:00:00.000Z',
      })

      mocks.fetchMock.mockResolvedValue(createHistoryResponse({
        pinned: [pinnedButOlder],
        chats: [chatNewest],
      }))

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      const pinnedRow = wrapper.find('#search-option-recent-pinned-older')

      expect(pinnedRow.find('[data-testid="chat-pinned-badge"]').exists())
        .toBe(true)
    })

    it('places the Recent group before Chat in keyboard index order', async () => {
      useSearchModal().isModalOpen.value = true
      mocks.fetchMock.mockResolvedValue(createHistoryResponse({
        chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
      }))

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      const ids = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))

      expect(ids[0]).toBe('search-option-recent-recent-1')
      expect(ids.indexOf('search-option-recent-recent-1'))
        .toBeLessThan(ids.indexOf('search-option-history'))
    })

    it(
      'keeps recentChats after the dialog closes (stale-while-revalidate)',
      async () => {
        useSearchModal().isModalOpen.value = true
        mocks.fetchMock.mockResolvedValue(createHistoryResponse({
          chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
        }))

        const wrapper = await mountModal()
        await waitForRecentChatsFetch()

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(true)

        await wrapper.find('dialog').trigger('close')

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(true)
      },
    )

    it(
      'clears recentChats when loggedIn transitions from true to false (cross-user leak fix)',
      async () => {
        useSearchModal().isModalOpen.value = true
        mocks.fetchMock.mockResolvedValue(createHistoryResponse({
          chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
        }))

        const wrapper = await mountModal()
        await waitForRecentChatsFetch()

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(true)

        loggedIn.value = false
        await nextTick()

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(false)
      },
    )

    it(
      'does not clear recentChats on the rising edge (fresh login)',
      async () => {
        loggedIn.value = false
        useSearchModal().isModalOpen.value = true
        mocks.fetchMock.mockResolvedValue(createHistoryResponse({
          chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
        }))

        const wrapper = await mountModal()
        await waitForRecentChatsFetch()

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(true)

        loggedIn.value = true
        await nextTick()

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(true)
      },
    )

    it(
      'keeps previously fetched recentChats when a background refresh fails',
      async () => {
        useSearchModal().isModalOpen.value = true
        mocks.fetchMock.mockResolvedValueOnce(createHistoryResponse({
          chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
        }))

        const wrapper = await mountModal()
        await waitForRecentChatsFetch()

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(true)

        mocks.fetchMock.mockRejectedValueOnce(new Error('network error'))

        useSearchModal().isModalOpen.value = false
        await nextTick()
        useSearchModal().isModalOpen.value = true
        await waitForRecentChatsFetch()

        expect(wrapper.find('#search-option-recent-recent-1').exists())
          .toBe(true)
      },
    )
  })

  describe('recent chats skeleton', () => {
    type HistoryResponse = ReturnType<typeof createHistoryResponse>

    function deferHistory() {
      let resolve!: (response: HistoryResponse) => void
      let reject!: (reason: Error) => void

      mocks.fetchMock.mockImplementation(() => {
        return new Promise<HistoryResponse>((resolvePromise, rejectPromise) => {
          resolve = resolvePromise
          reject = rejectPromise
        })
      })

      return {
        resolve: (response: HistoryResponse) => resolve(response),
        reject: (reason: Error) => reject(reason),
      }
    }

    async function waitForCollapse() {
      await new Promise((resolve) => {
        setTimeout(resolve, 300)
      })
      await nextTick()
    }

    it('reserves three skeleton rows under the Recent heading while the '
      + 'chats load, outside the keyboard options', async () => {
      useSearchModal().isModalOpen.value = true
      deferHistory()

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      const skeleton = wrapper.find('[data-testid="search-recent-skeleton"]')

      expect(skeleton.exists()).toBe(true)
      expect(skeleton.find('[aria-hidden="true"]').exists()).toBe(true)
      expect(skeleton.text()).toContain('Recent')
      expect(skeleton.findAll('.skeleton.skeleton--default')).toHaveLength(3)
      expect(skeleton.findAll('[role="option"]')).toHaveLength(0)

      const optionIds = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))

      expect(optionIds[0]).toBe('search-option-history')
    })

    it('replaces the skeleton with the recent rows once loaded', async () => {
      useSearchModal().isModalOpen.value = true

      const history = deferHistory()
      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      history.resolve(createHistoryResponse({
        chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
      }))
      await waitForRecentChatsFetch()

      expect(wrapper.find('[data-testid="search-recent-skeleton"]').exists())
        .toBe(false)
      expect(wrapper.find('#search-option-recent-recent-1').exists())
        .toBe(true)
    })

    it('collapses the skeleton, then removes it, when there are no recent '
      + 'chats', async () => {
      useSearchModal().isModalOpen.value = true

      const history = deferHistory()
      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      history.resolve(createHistoryResponse())
      await waitForRecentChatsFetch()

      const collapsing = wrapper.find('[data-testid="search-recent-skeleton"]')

      expect(collapsing.exists()).toBe(true)
      expect(collapsing.classes()).toContain('grid-rows-[0fr]')
      expect(collapsing.classes()).toContain('opacity-0')

      await waitForCollapse()

      expect(wrapper.find('[data-testid="search-recent-skeleton"]').exists())
        .toBe(false)
    })

    it('drops the skeleton when the request fails', async () => {
      useSearchModal().isModalOpen.value = true

      const history = deferHistory()
      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      history.reject(new Error('network error'))
      await waitForRecentChatsFetch()
      await waitForCollapse()

      expect(wrapper.find('[data-testid="search-recent-skeleton"]').exists())
        .toBe(false)
    })

    it('shows the cached rows, not a skeleton, when reopened', async () => {
      useSearchModal().isModalOpen.value = true
      mocks.fetchMock.mockResolvedValue(createHistoryResponse({
        chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
      }))

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      deferHistory()
      useSearchModal().isModalOpen.value = false
      await nextTick()
      useSearchModal().isModalOpen.value = true
      await nextTick()

      expect(wrapper.find('[data-testid="search-recent-skeleton"]').exists())
        .toBe(false)
      expect(wrapper.find('#search-option-recent-recent-1').exists())
        .toBe(true)
    })

    it('shows no skeleton when signed out', async () => {
      loggedIn.value = false
      useSearchModal().isModalOpen.value = true
      deferHistory()

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      expect(wrapper.find('[data-testid="search-recent-skeleton"]').exists())
        .toBe(false)
    })
  })

  describe('pin toggle', () => {
    function mockPinFetch(
      history: ReturnType<typeof createHistoryResponse>,
      pinnedAt: string | null,
    ) {
      mocks.fetchMock.mockImplementation((url: string) => {
        if (url === '/api/v1/chats/history/pin') {
          return Promise.resolve({ pinnedAt })
        }

        return Promise.resolve(history)
      })
    }

    async function flushPin() {
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
      await nextTick()
    }

    it('pins a recent chat in place without navigating', async () => {
      useSearchModal().isModalOpen.value = true
      mockPinFetch(createHistoryResponse({
        chats: [
          createHistoryChat({
            id: 'recent-1',
            slug: 'recent-1',
            activityAt: '2026-03-11T00:00:00.000Z',
          }),
          createHistoryChat({
            id: 'recent-2',
            slug: 'recent-2',
            activityAt: '2026-03-10T00:00:00.000Z',
          }),
        ],
      }), '2026-03-12T00:00:00.000Z')

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      const row = wrapper.find('#search-option-recent-recent-2')
      const button = row.find('[data-testid="search-result-pin-toggle"]')

      expect(button.attributes('aria-label')).toBe('Pin')

      await button.trigger('click')
      await flushPin()

      expect(mocks.fetchMock).toHaveBeenCalledWith(
        '/api/v1/chats/history/pin',
        { method: 'POST', body: { chatId: 'recent-2', pinned: true } },
      )
      expect(mocks.navigateToMock).not.toHaveBeenCalled()

      const ids = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))
        .filter((id): id is string => !!id?.startsWith('search-option-recent-'))

      expect(ids).toEqual([
        'search-option-recent-recent-1',
        'search-option-recent-recent-2',
      ])
      expect(wrapper.find('#search-option-recent-recent-2')
        .find('[data-testid="search-result-pin-toggle"]')
        .attributes('aria-label')).toBe('Unpin')
    })

    it('unpins a pinned chat in the filtered results', async () => {
      useSearchModal().isModalOpen.value = true
      mockPinFetch(createHistoryResponse({
        pinned: [createHistoryChat({
          id: 'pinned-1',
          slug: 'pinned-1',
          pinnedAt: '2026-03-01T00:00:00.000Z',
        })],
      }), null)

      const wrapper = await mountModal()

      await wrapper.find('input').setValue('chat')
      await waitForDebouncedSearch()

      const button = wrapper.find('#search-option-chat-pinned-1')
        .find('[data-testid="search-result-pin-toggle"]')

      expect(button.attributes('aria-label')).toBe('Unpin')

      await button.trigger('click')
      await flushPin()

      expect(mocks.fetchMock).toHaveBeenCalledWith(
        '/api/v1/chats/history/pin',
        { method: 'POST', body: { chatId: 'pinned-1', pinned: false } },
      )
      expect(mocks.navigateToMock).not.toHaveBeenCalled()
      expect(wrapper.find('#search-option-chat-pinned-1')
        .find('[data-testid="search-result-pin-toggle"]')
        .attributes('aria-label')).toBe('Pin')
      expect(wrapper.find('#search-option-chat-pinned-1')
        .find('[data-testid="chat-pinned-badge"]').exists()).toBe(false)
    })

    it('keeps the highlighted row after pinning a non-first result', async () => {
      useSearchModal().isModalOpen.value = true
      mockPinFetch(createHistoryResponse({
        chats: [
          createHistoryChat({ id: 'c1', slug: 'c1' }),
          createHistoryChat({ id: 'c2', slug: 'c2' }),
          createHistoryChat({ id: 'c3', slug: 'c3' }),
        ],
      }), '2026-03-12T00:00:00.000Z')

      const wrapper = await mountModal()

      await wrapper.find('input').setValue('chat')
      await waitForDebouncedSearch()

      await wrapper.find('input').trigger('keydown', { key: 'ArrowDown' })
      await wrapper.find('input').trigger('keydown', { key: 'ArrowDown' })
      await nextTick()

      expect(wrapper.find('#search-option-chat-c3').attributes('aria-selected'))
        .toBe('true')

      await wrapper.find('#search-option-chat-c3')
        .find('[data-testid="search-result-pin-toggle"]')
        .trigger('click')
      await flushPin()

      expect(wrapper.find('#search-option-chat-c3').attributes('aria-selected'))
        .toBe('true')
      expect(wrapper.find('#search-option-chat-c1').attributes('aria-selected'))
        .toBe('false')
    })

    it('reports a failed pin request and allows retrying afterwards', async () => {
      useSearchModal().isModalOpen.value = true

      let shouldPinFail = true

      mocks.fetchMock.mockImplementation((url: string) => {
        if (url === '/api/v1/chats/history/pin') {
          if (shouldPinFail) {
            return Promise.reject(new Error('Pin failed'))
          }

          return Promise.resolve({ pinnedAt: '2026-03-12T00:00:00.000Z' })
        }

        return Promise.resolve(createHistoryResponse({
          chats: [createHistoryChat({ id: 'c1', slug: 'c1' })],
        }))
      })

      const wrapper = await mountModal()

      await wrapper.find('input').setValue('chat')
      await waitForDebouncedSearch()

      const pinButton = () => {
        return wrapper.find('#search-option-chat-c1')
          .find('[data-testid="search-result-pin-toggle"]')
      }

      await pinButton().trigger('click')
      await flushPin()

      expect(mocks.errorMessageMock).toHaveBeenCalledTimes(1)
      expect(mocks.errorMessageMock.mock.calls[0]?.[0]).toBeTruthy()
      expect(pinButton().attributes('aria-label')).toBe('Pin')
      expect(pinButton().attributes('aria-busy')).toBe('false')

      shouldPinFail = false

      await pinButton().trigger('click')
      await flushPin()

      const pinCalls = mocks.fetchMock.mock.calls.filter((call) => {
        return call[0] === '/api/v1/chats/history/pin'
      })

      expect(pinCalls).toHaveLength(2)
      expect(pinButton().attributes('aria-label')).toBe('Unpin')
      expect(mocks.navigateToMock).not.toHaveBeenCalled()
    })

    it('ignores a second pin click while one is pending', async () => {
      useSearchModal().isModalOpen.value = true

      let resolvePin!: (value: { pinnedAt: string | null }) => void

      mocks.fetchMock.mockImplementation((url: string) => {
        if (url === '/api/v1/chats/history/pin') {
          return new Promise((resolve) => {
            resolvePin = resolve
          })
        }

        return Promise.resolve(createHistoryResponse({
          chats: [
            createHistoryChat({ id: 'c1', slug: 'c1' }),
            createHistoryChat({ id: 'c2', slug: 'c2' }),
          ],
        }))
      })

      const wrapper = await mountModal()

      await wrapper.find('input').setValue('chat')
      await waitForDebouncedSearch()

      await wrapper.find('#search-option-chat-c1')
        .find('[data-testid="search-result-pin-toggle"]')
        .trigger('click')
      await wrapper.find('#search-option-chat-c2')
        .find('[data-testid="search-result-pin-toggle"]')
        .trigger('click')

      const pinCalls = mocks.fetchMock.mock.calls.filter((call) => {
        return call[0] === '/api/v1/chats/history/pin'
      })

      expect(pinCalls).toHaveLength(1)

      resolvePin({ pinnedAt: '2026-03-12T00:00:00.000Z' })
      await flushPin()
    })
  })
})
