<template>
  <div class="flex items-center gap-3">
    <select
      class="select select-sm w-full min-w-0 pointer-coarse:min-h-11"
      aria-label="Voice"
      :aria-describedby="describedby"
      data-testid="voice-chat-settings-voice"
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
      v-tooltip="sampleLabel"
      type="button"
      class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop shrink-0"
      :aria-label="sampleLabel"
      :disabled="disabled"
      data-testid="voice-chat-settings-sample"
      @click="toggleSample"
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
  VoiceChatModel,
  VoiceChatVoice,
} from '#shared/types/voice-chat.d'
import {
  listVoiceChatVoices,
  resolveVoiceChatVoice,
} from '#shared/utils/voice-chat'
import { getVoiceSampleUrl } from '~/utils/voice-chat/samples'

const props = defineProps<{
  model: VoiceChatModel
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

const { voiceChat, voiceInput, setVoiceChat } = useUserSetting()

const voices = computed<VoiceChatVoice[]>(() => {
  return listVoiceChatVoices(
    props.model.provider,
    voiceChat.value.presentation,
  ).toSorted((first, second) => {
    return describeAccent(first).localeCompare(describeAccent(second))
  })
})

const selectedVoice = computed<VoiceChatVoice>(() => {
  return resolveVoiceChatVoice(props.model, voiceChat.value)
})

function describeAccent(voice: VoiceChatVoice): string {
  return [voice.language, voice.region].filter(Boolean).join(', ')
}

function describeVoice(voice: VoiceChatVoice): string {
  const detail = describeAccent(voice) || voice.style

  return detail ? `${voice.name} (${detail})` : voice.name
}

function onVoiceChange(event: Event): void {
  const voiceId = (event.target as HTMLSelectElement).value

  setVoiceChat({
    voices: {
      [props.model.provider]: {
        [voiceChat.value.presentation]: voiceId,
      },
    },
  })
}

const isPlaying = shallowRef<boolean>(false)
let sample: HTMLAudioElement | null = null

const sampleLabel = computed<string>(() => {
  return isPlaying.value
    ? 'Stop the sample'
    : `Listen to ${selectedVoice.value.name}`
})

function stopSample(): void {
  sample?.pause()
  sample = null
  isPlaying.value = false
}

async function toggleSample(): Promise<void> {
  if (isPlaying.value) {
    stopSample()

    return
  }

  const audio = new Audio(getVoiceSampleUrl(
    props.model.samplesFolder,
    selectedVoice.value.id,
    voiceInput.value.language ?? navigator.language,
  ))

  sample = audio
  isPlaying.value = true
  emit('sampleFailed', false)
  audio.addEventListener('ended', stopSample)

  try {
    await audio.play()
  } catch {
    if (sample === audio) {
      stopSample()
      emit('sampleFailed', true)
    }
  }
}

watch(() => `${props.model.id}:${selectedVoice.value.id}`, stopSample)
watch(() => props.isHidden, stopSample)

onBeforeUnmount(stopSample)
</script>
