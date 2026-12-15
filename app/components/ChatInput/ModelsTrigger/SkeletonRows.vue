<template>
  <div
    aria-hidden="true"
    class="flex flex-col gap-0.5 [--action:calc(var(--size-field)*6)] pointer-coarse:[--action:calc(var(--size-field)*7)]"
  >
    <div
      v-for="index in count"
      :key="index"
      class="shrink-0 flex items-center gap-1 pl-2 pr-1 py-1 pointer-coarse:min-h-12"
    >
      <div
        class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1"
      >
        <div class="w-full xs:w-auto min-w-0 h-5 flex items-center gap-1.5">
          <div
            class="skeleton skeleton--default size-3.5 shrink-0 rounded-full"
          />
          <div
            class="skeleton skeleton--default h-3.5 rounded-full"
            :class="getNameWidthClass(index)"
          />
        </div>
        <div
          class="skeleton skeleton--default h-4 w-8 shrink-0 rounded-full max-xs:ml-5"
        />
        <div class="shrink-0 flex gap-1 items-center xs:ml-auto">
          <div
            v-for="chip in CHIP_COUNT"
            :key="chip"
            class="skeleton skeleton--default size-5 shrink-0 rounded-full"
          />
        </div>
      </div>
      <div class="shrink-0 flex items-center gap-1 pointer-coarse:gap-4">
        <div
          v-for="action in ACTION_COUNT"
          :key="action"
          class="skeleton skeleton--default size-(--action) shrink-0 rounded-full"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const NAME_WIDTH_CLASSES = ['w-32', 'w-24', 'w-36', 'w-28', 'w-20']
const CHIP_COUNT = 4
const ACTION_COUNT = 2

withDefaults(defineProps<{
  count?: number
}>(), {
  count: 14,
})

function getNameWidthClass(index: number): string {
  return NAME_WIDTH_CLASSES[index % NAME_WIDTH_CLASSES.length] ?? 'w-28'
}
</script>
