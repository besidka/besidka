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
const hasSpaces = ref<boolean>(false)
const isSpaceModalOpen = ref<boolean>(false)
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

mockNuxtImport('useSpace', () => {
  return () => ({
    hasSpaces,
    spaces: ref([]),
    organization: ref(null),
  })
})

mockNuxtImport('useSpaceModal', () => {
  return () => ({ isOpen: isSpaceModalOpen })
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

async function openAndSearch(search: string) {
  useSearchModal().isModalOpen.value = true

  const wrapper = await mountModal()

  await wrapper.find('input').setValue(search)
  await nextTick()

  return wrapper
}

function optionIds(wrapper: Awaited<ReturnType<typeof mountModal>>) {
  return wrapper.findAll('[role="option"]').map((option) => {
    return option.attributes('id')
  })
}

function headingTexts(wrapper: Awaited<ReturnType<typeof mountModal>>) {
  return wrapper.findAll('[role="listbox"] > [aria-hidden="true"]')
    .map(heading => heading.text())
}

const FIND = 'search-option-find-in-chats'

async function waitForDebouncedSearch() {
  await new Promise((resolve) => {
    setTimeout(resolve, 250)
  })
  await nextTick()
}

/** Long enough on a busy machine, shorter than the collapse of the skeleton. */
async function waitForRecentChatsFetch() {
  await new Promise((resolve) => {
    setTimeout(resolve, 25)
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
    hasSpaces.value = false
    isSpaceModalOpen.value = false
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

  it('lists no pages before the person types', async () => {
    useSearchModal().isModalOpen.value = true
    mocks.fetchMock.mockResolvedValue(createHistoryResponse())
    isAdmin.value = true
    hasOrganizations.value = true

    const wrapper = await mountModal()
    await waitForRecentChatsFetch()

    expect(optionIds(wrapper)).toEqual([])
    expect(wrapper.find('input').attributes('placeholder'))
      .toBe('Search chats and pages...')
  })

  it('says what to type when there are no recent chats', async () => {
    useSearchModal().isModalOpen.value = true
    mocks.fetchMock.mockResolvedValue(createHistoryResponse())

    const wrapper = await mountModal()
    const hint = '[data-testid="search-empty-hint"]'

    expect(wrapper.find(hint).exists()).toBe(false)

    await waitForRecentChatsFetch()
    await waitForDebouncedSearch()

    expect(wrapper.get(hint).text())
      .toBe('Type to find a chat, a page or a setting.')

    await wrapper.find('input').setValue('security')

    expect(wrapper.find(hint).exists()).toBe(false)
  })

  it.each([
    ['sec', 'search-option-security', '/profile/security'],
    ['password', 'search-option-security', '/profile/security'],
    ['api', 'search-option-keys', '/profile/keys'],
    ['memory', 'search-option-memory', '/profile/memory'],
    ['pref', 'search-option-preferences', '/profile/preferences'],
    ['storage', 'search-option-storage', '/profile/storage'],
    ['apps', 'search-option-connected-apps', '/profile/connected-apps'],
    ['labs', 'search-option-labs', '/profile/labs'],
    ['history', 'search-option-history', '/chats/history'],
    ['projects', 'search-option-projects', '/chats/projects'],
    ['shared', 'search-option-shared', '/chats/shared'],
    ['new', 'search-option-new-chat', '/chats/new'],
    ['home', 'search-option-home', '/'],
  ])('typing "%s" puts %s first and Enter opens %s',
    async (search, id, path) => {
      let isOpenDuringNavigate: boolean | null = null

      mocks.navigateToMock.mockImplementation(() => {
        isOpenDuringNavigate = useSearchModal().isModalOpen.value

        return Promise.resolve()
      })

      const wrapper = await openAndSearch(search)

      expect(optionIds(wrapper)[0]).toBe(id)
      expect(wrapper.get(`#${id} .iconify`).exists()).toBe(true)

      await wrapper.find('input').trigger('keydown', { key: 'Enter' })

      expect(mocks.navigateToMock).toHaveBeenCalledWith(path)
      expect(isOpenDuringNavigate).toBe(false)
      expect(closeSpy).toHaveBeenCalled()
    })

  it.each([
    ['artifacts', artifactsActive, '/chats/artifacts'],
    ['documents', documentsActive, '/chats/documents'],
    ['skills', skillsActive, '/chats/skills'],
    ['connectors', connectorsActive, '/chats/connectors'],
  ])('finds %s only with the feature', async (name, active, path) => {
    const without = await openAndSearch(name)

    expect(optionIds(without)).toEqual([FIND])

    without.unmount()
    active.value = true

    const wrapper = await openAndSearch(name)

    await wrapper.get(`#search-option-${name}`).trigger('click')

    expect(mocks.navigateToMock).toHaveBeenCalledWith(path)
  })

  it('finds the list of organizations for people who have them', async () => {
    const without = await openAndSearch('organizations')

    expect(optionIds(without)).toEqual([FIND])

    without.unmount()
    hasOrganizations.value = true

    const wrapper = await openAndSearch('organizations')

    await wrapper.get('#search-option-organizations').trigger('click')

    expect(mocks.navigateToMock).toHaveBeenCalledWith('/profile/organizations')
  })

  it('sends Besidka tool permissions to the page that has them', async () => {
    besidkaToolsActive.value = true

    const labs = await openAndSearch('besidka tool')

    await labs.get('#search-option-besidka-tool-permissions').trigger('click')

    expect(mocks.navigateToMock)
      .toHaveBeenLastCalledWith('/profile/labs?panel=besidka-tool-permissions')

    labs.unmount()
    connectorsActive.value = true

    const connectors = await openAndSearch('besidka tool')

    await connectors.get('#search-option-besidka-tool-permissions')
      .trigger('click')

    expect(mocks.navigateToMock)
      .toHaveBeenLastCalledWith(expect.stringContaining('/chats/connectors'))
  })

  it('finds the admin pages for the site admin only', async () => {
    const member = await openAndSearch('admin')

    expect(optionIds(member)).toEqual([FIND])

    member.unmount()
    isAdmin.value = true

    const wrapper = await openAndSearch('admin')

    expect(optionIds(wrapper)).toEqual([
      'search-option-admin',
      'search-option-admin-organizations',
      'search-option-admin-reports',
      FIND,
    ])

    await wrapper.get('#search-option-admin-reports').trigger('click')

    expect(mocks.navigateToMock)
      .toHaveBeenCalledWith('/admin/artifact-reports')
  })

  it('finds nothing of the account while signed out', async () => {
    loggedIn.value = false
    isAdmin.value = true

    for (const search of ['admin', 'security', 'quick', 'projects']) {
      const wrapper = await openAndSearch(search)

      expect(optionIds(wrapper), search).toEqual([FIND])

      wrapper.unmount()
    }

    const cookies = await openAndSearch('cookie')

    expect(optionIds(cookies)).toEqual(['search-option-cookies', FIND])
  })

  it('orders the groups: pages, actions, chats, then all chats', async () => {
    mocks.fetchMock.mockResolvedValue(createHistoryResponse({
      chats: [createHistoryChat({ id: 'c1', slug: 'c1' })],
    }))

    const wrapper = await openAndSearch('chat')

    await waitForDebouncedSearch()

    expect(headingTexts(wrapper)).toEqual(['Pages', 'Actions', 'Chats'])
    expect(optionIds(wrapper)).toEqual([
      'search-option-new-chat',
      'search-option-history',
      'search-option-chat-tool-permissions',
      'search-option-chat-c1',
      FIND,
    ])
    expect(wrapper.get(`#${FIND}`).text()).toBe('Find "chat" in all chats')
  })

  it('has no theme row in a space with one mode', async () => {
    const free = await openAndSearch('dark')

    expect(optionIds(free)[0]).toBe('search-option-theme')

    free.unmount()
    canChangeMode.value = false

    const forced = await openAndSearch('dark')

    expect(optionIds(forced)).toEqual([FIND])
  })

  it('calls toggle() for the theme row without closing the modal', async () => {
    currentPreference.value = 'dark'

    const wrapper = await openAndSearch('theme')
    const theme = wrapper.get('#search-option-theme')

    expect(theme.get('.iconify').classes()).toContain('i-lucide:moon')

    await theme.trigger('click')

    expect(mocks.toggleThemeMock).toHaveBeenCalledTimes(1)
    expect(useSearchModal().isModalOpen.value).toBe(true)
  })

  it('pins and unpins the sidebar only where the pill can hide', async () => {
    const hidden = await openAndSearch('sidebar')

    expect(optionIds(hidden)).toEqual([FIND])

    hidden.unmount()
    showPinToggle.value = true

    const pin = await openAndSearch('sidebar')

    expect(pin.get('#search-option-pin-sidebar').text()).toBe('Pin sidebar')

    await pin.get('#search-option-pin-sidebar').trigger('click')

    expect(mocks.setSidebarPinnedMock).toHaveBeenLastCalledWith(true)
    expect(useSearchModal().isModalOpen.value).toBe(false)

    pin.unmount()
    sidebarPinned.value = true

    const unpin = await openAndSearch('sidebar')

    expect(unpin.get('#search-option-pin-sidebar').text())
      .toBe('Unpin sidebar')

    await unpin.get('#search-option-pin-sidebar').trigger('click')

    expect(mocks.setSidebarPinnedMock).toHaveBeenLastCalledWith(false)
  })

  it('opens the feedback window only with the flag', async () => {
    const without = await openAndSearch('feedback')

    expect(optionIds(without)).toEqual([FIND])

    without.unmount()
    feedbackActive.value = true

    const wrapper = await openAndSearch('feedback')

    await wrapper.get('#search-option-feedback').trigger('click')
    await new Promise((resolve) => {
      requestAnimationFrame(resolve)
    })

    expect(mocks.openFeedbackMock).toHaveBeenCalledWith({ channel: 'search' })
  })

  it('opens the list of spaces only for people who have spaces', async () => {
    const without = await openAndSearch('space')

    expect(optionIds(without)).not.toContain('search-option-space')

    without.unmount()
    hasSpaces.value = true

    const wrapper = await openAndSearch('change space')

    await wrapper.get('#search-option-space').trigger('click')
    await new Promise((resolve) => {
      requestAnimationFrame(resolve)
    })

    expect(isSpaceModalOpen.value).toBe(true)
    expect(useSearchModal().isModalOpen.value).toBe(false)
  })

  it('opens the cookie settings and closes the modal', async () => {
    const wrapper = await openAndSearch('cookies')

    expect(wrapper.get('#search-option-cookies').text())
      .toBe('Cookie settings')

    await wrapper.get('#search-option-cookies').trigger('click')

    expect(mocks.expandCookieSettingsMock).toHaveBeenCalledOnce()
    expect(useSearchModal().isModalOpen.value).toBe(false)
    expect(closeSpy).toHaveBeenCalled()
  })

  it('requests the files-modal handoff without navigating while already on a chat route', async () => {
    mockRoute.name = 'chats-slug'
    mockRoute.path = '/chats/abc123'

    const wrapper = await openAndSearch('files')

    await wrapper.get('#search-option-attachments').trigger('click')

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

    const wrapper = await openAndSearch('attachments')

    await wrapper.get('#search-option-attachments').trigger('click')

    expect(mocks.navigateToMock).toHaveBeenCalledWith('/chats/new')
    expect(useFilesModalHandoff().pendingOpen.value).toEqual({
      tab: 'select',
      source: 'upload',
      targetPath: '/chats/new',
    })
  })

  it('keeps the chosen page when the chats arrive after it', async () => {
    mocks.fetchMock.mockResolvedValue(createHistoryResponse({
      chats: [createHistoryChat({ id: 'c1', slug: 'c1' })],
    }))

    const wrapper = await openAndSearch('chat')

    await wrapper.find('input').trigger('keydown', { key: 'ArrowDown' })
    await waitForDebouncedSearch()

    expect(wrapper.find('#search-option-chat-c1').exists()).toBe(true)
    expect(wrapper.get('[aria-selected="true"]').attributes('id'))
      .toBe('search-option-history')

    await wrapper.find('input').setValue('chats')

    expect(wrapper.get('[aria-selected="true"]').attributes('id'))
      .toBe(optionIds(wrapper)[0])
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

    const wrapper = await openAndSearch('attachments')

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
      .toBe(false)
  })

  it('runs "Find in all chats" on Enter before the debounced fetch resolves', async () => {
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

    expect(headingTexts(wrapper)).toEqual([])
    expect(optionIds(wrapper)).toEqual([FIND])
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
      .filter((id): id is string => /^search-option-chat-[pc]\d$/.test(id ?? ''))

    expect(ids).toEqual([
      'search-option-chat-p1',
      'search-option-chat-p2',
      'search-option-chat-c1',
      'search-option-chat-c2',
      'search-option-chat-c3',
    ])
  })

  it('walks the rows with the arrow keys and wraps around', async () => {
    const wrapper = await openAndSearch('chat')
    const ids = optionIds(wrapper)
    const active = () => {
      return wrapper.find('input').attributes('aria-activedescendant')
    }

    await nextTick()

    expect(active()).toBe(ids[0])

    for (const id of [...ids.slice(1), ids[0]]) {
      await wrapper.find('input').trigger('keydown', { key: 'ArrowDown' })
      await nextTick()
      expect(active()).toBe(id)
    }

    await wrapper.find('input').trigger('keydown', { key: 'ArrowUp' })
    await nextTick()
    expect(active()).toBe(FIND)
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
    it('fetches recent chats with limit 5 when the modal opens with an empty query', async () => {
      useSearchModal().isModalOpen.value = true
      mocks.fetchMock.mockResolvedValue(createHistoryResponse())

      await mountModal()
      await waitForRecentChatsFetch()

      expect(mocks.fetchMock).toHaveBeenCalledWith('/api/v1/chats/history', {
        query: { limit: 5 },
      })
    })

    it('merges pinned and non-pinned chats strictly by activityAt desc, capped at 5, without hoisting an older pinned chat', async () => {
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
      const chatOld = createHistoryChat({
        id: 'chat-old',
        slug: 'chat-old',
        activityAt: '2026-02-20T00:00:00.000Z',
      })
      const chatOlder = createHistoryChat({
        id: 'chat-older',
        slug: 'chat-older',
        activityAt: '2026-02-10T00:00:00.000Z',
      })
      const chatExcluded = createHistoryChat({
        id: 'chat-excluded',
        slug: 'chat-excluded',
        activityAt: '2026-02-01T00:00:00.000Z',
      })

      mocks.fetchMock.mockResolvedValue(createHistoryResponse({
        pinned: [pinnedButOlder],
        chats: [chatNewest, chatMiddle, chatOld, chatOlder, chatExcluded],
      }))

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      const ids = wrapper.findAll('[role="option"]')
        .map(option => option.attributes('id'))
        .filter((id): id is string => !!id?.startsWith('search-option-recent-'))

      expect(ids).toEqual([
        'search-option-recent-chat-newest',
        'search-option-recent-chat-middle',
        'search-option-recent-pinned-older',
        'search-option-recent-chat-old',
        'search-option-recent-chat-older',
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

    it('shows the recent chats and nothing else', async () => {
      useSearchModal().isModalOpen.value = true
      mocks.fetchMock.mockResolvedValue(createHistoryResponse({
        chats: [createHistoryChat({ id: 'recent-1', slug: 'recent-1' })],
      }))

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      expect(headingTexts(wrapper)).toEqual(['Recent'])
      expect(optionIds(wrapper)).toEqual(['search-option-recent-recent-1'])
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

    it('reserves five skeleton rows under the Recent heading while the '
      + 'chats load, outside the keyboard options', async () => {
      useSearchModal().isModalOpen.value = true
      deferHistory()

      const wrapper = await mountModal()
      await waitForRecentChatsFetch()

      const skeleton = wrapper.find('[data-testid="search-recent-skeleton"]')

      expect(skeleton.exists()).toBe(true)
      expect(skeleton.find('[aria-hidden="true"]').exists()).toBe(true)
      expect(skeleton.text()).toContain('Recent')
      expect(skeleton.findAll('.skeleton.skeleton--default')).toHaveLength(5)
      expect(skeleton.findAll('[role="option"]')).toHaveLength(0)
      expect(optionIds(wrapper)).toEqual([])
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

      await vi.waitFor(() => {
        const { classList } = wrapper
          .get('[data-testid="search-recent-skeleton"]').element

        expect([...classList])
          .toEqual(expect.arrayContaining(['grid-rows-[0fr]', 'opacity-0']))
      }, { interval: 5 })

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

      await wrapper.find('input').setValue('growth')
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
