<template>
  <li
    :id="optionId"
    class="models-picker-row"
    role="option"
    :aria-selected="isDisabled ? false : isSelected"
    :aria-disabled="isDisabled ? true : undefined"
  >
    <div
      class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 pointer-coarse:min-h-12 transition-colors"
      :class="{
        'bg-accent/15': isSelected && !isDisabled,
        'bg-base-content/10': isHighlighted && !isSelected && !isDisabled,
        'hover:bg-base-content/5': !isSelected && !isHighlighted && !isDisabled
      }"
    >
      <component
        :is="isDisabled ? 'div' : 'button'"
        :type="isDisabled ? undefined : 'button'"
        :aria-label="isDisabled ? undefined : selectLabel"
        class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1 text-left"
        :class="[
          isDisabled ? 'opacity-50' : 'cursor-pointer',
          { 'max-xs:gap-x-1': isRecommended }
        ]"
        @click="onSelect"
      >
        <span
          v-if="isLegacy"
          class="sr-only"
        >
          Deprecated, no longer selectable.
        </span>
        <span
          v-else-if="isKeyMissing"
          class="sr-only"
        >
          {{ keyMissingLabel }}
        </span>
        <span
          v-else-if="googleDataReason"
          class="sr-only"
        >
          {{ googleDataReason }}
        </span>
        <span
          class="w-full xs:w-auto min-w-0 flex items-center gap-1.5"
        >
          <ProviderIcon
            :provider-id="providerId"
            class="!size-3.5 shrink-0 text-base-content/40"
          />
          <span
            class="truncate text-sm font-medium"
            :class="{ 'text-(--color-accent-text)': isSelected }"
          >
            {{ model.name }}
          </span>
        </span>
        <span
          v-if="isKeyMissing"
          data-testid="model-key-required"
          class="badge badge-xs badge-soft badge-warning shrink-0 gap-1 font-semibold max-xs:ml-5"
        >
          <Icon
            name="lucide:key-round"
            size="10"
          />
          Key required
        </span>
        <span
          v-else-if="googleDataReason"
          data-testid="model-google-data-blocked"
          class="badge badge-xs badge-soft badge-warning shrink-0 gap-1 font-semibold max-xs:ml-5 tooltip tooltip-soft tooltip-bottom"
          :data-tip="googleDataReason"
          aria-hidden="true"
        >
          <Icon
            name="lucide:shield-alert"
            size="10"
          />
          Not for Google data
        </span>
        <span
          v-else-if="isOwnKey"
          v-tooltip="'Runs on your own key, so you pay'"
          data-testid="model-own-key"
          class="badge badge-xs badge-soft badge-info shrink-0 gap-1 font-semibold max-xs:ml-5"
        >
          <Icon
            name="lucide:key-round"
            size="10"
          />
          Your key
        </span>
        <ChatInputModelsTriggerFreeBadge
          v-if="freeUse"
          :use="freeUse"
        />
        <span
          v-else-if="model.priceTier"
          data-testid="model-price-tier"
          class="badge badge-xs badge-soft shrink-0 font-semibold tooltip tooltip-soft tooltip-bottom"
          :class="[
            getPriceTierClass(model.priceTier),
            { 'max-xs:ml-5': !isKeyMissing && !isOwnKey },
          ]"
          :data-tip="priceTip"
        >
          {{ model.priceTier }}
          <span
            v-if="priceTip"
            class="sr-only"
          >
            {{ priceTip }}
          </span>
        </span>
        <span
          v-if="isRecommended"
          data-testid="model-recommended"
          class="badge badge-xs badge-soft badge-success shrink-0 font-semibold"
          :class="{
            'max-xs:ml-5': !isKeyMissing && !isOwnKey && !hasPriceBadge
          }"
        >
          Recommended
        </span>
        <span
          v-if="hasCapabilities"
          data-testid="model-capabilities"
          class="shrink-0 flex gap-1 items-center xs:ml-auto"
          :class="{
            'max-xs:ml-5': !hasPriceBadge && !isRecommended,
            'max-xs:-ml-1': hasPriceBadge || !!isRecommended
          }"
        >
          <span
            v-if="hasReasoningBadge(reasoningControlState)"
            data-testid="model-reasoning-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-warning"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': hasTooltip }"
            :data-tip="getReasoningBadgeLabel(reasoningControlState)"
          >
            <Icon
              name="lucide:brain"
              size="12"
            />
          </span>
          <span
            v-if="model.tools.includes('web_search')"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-info"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': hasTooltip }"
            data-tip="Web search"
          >
            <Icon
              name="lucide:globe"
              size="12"
            />
          </span>
          <span
            v-if="hasImageGenerationCapability(model)"
            data-testid="model-image-generation-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-violet-700 dark:text-violet-200"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': hasTooltip }"
            data-tip="Image generation"
          >
            <Icon
              name="lucide:image-plus"
              size="12"
            />
          </span>
          <span
            v-if="hasVisionCapability(model)"
            data-testid="model-vision-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-accent"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': hasTooltip }"
            data-tip="Vision"
          >
            <Icon
              name="lucide:eye"
              size="12"
            />
          </span>
          <span
            v-if="isResearchSupported"
            data-testid="model-research-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-success"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': hasTooltip }"
            data-tip="Deep research"
          >
            <Icon
              name="lucide:telescope"
              size="12"
            />
          </span>
          <span
            v-if="model.toolCall"
            data-testid="model-tool-call-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-slate-700 dark:text-slate-300"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': hasTooltip }"
            data-tip="Tool calling"
          >
            <Icon
              name="lucide:wrench"
              size="12"
            />
          </span>
        </span>
      </component>
      <span
        data-testid="model-actions"
        class="shrink-0 flex items-center gap-1 pointer-coarse:gap-4"
      >
        <button
          type="button"
          data-testid="model-info-trigger"
          class="btn btn-ghost btn-xs btn-circle shrink-0 pointer-coarse:[--size:calc(var(--size-field)_*_7)] hitslop pointer-fine:before:min-w-0"
          :class="{ 'text-accent': isDetailOpen, 'btn-active': isDetailOpen }"
          :aria-label="`About ${model.name}`"
          :aria-expanded="isDetailOpen"
          :aria-controls="isDetailOpen ? detailId : undefined"
          :aria-describedby="isDetailOpen ? detailId : undefined"
          @click.stop="onInfoClick"
        >
          <Icon
            name="lucide:info"
            size="14"
          />
        </button>
        <button
          v-if="!isLegacy"
          v-tooltip="isFavorite
            ? 'Remove from favorites'
            : 'Add to favorites'
          "
          type="button"
          data-testid="model-favorite-toggle"
          class="btn btn-ghost btn-ghost-legacy btn-xs btn-circle shrink-0 pointer-coarse:[--size:calc(var(--size-field)_*_7)] hitslop pointer-fine:before:min-w-0"
          :class="{ 'text-warning': isFavorite }"
          :aria-label="isFavorite
            ? `Remove ${model.name} from favorites`
            : `Add ${model.name} to favorites`
          "
          :aria-pressed="isFavorite"
          @click.stop="emit('toggleFavorite')"
        >
          <Icon
            name="lucide:star"
            mode="svg"
            size="14"
            :class="{ '[&_path]:fill-current': isFavorite }"
          />
        </button>
      </span>
    </div>
  </li>
