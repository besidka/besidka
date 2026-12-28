<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      data-testid="search-modal"
      class="js-search-modal modal modal-bottom sm:modal-middle"
      aria-label="Search"
      @close="onDialogClosed"
    >
      <div
        ref="panel"
        tabindex="-1"
        class="modal-box sheet-safe-padding max-w-lg max-h-[80vh] flex flex-col gap-3"
      >
        <div class="shrink-0">
          <UiSearchInput
            ref="searchInputRef"
            v-model="query"
            class="input-sm"
            :is-searching="isSearching"
            :show-keyboard-hint="false"
            placeholder="Search chats and actions..."
            @keydown="onSearchKeydown"
          />
          <p
            v-if="hasSpaces"
            class="mt-2 px-3 text-xs text-base-content/70 wrap-anywhere"
            data-testid="search-space"
          >
            Chats of {{ organization?.name ?? 'your personal space' }}
          </p>
        </div>

        <div
          ref="list"
          role="listbox"
          aria-label="Search results and actions"
          data-testid="search-modal-results"
          class="flex-1 min-h-0 overflow-y-auto -mx-1.5 px-1.5"
        >
          <div
            v-if="isRecentSkeletonShown"
            class="grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none"
            :class="isRecentLoading
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0'"
            data-testid="search-recent-skeleton"
          >
            <div
              class="min-h-0 overflow-hidden"
              aria-hidden="true"
            >
              <div class="px-3 pt-3 pb-1 text-xs font-semibold uppercase text-base-content/70">
                Recent
              </div>
              <div
                v-for="skeletonIndex in RECENT_CHATS_LIMIT"
                :key="skeletonIndex"
                class="h-13.5 py-1"
              >
                <div class="skeleton skeleton--default size-full rounded-box" />
              </div>
            </div>
          </div>

          <template
            v-for="group in groups"
            :key="group.id"
          >
            <div
              v-if="group.heading"
              aria-hidden="true"
              class="px-3 pt-3 pb-1 text-xs font-semibold uppercase text-base-content/70"
            >
              {{ group.heading }}
            </div>

            <template
              v-for="item in group.items"
              :key="item.id"
            >
              <SearchResultRow
                v-if="item.chat"
                :id="item.id"
                role="option"
                :aria-selected="item.index === activeIndex"
                :chat="item.chat"
                :active="item.index === activeIndex"
                :pin-pending="pendingPinChatId === item.chat.id"
                @mousemove="activeIndex = item.index"
                @select="item.run()"
                @pin="togglePin(item.chat)"
              />
              <div
                v-else
                :id="item.id"
                role="option"
                :aria-selected="item.index === activeIndex"
                data-testid="search-command-row"
                class="flex items-center gap-2.5 rounded-box px-3 py-2 cursor-pointer transition-colors"
                :class="item.index === activeIndex
                  ? 'bg-base-content/10'
                  : 'hover:bg-base-content/5'"
                @click="item.run()"
                @mousemove="activeIndex = item.index"
              >
                <Icon
                  v-if="item.iconName"
                  :name="item.iconName"
                  size="16"
                  class="shrink-0 opacity-70"
                />
                <span class="truncate text-sm">
                  {{ item.label }}
                </span>
              </div>
            </template>
          </template>
        </div>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button>Close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { HistoryChat } from '#shared/types/history.d'
import { parseError } from 'evlog'
import { MIN_SEARCH_LENGTH } from '#shared/utils/search'
import { getBesidkaToolPermissionsPath } from '~/utils/besidka-tool-permissions'

interface SearchInputInstance {
  inputRef: HTMLInputElement | null
}

interface SearchModalEntry {
  id: string
  iconName?: string
  label?: string
  chat?: HistoryChat
  run: () => void
}

interface SearchModalItem extends SearchModalEntry {
  index: number
}

interface SearchModalGroup<Item = SearchModalItem> {
  id: string
  heading: string | null
  items: Item[]
}

