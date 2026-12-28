import type { ModelSelection } from '#shared/types/model-selection.d'

/**
 * Says why a chat goes on with another model: the organization of the space
 * no longer offers the one that wrote the last reply (BES-848). The picker
 * does not show that model at all, so without this the change looks like a
 * mistake. It waits for the keys, which decide what goes on, and is gone once
 * the person picks a model, sends a message or closes it.
 */
export function useChatModelNotice() {
  const { openChat, isPicked } = useOpenChatModelState()
  const { space, isModelAllowed } = useSpacePolicy()
  const { savedKeyProviderIds } = useUserKeys()
  const { selection, name: nextModelName } = useSelectedModelInfo()
  const dismissedChatSlugs = useState<string[]>(
    'chat-model-notice:dismissed',
    () => [],
  )
  const lastSelection = computed<ModelSelection>(() => {
    return openChat.value?.lastReplySelection ?? selection.value
  })
  const { name: lastModelName } = useSelectedModelInfo(lastSelection)

  const notice = computed<string | null>(() => {
    if (
      !space.value
      || !savedKeyProviderIds.value
      || !openChat.value?.lastReplySelection
      || isPicked.value
      || dismissedChatSlugs.value.includes(openChat.value.chatSlug)
      || isModelAllowed(lastSelection.value)
    ) {
      return null
    }

    const next = isModelAllowed(selection.value)
      ? `This chat goes on with ${nextModelName.value}.`
      : 'Pick another model to go on.'

    return `${space.value.name} no longer offers ${lastModelName.value}. `
      + next
  })

  function dismiss() {
    if (notice.value && openChat.value) {
      dismissedChatSlugs.value = [
        ...dismissedChatSlugs.value,
        openChat.value.chatSlug,
      ]
    }
  }

  return { notice, dismiss }
}
