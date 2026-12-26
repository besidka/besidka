<template>
  <div
    data-testid="models-picker-skeleton"
    aria-busy="true"
    class="flex flex-col [--field-sm:calc(var(--size-field)*8)] [--field-xs:calc(var(--size-field)*6)]"
    :class="isSheet ? 'flex-1 min-h-0' : POPOVER_ROOT_CLASS"
  >
    <span class="sr-only">Loading models…</span>
    <div
      aria-hidden="true"
      class="shrink-0 flex items-center gap-2 p-2 border-b border-base-content/10"
    >
      <div
        class="skeleton skeleton--default h-(--field-sm) grow rounded-full"
      />
      <div
        class="skeleton skeleton--default size-(--field-sm) shrink-0 rounded-full"
      />
    </div>
    <div
      aria-hidden="true"
      class="flex flex-1 min-h-0 overflow-hidden"
      :class="{ 'flex-col': isSheet }"
    >
      <div
        class="shrink-0 flex border-base-content/10"
        :class="isSheet
          ? 'items-center gap-1.5 px-2 py-1.5 border-b'
          : 'flex-col items-center gap-1 p-1.5 border-r'
        "
      >
        <div
          v-for="index in RAIL_ITEM_COUNT"
          :key="index"
          class="skeleton skeleton--default shrink-0 rounded-full"
          :class="isSheet ? 'h-(--field-sm) w-14' : 'size-[1.8rem]'"
        />
      </div>
      <ChatInputModelsTriggerSkeletonRows
        class="flex-1 min-h-0 p-1.5"
      />
    </div>
    <div
      aria-hidden="true"
      class="shrink-0 flex items-center gap-2 px-2 border-t border-base-content/10 bg-base-200/40"
      :class="isSheet
        ? 'pt-1.5 pb-[var(--models-sheet-bottom-padding,0.375rem)]'
        : 'py-3 rounded-b-2xl'
      "
    >
      <div
        class="skeleton skeleton--default shrink-0 w-16 rounded-full"
        :class="isSheet ? 'h-(--field-sm)' : 'h-(--field-xs)'"
      />
      <div
        class="skeleton skeleton--default shrink-0 w-28 rounded-full"
        :class="isSheet ? 'h-(--field-sm)' : 'h-(--field-xs)'"
      />
      <div
        class="skeleton skeleton--default shrink-0 w-24 rounded-full"
        :class="isSheet ? 'h-(--field-sm)' : 'h-(--field-xs)'"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { PickerLayout } from '~/types/models-picker'

const POPOVER_ROOT_CLASS = 'bubble-without-background h-[var(--models-popover-height,60dvh)] bg-base-100 border border-base-content/10 shadow-xl'
const RAIL_ITEM_COUNT = 7

const props = withDefaults(defineProps<{
  layout?: PickerLayout
}>(), {
  layout: 'popover',
})

const isSheet = computed<boolean>(() => {
  return props.layout === 'sheet'
})
</script>
