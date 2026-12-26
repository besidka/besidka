<template>
  <div class="flex px-4 pb-2">
    <div
      class="flex max-w-full items-center gap-3 rounded-box border border-base-300 bg-base-100 px-3 py-1.5 text-sm shadow-sm"
      role="group"
      aria-label="Read aloud"
      data-testid="read-aloud-player"
    >
      <span
        v-if="status === 'loading'"
        class="loading loading-spinner loading-xs shrink-0"
        aria-hidden="true"
      />
      <Icon
        v-else
        name="lucide:volume-2"
        class="size-4 shrink-0 text-base-content/70"
        aria-hidden="true"
      />
      <span class="flex min-w-0 flex-col">
        <span class="truncate">{{ label }}</span>
        <span
          class="truncate text-xs text-base-content/70 tabular-nums"
          data-testid="read-aloud-details"
        >
          {{ details }}
        </span>
      </span>
      <span class="ms-auto flex shrink-0 gap-3">
        <button
          v-tooltip="toggleLabel"
          type="button"
          class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop"
          :aria-label="toggleLabel"
          :disabled="status === 'loading'"
          data-testid="read-aloud-toggle"
          @click="status === 'paused' ? emit('resume') : emit('pause')"
        >
          <Icon
            :name="status === 'paused' ? 'lucide:play' : 'lucide:pause'"
            size="16"
          />
        </button>
        <button
          v-tooltip="'Stop reading'"
          type="button"
          class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop"
          aria-label="Stop reading"
          data-testid="read-aloud-stop"
          @click="emit('stop')"
        >
          <Icon
            name="lucide:square"
            size="16"
          />
        </button>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatMessageCost } from '#shared/utils/message-format'
import type { ReadAloudStatus } from '~/types/read-aloud'

const props = defineProps<{
  status: ReadAloudStatus
  piece: number
  pieceCount: number
  cost: number
  voiceName: string
}>()

const emit = defineEmits<{
  pause: []
  resume: []
  stop: []
}>()

const label = computed<string>(() => {
  switch (props.status) {
    case 'loading':
      return 'Preparing the voice'
    case 'paused':
      return 'Paused'
    default:
      return 'Reading aloud'
  }
})

const toggleLabel = computed<string>(() => {
  return props.status === 'paused' ? 'Continue reading' : 'Pause reading'
})

const details = computed<string>(() => {
  return [
    props.voiceName,
    ...(props.pieceCount > 1
      ? [`part ${props.piece + 1} of ${props.pieceCount}`]
      : []),
    ...(props.cost > 0 ? [formatMessageCost(props.cost, true)] : []),
  ].join(' · ')
})
</script>
