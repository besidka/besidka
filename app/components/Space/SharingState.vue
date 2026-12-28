<template>
  <div
    v-if="hasFailed"
    role="alert"
    class="flex flex-wrap items-center justify-between gap-3 text-sm"
  >
    The sharing did not load.
    <button
      type="button"
      class="btn btn-sm hitslop"
      @click="emit('retry')"
    >
      Try again
    </button>
  </div>
  <div
    v-else
    class="space-y-4"
    data-testid="space-share-skeleton"
  >
    <div class="skeleton skeleton--default h-9 w-full rounded-lg" />
    <div class="skeleton skeleton--default h-6 w-full rounded-lg" />
    <div class="skeleton skeleton--default h-16 w-full rounded-box" />
  </div>
</template>

<script setup lang="ts">
/** A share window before its data is there. */
defineProps<{
  hasFailed: boolean
}>()

const emit = defineEmits<{
  retry: []
}>()
</script>
