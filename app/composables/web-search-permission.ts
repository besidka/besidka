import { parseError } from 'evlog'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'

export const WEB_SEARCH_PERMISSION_KEY = 'web-search-private-read-permission'

/**
 * The user's mode for a web search after a private read of the same message
 * (BES-630), with an optimistic save. `immediate: false` skips the load for
 * an account without tool approvals (the route answers 404).
 */
export function useWebSearchPermission(options: { immediate?: boolean } = {}) {
  const { data, status, error, refresh } = useLazyFetch(
    '/api/v1/web-search/private-read-permission',
    {
      key: WEB_SEARCH_PERMISSION_KEY,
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
      data.value = await $fetch('/api/v1/web-search/private-read-permission', {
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
