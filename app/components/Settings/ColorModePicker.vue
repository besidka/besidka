<template>
  <div
    v-if="!isReady"
    class="skeleton skeleton--default h-11.5 w-full rounded-box pointer-coarse:h-14"
  />
  <div
    v-else
    role="radiogroup"
    class="tabs tabs-box tabs-sm w-full"
  >
    <label
      v-for="option in options"
      :key="option.value"
      class="tab grow basis-0 flex-nowrap gap-1 px-1 pointer-coarse:min-h-12"
    >
      <input
        type="radio"
        :name="name"
        :aria-label="option.label"
        :value="option.value"
        :checked="selected === option.value"
        :data-testid="`${name}-${option.value}`"
        @change="emit('pick', option.value)"
      >
      <Icon
        :name="option.icon"
        size="14"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>{{ option.label }}</span>
    </label>
  </div>
</template>

<script setup lang="ts" generic="Mode extends string">
import type { ColorModeOption } from '~/types/color-mode.d'

defineProps<{
  /** Of the radio buttons, so it is different for each picker. */
  name: string
  options: ColorModeOption<Mode>[]
  selected: Mode
  /** False until the browser has told which mode is on. */
  isReady: boolean
}>()

const emit = defineEmits<{
  pick: [mode: Mode]
}>()
</script>
