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
            class="input-sm pointer-coarse:h-12"
            :is-searching="isSearching"
            :show-keyboard-hint="false"
            placeholder="Search chats and pages..."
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
          aria-label="Search results"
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
                class="flex items-center gap-2.5 rounded-box px-3 py-2 pointer-coarse:min-h-12 cursor-pointer transition-colors"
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
        <p
          v-if="isEmptyHintShown"
          class="shrink-0 px-3 pb-3 text-sm text-base-content/70"
          data-testid="search-empty-hint"
        >
          Type to find a chat, a page or a setting.
        </p>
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
import type { SearchCommand } from '~/composables/search-commands'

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
const { isModalOpen, openSearchModal, closeSearchModal } = useSearchModal()
const { hasSpaces, organization } = useSpace()
const {
  pendingOpen: pendingFilesModalOpen,
  clearPendingOpen: clearPendingFilesModalOpen,
} = useFilesModalHandoff()

const modal = useTemplateRef<HTMLDialogElement>('modal')
const panel = useTemplateRef<HTMLDivElement>('panel')
const list = useTemplateRef<HTMLElement>('list')
const searchInputRef = shallowRef<SearchInputInstance | null>(null)

const RECENT_CHATS_LIMIT = 5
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

const isEmptyHintShown = computed<boolean>(() => {
  return !hasSearchQuery.value
    && !recentChats.value.length
    && !isRecentSkeletonShown.value
})

function dismiss() {
  closeSearchModal()
  modal.value?.close()
}

async function goTo(path: string) {
  dismiss()

  await navigateTo(path)
}

const { findPages, findActions } = useSearchCommands(dismiss)

async function findInChats() {
  const search = trimmedQuery.value

  dismiss()

  await navigateTo({ path: '/chats/history', query: { search } })
}

function toEntry(command: SearchCommand): SearchModalEntry {
  return {
    id: `search-option-${command.id}`,
    iconName: command.icon,
    label: command.label,
    run: command.run,
  }
}

/** The page list lives in the sidebar, so an empty search shows chats only. */
function buildRecentGroups(): SearchModalGroup<SearchModalEntry>[] {
  if (!recentChats.value.length) {
    return []
  }

  return [
    {
      id: 'recent',
      heading: 'Recent',
      items: recentChats.value.map((chat) => {
        return {
          id: `search-option-recent-${chat.id}`,
          chat,
          run: () => goTo(`/chats/${chat.slug}`),
        }
      }),
    },
  ]
}

const commandGroups = computed<SearchModalGroup<SearchModalEntry>[]>(() => {
  const commands: SearchModalGroup<SearchModalEntry>[] = [
    {
      id: 'pages',
      heading: 'Pages',
      items: findPages(trimmedQuery.value).map(toEntry),
    },
    {
      id: 'actions',
      heading: 'Actions',
      items: findActions(trimmedQuery.value).map(toEntry),
    },
  ]

  return commands.filter(group => group.items.length > 0)
})

function buildResultGroups(): SearchModalGroup<SearchModalEntry>[] {
  const resultGroups = [...commandGroups.value]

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
    id: 'find-in-chats',
    heading: null,
    items: [
      {
        id: 'search-option-find-in-chats',
        iconName: 'lucide:search',
        label: `Find "${trimmedQuery.value}" in all chats`,
        run: findInChats,
      },
    ],
  })

  return resultGroups
}

const groups = computed<SearchModalGroup[]>(() => {
  const rawGroups = hasSearchQuery.value
    ? buildResultGroups()
    : buildRecentGroups()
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

/** New chats come after the pages, so a chosen page keeps the highlight. */
function resetActiveUnlessCommand() {
  const commandCount = commandGroups.value.reduce((count, group) => {
    return count + group.items.length
  }, 0)

  if (activeIndex.value >= commandCount) {
    activeIndex.value = 0
  }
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
    resetActiveUnlessCommand()
  } catch {
    if (currentRequestId !== requestId) {
      return
    }

    results.value = []
    resetActiveUnlessCommand()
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
  activeIndex.value = 0

  if (search.length < MIN_SEARCH_LENGTH) {
    requestId += 1
    results.value = []
    isSearching.value = false

    return
  }

  isSearching.value = true
  runSearch()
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
