import type { MaybeRefOrGetter } from 'vue'
import type { UIMessage } from 'ai'
import {
  OFFICE_OUTPUT_FILES_MAX_KEYS,
  OFFICE_OUTPUT_FILES_ROUTE,
} from '#shared/utils/office-output-files'
import type { OfficeOutputFileMeta } from '#shared/utils/office-output-files'
import { getOfficeOutputFiles } from '~/utils/office-output-files'

export const OFFICE_OUTPUT_META_STATE_KEY = 'office-output-file-meta'

function chunkKeys(keys: string[]): string[][] {
  const chunks: string[][] = []

  for (
    let offset = 0;
    offset < keys.length;
    offset += OFFICE_OUTPUT_FILES_MAX_KEYS
  ) {
    chunks.push(keys.slice(offset, offset + OFFICE_OUTPUT_FILES_MAX_KEYS))
  }

  return chunks
}

/**
 * The one loader of a chat page for its output file cards: the server facts
 * (size, text preview, Drive copy) of every Office and PDF file in the
 * chat's messages, in requests of at most 20 keys, read for the owner's chat
 * only. It reads the keys not known yet when the page loads or messages are
 * added, and again each time a turn stops streaming for the keys that have no
 * Drive copy yet, so a copy the model's save tool made in a later turn turns
 * "Save to Google Drive" into "Open in" without a reload. A failed request
 * leaves its keys unknown, so the next turn end asks again; the cards work
 * without the facts meanwhile.
 */
export function useOfficeOutputFilesLoader(
  messages: MaybeRefOrGetter<UIMessage[]>,
  isStreaming: MaybeRefOrGetter<boolean>,
) {
  const metaByStorageKey = useState<Record<string, OfficeOutputFileMeta>>(
    OFFICE_OUTPUT_META_STATE_KEY,
    () => ({}),
  )
  const { markSaved } = useGoogleDriveSave()
  const absentStorageKeys = new Set<string>()
  let isLoading = false
  let isReloadQueued = false
  let isReloadUnsettled = false

  function collectStorageKeys(includesUnsettled: boolean): string[] {
    const keys = new Set<string>()

    for (const message of toValue(messages)) {
      for (const file of getOfficeOutputFiles(message)) {
        keys.add(file.links.storageKey)
      }
    }

    return [...keys].filter((key) => {
      const meta = metaByStorageKey.value[key]

      if (absentStorageKeys.has(key)) {
        return false
      }

      return includesUnsettled ? !meta?.driveCopyId : !meta
    })
  }

  async function fetchChunk(keys: string[]) {
    try {
      const response = await $fetch(OFFICE_OUTPUT_FILES_ROUTE, {
        method: 'POST',
        body: { storageKeys: keys },
      })

      return response.files
    } catch {
      return null
    }
  }

  async function loadMissing(includesUnsettled: boolean) {
    const keys = collectStorageKeys(includesUnsettled)

    for (const chunk of chunkKeys(keys)) {
      const files = await fetchChunk(chunk)

      if (!files) {
        continue
      }

      const returnedKeys = new Set(files.map(file => file.storageKey))

      for (const key of chunk) {
        if (!returnedKeys.has(key)) {
          absentStorageKeys.add(key)
        }
      }

      const next = { ...metaByStorageKey.value }

      for (const file of files) {
        next[file.storageKey] = file

        if (file.driveCopyId) {
          markSaved(file.storageKey, file.driveCopyId)
        }
      }

      metaByStorageKey.value = next
    }
  }

  async function load(includesUnsettled: boolean) {
    if (isLoading) {
      isReloadQueued = true
      isReloadUnsettled = isReloadUnsettled || includesUnsettled

      return
    }

    isLoading = true

    try {
      let isUnsettled = includesUnsettled

      do {
        isReloadQueued = false
        isReloadUnsettled = false
        await loadMissing(isUnsettled)
        isUnsettled = isReloadUnsettled
      } while (isReloadQueued)
    } finally {
      isLoading = false
    }
  }

  watch(
    [
      () => toValue(isStreaming),
      () => toValue(messages).length,
    ],
    async ([streaming], previous) => {
      if (streaming || !import.meta.client) {
        return
      }

      await load(previous?.[0] === true)
    },
    { immediate: true },
  )
}

/**
 * Reads the facts the page-level loader stored for one output file card.
 */
export function useOfficeOutputFileMeta() {
  const metaByStorageKey = useState<Record<string, OfficeOutputFileMeta>>(
    OFFICE_OUTPUT_META_STATE_KEY,
    () => ({}),
  )

  function getMeta(storageKey: string): OfficeOutputFileMeta | null {
    return metaByStorageKey.value[storageKey] ?? null
  }

  return { getMeta }
}