const RESULTS_LIMIT = 5
const SEARCH_DEBOUNCE_MS = 180

const route = useRoute()
const { loggedIn } = useAuth()
const isAdmin = useIsAdmin()
const hasOrganizations = useHasOrganizations()
const artifactsFeature = useFeature('artifacts')
const documentsFeature = useFeature('documents')
const skillsFeature = useFeature('skills')
const besidkaToolsFeature = useFeature('besidka-tools')
const connectorsFeature = useFeature('connectors')
const { isModalOpen, openSearchModal, closeSearchModal } = useSearchModal()
const { hasSpaces, organization } = useSpace()
const { canChangeMode, currentPreference, toggle } = useThemeToggle()
const { sidebarPinned, setSidebarPinned } = useUserSetting()
const { showPinToggle } = useSidebarPinToggle()
const cookieConsentUi = useCookieConsentUi()
const feedbackFeature = useFeature('feedback')
const feedbackModal = useFeedbackModal()
const {
  pendingOpen: pendingFilesModalOpen,
  requestOpen: requestFilesModalOpen,
  clearPendingOpen: clearPendingFilesModalOpen,
} = useFilesModalHandoff()

const modal = useTemplateRef<HTMLDialogElement>('modal')
const panel = useTemplateRef<HTMLDivElement>('panel')
const list = useTemplateRef<HTMLElement>('list')
const searchInputRef = shallowRef<SearchInputInstance | null>(null)

const RECENT_CHATS_LIMIT = 3
const RECENT_SKELETON_COLLAPSE_MS = 220

const query = shallowRef<string>('')
const results = shallowRef<HistoryChat[]>([])
const recentChats = shallowRef<HistoryChat[]>([])
const isSearching = shallowRef<boolean>(false)
const hasLoadedRecentChats = shallowRef<boolean>(false)
const isRecentLoading = shallowRef<boolean>(false)
const isRecentCollapsing = shallowRef<boolean>(false)
const activeIndex = shallowRef<number>(0)
const pendingPinChatId = shallowRef<string | null>(null)

let requestId = 0
let recentChatsRequestId = 0
let collapseTimer: ReturnType<typeof setTimeout> | undefined

const trimmedQuery = computed<string>(() => query.value.trim())

const hasSearchQuery = computed<boolean>(() => {
  return trimmedQuery.value.length >= MIN_SEARCH_LENGTH
})

const isRecentSkeletonShown = computed<boolean>(() => {
  return !hasSearchQuery.value
    && (isRecentLoading.value || isRecentCollapsing.value)
})

const themeIconName = computed<string>(() => {
  if (currentPreference.value === 'light') {
    return 'lucide:sun'
  }

  if (currentPreference.value === 'dark') {
    return 'lucide:moon'
  }

  return 'lucide:sun-moon'
})

const { open: openQuickSettingsModal } = useQuickSettingsModal()

function dismiss() {
  closeSearchModal()
  modal.value?.close()
}

const { open: openChatToolPermissions } = useChatToolPermissionsPanel()

function openChatToolPermissionsPanel() {
  dismiss()
  openChatToolPermissions()
}

async function goTo(path: string) {
  dismiss()

  await navigateTo(path)
}

function toggleTheme() {
  toggle()
}

async function toggleSidebarPin() {
  dismiss()

  await setSidebarPinned(!sidebarPinned.value)
}

function openQuickSettings() {
  dismiss()
  requestAnimationFrame(() => {
    openQuickSettingsModal()
  })
}

function openCookieSettings() {
  dismiss()
  cookieConsentUi.expand()
}

function openFeedback() {
  dismiss()
  requestAnimationFrame(() => {
    feedbackModal.open({ channel: 'search' })
  })
}

