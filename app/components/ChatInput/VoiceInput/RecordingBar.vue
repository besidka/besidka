<template>
  <div
    class="flex h-8 min-w-0 flex-1 items-center gap-2 pl-2"
    data-testid="voice-input-recording-bar"
  >
    <span
      class="status shrink-0"
      :class="status === 'recording' ? 'status-success animate-pulse' : 'status-neutral'"
      aria-hidden="true"
    />
    <span
      class="shrink-0 text-xs text-base-content/70"
      data-testid="voice-input-recording-label"
    >
      {{ label }}
    </span>
    <ChatInputVoiceInputWaveform
      :active="status === 'recording'"
      :voice="voice"
      :read-level="readLevel"
    />
  </div>
</template>

<script setup lang="ts">
import type { VoiceInputStatus } from '~/composables/voice-input'

const props = defineProps<{
  status: VoiceInputStatus
  voice: boolean
  inFlight: number
  readLevel: () => { level: number, voice: boolean }
}>()

const label = computed<string>(() => {
  if (props.status === 'requesting') {
    return 'Waiting for the microphone…'
  }

  if (props.status === 'finalizing') {
    return 'Finishing…'
  }

  if (!props.voice && props.inFlight > 0) {
    return 'Transcribing…'
  }

  return 'Listening'
})
</script>
