<template>
  <div data-testid="models-picker-voice-chat-list">
    <div
      :id="listboxId"
      role="listbox"
      aria-label="Voice chat models"
    >
      <ul
        class="flex flex-col gap-0.5"
        role="presentation"
      >
        <template
          v-for="model in models"
          :key="model.id"
        >
          <li
            :id="getOptionId(model.id)"
            role="option"
            class="models-picker-row"
            :aria-selected="selectedModelId === model.id"
            :aria-disabled="isMissingKey(model) ? true : undefined"
          >
            <div
              class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 pointer-coarse:min-h-12 transition-colors"
              :class="getRowClass(model)"
            >
              <component
                :is="isMissingKey(model) ? 'div' : 'button'"
                :type="isMissingKey(model) ? undefined : 'button'"
                :data-testid="`voice-chat-model-${model.id}`"
                :aria-label="isMissingKey(model)
                  ? undefined
                  : `Choose ${model.name}`"
                class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1 text-left"
                :class="isMissingKey(model) ? 'opacity-50' : 'cursor-pointer'"
                @click="isMissingKey(model) ? undefined : select(model)"
              >
                <span
                  v-if="isMissingKey(model)"
                  class="sr-only"
                >
                  Add your {{ model.providerName }} API key to use this model.
                </span>
                <span class="w-full xs:w-auto min-w-0 flex items-center gap-1.5">
                  <ProviderIcon
                    :provider-id="model.provider"
                    :label="model.provider"
                    class="!size-3.5 shrink-0 text-base-content/40"
                  />
                  <span
                    class="truncate text-sm font-medium"
                    :class="{ 'text-accent': selectedModelId === model.id }"
                  >
                    {{ model.name }}
                  </span>
                </span>
                <span
                  v-if="isMissingKey(model)"
                  data-testid="voice-chat-model-key-required"
                  class="badge badge-xs badge-soft badge-warning shrink-0 gap-1 font-semibold max-xs:ml-5"
                >
                  <Icon
                    name="lucide:key-round"
                    size="10"
                  />
                  Key required
                </span>
                <span
                  v-tooltip:bottom="describePrice(model)"
                  :data-testid="`voice-chat-model-price-${model.id}`"
                  class="badge badge-xs badge-soft shrink-0 font-semibold"
                  :class="{ 'max-xs:ml-5': !isMissingKey(model) }"
                  data-tooltip-soft
                >
                  {{ summarizeVoiceChatPrice(model.price) }}
                  <span class="sr-only">{{ describePrice(model) }}</span>
                </span>
              </component>
              <button
                type="button"
                :data-testid="`voice-chat-model-info-${model.id}`"
                class="btn btn-ghost btn-xs btn-circle shrink-0 pointer-coarse:[--size:calc(var(--size-field)_*_7)] hitslop pointer-fine:before:min-w-0"
                :class="{ 'text-accent btn-active': detailId === model.id }"
                :aria-label="`About ${model.name}`"
                :aria-expanded="detailId === model.id"
                @click.stop="toggleDetail(model.id)"
              >
                <Icon
                  name="lucide:info"
                  size="14"
                />
              </button>
            </div>
          </li>
          <li
            v-if="detailId === model.id"
            role="presentation"
            class="py-0.5"
          >
            <div
              :data-testid="`voice-chat-model-detail-${model.id}`"
              class="p-3 rounded-2xl bg-base-100/95 backdrop-blur-lg border border-base-content/10 shadow-xl text-xs"
            >
              <div class="flex items-center gap-2">
                <h3 class="grow text-sm font-semibold">
                  {{ model.name }}
                </h3>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-circle shrink-0 hitslop"
                  aria-label="Close model details"
                  @click="detailId = null"
                >
                  <Icon
                    name="lucide:x"
                    size="12"
                  />
                </button>
              </div>
              <p class="mt-2 text-base-content/80">
                {{ model.description }}
              </p>
              <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt class="text-base-content/50">
                  Price
                </dt>
                <dd>{{ describePrice(model) }}</dd>
                <dt class="text-base-content/50">
                  Voices
                </dt>
                <dd>{{ describeVoices(model) }}</dd>
                <template v-if="model.gateway">
                  <dt class="text-base-content/50">
                    Runs through
                  </dt>
                  <dd>{{ model.providerName }}, on your own account</dd>
                </template>
              </dl>
              <p
                v-if="model.dataNote"
                class="mt-2 text-warning"
              >
                {{ model.dataNote }}
              </p>
              <p class="mt-2 text-base-content/50">
                Price checked {{ model.priceCheckedAt }}.
                <a
                  :href="model.priceSource"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="link"
                >
                  Source
                </a>
              </p>
            </div>
          </li>
          <li
            v-if="selectedModelId === model.id"
            role="presentation"
            class="py-0.5"
          >
            <div
              data-testid="voice-chat-model-voice"
              class="grid gap-1.5 p-3 rounded-2xl bg-base-100/95 border border-base-content/10"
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
                :model="model"
                :is-hidden="!isOpen"
                @sample-failed="hasSampleFailed = $event"
              />
              <p class="text-xs leading-4 text-base-content/60">
                {{ model.voicesNote }} A change starts with your next voice
                chat.
                <span
                  v-if="hasSampleFailed"
                  class="text-warning"
                  role="status"
                >
                  The sample could not be played.
                </span>
              </p>
            </div>
          </li>
        </template>
      </ul>
    </div>
    <div
      v-if="!models.length"
      data-testid="models-picker-empty"
      class="min-h-full flex flex-col items-center justify-center gap-2 px-4 py-10 text-center"
    >
      <Icon
        name="lucide:search-x"
        size="24"
        class="opacity-40"
      />
      <p class="text-xs opacity-60">
        {{ emptyMessage }}
      </p>
      <button
        v-if="hasActiveFilters"
        type="button"
        data-testid="models-picker-clear-filters"
        class="btn btn-ghost btn-xs rounded-full text-accent hitslop"
        @click="emit('clearFilters')"
      >
        Clear filters
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { VoiceChatModel } from '#shared/types/voice-chat.d'
import {
  describeVoiceChatPrice,
  getVoiceChatKeyProviderId,
  getVoiceChatRoute,
  summarizeVoiceChatPrice,
} from '#shared/utils/voice-chat'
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

