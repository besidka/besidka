const PROFILE_PHOTO_TOOL_NAMES = new Set<string>([
  'besidka__set_profile_photo',
  'besidka__delete_profile_photo',
])

function readToolName(part: Record<string, unknown>): string | null {
  if (part.type === 'dynamic-tool') {
    return typeof part.toolName === 'string' ? part.toolName : null
  }

  if (typeof part.type === 'string' && part.type.startsWith('tool-')) {
    return part.type.slice('tool-'.length)
  }

  return null
}

/**
 * Whether the last reply set or deleted the profile photo through a Besidka
 * tool, so the page can refresh the session and show the new photo.
 */
export function hasProfilePhotoToolResult(
  messages: { role: string, parts?: unknown[] }[],
): boolean {
  const lastMessage = messages.at(-1)

  if (!lastMessage || lastMessage.role !== 'assistant') {
    return false
  }

  return (lastMessage.parts ?? []).some((part) => {
    if (typeof part !== 'object' || part === null) {
      return false
    }

    const record = part as Record<string, unknown>
    const toolName = readToolName(record)

    return !!toolName
      && PROFILE_PHOTO_TOOL_NAMES.has(toolName)
      && record.state === 'output-available'
  })
}
