import type { UIMessage } from 'ai'
import { extractLocalFileStorageKey } from '#shared/utils/files'

const generatedFilesWindowMessages = 20
const generatedFilesMaxStorageKeys = 100

/**
 * Storage keys of the files the latest assistant replies made, for the
 * lookup that tells which of them are the user's own `assistant` files
 * (`generatedFilesByStorageKey`). The model needs those ids to put an image
 * it made earlier into a document, so the window is the last 20 replies that
 * made files, at most 100 keys, which keeps the lookup bounded in a long
 * chat.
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
      || storageKeys.size >= generatedFilesMaxStorageKeys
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

      for (const storageKey of messageKeys) {
        if (storageKeys.size >= generatedFilesMaxStorageKeys) {
          break
        }

        storageKeys.add(storageKey)
      }
    }
  }

  return [...storageKeys]
}
