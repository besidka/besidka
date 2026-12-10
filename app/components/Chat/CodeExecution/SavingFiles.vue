<template>
  <div
    v-if="count > 0"
    class="mt-4 grid gap-2 [.chat-office-output-files+&]:mt-2"
    role="status"
    aria-live="polite"
    data-testid="code-execution-saving"
  >
    <article
      class="w-full max-w-md rounded-box border border-base-300 bg-base-200"
    >
      <div class="flex items-center gap-3 p-3">
        <span class="grid size-10 shrink-0 place-items-center rounded-field bg-base-100 text-accent">
          <span
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          />
        </span>
        <div class="min-w-0 grow">
          <p
            class="truncate text-sm font-medium"
            data-testid="code-execution-saving-title"
          >
            {{ title }}
          </p>
          <p class="mt-0.5 text-xs text-base-content/60">
            {{ subtitle }}
          </p>
        </div>
      </div>
    </article>
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import { getCodeExecutionSavingCount } from '~/utils/code-execution-ui'

const props = defineProps<{
  message: UIMessage
}>()

const count = computed<number>(() => {
  return getCodeExecutionSavingCount(props.message.parts)
})

const title = computed<string>(() => {
  return count.value === 1
    ? 'Saving 1 file from Run code'
    : `Saving ${count.value} files from Run code`
})

const subtitle = computed<string>(() => {
  return count.value === 1
    ? 'It will appear in this reply in a moment'
    : 'They will appear in this reply in a moment'
})
</script>
