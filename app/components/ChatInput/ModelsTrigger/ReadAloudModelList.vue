<template>
  <ChatInputModelsTriggerVoiceOptionList
    ref="list"
    :rows="rows"
    :listbox-id="listboxId"
    list-label="Read aloud models"
    test-id-prefix="read-aloud"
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
        v-if="hasReadAloudPresentations(usedModel)"
        :name="`${listboxId}-presentation`"
        legend="Voice for reading aloud"
        :labelledby="`${listboxId}-voice-title`"
        :options="presentationSegments"
        :model-value="readAloud.presentation"
        @update:model-value="setReadAloud({ presentation: $event })"
      />
      <SettingsReadAloudVoice
        :model="usedModel"
        :is-hidden="!isOpen"
        @sample-failed="hasSampleFailed = $event"
      />
      <p class="text-xs leading-4 text-base-content/60">
        {{ usedModel.languagesNote }}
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
import type { ReadAloudModel } from '#shared/types/read-aloud.d'
import {
  describeReadAloudPrice,
  getReadAloudKeyProviderId,
  getReadAloudVendorId,
  hasReadAloudPresentations,
  isReadAloudGateway,
  summarizeReadAloudPrice,
} from '#shared/utils/read-aloud'
import type {
  VoiceOptionListHandle,
  VoiceOptionRow,
} from '~/types/voice-option'
import { VOICE_PRESENTATION_OPTIONS } from '~/utils/voice-chat/presentation'

const props = withDefaults(defineProps<{
  models: ReadAloudModel[]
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
  return { ...option, testId: `read-aloud-model-${option.value}` }
})

const { readAloud, setReadAloud } = useUserSetting()
const { savedKeyProviderIds } = useUserKeys()
const { describeKeyOwner } = useKeyAccess()
const { model: usedModel } = useReadAloud()

const list = useTemplateRef<VoiceOptionListHandle>('list')
const hasSampleFailed = shallowRef<boolean>(false)

const rows = computed<VoiceOptionRow[]>(() => {
  return props.models.map((model) => {
    return {
      id: model.id,
      name: model.name,
      vendorId: getReadAloudVendorId(model),
      providerName: model.providerName,
      isGateway: isReadAloudGateway(model.route),
      isSelected: usedModel.value?.id === model.id,
      isMissingKey: !savedKeyProviderIds.value?.includes(
        getReadAloudKeyProviderId(model.route),
      ),
      priceSummary: summarizeReadAloudPrice(model),
      price: `${describeReadAloudPrice(model)}, on ${describeKeyOwner(
        getReadAloudKeyProviderId(model.route),
      )}`,
      priceSource: model.priceSource,
      priceCheckedAt: model.priceCheckedAt,
      description: `${model.description} ${model.languagesNote}`,
      voices: String(model.voices.length),
      dataNote: model.dataNote,
    }
  })
})

/** The list stays open, because the voice of the model is chosen next. */
async function select(modelId: string) {
  const model = props.models.find(({ id }) => id === modelId)

  if (!model || !await setReadAloud({ model: model.id })) {
    return
  }

  const name = isReadAloudGateway(model.route)
    ? `${model.name} via ${model.providerName}`
    : model.name

  useSuccessMessage(`Replies are now read aloud with ${name}`)
}

defineExpose<VoiceOptionListHandle>({
  moveHighlight: step => list.value?.moveHighlight(step),
  highlightFirst: () => list.value?.highlightFirst(),
  highlightLast: () => list.value?.highlightLast(),
  selectHighlighted: () => list.value?.selectHighlighted(),
  resetHighlight: () => list.value?.resetHighlight(),
})
</script>
