import type { CustomResearchStartOptions } from '#shared/types/research-custom.d'
import type {
  ResearchAnswer,
  ResearchClarificationResponse,
} from '#shared/types/research.d'
import { parseError } from 'evlog'
import { ulid } from 'ulid'

export interface CustomResearchStart {
  /** The same id on every try, so a retry never adds a second message. */
  messageId: string
  topic: string
  answers: ResearchAnswer[]
  model: string
  options: CustomResearchStartOptions
}

/**
 * The steps between a sent topic and a started custom run: the questions,
 * then the start card. Nothing is sent to the chat and nothing big is spent
 * before the user accepts the card.
 */
export function useCustomResearchSetup(chatSlug?: string) {
  const deepResearch = useComposerDeepResearch()
  const topic = shallowRef<string>('')
  const clarification = shallowRef<ResearchClarificationResponse | null>(null)
  const answers = shallowRef<ResearchAnswer[] | null>(null)
  const isClarifying = shallowRef<boolean>(false)
  const isStarting = shallowRef<boolean>(false)
  const lastOptions = shallowRef<CustomResearchStartOptions | null>(null)
  let messageId = ''

  const isOpen = computed<boolean>(() => {
    return topic.value !== '' && !isStarting.value
  })

  function reset() {
    topic.value = ''
    clarification.value = null
    answers.value = null
    isClarifying.value = false
    isStarting.value = false
    lastOptions.value = null
    messageId = ''
  }

  async function begin(nextTopic: string) {
    const { gateway, model } = deepResearch.modelRequest.value

    reset()
    topic.value = nextTopic
    messageId = ulid()
    isClarifying.value = true

    const currentMessageId = messageId
    let response: ResearchClarificationResponse | null = null

    try {
      response = await $fetch<ResearchClarificationResponse>(
        '/api/v1/chats/research/clarify',
        {
          method: 'POST',
          body: {
            model,
            topic: nextTopic,
            chatSlug,
            custom: gateway ? { gateway } : {},
          },
        },
      )
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to prepare research questions',
        parsedException.why,
      )
    }

    if (messageId !== currentMessageId) {
      return
    }

    isClarifying.value = false

    if (response?.questions.length) {
      clarification.value = response
    } else {
      answers.value = []
    }
  }

  function submitAnswers(nextAnswers: ResearchAnswer[]) {
    clarification.value = null
    answers.value = nextAnswers
  }

  /** Closes the card and gives the topic back to the input. */
  function cancel(): string {
    const canceledTopic = topic.value

    reset()

    return canceledTopic
  }

  /**
   * The card stays ready while `run` works: it opens again when the start
   * fails. The mode turns off once a run has started, so the next message is
   * a normal one.
   */
  async function start(
    options: CustomResearchStartOptions,
    run: (input: CustomResearchStart) => Promise<boolean>,
  ) {
    if (isStarting.value || !topic.value) {
      return
    }

    isStarting.value = true
    lastOptions.value = options

    const hasStarted = await run({
      messageId,
      topic: topic.value,
      answers: answers.value ?? [],
      model: deepResearch.modelRequest.value.model,
      options,
    })

    if (!hasStarted) {
      isStarting.value = false

      return
    }

    reset()
    deepResearch.clear()
  }

  return {
    topic,
    clarification,
    answers,
    isClarifying,
    lastOptions,
    isOpen,
    begin,
    submitAnswers,
    cancel,
    start,
  }
}
