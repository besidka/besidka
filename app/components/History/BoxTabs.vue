<template>
  <UiScrollTabs
    v-if="options.length"
    size="fluid"
    :active="modelValue"
    role="tablist"
    :aria-label="label"
    :data-testid="`${testIdPrefix}-filter`"
  >
    <input
      v-for="option in options"
      :key="option.value"
      type="radio"
      :name="`${testIdPrefix}_tabs`"
      class="tab min-h-11 sm:min-h-8"
      :aria-label="option.label"
      :checked="modelValue === option.value"
      :data-testid="`${testIdPrefix}-${option.value}`"
      @change="select(option.value)"
    >
  </UiScrollTabs>
</template>

<script setup lang="ts">
const props = defineProps<{
  options: Array<{ value: string, label: string }>
  modelValue: string
  label: string
  testIdPrefix: string
}>()

const emit = defineEmits<{
  select: [value: string]
}>()

function select(value: string): void {
  if (value === props.modelValue) {
    return
  }

  emit('select', value)
}
</script>
