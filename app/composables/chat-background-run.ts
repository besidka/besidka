import type { UIMessage } from 'ai'
import type { BackgroundRunView } from '#shared/types/background-tasks.d'
import type { Chat, Message } from '#shared/types/chats.d'
import {
  BACKGROUND_TASKS_FEATURE_KEY,
  isBackgroundRunActive,
} from '#shared/utils/background-tasks'

const BACKGROUND_POLL_INTERVAL_MS = 5_000

/**
 * When to load the reply again after a Stop. A round looks for a Stop every
 * few seconds and then stores what it did.
 */
const STOPPED_REPLY_REFRESH_MS = [2_000, 7_000, 15_000]

export interface UseChatBackgroundRunOptions {
  chatSlug: string
  initialRun: BackgroundRunView | null
  /** While a reply streams into the page, its messages are the newest. */
  isStreaming: () => boolean
  setMessages: (messages: UIMessage[]) => void
}

/**
 * Follows a reply that goes on in the background (BES-418) while its chat is
 * open: polls its state and loads the stored messages after each round.
 */
export function useChatBackgroundRun(options: UseChatBackgroundRunOptions) {
  const { chatSlug, isStreaming, setMessages } = options
  const feature = useFeature(BACKGROUND_TASKS_FEATURE_KEY)
  const run = shallowRef<BackgroundRunView | null>(options.initialRun)
  const isStopping = shallowRef<boolean>(false)
  let pollIntervalId: ReturnType<typeof setInterval> | undefined
  let refreshTimeoutIds: ReturnType<typeof setTimeout>[] = []
  let isChecking = false
  let isDisposed = false

  const isActive = computed<boolean>(() => {
    return isBackgroundRunActive(run.value?.status)
  })

  const isEnabled = computed<boolean>(() => {
    return feature.value.active || isActive.value
  })

  function clearPollLoop(): void {
    clearInterval(pollIntervalId)
    pollIntervalId = undefined
  }

  function syncPollLoop(): void {
    if (!isActive.value || isDisposed) {
      clearPollLoop()

      return
    }

    pollIntervalId ??= setInterval(() => {
      if (document.visibilityState === 'visible') {
        check()
      }
    }, BACKGROUND_POLL_INTERVAL_MS)
  }

  async function loadMessages(): Promise<void> {
    try {
      const chat = await $fetch<Chat>(`/api/v1/chats/${chatSlug}`)

      if (isDisposed || isStreaming()) {
        return
      }

      setMessages(chat.messages.map((message: Message) => {
        return hydrateMessageUsage(message)
      }) as unknown as UIMessage[])
    } catch {
      return
    }
  }

  /**
   * Reads the state now. Returns whether the reply goes on in the
   * background, and keeps the last known state when the request fails.
   */
  async function check(): Promise<boolean> {
    if (!isEnabled.value || isChecking || isDisposed) {
      return isActive.value
    }

    isChecking = true

    try {
      const previous = run.value
      const response = await $fetch(`/api/v1/chats/${chatSlug}/background-run`)
      const next = response.run as BackgroundRunView | null
      const isChanged = previous?.id !== next?.id
        || previous?.status !== next?.status
        || previous?.round !== next?.round

      if (isChanged && next && !isStreaming()) {
        await loadMessages()
      }

      run.value = next
    } catch {
      return isActive.value
    } finally {
      isChecking = false
      syncPollLoop()
    }

    return isActive.value
  }

  /** Shows a Stop at once, and then the reply that the round stored. */
  function markStopped(): void {
    if (!run.value) {
      return
    }

    run.value = { ...run.value, status: 'stopped' }
    isStopping.value = true
    syncPollLoop()
    refreshTimeoutIds = STOPPED_REPLY_REFRESH_MS.map((delayMs, index) => {
      const isLast = index === STOPPED_REPLY_REFRESH_MS.length - 1

      return setTimeout(async () => {
        await loadMessages()

        if (isLast) {
          isStopping.value = false
        }
      }, delayMs)
    })
  }

  function start(): void {
    syncPollLoop()
  }

  function dispose(): void {
    isDisposed = true
    clearPollLoop()
    refreshTimeoutIds.forEach(id => clearTimeout(id))
  }

  return {
    run,
    isActive,
    isStopping,
    isEnabled,
    check,
    markStopped,
    start,
    dispose,
  }
}
