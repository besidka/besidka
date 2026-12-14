import type { FeedbackWebChannel } from '#shared/utils/feedback'

let pendingReturnFocus: HTMLElement | null = null

/**
 * The element the dialog returns focus to when it closes, set by an opener
 * whose own button hides as the dialog opens (the sidebar "⋯" item), and
 * read once by the dialog.
 */
export function takeFeedbackModalReturnFocus(): HTMLElement | null {
  const element = pendingReturnFocus

  pendingReturnFocus = null

  return element
}

/**
 * Opens the feedback dialog from the sidebar "⋯" menu, the search popup and
 * the chat context panel. On the Help page the opener scrolls to the form
 * instead, so two copies of the form never show at once.
 */
export function useFeedbackModal() {
  const isOpen = useState<boolean>('feedback-modal:open', () => false)
  const channel = useState<FeedbackWebChannel>(
    'feedback-modal:channel',
    () => 'sidebar',
  )
  const route = useRoute()

  async function open(input: {
    channel: FeedbackWebChannel
    returnFocusTo?: HTMLElement | null
  }) {
    if (route.path === '/help') {
      await focusHelpFeedbackForm()

      return
    }

    pendingReturnFocus = input.returnFocusTo ?? null
    channel.value = input.channel
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  return {
    isOpen,
    channel,
    open,
    close,
  }
}

export async function focusHelpFeedbackForm() {
  await nextTick()

  const section = document.getElementById('feedback')

  if (!section) {
    return
  }

  section.scrollIntoView({ behavior: 'smooth', block: 'start' })
  section.querySelector<HTMLInputElement>('.js-feedback-first-star')
    ?.focus({ preventScroll: true })
}
