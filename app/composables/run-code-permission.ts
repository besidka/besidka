import { parseError } from 'evlog'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'

export const RUN_CODE_PERMISSION_KEY = 'run-code-permission'

/**
 * The user's mode for `request_run_code` with an optimistic save. The Labs
 * row and the Chat tools panel share it through one fetch key, so a change
 * in one shows in the other. `immediate: false` skips the load for an
 * account that has no Run code request permission (the route answers 404).
 */
export function useRunCodePermission(options: { immediate?: boolean } = {}) {
  const { data, status, error, refresh } = useLazyFetch(
    '/api/v1/code-execution/run-code-permission',
    {
      key: RUN_CODE_PERMISSION_KEY,
      immediate: options.immediate ?? true,
    },
  )
  const optimisticMode = shallowRef<ToolPermissionMode | null>(null)
  const isSaving = shallowRef<boolean>(false)

  const mode = computed<ToolPermissionMode | null>(() => {
    return optimisticMode.value ?? data.value?.mode ?? null
  })

  async function save(next: ToolPermissionMode) {
    optimisticMode.value = next
    isSaving.value = true

    try {
      data.value = await $fetch('/api/v1/code-execution/run-code-permission', {
        method: 'PUT',
        body: { mode: next },
      })
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to save the permission',
        parsedException.why,
      )
    } finally {
      optimisticMode.value = null
      isSaving.value = false
    }
  }

  return { mode, status, error, refresh, isSaving, save }
}
