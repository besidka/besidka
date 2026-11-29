export type ChatContextSectionId = 'outputs' | 'inputs' | 'used' | 'approvals'

/**
 * Open state of the context panel sections. Every section starts collapsed
 * and keeps the viewer's choice for the rest of the session, across chats
 * and panel reopens.
 */
export function useChatContextSections() {
  const openSections = useState<Partial<Record<ChatContextSectionId, boolean>>>(
    'chat-context-open-sections',
    () => ({}),
  )

  function isSectionOpen(id: ChatContextSectionId): boolean {
    return openSections.value[id] === true
  }

  function toggleSection(id: ChatContextSectionId) {
    openSections.value = {
      ...openSections.value,
      [id]: !isSectionOpen(id),
    }
  }

  return { isSectionOpen, toggleSection }
}
