<template>
  <div class="flex px-4 pb-2">
    <div
      class="flex max-w-full flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap rounded-box border border-base-300 bg-base-100 px-3 py-1.5 text-sm shadow-sm"
      role="status"
      data-testid="chat-model-notice"
    >
      <span
        class="flex min-w-0 flex-1 basis-48 items-start gap-2 sm:basis-auto"
      >
        <Icon
          name="lucide:building-2"
          class="mt-0.5 size-4 shrink-0 text-base-content/70"
          aria-hidden="true"
        />
        <span class="min-w-0 wrap-anywhere">{{ text }}</span>
      </span>
      <span class="ms-auto flex shrink-0 gap-3">
        <button
          type="button"
          class="btn btn-xs btn-ghost min-h-8 hitslop"
          data-testid="chat-model-notice-dismiss"
          @click="emit('dismiss')"
        >
          Dismiss
        </button>
      </span>
    </div>
  </div>
</template>
<script setup lang="ts">
defineProps<{
  text: string
}>()

const emit = defineEmits<{
  dismiss: []
}>()
</script>