</template>

<script setup lang="ts">
import type { Model } from '#shared/types/providers.d'
import type { ReasoningControlState } from '#shared/types/reasoning.d'
import type { FreeUse } from '~/types/free-models'
import {
  getReasoningBadgeLabel,
  getReasoningControlState,
  hasReasoningBadge,
} from '#shared/utils/reasoning'

const props = defineProps<{
  model: Model
  providerId: string
  isSelected: boolean
  isHighlighted: boolean
  isFavorite: boolean
  isDetailOpen: boolean
  isLegacy?: boolean
  isKeyMissing?: boolean
  /** The person pays for this model in an organization. */
  isOwnKey?: boolean
  /** Set while the site pays, so no key is needed. */
  freeUse?: FreeUse | null
  providerName?: string
  isRecommended?: boolean
  googleDataReason?: string
}>()

const emit = defineEmits<{
  select: []
  toggleFavorite: []
  toggleDetail: []
}>()

const { isDesktop } = useDevice()

const customResearchFeature = useFeature('research.custom')

const isResearchSupported = computed<boolean>(() => {
  return supportsDeepResearch(props.model, customResearchFeature.value.active)
})

const priceTip = computed<string | undefined>(() => {
  return getModelPriceTip(props.model)
})

const isDisabled = computed<boolean>(() => {
  return !!props.isLegacy || !!props.isKeyMissing || !!props.googleDataReason
})

const hasPriceBadge = computed<boolean>(() => {
  return !!props.freeUse || !!props.model.priceTier
})

const keyMissingLabel = computed<string>(() => {
  const owner = props.providerName || 'this provider'

  return `This model needs an API key for ${owner}.`
})

const reasoningControlState = computed<ReasoningControlState>(() => {
  return getReasoningControlState(props.model)
})

const hasTooltip = computed<boolean>(() => {
  return isDesktop && !props.isLegacy
})

const hasCapabilities = computed<boolean>(() => {
  const { model } = props

  return hasReasoningBadge(reasoningControlState.value)
    || model.tools.includes('web_search')
    || hasImageGenerationCapability(model)
    || hasVisionCapability(model)
    || isResearchSupported.value
    || model.toolCall
})

const selectLabel = computed<string>(() => {
  if (props.freeUse) {
    return `Choose ${props.model.name}, ${describeFreeChoice(props.freeUse)}`
  }

  return props.isOwnKey
    ? `Choose ${props.model.name}, on your own key`
    : `Choose ${props.model.name}`
})

const optionId = computed<string>(() => {
  return `model-option-${props.model.id}`
})

const detailId = computed<string>(() => {
  return `model-detail-${props.model.id}`
})

function onSelect() {
  if (isDisabled.value) {
    return
  }

  emit('select')
}

function onInfoClick() {
  emit('toggleDetail')
}
</script>
