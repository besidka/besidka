<template>
  <p
    v-if="isTextlessStoppedReply(message.parts)"
    class="
      text-sm text-base-content/60
      [--block-trim-bottom:0.3125rem] [--block-trim-top:0.3125rem]
    "
    data-testid="reply-stopped"
  >
    Stopped.
  </p>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import { isTextlessStoppedReply } from '#shared/utils/chat-reply-stopped'

defineProps<{
  message: UIMessage
}>()
</script>
