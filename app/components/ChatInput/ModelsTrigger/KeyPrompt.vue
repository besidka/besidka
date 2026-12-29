<template>
  <div
    v-if="compact"
    :data-testid="testId"
    class="shrink-0 flex items-center gap-2 px-2.5 py-2 border-b"
    :class="[
      isFree
        ? 'border-success/30 bg-success/10'
        : 'border-warning/30 bg-warning/10',
      layout === 'popover'
        ? 'rounded-t-2xl pointer-coarse:min-h-14'
        : 'min-h-14',
    ]"
  >
    <Icon
      :name="isFree ? 'lucide:banknote-x' : 'lucide:key-round'"
      size="14"
      class="shrink-0"
      :class="isFree ? 'text-success' : 'text-warning'"
    />
    <span class="grow min-w-0 text-xs">
      <span
        class="block truncate font-semibold"
        :class="isFree ? 'text-success' : 'text-warning'"
      >
        {{ title }}
      </span>
      <span class="block truncate opacity-70">
        {{ description }}
      </span>
    </span>
    <NuxtLink
      v-if="to"
      :to="to"
      :data-testid="`${testId}-link`"
      class="btn btn-xs hitslop pointer-fine:before:h-full shrink-0 gap-1 rounded-full"
      :class="isFree ? 'btn-success' : 'btn-warning'"
      @click="emit('navigate')"
    >
      {{ actionLabel }}
    </NuxtLink>
  </div>
  <div
    v-else
    data-testid="models-picker-key-prompt"
    class="min-h-full flex flex-col items-center justify-center gap-2 px-4 py-10 text-center"
  >
    <Icon
      name="lucide:key-round"
      size="24"
      class="text-warning"
    />
    <p class="text-sm font-semibold">
      {{ title }}
    </p>
    <p class="max-w-xs text-xs opacity-60">
      {{ description }}
    </p>
    <NuxtLink
      v-if="!hideAction && to"
      :to="to"
      data-testid="models-picker-key-prompt-link"
      class="btn btn-warning btn-xs hitslop mt-1 gap-1 rounded-full"
      @click="emit('navigate')"
    >
      <Icon
        name="lucide:plus"
        size="12"
      />
      {{ actionLabel }}
    </NuxtLink>
  </div>
</template>

<script setup lang="ts" vapor>
import type { PickerLayout } from '~/types/models-picker'

withDefaults(
  defineProps<{
    title: string
    description: string
    actionLabel?: string
    compact?: boolean
    /** Says that free models work without a key. Only for `compact`. */
    isFree?: boolean
    /** Null when the person cannot add the key. */
    to?: string | null
    testId?: string
    hideAction?: boolean
    layout?: PickerLayout
  }>(),
  {
    actionLabel: 'Add a key',
    to: '/profile/keys',
    testId: 'models-picker-key-banner',
    hideAction: false,
    layout: 'popover',
  },
)

const emit = defineEmits<{
  navigate: []
}>()
</script>
