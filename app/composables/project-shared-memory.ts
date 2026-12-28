import type { SharedMemoryPayload } from '#shared/types/project-shared-memory.d'
import type { SharedMemoryInput } from '#shared/utils/project-shared-memory'
import { parseError } from 'evlog'

export type SharedMemoryError = ReturnType<typeof parseError>

/** Null once the change is saved, else what to show next to the form. */
export type SharedMemoryResult = Promise<SharedMemoryError | null>

/**
 * The memory that everybody in a shared project has (BES-824). Each change
 * answers with the new list.
 */
export function useProjectSharedMemory(
  projectId: MaybeRefOrGetter<string>,
  options: { immediate?: boolean } = {},
) {
  const { handleConsentError } = useLegalConsent()
  const isPending = shallowRef<boolean>(false)
  const path = computed<`/api/${string}`>(() => {
    return `/api/v1/projects/${toValue(projectId)}/shared-memory`
  })
  const { data, status, refresh } = useLazyFetch<
    SharedMemoryPayload
  >(() => path.value, {
    key: computed(() => `project-shared-memory:${toValue(projectId)}`),
    immediate: options.immediate ?? true,
  })

  async function run(
    change: () => Promise<SharedMemoryPayload>,
  ): SharedMemoryResult {
    isPending.value = true

    try {
      data.value = await change()

      return null
    } catch (exception) {
      await handleConsentError(exception)

      return parseError(exception)
    } finally {
      isPending.value = false
    }
  }

  function addEntries(entries: SharedMemoryInput[], sourceChatId?: string) {
    return run(() => {
      return $fetch<SharedMemoryPayload>(path.value, {
        method: 'POST',
        body: { entries, ...(sourceChatId ? { sourceChatId } : {}) },
      })
    })
  }

  function updateEntry(id: string, entry: SharedMemoryInput) {
    return run(() => {
      return $fetch<SharedMemoryPayload>(`${path.value}/${id}`, {
        method: 'PATCH',
        body: entry,
      })
    })
  }

  function deleteEntry(id: string) {
    return run(() => {
      return $fetch<SharedMemoryPayload>(`${path.value}/${id}`, {
        method: 'DELETE',
      })
    })
  }

  return {
    sharedMemory: data,
    status,
    isPending,
    refresh,
    addEntries,
    updateEntry,
    deleteEntry,
  }
}
