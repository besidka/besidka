import type { ModelSelection } from '#shared/types/model-selection.d'

interface OpenChatModel {
  chatSlug: string
  selection: ModelSelection | null
  /** What wrote the last reply, also when it cannot send any more. */
  lastReplySelection: ModelSelection | null
}

/**
 * The model of the chat that is open, which wins over the global preference
 * while the chat is on screen. `pick()` keeps the user's own choice for the
 * chat until the page reloads, so coming back to the chat shows it again.
 */
export function useOpenChatModelState() {
  const openChat = useState<OpenChatModel | null>(
    'open-chat-model',
    () => null,
  )
  const picks = useState<Record<string, ModelSelection>>(
    'open-chat-model:picks',
    () => ({}),
  )

  const selection = computed<ModelSelection | null>(() => {
    if (!openChat.value) {
      return null
    }

    return picks.value[openChat.value.chatSlug] ?? openChat.value.selection
  })

  function pick(value: ModelSelection) {
    if (!openChat.value) {
      return
    }

    picks.value = { ...picks.value, [openChat.value.chatSlug]: value }
  }

  /** The person chose a model for the open chat since the page loaded. */
  const isPicked = computed<boolean>(() => {
    return Boolean(openChat.value && picks.value[openChat.value.chatSlug])
  })

  return {
    openChat,
    selection,
    isPicked,
    pick,
  }
}

/**
 * Opens a chat with the model that wrote its last reply. The global `model`
 * preference is one value for every chat, so without this a chat reopens
 * with whatever was picked last anywhere, or with the default model
 * (BES-636). The preference itself is not written. A model that has no saved
 * key and that the site does not pay for is left out: it could not send.
 */
export function useOpenChatModel(
  chatSlug: string,
  messages: Parameters<typeof getLastReplyModelSelection>[0],
) {
  const { openChat } = useOpenChatModelState()
  const { hasKeyForProvider, savedKeyProviderIds } = useUserKeys()
  const { freeChatModelKeys, isFreeChatModel } = useFreeAccess()
  const lastReplySelection = getLastReplyModelSelection(messages)

  function hasKeyForSelection(selection: ModelSelection): boolean {
    const ownerId = selection.source === 'gateway'
      ? selection.gatewayId
      : getModel(selection.modelId).provider?.id

    return !!ownerId
      && (hasKeyForProvider(ownerId) || isFreeChatModel(selection))
  }

  watch([savedKeyProviderIds, freeChatModelKeys], () => {
    openChat.value = {
      chatSlug,
      selection: lastReplySelection && hasKeyForSelection(lastReplySelection)
        ? lastReplySelection
        : null,
      lastReplySelection,
    }
  }, { immediate: true })

  onScopeDispose(() => {
    if (openChat.value?.chatSlug === chatSlug) {
      openChat.value = null
    }
  })
}
