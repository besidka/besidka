<template>
  <button
    v-tooltip="label"
    type="button"
    class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop"
    :aria-label="label"
    data-testid="voice-input-mini-button"
    @pointerdown.prevent
    @click="emit('start')"
  >
    <Icon
      name="lucide:mic"
      size="18"
    />
  </button>
</template>

<script setup lang="ts">
defineProps<{
  label: string
}>()

const emit = defineEmits<{
  start: []
}>()
</script>
