<template>
  <p
    v-if="text"
    class="
      flex items-start gap-1 text-xs text-base-content/60
      [--block-trim-bottom:0.125rem] [--block-trim-top:0.125rem]
    "
    data-testid="knowledge-notice"
  >
    <Icon
      name="lucide:folder"
      size="12"
      class="mt-0.5 shrink-0"
      aria-hidden="true"
    />
    <span class="min-w-0 break-words">{{ text }}</span>
  </p>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import { getKnowledgeNoticeText } from '#shared/utils/knowledge-notice'

const { message } = defineProps<{
  message: UIMessage
}>()

const text = computed<string | null>(() => {
  return getKnowledgeNoticeText(message)
})
</script>
