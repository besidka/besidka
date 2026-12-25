<template>
  <details
    v-if="skippedFiles.length"
    class="chat-row group collapse [--row-open-trim:0.25rem]"
    data-testid="code-execution-skipped"
  >
    <summary
      :aria-controls="contentId"
      class="
        collapse-title chat-row-label flex items-center gap-1
        text-base-content/70
      "
    >
      <Icon
        name="lucide:file-warning"
        size="12"
        class="text-warning"
        aria-hidden="true"
      />
      <span data-testid="code-execution-skipped-summary">{{ summary }}</span>
      <Icon
        name="lucide:chevron-right"
        class="text-base-content/60 transition-transform group-open:rotate-90"
      />
    </summary>
    <div
      :id="contentId"
      class="pt-2 px-3 text-xs"
    >
      <ul class="flex flex-col gap-1">
        <li
          v-for="(skipped, index) in skippedFiles"
          :key="`${skipped.filename}-${index}`"
          class="flex flex-wrap items-baseline gap-x-2"
          data-testid="code-execution-skipped-item"
        >
          <span class="max-w-48 truncate">{{ skipped.filename }}</span>
          <span class="text-base-content/60">
            {{ getCodeExecutionSkipReasonText(skipped.reason) }}
          </span>
        </li>
      </ul>
    </div>
  </details>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import {
  getCodeExecutionSkipReasonText,
} from '#shared/utils/code-execution'
import type { CodeExecutionSkippedFile } from '#shared/utils/code-execution'
import { getCodeExecutionSkippedFiles } from '~/utils/code-execution-ui'

const props = defineProps<{
  message: UIMessage
}>()

const contentId = useId()

const skippedFiles = computed<CodeExecutionSkippedFile[]>(() => {
  return getCodeExecutionSkippedFiles(props.message.parts)
})

const summary = computed<string>(() => {
  return skippedFiles.value.length === 1
    ? 'One file from Run code was not saved'
    : `${skippedFiles.value.length} files from Run code were not saved`
})
</script>
