import type { UIMessage } from 'ai'
import { extractLocalFileStorageKey } from '#shared/utils/files'

const generatedFilesWindowMessages = 3

/**
 * Storage keys of the files the latest assistant replies made, for the
 * lookup that tells which of them are the user's own `assistant` files
 * (`generatedFilesByStorageKey`): only the last few replies that made files
 * count, so a long chat never grows the lookup.
 */
export function getModelContextGeneratedFileStorageKeys(
  messages: UIMessage[],
): string[] {
  const storageKeys = new Set<string>()
  let repliesWithFiles = 0

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]

    if (
      message?.role !== 'assistant'
      || !Array.isArray(message.parts)
      || repliesWithFiles >= generatedFilesWindowMessages
    ) {
      continue
    }

    const messageKeys = message.parts.flatMap((part) => {
      const storageKey = part.type === 'file'
        ? extractLocalFileStorageKey(part.url)
        : null

      return storageKey ? [storageKey] : []
    })

    if (messageKeys.length > 0) {
      repliesWithFiles += 1
      messageKeys.forEach(storageKey => storageKeys.add(storageKey))
    }
  }

  return [...storageKeys]
}
