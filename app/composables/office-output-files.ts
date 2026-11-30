import type { MaybeRefOrGetter } from 'vue'
import {
  OFFICE_OUTPUT_FILES_MAX_KEYS,
  OFFICE_OUTPUT_FILES_ROUTE,
} from '#shared/utils/office-output-files'
import type { OfficeOutputFileMeta } from '#shared/utils/office-output-files'

export const OFFICE_OUTPUT_META_STATE_KEY = 'office-output-file-meta'

/**
 * The server facts of a reply's output file cards (size, text preview, Drive
 * copy), read for the owner's chat only. They are read when the cards mount
 * and again each time any turn of the chat stops streaming, so a Drive copy
 * the model's save tool made in a later turn turns "Save to Google Drive"
 * into "Open in" without a reload. A file with a known copy is not asked
 * again.
 */
export function useOfficeOutputFileMeta(
  storageKeys: MaybeRefOrGetter<string[]>,
  isStreaming: MaybeRefOrGetter<boolean>,
) {
  const metaByStorageKey = useState<Record<string, OfficeOutputFileMeta>>(
    OFFICE_OUTPUT_META_STATE_KEY,
    () => ({}),
  )
  const { markSaved } = useGoogleDriveSave()

  async function fetchMeta(keys: string[]) {
    try {
      const response = await $fetch(OFFICE_OUTPUT_FILES_ROUTE, {
        method: 'POST',
        body: { storageKeys: keys.slice(0, OFFICE_OUTPUT_FILES_MAX_KEYS) },
      })

      return response.files
    } catch {
      return []
    }
  }

  async function load(keys: string[]) {
    const unsavedKeys = keys.filter((key) => {
      return !metaByStorageKey.value[key]?.driveCopyId
    })

    if (!unsavedKeys.length) {
      return
    }

    const files = await fetchMeta(unsavedKeys)

    if (!files.length) {
      return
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

  watch(
    [() => toValue(storageKeys).join('\n'), () => toValue(isStreaming)],
    async ([joinedKeys, streaming]) => {
      if (streaming || !import.meta.client) {
        return
      }

      await load(joinedKeys ? joinedKeys.split('\n') : [])
    },
    { immediate: true },
  )

  function getMeta(storageKey: string): OfficeOutputFileMeta | null {
    return metaByStorageKey.value[storageKey] ?? null
  }

  return { getMeta }
}
