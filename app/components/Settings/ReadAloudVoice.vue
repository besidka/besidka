<template>
  <div class="flex items-center gap-3">
    <select
      class="select select-sm w-full min-w-0 pointer-coarse:min-h-11"
      aria-label="Voice for reading aloud"
      :aria-describedby="describedby"
      data-testid="read-aloud-settings-voice"
      :value="selectedVoice.id"
      :disabled="disabled || isVoiceLocked"
      @change="onVoiceChange"
    >
      <option
        v-for="voice in voices"
        :key="voice.id"
        :value="voice.id"
      >
        {{ describeVoice(voice) }}
      </option>
    </select>
    <button
      v-if="sampleUrl"
      v-tooltip="sampleLabel"
      type="button"
      class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop shrink-0"
      :aria-label="sampleLabel"
      :disabled="disabled"
      data-testid="read-aloud-settings-sample"
      @click="toggle(sampleUrl)"
    >
      <Icon
        :name="isPlaying ? 'lucide:square' : 'lucide:play'"
        size="16"
      />
    </button>
  </div>
</template>

<script setup lang="ts">
import type {
  ReadAloudModel,
  ReadAloudVoice,
} from '#shared/types/read-aloud.d'
import {
  hasReadAloudPresentations,
  listReadAloudVoices,
  resolveReadAloudVoice,
} from '#shared/utils/read-aloud'
import { getReadAloudSampleUrl } from '~/utils/read-aloud/samples'

const props = defineProps<{
  model: ReadAloudModel
  /** The voice cannot change, but its sample still plays. */
  isVoiceLocked?: boolean
  disabled?: boolean
  /** Mounted but not on the screen, so a sample must not play on. */
  isHidden?: boolean
  describedby?: string
}>()

const emit = defineEmits<{
  sampleFailed: [hasFailed: boolean]
}>()

const { readAloud, voiceInput, setReadAloud } = useUserSetting()
const { isPlaying, hasFailed, toggle, stop } = useVoiceSample()

const voices = computed<ReadAloudVoice[]>(() => {
  return listReadAloudVoices(props.model, readAloud.value.presentation)
})

const selectedVoice = computed<ReadAloudVoice>(() => {
  return resolveReadAloudVoice(props.model, readAloud.value)
})

const sampleUrl = computed<string | null>(() => {
  return getReadAloudSampleUrl(
    props.model,
    selectedVoice.value.id,
    voiceInput.value.language ?? navigator.language,
  )
})

const sampleLabel = computed<string>(() => {
  return isPlaying.value
    ? 'Stop the sample'
    : `Listen to ${selectedVoice.value.name}`
})

function describeVoice(voice: ReadAloudVoice): string {
  const detail = voice.language ?? voice.style

  return detail ? `${voice.name} (${detail})` : voice.name
}

function onVoiceChange(event: Event): void {
  const voiceId = (event.target as HTMLSelectElement).value
  const key = hasReadAloudPresentations(props.model)
    ? readAloud.value.presentation
    : 'any'

  setReadAloud({ voices: { [props.model.voiceSet]: { [key]: voiceId } } })
}

watch(hasFailed, value => emit('sampleFailed', value))
watch(() => `${props.model.id}:${selectedVoice.value.id}`, stop)
watch(() => props.isHidden, stop)
</script>
