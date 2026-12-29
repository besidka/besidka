<template>
  <li
    :id="optionId"
    class="models-picker-row"
    role="option"
    :aria-selected="isBlocked ? false : isSelected"
    :aria-disabled="isBlocked ? true : undefined"
  >
    <div
      class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 pointer-coarse:min-h-12 transition-colors"
      :class="{
        'bg-accent/15': isSelected && !isBlocked,
        'bg-base-content/10': isHighlighted && !isSelected && !isBlocked,
        'hover:bg-base-content/5': !isSelected && !isHighlighted && !isBlocked
      }"
    >
      <component
        :is="isBlocked ? 'div' : 'button'"
        :type="isBlocked ? undefined : 'button'"
        :aria-label="isBlocked ? undefined : selectLabel"
        class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1 text-left"
        :class="[
          isBlocked ? 'opacity-50' : 'cursor-pointer',
          { 'max-xs:gap-x-1': isRecommended }
        ]"
        @click="onSelect"
      >
        <span
          v-if="isBlocked"
          class="sr-only"
        >
          {{ googleDataReason }}
        </span>
        <span class="w-full xs:w-auto min-w-0 flex items-center gap-1.5">
          <ProviderIcon
            :provider-id="providerPrefix"
            :label="providerPrefix"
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
          v-if="isBlocked"
          data-testid="gateway-model-google-data-blocked"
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
        <ChatInputModelsTriggerFreeBadge
          v-if="freeUse"
          :use="freeUse"
        />
        <span
          v-else-if="isFree"
          data-testid="gateway-model-free"
          class="badge badge-xs badge-soft badge-success shrink-0 gap-1 font-semibold max-xs:ml-5"
        >
          <Icon
            name="lucide:banknote-x"
            size="10"
          />
          Free
        </span>
        <span
          v-else-if="priceTier"
          data-testid="gateway-model-price-tier"
          class="badge badge-xs badge-soft shrink-0 font-semibold tooltip tooltip-soft tooltip-bottom max-xs:ml-5"
          :class="getPriceTierClass(priceTier)"
          :data-tip="priceTip"
        >
          {{ priceTier }}
          <span
            v-if="priceTip"
            class="sr-only"
          >
            {{ priceTip }}
          </span>
        </span>
        <span
          v-if="isRecommended"
          data-testid="gateway-model-recommended"
          class="badge badge-xs badge-soft badge-success shrink-0 font-semibold"
          :class="{ 'max-xs:ml-5': !hasPriceBadge }"
        >
          Recommended
        </span>
        <span
          v-if="hasCapabilities"
          data-testid="gateway-model-capabilities"
          class="shrink-0 flex gap-1 items-center xs:ml-auto"
          :class="{
            'max-xs:ml-5': !hasPriceBadge && !isRecommended,
            'max-xs:-ml-1': hasPriceBadge || !!isRecommended
          }"
        >
          <span
            v-if="model.supportsReasoning"
            data-testid="gateway-model-reasoning-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-warning"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': isDesktop }"
            data-tip="Reasoning"
          >
            <Icon
              name="lucide:brain"
              size="12"
            />
          </span>
          <span
            v-if="model.supportsWebSearch"
            data-testid="gateway-model-web-search-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-info"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': isDesktop }"
            :data-tip="webSearchTooltip"
          >
            <Icon
              name="lucide:globe"
              size="12"
            />
          </span>
          <span
            v-if="model.supportsImageGeneration"
            data-testid="gateway-model-image-generation-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-violet-700 dark:text-violet-200"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': isDesktop }"
            data-tip="Image generation"
          >
            <Icon
              name="lucide:image-plus"
              size="12"
            />
          </span>
          <span
            v-if="supportsVision"
            data-testid="gateway-model-vision-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-accent"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': isDesktop }"
            data-tip="Vision"
          >
            <Icon
              name="lucide:eye"
              size="12"
            />
          </span>
          <span
            v-if="isResearchSupported"
            data-testid="gateway-model-research-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-success"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': isDesktop }"
            data-tip="Deep research"
          >
            <Icon
              name="lucide:telescope"
              size="12"
            />
          </span>
          <span
            v-if="model.toolCall === true"
            data-testid="gateway-model-tool-call-capability"
            class="capability-chip shrink-0 flex items-center p-1 rounded-full text-slate-700 dark:text-slate-300"
            :class="{ 'tooltip tooltip-soft tooltip-bottom': isDesktop }"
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
        data-testid="gateway-model-actions"
        class="shrink-0 flex items-center gap-1 pointer-coarse:gap-4"
      >
        <button
          type="button"
          data-testid="gateway-model-info-trigger"
          class="btn btn-ghost btn-xs btn-circle shrink-0 pointer-coarse:[--size:calc(var(--size-field)_*_7)] hitslop pointer-fine:before:min-w-0"
          :class="{ 'text-accent': isDetailOpen, 'btn-active': isDetailOpen }"
          :aria-label="`About ${model.name}`"
          :aria-expanded="isDetailOpen"
          :aria-controls="isDetailOpen ? detailId : undefined"
          @click.stop="emit('toggleDetail')"
        >
          <Icon
            name="lucide:info"
            size="14"
          />
        </button>
        <button
          v-tooltip="isFavorite
            ? 'Remove from favorites'
            : 'Add to favorites'
          "
          type="button"
          data-testid="gateway-model-favorite-toggle"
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
import type { GatewayModel } from '#shared/types/gateways.d'
import type { ModelPriceTier } from '#shared/types/providers.d'
import type { FreeUse } from '~/types/free-models'
import { WEB_SEARCH_TOOLTIP } from '#shared/utils/gateway-capabilities'
import { isCustomResearchGatewayModel } from '#shared/utils/research-custom'
import { getGatewayModelProviderPrefix } from '#shared/utils/gateway-model-id'
import {
  isGatewayModelFree,
  resolveGatewayPriceTier,
} from '#shared/utils/gateway-pricing'

