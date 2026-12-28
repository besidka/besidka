<template>
  <div
    role="alert"
    class="alert alert-soft alert-error !items-start"
    data-testid="shared-memory-error"
  >
    <Icon
      name="lucide:circle-alert"
      size="20"
      class="mt-0.5 shrink-0"
    />
    <div class="grid min-w-0 gap-1">
      <p class="break-words font-bold">{{ error.message }}</p>
      <p
        v-if="error.why"
        class="break-words text-sm"
      >
        {{ error.why }}
      </p>
      <p
        v-if="error.fix"
        class="break-words text-sm"
      >
        {{ error.fix }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { SharedMemoryError } from '~/composables/project-shared-memory'

defineProps<{
  error: SharedMemoryError
}>()
</script>
