<template>
  <div class="flex flex-wrap items-center gap-3">
    <button
      type="button"
      class="btn btn-sm btn-soft hitslop"
      :disabled="disabled || !canTurnOff"
      :data-testid="`${name}-all-off`"
      @click="emit('switch', false)"
    >
      {{ offText }}
    </button>
    <button
      type="button"
      class="btn btn-sm btn-soft hitslop"
      :disabled="disabled || !canTurnOn"
      :data-testid="`${name}-all-on`"
      @click="emit('switch', true)"
    >
      {{ onText }}
    </button>
  </div>
</template>
<script setup lang="ts">
/** Two buttons for a long list, to turn all off and then a few back on. */
withDefaults(defineProps<{
  /** Starts the test ids. */
  name: string
  canTurnOff: boolean
  canTurnOn: boolean
  disabled?: boolean
  offText?: string
  onText?: string
}>(), {
  offText: 'Turn all off',
  onText: 'Turn all on',
})

const emit = defineEmits<{
  switch: [isOn: boolean]
}>()
</script>