const detailId = shallowRef<string | null>(null)
const highlightedOptionId = shallowRef<string | null>(null)
const hasSampleFailed = shallowRef<boolean>(false)

const selectedModelId = computed<string | null>(() => {
  return usedModel.value?.id ?? null
})

const selectableOptionIds = computed<string[]>(() => {
  return props.models
    .filter(model => !isMissingKey(model))
    .map(model => getOptionId(model.id))
})

function isMissingKey(model: VoiceChatModel): boolean {
  return !savedKeyProviderIds.value?.includes(
    getVoiceChatKeyProviderId(getVoiceChatRoute(model)),
  )
}

function getOptionId(modelId: string): string {
  return `voice-chat-option-${modelId.replace(/[^\w-]/g, '_')}`
}

function getRowClass(model: VoiceChatModel): Record<string, boolean> {
  const isDisabled = isMissingKey(model)
  const isSelected = selectedModelId.value === model.id
  const isHighlighted = props.isHighlightVisible
    && highlightedOptionId.value === getOptionId(model.id)

  return {
    'bg-accent/15': isSelected && !isDisabled,
    'bg-base-content/10': isHighlighted && !isSelected && !isDisabled,
    'hover:bg-base-content/5': !isSelected && !isHighlighted && !isDisabled,
  }
}

function describePrice(model: VoiceChatModel): string {
  return `${describeVoiceChatPrice(model.price)}, on your own key`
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

function toggleDetail(modelId: string) {
  detailId.value = detailId.value === modelId ? null : modelId
}

/** The list stays open, because the voice of the model is chosen next. */
async function select(model: VoiceChatModel) {
  const saved = await setVoiceChat({ model: model.id })

  if (!saved) {
    return
  }

  const name = model.gateway
    ? `${model.name} via ${model.providerName}`
    : model.name

  useSuccessMessage(`Voice chats now use ${name}`)
}

async function setHighlight(optionId: string | null) {
  detailId.value = null
  highlightedOptionId.value = optionId
  emit('highlight', optionId)
  await nextTick()

  if (!optionId) {
    return
  }

  document.getElementById(optionId)?.scrollIntoView?.({ block: 'nearest' })
}

function moveHighlight(step: number) {
  const ids = selectableOptionIds.value

  if (!ids.length) {
    return
  }

  const currentIndex = ids.indexOf(highlightedOptionId.value ?? '')
  const nextIndex = currentIndex === -1
    ? 0
    : (currentIndex + step + ids.length) % ids.length

  setHighlight(ids[nextIndex] ?? null)
}

function highlightFirst() {
  setHighlight(selectableOptionIds.value[0] ?? null)
}

function highlightLast() {
  setHighlight(selectableOptionIds.value.at(-1) ?? null)
}

function selectHighlighted() {
  const model = props.models.find((candidate) => {
    return getOptionId(candidate.id) === highlightedOptionId.value
  })

  if (!model || isMissingKey(model)) {
    return
  }

  select(model)
}

function resetHighlight() {
  const selectedId = selectedModelId.value
    ? getOptionId(selectedModelId.value)
    : null
  const ids = selectableOptionIds.value

  setHighlight(selectedId && ids.includes(selectedId) ? selectedId : null)
}

watch([() => props.models, selectedModelId], () => {
  resetHighlight()
}, { immediate: true })

defineExpose({
  moveHighlight,
  highlightFirst,
  highlightLast,
  selectHighlighted,
  resetHighlight,
})
</script>
