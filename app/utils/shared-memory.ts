import type { SharedMemoryInput } from '#shared/utils/project-shared-memory'
import { markdownToPlainText } from '#shared/utils/markdown-plain'
import { SHARED_MEMORY_LIMITS } from '#shared/utils/project-shared-memory'

/**
 * The form for a message of a chat: its first line as the title, and all of
 * its text. The person sees and changes both before anything is saved.
 */
export function toSharedMemoryDraft(markdown: string): SharedMemoryInput {
  const body = markdown.trim()
  const firstLine = markdownToPlainText(body)
    .split('\n')
    .map(line => line.trim())
    .find(line => line.length > 0) ?? ''
  const { maxTitleChars } = SHARED_MEMORY_LIMITS
  const title = firstLine.length > maxTitleChars
    ? `${firstLine.slice(0, maxTitleChars - 1).trimEnd()}…`
    : firstLine

  return { title, body }
}
