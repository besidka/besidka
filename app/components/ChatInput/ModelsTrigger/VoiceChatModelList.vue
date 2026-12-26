<template>
  <ChatInputModelsTriggerVoiceOptionList
    ref="list"
    :rows="rows"
    :listbox-id="listboxId"
    list-label="Voice chat models"
    test-id-prefix="voice-chat"
    :is-highlight-visible="isHighlightVisible"
    :has-active-filters="hasActiveFilters"
    :empty-message="emptyMessage"
    @clear-filters="emit('clearFilters')"
    @highlight="emit('highlight', $event)"
    @select="select"
  >
    <template
      v-if="usedModel"
      #selected
    >
      <span
        :id="`${listboxId}-voice-title`"
        class="text-xs font-semibold leading-4"
      >
        Voice
      </span>
      <ChatInputToolsMenuSegmented
        :name="`${listboxId}-presentation`"
        legend="Voice for voice chats"
        :labelledby="`${listboxId}-voice-title`"
        :options="presentationSegments"
        :model-value="voiceChat.presentation"
        @update:model-value="setVoiceChat({ presentation: $event })"
      />
      <SettingsVoiceChatVoice
        :model="usedModel"
        :is-hidden="!isOpen"
        @sample-failed="hasSampleFailed = $event"
      />
      <p class="text-xs leading-4 text-base-content/60">
        {{ usedModel.voicesNote }} A change starts with your next voice
        chat.
        <span
          v-if="hasSampleFailed"
          class="text-warning"
          role="status"
        >
          The sample could not be played.
        </span>
      </p>
    </template>
  </ChatInputModelsTriggerVoiceOptionList>
</template>

<script setup lang="ts">
import type { VoiceChatModel } from '#shared/types/voice-chat.d'
import {
  describeVoiceChatPrice,
  getVoiceChatKeyProviderId,
  getVoiceChatRoute,
  summarizeVoiceChatPrice,
} from '#shared/utils/voice-chat'
import type {
  VoiceOptionListHandle,
  VoiceOptionRow,
} from '~/types/voice-option'
import { VOICE_PRESENTATION_OPTIONS } from '~/utils/voice-chat/presentation'

const props = withDefaults(defineProps<{
  models: VoiceChatModel[]
  listboxId: string
  /** The picker stays mounted while it is closed. */
  isOpen?: boolean
  isHighlightVisible?: boolean
  hasActiveFilters?: boolean
  emptyMessage?: string
}>(), {
  isOpen: true,
  isHighlightVisible: true,
  hasActiveFilters: false,
  emptyMessage: 'No voice models match.',
})

const emit = defineEmits<{
  clearFilters: []
  highlight: [optionId: string | null]
}>()

const presentationSegments = VOICE_PRESENTATION_OPTIONS.map((option) => {
  return { ...option, testId: `voice-chat-model-${option.value}` }
})

const { voiceChat, setVoiceChat } = useUserSetting()
const { savedKeyProviderIds } = useUserKeys()
const { model: usedModel } = useVoiceCall()

const list = useTemplateRef<VoiceOptionListHandle>('list')
const hasSampleFailed = shallowRef<boolean>(false)

const rows = computed<VoiceOptionRow[]>(() => {
  return props.models.map((model) => {
    return {
      id: model.id,
      name: model.name,
      vendorId: model.provider,
      providerName: model.providerName,
      isGateway: !!model.gateway,
      isSelected: usedModel.value?.id === model.id,
      isMissingKey: isMissingKey(model),
      priceSummary: summarizeVoiceChatPrice(model.price),
      price: `${describeVoiceChatPrice(model.price)}, on your own key`,
      priceSource: model.priceSource,
      priceCheckedAt: model.priceCheckedAt,
      description: model.description,
      voices: describeVoices(model),
      dataNote: model.dataNote,
    }
  })
})

function isMissingKey(model: VoiceChatModel): boolean {
  return !savedKeyProviderIds.value?.includes(
    getVoiceChatKeyProviderId(getVoiceChatRoute(model)),
  )
}

function describeVoices(model: VoiceChatModel): string {
  const counts = VOICE_PRESENTATION_OPTIONS.map(({ value, label }) => {
    const { length } = model.voices.filter((voice) => {
      return voice.presentation === value
    })

    return `${length} ${label.toLowerCase()}`
  })

  return counts.join(', ')
}

/** The list stays open, because the voice of the model is chosen next. */
async function select(modelId: string) {
  const model = props.models.find(({ id }) => id === modelId)

  if (!model || !await setVoiceChat({ model: model.id })) {
    return
  }

  const name = model.gateway
    ? `${model.name} via ${model.providerName}`
    : model.name

  useSuccessMessage(`Voice chats now use ${name}`)
}

defineExpose<VoiceOptionListHandle>({
  moveHighlight: step => list.value?.moveHighlight(step),
  highlightFirst: () => list.value?.highlightFirst(),
  highlightLast: () => list.value?.highlightLast(),
  selectHighlighted: () => list.value?.selectHighlighted(),
  resetHighlight: () => list.value?.resetHighlight(),
})
</script>
