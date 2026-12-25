<template>
  <button
    v-tooltip="label"
    type="button"
    class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop"
    :aria-label="label"
    data-testid="voice-call-start-button"
    @pointerdown.prevent
    @click="emit('start')"
  >
    <Icon
      name="lucide:audio-lines"
      size="18"
    />
  </button>
</template>

<script setup lang="ts">
const emit = defineEmits<{
  start: []
}>()

const label: string = 'Start a voice chat'
</script>