async function openAttachments() {
  dismiss()

  const isOnChatPage = route.name === 'chats-slug' || route.name === 'chats-new'
  const targetPath = isOnChatPage ? route.path : '/chats/new'

  requestFilesModalOpen('select', targetPath, 'upload')

  if (isOnChatPage) {
    return
  }

  await navigateTo(targetPath)
}

async function findInChats() {
  const search = trimmedQuery.value

  dismiss()

  await navigateTo({ path: '/chats/history', query: { search } })
}

/**
 * Exactly the pages under `/profile`, in the order of the profile tabs. Shown
 * to a signed-in user only: every row needs an account.
 */
function buildSettingsGroup(): SearchModalGroup<SearchModalEntry> {
  return {
    id: 'settings',
    heading: 'Settings',
    items: [
      {
        id: 'search-option-security',
        iconName: 'lucide:shield-check',
        label: 'Security',
        run: () => goTo('/profile/security'),
      },
      {
        id: 'search-option-keys',
        iconName: 'lucide:key-round',
        label: 'API Keys',
        run: () => goTo('/profile/keys'),
      },
      {
        id: 'search-option-memory',
        iconName: 'lucide:book-user',
        label: 'Memory',
        run: () => goTo('/profile/memory'),
      },
      {
        id: 'search-option-preferences',
        iconName: 'lucide:sliders-horizontal',
        label: 'Preferences',
        run: () => goTo('/profile/preferences'),
      },
      {
        id: 'search-option-storage',
        iconName: 'lucide:hard-drive',
        label: 'Storage',
        run: () => goTo('/profile/storage'),
      },
      {
        id: 'search-option-connected-apps',
        iconName: 'lucide:plug',
        label: 'Connected apps',
        run: () => goTo('/profile/connected-apps'),
      },
      ...(hasOrganizations.value
        ? [{
          id: 'search-option-organizations',
          iconName: 'lucide:building-2',
          label: 'Organizations',
          run: () => goTo('/profile/organizations'),
        }]
        : []),
      {
        id: 'search-option-labs',
        iconName: 'lucide:flask-conical',
        label: 'Labs',
        run: () => goTo('/profile/labs'),
      },
      {
        id: 'search-option-chat-tool-permissions',
        iconName: 'lucide:sliders-horizontal',
        label: 'Chat tool permissions',
        run: openChatToolPermissionsPanel,
      },
      ...(besidkaToolsFeature.value.active
        ? [{
          id: 'search-option-besidka-tool-permissions',
          iconName: 'lucide:wrench',
          label: 'Besidka tool permissions',
          run: () => goTo(
            getBesidkaToolPermissionsPath(connectorsFeature.value.active),
          ),
        }]
        : []),
    ],
  }
}

function buildAdminGroup(): SearchModalGroup<SearchModalEntry> {
  return {
    id: 'admin',
    heading: 'Admin',
    items: [
      {
        id: 'search-option-admin',
        iconName: 'lucide:shield-ellipsis',
        label: 'Admin',
        run: () => goTo('/admin'),
      },
      {
        id: 'search-option-admin-organizations',
        iconName: 'lucide:building-2',
        label: 'Organizations of the site',
        run: () => goTo('/admin/organizations'),
      },
      {
        id: 'search-option-admin-reports',
        iconName: 'lucide:flag-triangle-right',
        label: 'Content reports',
        run: () => goTo('/admin/artifact-reports'),
      },
    ],
  }
}

/**
 * The look and the chrome of the app, last in the list. Pinning the sidebar is
 * saved to the account through the user settings, so "This device" would be
 * untrue; the group is simply "Interface". Cookie settings stays a visible
 * row: withdrawing consent must be as easy as giving it. The group shows
 * signed out too, when the Settings rows are hidden.
 */
