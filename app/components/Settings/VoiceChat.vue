<template>
  <div
    class="grid"
    :class="[fieldGap, { 'px-2 pt-1 pb-1.5': inset }]"
    data-testid="voice-chat-settings"
  >
    <span
      :id="`${groupId}-title`"
      :class="titleClass"
    >
      Voice for voice chats
    </span>
    <ChatInputToolsMenuSegmented
      v-if="!isPage"
      :name="`${groupId}-presentation`"
      legend="Voice for voice chats"
      :labelledby="`${groupId}-title`"
      :options="presentationSegments"
      :model-value="voiceChat.presentation"
      :disabled="disabled || isWithoutKey"
      @update:model-value="setVoiceChat({ presentation: $event })"
    />
    <div
      v-else
      role="radiogroup"
      :aria-labelledby="`${groupId}-title`"
      :aria-describedby="`${groupId}-description`"
      class="tabs tabs-box tabs-sm w-full"
      data-testid="voice-chat-settings-presentation"
    >
      <label
        v-for="option in PRESENTATION_OPTIONS"
        :key="option.value"
        class="tab grow basis-0 flex-nowrap gap-1 px-1"
      >
        <input
          type="radio"
          :name="`${groupId}-presentation`"
          :aria-label="option.label"
          :value="option.value"
          :checked="voiceChat.presentation === option.value"
          :disabled="disabled || isWithoutKey"
          :data-testid="`voice-chat-settings-${option.value}`"
          @change="setVoiceChat({ presentation: option.value })"
        >
        {{ option.label }}
      </label>
    </div>
    <div class="flex items-center gap-3">
      <select
        class="select select-sm w-full min-w-0 pointer-coarse:min-h-11"
        aria-label="Voice"
        :aria-describedby="`${groupId}-description`"
        data-testid="voice-chat-settings-voice"
        :value="selectedVoice.id"
        :disabled="disabled || isWithoutKey"
        @change="onVoiceChange"
      >
        <option
          v-for="voice in voices"
          :key="voice.id"
          :value="voice.id"
        >
          {{ voice.name }} ({{ getVoiceAccent(voice) }})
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
    <p
      :id="`${groupId}-description`"
      :class="descriptionClass"
      data-testid="voice-chat-settings-description"
    >
      <template v-if="isWithoutKey">
        Add an OpenAI key on
        <NuxtLink
          to="/profile/keys?provider=openai"
          class="link"
          data-testid="voice-chat-settings-add-key"
        >API Keys</NuxtLink>
        to use voice chats.
      </template>
      <template v-else>
        {{ shownModel.providerName }} · {{ shownModel.name }} ·
        ${{ shownModel.price.activePerMinute }} a minute on your own key.
        Every voice speaks other languages too, with its own accent. A new
        voice starts with your next voice chat.
      </template>
      <span
        v-if="hasSampleFailed"
        class="text-warning"
        role="status"
      >
        The sample could not be played.
      </span>
    </p>
  </div>
</template>

<script setup lang="ts">
import type {
  VoiceChatModel,
  VoiceChatVoice,
} from '#shared/types/voice-chat.d'
import type { VoiceChatPresentation } from '#shared/utils/voice-chat'
import {
  listVoiceChatVoices,
  resolveVoiceChatVoice,
} from '#shared/utils/voice-chat'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'
import type { SegmentedOption } from '~/types/chat-input-tools'
import { getVoiceSampleUrl } from '~/utils/voice-chat/samples'

const props = withDefaults(defineProps<{
  inset?: boolean
  disabled?: boolean
  variant?: 'menu' | 'page'
}>(), {
  inset: false,
  disabled: false,
  variant: 'menu',
})

const PRESENTATION_OPTIONS: {
  value: VoiceChatPresentation
  label: string
}[] = [
  { value: 'feminine', label: 'Female' },
  { value: 'masculine', label: 'Male' },
]

const presentationSegments: SegmentedOption<VoiceChatPresentation>[]
  = PRESENTATION_OPTIONS.map(option => ({
    ...option,
    testId: `voice-chat-settings-${option.value}`,
  }))

const isPage = computed<boolean>(() => {
  return props.variant === 'page'
})

const fieldGap = computed<string>(() => {
  return isPage.value ? 'gap-2' : 'gap-1.5'
})

const titleClass = computed<string>(() => {
  return isPage.value ? 'font-bold' : 'text-xs font-semibold leading-4'
})

const descriptionClass = computed<string>(() => {
  return isPage.value
    ? 'text-sm text-base-content/70'
    : 'text-xs leading-4 text-base-content/60'
})

const groupId = useId()
const { voiceChat, voiceInput, setVoiceChat } = useUserSetting()
const { savedKeyProviderIds } = useUserKeys()
const { model } = useVoiceCall()

const isWithoutKey = computed<boolean>(() => {
  return savedKeyProviderIds.value !== null && !model.value
})

const shownModel = computed<VoiceChatModel>(() => {
  return model.value ?? VOICE_CHAT_MODELS[0]!
})

const voices = computed<VoiceChatVoice[]>(() => {
  return listVoiceChatVoices(
    shownModel.value.provider,
    voiceChat.value.presentation,
  ).toSorted((first, second) => {
    return getVoiceAccent(first).localeCompare(getVoiceAccent(second))
  })
})

const selectedVoice = computed<VoiceChatVoice>(() => {
  return resolveVoiceChatVoice(shownModel.value, voiceChat.value)
})

function getVoiceAccent(voice: VoiceChatVoice): string {
  return voice.region ? `${voice.language}, ${voice.region}` : voice.language
}

function onVoiceChange(event: Event): void {
  const voiceId = (event.target as HTMLSelectElement).value

  setVoiceChat({
    voices: {
      [shownModel.value.provider]: {
        [voiceChat.value.presentation]: voiceId,
      },
    },
  })
}

const isPlaying = shallowRef<boolean>(false)
const hasSampleFailed = shallowRef<boolean>(false)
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
    shownModel.value.id,
    selectedVoice.value.id,
    voiceInput.value.language ?? navigator.language,
  ))

  sample = audio
  isPlaying.value = true
  hasSampleFailed.value = false
  audio.addEventListener('ended', stopSample)

  try {
    await audio.play()
  } catch {
    if (sample === audio) {
      stopSample()
      hasSampleFailed.value = true
    }
  }
}

watch(() => selectedVoice.value.id, stopSample)

onBeforeUnmount(stopSample)
</script>
