import type { AppPage } from '~/composables/app-pages'
import { getBesidkaToolPermissionsPath } from '~/utils/besidka-tool-permissions'

export interface SearchCommand {
  id: string
  label: string
  icon: string
  /** Other words people type to find the command. */
  keywords?: string
  run: () => void
}

function splitWords(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/**
 * Every typed word must start a word of the command, so "sec" finds Security
 * and "chat perm" finds Chat tool permissions. Commands found by name come
 * before the ones found only by a keyword.
 */
export function findSearchCommands(
  commands: SearchCommand[],
  search: string,
): SearchCommand[] {
  const searchWords = splitWords(search)

  if (!searchWords.length) {
    return []
  }

  function isMatch(text: string): boolean {
    const words = splitWords(text)

    return searchWords.every((searchWord) => {
      return words.some(word => word.startsWith(searchWord))
    })
  }

  const byName = commands.filter(({ label }) => isMatch(label))
  const byKeyword = commands.filter((command) => {
    return !byName.includes(command)
      && isMatch(`${command.label} ${command.keywords ?? ''}`)
  })

  return [...byName, ...byKeyword]
}

/**
 * The pages and actions that the search popup finds by name. `dismiss` closes
 * the popup before a command opens something else.
 */
export function useSearchCommands(dismiss: () => void) {
  const route = useRoute()
  const { loggedIn } = useAuth()
  const { libraryPages, settingsPages, organizationsPage, adminPages }
    = useAppPages()
  const besidkaToolsFeature = useFeature('besidka-tools')
  const connectorsFeature = useFeature('connectors')
  const feedbackFeature = useFeature('feedback')
  const { hasSpaces } = useSpace()
  const { isOpen: isSpaceModalOpen } = useSpaceModal()
  const { canChangeMode, currentPreference, toggle } = useThemeToggle()
  const { sidebarPinned, setSidebarPinned } = useUserSetting()
  const { showPinToggle } = useSidebarPinToggle()
  const { open: openChatToolPermissions } = useChatToolPermissionsPanel()
  const { open: openQuickSettings } = useQuickSettingsModal()
  const { requestOpen: requestFilesModalOpen } = useFilesModalHandoff()
  const cookieConsentUi = useCookieConsentUi()
  const feedbackModal = useFeedbackModal()

  const themeIcon = computed<string>(() => {
    if (currentPreference.value === 'light') {
      return 'lucide:sun'
    }

    return currentPreference.value === 'dark'
      ? 'lucide:moon'
      : 'lucide:sun-moon'
  })

  async function goTo(path: string) {
    dismiss()

    await navigateTo(path)
  }

  function runAfterDismiss(run: () => void) {
    dismiss()
    requestAnimationFrame(run)
  }

  async function openAttachments() {
    dismiss()

    const isOnChatPage = route.name === 'chats-slug'
      || route.name === 'chats-new'
    const targetPath = isOnChatPage ? route.path : '/chats/new'

    requestFilesModalOpen('select', targetPath, 'upload')

    if (isOnChatPage) {
      return
    }

    await navigateTo(targetPath)
  }

  function toCommand(page: AppPage): SearchCommand {
    return { ...page, run: () => goTo(page.to) }
  }

  const pages = computed<SearchCommand[]>(() => {
    const home = toCommand({
      id: 'home',
      to: '/',
      label: 'Home',
      icon: 'lucide:home',
    })

    if (!loggedIn.value) {
      return [home]
    }

    return [
      toCommand({
        id: 'new-chat',
        to: '/chats/new',
        label: 'New chat',
        icon: 'lucide:message-circle-plus',
        keywords: 'start',
      }),
      ...libraryPages.value.map(toCommand),
      ...settingsPages.map(toCommand),
      ...(organizationsPage.value ? [toCommand(organizationsPage.value)] : []),
      ...(besidkaToolsFeature.value.active
        ? [toCommand({
          id: 'besidka-tool-permissions',
          to: getBesidkaToolPermissionsPath(connectorsFeature.value.active),
          label: 'Besidka tool permissions',
          icon: 'lucide:wrench',
        })]
        : []),
      ...adminPages.value.map(toCommand),
      home,
    ]
  })

  /**
   * Cookie settings stays here for everyone: withdrawing consent must be as
   * easy as giving it.
   */
  const actions = computed<SearchCommand[]>(() => [
    ...(loggedIn.value
      ? [
        {
          id: 'quick-settings',
          label: 'Quick settings',
          icon: 'lucide:sliders-horizontal',
          run: () => runAfterDismiss(openQuickSettings),
        },
        {
          id: 'chat-tool-permissions',
          label: 'Chat tool permissions',
          icon: 'lucide:sliders-horizontal',
          run: () => {
            dismiss()
            openChatToolPermissions()
          },
        },
        {
          id: 'attachments',
          label: 'Uploaded attachments',
          icon: 'lucide:paperclip',
          keywords: 'files images photos',
          run: openAttachments,
        },
      ]
      : []),
    ...(loggedIn.value && hasSpaces.value
      ? [{
        id: 'space',
        label: 'Change the space',
        icon: 'lucide:layers',
        keywords: 'switch organization personal',
        run: () => runAfterDismiss(() => {
          isSpaceModalOpen.value = true
        }),
      }]
      : []),
    ...(canChangeMode.value
      ? [{
        id: 'theme',
        label: 'Toggle theme',
        icon: themeIcon.value,
        keywords: 'light dark system mode',
        run: toggle,
      }]
      : []),
    ...(showPinToggle.value
      ? [{
        id: 'pin-sidebar',
        label: sidebarPinned.value ? 'Unpin sidebar' : 'Pin sidebar',
        icon: sidebarPinned.value ? 'lucide:pin-off' : 'lucide:pin',
        run: () => {
          dismiss()
          setSidebarPinned(!sidebarPinned.value)
        },
      }]
      : []),
    ...(loggedIn.value && feedbackFeature.value.enabled
      ? [{
        id: 'feedback',
        label: 'Send feedback',
        icon: 'lucide:message-square-heart',
        keywords: 'report bug idea',
        run: () => runAfterDismiss(() => {
          feedbackModal.open({ channel: 'search' })
        }),
      }]
      : []),
    {
      id: 'cookies',
      label: 'Cookie settings',
      icon: 'lucide:cookie',
      keywords: 'cookies consent privacy',
      run: () => {
        dismiss()
        cookieConsentUi.expand()
      },
    },
  ])

  function findPages(search: string): SearchCommand[] {
    return findSearchCommands(pages.value, search)
  }

  function findActions(search: string): SearchCommand[] {
    return findSearchCommands(actions.value, search)
  }

  return { findPages, findActions }
}