function buildInterfaceGroup(): SearchModalGroup<SearchModalEntry> {
  return {
    id: 'interface',
    heading: 'Interface',
    items: [
      ...(loggedIn.value
        ? [{
          id: 'search-option-quick-settings',
          iconName: 'lucide:sliders-horizontal',
          label: 'Quick settings',
          run: openQuickSettings,
        }]
        : []),
      ...(canChangeMode.value
        ? [{
          id: 'search-option-theme',
          iconName: themeIconName.value,
          label: 'Toggle Theme',
          run: toggleTheme,
        }]
        : []),
      ...(showPinToggle.value
        ? [{
          id: 'search-option-pin-sidebar',
          iconName: sidebarPinned.value ? 'lucide:pin-off' : 'lucide:pin',
          label: sidebarPinned.value ? 'Unpin sidebar' : 'Pin sidebar',
          run: toggleSidebarPin,
        }]
        : []),
      ...(loggedIn.value && feedbackFeature.value.enabled
        ? [{
          id: 'search-option-feedback',
          iconName: 'lucide:message-square-heart',
          label: 'Send feedback',
          run: openFeedback,
        }]
        : []),
      {
        id: 'search-option-cookies',
        iconName: 'lucide:cookie',
        label: 'Cookie settings',
        run: openCookieSettings,
      },
    ],
  }
}

function buildCommandGroups(): SearchModalGroup<SearchModalEntry>[] {
  const commandGroups: SearchModalGroup<SearchModalEntry>[] = []

  if (recentChats.value.length) {
    commandGroups.push({
      id: 'recent',
      heading: 'Recent',
      items: recentChats.value.map((chat) => {
        return {
          id: `search-option-recent-${chat.id}`,
          chat,
          run: () => goTo(`/chats/${chat.slug}`),
        }
      }),
    })
  }

  commandGroups.push(
    {
      id: 'chat',
      heading: 'Chat',
      items: [
        {
          id: 'search-option-history',
          iconName: 'lucide:history',
          label: 'Manage Chat History',
          run: () => goTo('/chats/history'),
        },
        {
          id: 'search-option-attachments',
          iconName: 'lucide:paperclip',
          label: 'View All Uploaded Attachments',
          run: openAttachments,
        },
        {
          id: 'search-option-projects',
          iconName: 'lucide:folder',
          label: 'Projects',
          run: () => goTo('/chats/projects'),
        },
        ...(artifactsFeature.value.active
          ? [{
            id: 'search-option-artifacts',
            iconName: 'lucide:app-window',
            label: 'Artifacts',
            run: () => goTo('/chats/artifacts'),
          }]
          : []),
        ...(documentsFeature.value.active
          ? [{
            id: 'search-option-documents',
            iconName: 'lucide:file-text',
            label: 'Documents',
            run: () => goTo('/chats/documents'),
          }]
          : []),
        ...(skillsFeature.value.active
          ? [{
            id: 'search-option-skills',
            iconName: 'lucide:sparkles',
            label: 'Skills',
            run: () => goTo('/chats/skills'),
          }]
          : []),
        ...(connectorsFeature.value.active
          ? [{
            id: 'search-option-connectors',
            iconName: 'lucide:cable',
            label: 'Connectors',
            run: () => goTo('/chats/connectors'),
          }]
          : []),
      ],
    },
    ...(loggedIn.value ? [buildSettingsGroup()] : []),
    ...(loggedIn.value && isAdmin.value ? [buildAdminGroup()] : []),
    buildInterfaceGroup(),
  )

  return commandGroups
}

function buildResultGroups(): SearchModalGroup<SearchModalEntry>[] {
  const resultGroups: SearchModalGroup<SearchModalEntry>[] = []

  if (results.value.length) {
    resultGroups.push({
      id: 'chats',
      heading: 'Chats',
      items: results.value.map((chat) => {
        return {
          id: `search-option-chat-${chat.id}`,
          chat,
          run: () => goTo(`/chats/${chat.slug}`),
        }
      }),
    })
  }

  resultGroups.push({
    id: 'actions',
    heading: 'Actions',
    items: [
      {
        id: 'search-option-find-in-chats',
        iconName: 'lucide:search',
        label: `Find "${trimmedQuery.value}" in chats`,
        run: findInChats,
      },
    ],
  })

  return resultGroups
}

