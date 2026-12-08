<template>
  <div
    v-if="mode"
    class="flex items-start justify-between gap-3"
    data-testid="labs-run-code-permission"
  >
    <div class="grid min-w-0 gap-1">
      <span class="break-words text-sm font-bold leading-snug">
        When the model needs Run code
      </span>
      <span
        class="text-xs text-base-content/60"
        data-testid="labs-run-code-permission-description"
      >
        {{ RUN_CODE_REQUEST_MODE_DESCRIPTIONS[mode] }}
      </span>
    </div>
    <UiToolPermissionsModeControl
      :label="RUN_CODE_REQUEST_TITLE"
      :mode="mode"
      :modes="TOOL_PERMISSION_MODES"
      :mode-labels="RUN_CODE_REQUEST_MODE_LABELS"
      :mode-hints="RUN_CODE_REQUEST_MODE_DESCRIPTIONS"
      :is-busy="isSaving"
      @select="save"
    />
  </div>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import {
  RUN_CODE_REQUEST_MODE_DESCRIPTIONS,
  RUN_CODE_REQUEST_MODE_LABELS,
  RUN_CODE_REQUEST_TITLE,
} from '#shared/utils/run-code-request'
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'

const { data } = await useLazyFetch(
  '/api/v1/code-execution/run-code-permission',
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
</script>
