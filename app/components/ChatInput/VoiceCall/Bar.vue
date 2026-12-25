<template>
  <div data-testid="voice-call-bar">
    <div class="flex h-12 items-center gap-2 p-2">
      <span
        class="status shrink-0"
        :class="statusClass"
        aria-hidden="true"
      />
      <span
        class="shrink-0 text-sm"
        data-testid="voice-call-label"
      >
        {{ label }}
      </span>
      <ChatInputVoiceInputWaveform
        :active="isConnected"
        :voice="status === 'listening' && !isMuted"
        :read-level="readLevel"
      />
    </div>
    <div class="flex items-center justify-between gap-2 p-2 pb-0">
      <p
        class="min-w-0 truncate text-xs text-base-content/70 tabular-nums"
        data-testid="voice-call-details"
      >
        {{ details }}
      </p>
      <div class="flex shrink-0 items-center gap-3">
        <UiButton
          v-if="isAnswering"
          mode="accent"
          soft
          circle
          title="Stop the answer"
          icon-name="lucide:square"
          icon-only
          tooltip-position="left"
          data-testid="voice-call-stop-answer"
          @click="emit('stop-answer')"
        />
        <UiButton
          mode="accent"
          soft
          circle
          :disabled="!isConnected"
          :title="isMuted ? 'Unmute microphone' : 'Mute microphone'"
          :icon-name="isMuted ? 'lucide:mic-off' : 'lucide:mic'"
          :aria-pressed="isMuted"
          icon-only
          tooltip-position="left"
          data-testid="voice-call-mute"
          @click="emit('toggle-mute')"
        />
        <UiButton
          mode="error"
          circle
          title="End voice chat"
          icon-name="lucide:phone-off"
          icon-only
          tooltip-position="left"
          data-testid="voice-call-end"
          @click="emit('end')"
        />
      </div>
    </div>
    <span
      class="sr-only"
      role="status"
      aria-live="polite"
    >{{ announcement }}</span>
  </div>
</template>

<script setup lang="ts">
import type { VoiceCallStatus } from '~/types/voice-call'
import { formatCostUsd } from '#shared/utils/prompt-cache-estimate'

const props = defineProps<{
  status: VoiceCallStatus
  isMuted: boolean
  isSoundBlocked: boolean
  elapsedSeconds: number
  cost: number
  voiceName: string
  readLevel: () => { level: number, voice: boolean }
}>()

const emit = defineEmits<{
  'toggle-mute': []
  'stop-answer': []
  'end': []
}>()

const isConnected = computed<boolean>(() => {
  return props.status !== 'idle'
    && props.status !== 'connecting'
    && props.status !== 'ended'
})

const isAnswering = computed<boolean>(() => {
  return props.status === 'thinking' || props.status === 'speaking'
})

const label = computed<string>(() => {
  if (props.isSoundBlocked && isConnected.value) {
    return 'Tap to hear the voice'
  }

  switch (props.status) {
    case 'thinking':
      return 'Thinking…'
    case 'speaking':
      return 'Speaking'
    case 'standby':
      return props.isMuted ? 'Paused, muted' : 'Paused, speak to go on'
    case 'listening':
      return props.isMuted ? 'Muted' : 'Listening'
    default:
      return 'Connecting…'
  }
})

const statusClass = computed<string>(() => {
  if (!isConnected.value || props.status === 'standby' || props.isMuted) {
    return 'status-neutral'
  }

  return props.status === 'listening'
    ? 'status-success animate-pulse'
    : 'status-accent'
})

const elapsedText = computed<string>(() => {
  const minutes = Math.floor(props.elapsedSeconds / 60)
  const seconds = String(props.elapsedSeconds % 60).padStart(2, '0')

  return `${minutes}:${seconds}`
})

const details = computed<string>(() => {
  if (!isConnected.value) {
    return ''
  }

  return `${elapsedText.value} · ~${formatCostUsd(props.cost)} · ${
    props.voiceName}`
})

/** Only what a screen reader user cannot hear in the call itself. */
const announcement = computed<string>(() => {
  if (!isConnected.value) {
    return 'Connecting the voice chat'
  }

  return props.status === 'standby'
    ? 'Voice chat paused, speak to go on'
    : 'Voice chat started'
})
</script>