const groups = computed<SearchModalGroup[]>(() => {
  const rawGroups = hasSearchQuery.value
    ? buildResultGroups()
    : buildCommandGroups()
  const indexedGroups: SearchModalGroup[] = []

  let index = 0

  for (const group of rawGroups) {
    const items: SearchModalItem[] = []

    for (const entry of group.items) {
      items.push({ ...entry, index })
      index += 1
    }

    indexedGroups.push({ ...group, items })
  }

  return indexedGroups
})

const items = computed<SearchModalItem[]>(() => {
  return groups.value.flatMap((group) => {
    return group.items
  })
})

const activeDescendantId = computed<string | null>(() => {
  return items.value[activeIndex.value]?.id ?? null
})

function syncActiveDescendant() {
  const input = searchInputRef.value?.inputRef

  if (!input) {
    return
  }

  if (!activeDescendantId.value) {
    input.removeAttribute('aria-activedescendant')

    return
  }

  input.setAttribute('aria-activedescendant', activeDescendantId.value)
}

async function scrollActiveIntoView() {
  await nextTick()

  const activeId = activeDescendantId.value

  if (!activeId) {
    return
  }

  const element = list.value?.querySelector<HTMLElement>(`[id="${activeId}"]`)

  element?.scrollIntoView?.({ block: 'nearest' })
}

function moveActive(step: number) {
  const total = items.value.length

  if (!total) {
    return
  }

  activeIndex.value = (activeIndex.value + step + total) % total
  scrollActiveIntoView()
}

function runActive() {
  const item = items.value[activeIndex.value]

  if (!item) {
    return
  }

  item.run()
}

function onSearchKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveActive(1)

    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveActive(-1)

    return
  }

  if (event.key === 'Enter') {
    event.preventDefault()
    runActive()
  }
}

const runSearch = useDebounceFn(async () => {
  const search = trimmedQuery.value

  if (search.length < MIN_SEARCH_LENGTH) {
    return
  }

  requestId += 1

  const currentRequestId = requestId

  try {
    const response = await $fetch('/api/v1/chats/history', {
      query: {
        search,
        limit: RESULTS_LIMIT,
      },
    })

    if (currentRequestId !== requestId) {
      return
    }

    results.value = [
      ...response.pinned,
      ...response.chats,
    ].slice(0, RESULTS_LIMIT)
    activeIndex.value = 0
  } catch {
    if (currentRequestId !== requestId) {
      return
    }

    results.value = []
    activeIndex.value = 0
  }

  isSearching.value = false
}, SEARCH_DEBOUNCE_MS)

function finishRecentLoading() {
  hasLoadedRecentChats.value = true
  isRecentLoading.value = false

  if (recentChats.value.length) {
    return
  }

  isRecentCollapsing.value = true
  clearTimeout(collapseTimer)
  collapseTimer = setTimeout(() => {
    isRecentCollapsing.value = false
  }, RECENT_SKELETON_COLLAPSE_MS)
}

async function fetchRecentChats() {
  recentChatsRequestId += 1

  const currentRecentChatsRequestId = recentChatsRequestId

  try {
    const response = await $fetch('/api/v1/chats/history', {
      query: { limit: RECENT_CHATS_LIMIT },
    })

    if (currentRecentChatsRequestId !== recentChatsRequestId) {
      return
    }

    recentChats.value = [
      ...response.pinned,
      ...response.chats,
    ].sort((a, b) => {
      return new Date(b.activityAt).getTime() - new Date(a.activityAt).getTime()
    }).slice(0, RECENT_CHATS_LIMIT)
  } catch {
    if (currentRecentChatsRequestId !== recentChatsRequestId) {
      return
    }
  }

  finishRecentLoading()
}