const props = defineProps<{
  model: GatewayModel
  isSelected: boolean
  isHighlighted: boolean
  isFavorite: boolean
  isDetailOpen: boolean
  isRecommended?: boolean
  googleDataReason?: string
  /** Set while the site pays, so no key is needed. */
  freeUse?: FreeUse | null
}>()

const emit = defineEmits<{
  select: []
  toggleFavorite: []
  toggleDetail: []
}>()

const { isDesktop } = useDevice()

const isBlocked = computed<boolean>(() => {
  return !!props.googleDataReason
})

const selectLabel = computed<string>(() => {
  return props.freeUse
    ? `Choose ${props.model.name}, ${describeFreeChoice(props.freeUse)}`
    : `Choose ${props.model.name}`
})

function onSelect() {
  if (isBlocked.value) {
    return
  }

  emit('select')
}

const providerPrefix = computed<string>(() => {
  return getGatewayModelProviderPrefix(props.model.id)
})

const isFree = computed<boolean>(() => {
  return isGatewayModelFree(props.model)
})

/**
 * A free model prices in at the cheapest tier, so the two badges would both
 * fire on the same row — the free badge wins and the tier is suppressed.
 */
const priceTier = computed<ModelPriceTier | null>(() => {
  return resolveGatewayPriceTier(props.model)
})

const hasPriceBadge = computed<boolean>(() => {
  return !!props.freeUse || isFree.value || !!priceTier.value
})

const priceTip = computed<string | undefined>(() => {
  return formatGatewayPriceDetail(props.model.pricing)
})

const customResearchFeature = useFeature('research.custom')

const isResearchSupported = computed<boolean>(() => {
  return customResearchFeature.value.active
    && isCustomResearchGatewayModel(props.model)
})

const supportsVision = computed<boolean>(() => {
  return !!props.model.modalities?.input.includes('image')
})

const webSearchTooltip = computed<string | undefined>(() => {
  const resolution = props.model.supportsWebSearch

  return resolution ? WEB_SEARCH_TOOLTIP[resolution] : undefined
})

/**
 * `supportsReasoning`/`supportsWebSearch`/`supportsImageGeneration` are
 * advisory and `undefined` means "this gateway does not report it", so only
 * an explicit `true` (or a resolved web-search value) earns a chip — an
 * unreported capability is never rendered as absent, and never as present.
 * `toolCall`, unlike those, is always defined, so it gates strictly on
 * `=== true` rather than truthiness.
 */
const hasCapabilities = computed<boolean>(() => {
  return props.model.supportsReasoning === true
    || !!props.model.supportsWebSearch
    || props.model.supportsImageGeneration === true
    || supportsVision.value
    || props.model.toolCall === true
})

const optionId = computed<string>(() => {
  return `gateway-model-option-${props.model.id}`
})

const detailId = computed<string>(() => {
  return `gateway-model-detail-${props.model.id}`
})
</script>
