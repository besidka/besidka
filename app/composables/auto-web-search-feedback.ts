import { parseError } from 'evlog'
import type {
  AutoWebSearchFeedbackVerdict,
} from '#shared/utils/auto-web-search'

type Verdicts = Record<string, AutoWebSearchFeedbackVerdict>

/**
 * The owner's answers to "Should it have searched?" in one chat (BES-548),
 * shared by every Auto web search chip of the chat. The answers load once,
 * on the first chip that asks for them; clicking the chosen answer again
 * removes it. A failed save restores the previous answer.
 */
export function useAutoWebSearchFeedback(chatSlug: string) {
  const verdicts = useState<Verdicts>(
    `auto-web-search-feedback:${chatSlug}`,
    () => ({}),
  )
  const loadState = useState<'idle' | 'loading' | 'loaded'>(
    `auto-web-search-feedback-load:${chatSlug}`,
    () => 'idle',
  )

  async function load() {
    if (loadState.value !== 'idle') {
      return
    }

    loadState.value = 'loading'

    try {
      const response = await $fetch(
        `/api/v1/chats/${chatSlug}/auto-web-search-feedback`,
      )

      verdicts.value = { ...response.verdicts, ...verdicts.value }
      loadState.value = 'loaded'
    } catch {
      loadState.value = 'idle'
    }
  }

  async function answer(
    messageId: string,
    verdict: AutoWebSearchFeedbackVerdict,
  ) {
    const previous = verdicts.value[messageId]
    const next = previous === verdict ? null : verdict

    setLocal(messageId, next)

    try {
      await $fetch(`/api/v1/chats/${chatSlug}/auto-web-search-feedback`, {
        method: 'POST',
        body: { messageId, verdict: next },
      })
    } catch (exception) {
      setLocal(messageId, previous ?? null)

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Your answer was not saved',
        parsedException.why,
      )
    }
  }

  function setLocal(
    messageId: string,
    verdict: AutoWebSearchFeedbackVerdict | null,
  ) {
    const updated = Object.fromEntries(
      Object.entries(verdicts.value).filter(([id]) => {
        return id !== messageId
      }),
    )

    verdicts.value = verdict
      ? { ...updated, [messageId]: verdict }
      : updated
  }

  return { verdicts, load, answer }
}