function replaceChat(
  historyChats: HistoryChat[],
  updatedChat: HistoryChat,
): HistoryChat[] {
  return historyChats.map((historyChat) => {
    return historyChat.id === updatedChat.id ? updatedChat : historyChat
  })
}

async function togglePin(chat: HistoryChat) {
  if (pendingPinChatId.value) {
    return
  }

  pendingPinChatId.value = chat.id

  try {
    const response = await $fetch('/api/v1/chats/history/pin', {
      method: 'POST',
      body: { chatId: chat.id, pinned: !chat.pinnedAt },
    })
    const updatedChat: HistoryChat = {
      ...chat,
      pinnedAt: response.pinnedAt,
      activityAt: new Date().toISOString(),
    }

    recentChats.value = replaceChat(recentChats.value, updatedChat)
    results.value = replaceChat(results.value, updatedChat)
    setHistoryChatPinned(updatedChat)
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to toggle pin',
      parsedException.why,
    )
  } finally {
    pendingPinChatId.value = null
  }
}

function resetState() {
  requestId += 1
  query.value = ''
  results.value = []
  isSearching.value = false
  activeIndex.value = 0
}

function onDialogClosed() {
  closeSearchModal()
  resetState()
}

function isCoarsePointer(): boolean {
  return window.matchMedia('(pointer: coarse)').matches
}

async function focusSearchInput() {
  await nextTick()

  if (isCoarsePointer()) {
    panel.value?.focus()

    return
  }

  searchInputRef.value?.inputRef?.focus()
  syncActiveDescendant()
}

watch(trimmedQuery, (search) => {
  if (search.length < MIN_SEARCH_LENGTH) {
    requestId += 1
    results.value = []
    isSearching.value = false
    activeIndex.value = 0

    return
  }

  isSearching.value = true
  runSearch()
})

watch(hasSearchQuery, () => {
  activeIndex.value = 0
})

watch(loggedIn, (isLoggedIn) => {
  if (isLoggedIn) {
    return
  }

  recentChatsRequestId += 1
  recentChats.value = []
  hasLoadedRecentChats.value = false
  isRecentLoading.value = false
  isRecentCollapsing.value = false
})

watch(activeDescendantId, () => {
  syncActiveDescendant()
}, { flush: 'post' })

let hasOpenedDialog = false

watch([isModalOpen, modal], ([open, dialog]) => {
  if (!dialog) {
    return
  }

  if (!open) {
    hasOpenedDialog = false
    dialog.close()

    return
  }

  if (hasOpenedDialog) {
    return
  }

  hasOpenedDialog = true
  dialog.showModal()
  focusSearchInput()

  if (!hasSearchQuery.value) {
    isRecentLoading.value = loggedIn.value && !hasLoadedRecentChats.value

    setTimeout(() => {
      fetchRecentChats()
    })
  }
}, { immediate: true, flush: 'post' })

watch(() => route.path, (routePath) => {
  if (!pendingFilesModalOpen.value) {
    return
  }

  if (routePath === pendingFilesModalOpen.value.targetPath) {
    return
  }

  clearPendingFilesModalOpen()
})

function onGlobalKeydown(event: KeyboardEvent) {
  if (!loggedIn.value) {
    return
  }

  if (document.querySelector('dialog[open]')) {
    return
  }

  if (!(event.metaKey || event.ctrlKey)) {
    return
  }

  if (event.key?.toLowerCase() !== 'k') {
    return
  }

  event.preventDefault()
  openSearchModal()
}

onMounted(() => {
  document.addEventListener('keydown', onGlobalKeydown)
  syncActiveDescendant()
})

onBeforeUnmount(() => {
  clearTimeout(collapseTimer)
  document.removeEventListener('keydown', onGlobalKeydown)
  requestId += 1
  recentChatsRequestId += 1
})
</script>
