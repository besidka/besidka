<template>
  <div
    v-if="mode"
    class="grid gap-1"
  >
    <div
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
    <button
      type="button"
      class="btn btn-sm btn-soft hitslop mt-2 w-fit"
      data-testid="labs-run-code-permission-open-all"
      @click="openChatToolPermissions"
    >
      <Icon
        name="lucide:sliders-horizontal"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      All chat tool permissions
    </button>
  </div>
</template>

<script setup lang="ts">
import {
  RUN_CODE_REQUEST_MODE_DESCRIPTIONS,
  RUN_CODE_REQUEST_MODE_LABELS,
  RUN_CODE_REQUEST_TITLE,
} from '#shared/utils/run-code-request'
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'

const { mode, isSaving, save } = useRunCodePermission()
const { open: openChatToolPermissions } = useChatToolPermissionsPanel()
</script>
