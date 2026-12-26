import { parseError } from 'evlog'
import type { DocumentPermissionName } from '#shared/utils/document-tool-permissions'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'

export const DOCUMENT_PERMISSIONS_KEY = 'document-permissions'

/**
 * The user's modes for the document and artifact tools of a chat (BES-556),
 * with optimistic saves. A change shows at once and counts as the user's own
 * choice; the server answers with the stored list, which replaces the local
 * one, and a failure drops the optimistic value and reports the error. Saves
 * run one after another, so an older answer can never replace a newer one.
 * `immediate: false` skips the load for an account without tool approvals
 * (the route answers 404).
 */
export function useDocumentPermissions(
  options: { immediate?: boolean } = {},
) {
  const { data, status, error, refresh } = useLazyFetch(
    '/api/v1/document-permissions',
    {
      key: DOCUMENT_PERMISSIONS_KEY,
      immediate: options.immediate ?? true,
    },
  )
  const optimisticModes = shallowRef<
    Partial<Record<DocumentPermissionName, ToolPermissionMode>>
  >({})
  const savingCount = shallowRef<number>(0)
  let queue: Promise<void> = Promise.resolve()

  const tools = computed(() => {
    return (data.value?.tools ?? []).map((tool) => {
      const optimisticMode = optimisticModes.value[tool.name]

      return optimisticMode
        ? { ...tool, mode: optimisticMode, isDefault: false }
        : tool
    })
  })

  const isSaving = computed<boolean>(() => savingCount.value > 0)

  function clearOptimistic(
    name: DocumentPermissionName,
    mode: ToolPermissionMode,
  ) {
    if (optimisticModes.value[name] !== mode) {
      return
    }

    const next = { ...optimisticModes.value }

    Reflect.deleteProperty(next, name)
    optimisticModes.value = next
  }

  async function send(
    name: DocumentPermissionName,
    mode: ToolPermissionMode,
  ) {
    try {
      data.value = await $fetch('/api/v1/document-permissions', {
        method: 'PUT',
        body: { tool: name, mode },
      })
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to save the permission',
        parsedException.why,
      )
    } finally {
      clearOptimistic(name, mode)
      savingCount.value -= 1
    }
  }

  function save(
    name: DocumentPermissionName,
    mode: ToolPermissionMode,
  ): Promise<void> {
    optimisticModes.value = { ...optimisticModes.value, [name]: mode }
    savingCount.value += 1
    queue = queue.then(() => send(name, mode))

    return queue
  }

  return { tools, status, error, refresh, isSaving, save }
}
