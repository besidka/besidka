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
    <template
      v-else-if="isChained"
      #selected
    >
      <span class="text-xs font-semibold leading-4">
        Models
      </span>
      <p
        class="text-xs leading-4 text-base-content/60"
        data-testid="voice-chat-chained-models"
      >
        {{ chained.modelsText.value }} Change them in the Dictation and Read
        aloud lists.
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
import {
  CHAINED_VOICE_CHAT_ID,
  CHAINED_VOICE_CHAT_NAME,
  isChainedVoiceChatId,
} from '#shared/utils/voice-chat-chained'
import type {
  VoiceOptionListHandle,
  VoiceOptionRow,
} from '~/types/voice-option'
import { VOICE_PRESENTATION_OPTIONS } from '~/utils/voice-chat/presentation'

const props = withDefaults(defineProps<{
  models: VoiceChatModel[]
  /** Offers a voice chat on dictation and read aloud below the models. */
  hasChainedOption?: boolean
  listboxId: string
  /** The picker stays mounted while it is closed. */
  isOpen?: boolean
  isHighlightVisible?: boolean
  hasActiveFilters?: boolean
  emptyMessage?: string
}>(), {
  hasChainedOption: false,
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
const { organization, describeKeyOwner } = useKeyAccess()
const { model: usedModel, isChained, chained } = useVoiceCall()

const list = useTemplateRef<VoiceOptionListHandle>('list')
const hasSampleFailed = shallowRef<boolean>(false)

const chainedRow = computed<VoiceOptionRow>(() => {
  return {
    id: CHAINED_VOICE_CHAT_ID,
    name: CHAINED_VOICE_CHAT_NAME,
    vendorId: '',
    iconName: 'lucide:mic',
    providerName: 'dictation provider',
    isGateway: false,
    isSelected: isChained.value && chained.hasVoiceKey.value,
    isMissingKey: !chained.hasVoiceKey.value,
    priceSummary: 'By use',
    price: 'The prices of your dictation and read aloud models, on '
      + (organization.value ? 'the keys of your current space' : 'your own keys'),
    description: 'Works without a live voice model. Your dictation model '
      + 'writes down what you say, the chat model answers, and your read '
      + 'aloud model or this device speaks. Answers start later than with a '
      + 'live voice model.',
    voices: chained.isDeviceVoice.value
      ? 'The voice of this device'
      : 'The voice you picked for Read aloud',
  }
})

const rows = computed<VoiceOptionRow[]>(() => {
  const modelRows = props.models.map((model): VoiceOptionRow => {
    return {
      id: model.id,
      name: model.name,
      vendorId: model.provider,
      providerName: model.providerName,
      isGateway: !!model.gateway,
      isSelected: usedModel.value?.id === model.id,
      isMissingKey: isMissingKey(model),
      priceSummary: summarizeVoiceChatPrice(model.price),
      price: `${describeVoiceChatPrice(model.price)}, on ${describeKeyOwner(
        getVoiceChatKeyProviderId(getVoiceChatRoute(model)),
      )}`,
      priceSource: model.priceSource,
      priceCheckedAt: model.priceCheckedAt,
      description: model.description,
      voices: describeVoices(model),
      dataNote: model.dataNote,
    }
  })

  return props.hasChainedOption ? [...modelRows, chainedRow.value] : modelRows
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
  if (isChainedVoiceChatId(modelId)) {
    if (await setVoiceChat({ model: modelId })) {
      useSuccessMessage('Voice chats now use dictation and read aloud')
    }

    return
  }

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
