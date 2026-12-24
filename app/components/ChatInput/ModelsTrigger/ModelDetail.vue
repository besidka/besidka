<template>
  <div
    :id="detailId"
    data-testid="model-detail-panel"
    class="p-3 rounded-2xl bg-base-100/95 backdrop-blur-lg border border-base-content/10 shadow-xl"
  >
    <div class="flex items-center gap-2">
      <h3 class="grow text-sm font-semibold">
        {{ model.name }}
      </h3>
      <span
        v-if="model.priceTier"
        data-testid="model-detail-price-tier"
        class="badge badge-soft shrink-0 font-semibold tooltip tooltip-soft tooltip-bottom"
        :class="getPriceTierClass(model.priceTier)"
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
      <button
        type="button"
        class="btn btn-ghost btn-xs btn-circle shrink-0 hitslop"
        aria-label="Close model details"
        @click="emit('close')"
      >
        <Icon
          name="lucide:x"
          size="12"
        />
      </button>
    </div>
    <p
      v-if="isLegacy"
      data-testid="model-detail-deprecated-notice"
      class="mt-2 flex items-start gap-1.5 p-2 rounded-xl text-xs text-error capability-chip"
    >
      <Icon
        name="lucide:triangle-alert"
        size="13"
        class="shrink-0 mt-px"
      />
      <span>{{ deprecationNotice }}</span>
    </p>
    <p
      v-else-if="model.retiredAt"
      data-testid="model-detail-retire-notice"
      class="mt-2 flex items-start gap-1.5 p-2 rounded-xl text-xs text-warning capability-chip"
    >
      <Icon
        name="lucide:calendar-clock"
        size="13"
        class="shrink-0 mt-px"
      />
      <span>{{ retireNotice }}</span>
    </p>
    <p
      v-if="!isLegacy && priceChangeNotice"
      data-testid="model-detail-price-change-notice"
      class="mt-2 flex items-start gap-1.5 p-2 rounded-xl text-xs text-warning capability-chip"
    >
      <Icon
        name="lucide:trending-up"
        size="13"
        class="shrink-0 mt-px"
      />
      <span>{{ priceChangeNotice }}</span>
    </p>
    <p
      v-if="isKeyMissing"
      data-testid="model-detail-key-notice"
      class="mt-2 flex items-start gap-1.5 p-2 rounded-xl text-xs text-warning capability-chip"
    >
      <Icon
        name="lucide:key-round"
        size="13"
        class="shrink-0 mt-px"
      />
      <span>
        {{ providerName }} models need your own API key before they can be
        selected.
        <NuxtLink
          to="/profile/keys"
          data-testid="model-detail-key-link"
          class="link font-semibold"
        >
          Add your {{ providerName }} key
        </NuxtLink>
        to enable them.
      </span>
    </p>
    <p
      v-if="model.description"
      class="mt-1.5 text-xs opacity-70"
    >
      {{ model.description }}
    </p>
    <div
      v-if="capabilities.length"
      data-testid="model-detail-capabilities"
      class="mt-2.5 flex flex-wrap gap-1"
    >
      <span
        v-for="capability in capabilities"
        :key="capability.label"
        class="badge badge-sm badge-soft"
        :class="[
          capability.class,
          { 'tooltip tooltip-soft tooltip-bottom': capability.tooltip },
        ]"
        :data-tip="capability.tooltip"
      >
        <Icon
          :name="capability.icon"
          size="11"
        />
        {{ capability.label }}
      </span>
    </div>
    <dl
      class="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs"
      data-testid="model-detail-specs"
    >
      <template
        v-for="row in rows"
        :key="row.label"
      >
        <dt class="opacity-50">
          {{ row.label }}
        </dt>
        <dd class="text-right break-words">
          {{ row.value }}
        </dd>
      </template>
    </dl>
  </div>
</template>

<script setup lang="ts">
import type { Model, ModelPriceChange } from '#shared/types/providers.d'
import {
  findUpcomingPriceChange,
  isModelLegacy,
  isModelRetired,
  utcDateToday,
} from '#shared/utils/model-lifecycle'
import {
  getReasoningBadgeLabel,
  getReasoningControlState,
  hasReasoningBadge,
} from '#shared/utils/reasoning'

interface CapabilityBadge {
  label: string
  icon: string
  class: string
  tooltip?: string
}

interface SpecRow {
  label: string
  value: string
}

const props = defineProps<{
  model: Model
  providerName: string
  isKeyMissing?: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const detailId = computed<string>(() => {
  return `model-detail-${props.model.id}`
})

const retirementMonthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function formatRetirementDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-')
  const monthName = retirementMonthNames[Number(month) - 1]

  if (!year || !monthName || !day) {
    return isoDate
  }

  return `${monthName} ${Number(day)}, ${year}`
}

const isLegacy = computed<boolean>(() => {
  return isModelLegacy(props.model)
})

const retireNotice = computed<string>(() => {
  const { retiredAt, replacedBy } = props.model

  if (!retiredAt) {
    return ''
  }

  const notice = `Scheduled to retire on ${formatRetirementDate(retiredAt)}.`

  if (!replacedBy) {
    return notice
  }

  return `${notice} ${getModel(replacedBy).modelName} will replace it.`
})

const cacheWritePriceFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
})

function formatChangedPrice(change: ModelPriceChange): string {
  const { input, output } = change.price

  return output ? `${input} input and ${output} output` : input
}

const priceChangeNotice = computed<string>(() => {
  const change = findUpcomingPriceChange(props.model.priceChanges)

  if (!change) {
    return ''
  }

  const { price } = props.model
  const unit = price.tokens === 1_000_000
    ? ' per million tokens'
    : ''
  const { input, output, cacheWrite } = change.price

  if (input === price.input && output === price.output) {
    return cacheWrite === undefined || cacheWrite === price.cacheWrite
      ? ''
      : `Cache writes will cost ${cacheWritePriceFormatter.format(cacheWrite)}`
        + `${unit} from ${formatRetirementDate(change.from)}.`
  }

  return `The provider changes the price to ${formatChangedPrice(change)}`
    + `${unit} on ${formatRetirementDate(change.from)}.`
})

const deprecationNotice = computed<string>(() => {
  const isShutDownOnly = props.model.status !== 'deprecated'
    && isModelRetired(props.model)
  const base = isShutDownOnly
    ? 'The provider has shut this model down, so it no longer responds '
    + 'and can no longer be selected. Pick a supported model instead.'
    : 'The provider has deprecated this model, so it can stop '
      + 'responding at any time and can no longer be selected. Pick a '
      + 'supported model instead.'
  const { retiredAt, replacedBy } = props.model

  if (replacedBy) {
    const { modelName } = getModel(replacedBy)

    return isShutDownOnly
      ? `${base} ${modelName} replaces it.`
      : `${base} The provider now answers it with ${modelName}.`
  }

  if (!retiredAt) {
    return base
  }

  const today = utcDateToday()
  const formatted = formatRetirementDate(retiredAt)

  return retiredAt > today
    ? `${base} It is scheduled to shut down on ${formatted}.`
    : `${base} It was shut down on ${formatted}.`
})

const priceTip = computed<string | undefined>(() => {
  return getModelPriceTip(props.model)
})

const capabilities = computed<CapabilityBadge[]>(() => {
  const { model } = props
  const badges: CapabilityBadge[] = []

  const reasoningControlState = getReasoningControlState(model)

  if (hasReasoningBadge(reasoningControlState)) {
    badges.push({
      label: getReasoningBadgeLabel(reasoningControlState),
      icon: 'lucide:brain',
      class: 'badge-warning',
    })
  }

  if (model.tools.includes('web_search')) {
    badges.push({
      label: 'Web search',
      icon: 'lucide:globe',
      class: 'badge-info',
    })
  }

  if (hasImageGenerationCapability(model)) {
    badges.push({
      label: 'Image generation',
      icon: 'lucide:image-plus',
      class: '[--badge-color:var(--color-violet-700)] '
        + 'dark:[--badge-color:var(--color-violet-200)]',
    })
  }

  if (hasVisionCapability(model)) {
    badges.push({
      label: 'Vision',
      icon: 'lucide:eye',
      class: 'badge-accent',
      tooltip: 'Can see images',
    })
  }

  if (model.research) {
    badges.push({
      label: 'Deep research',
      icon: 'lucide:telescope',
      class: 'badge-success',
    })
  }

  if (model.toolCall) {
    badges.push({
      label: 'Tool calling',
      icon: 'lucide:wrench',
      class: '[--badge-color:var(--color-slate-700)] '
        + 'dark:[--badge-color:var(--color-slate-300)]',
    })
  }

  return badges
})

const priceValue = computed<string>(() => {
  const { price } = props.model

  if (price.display) {
    return price.display
  }

  if (price.input && price.output) {
    return `${price.input} in / ${price.output} out per 1M tokens`
  }

  return price.input || '—'
})

const rows = computed<SpecRow[]>(() => {
  const { model, providerName } = props
  const contextLength = formatModelTokenLimit(model.contextLength)
  const maxOutputTokens = formatModelTokenLimit(model.maxOutputTokens)
  const specs: SpecRow[] = [{ label: 'Provider', value: providerName }]

  if (contextLength) {
    specs.push({ label: 'Context', value: contextLength })
  }

  if (maxOutputTokens) {
    specs.push({ label: 'Max output', value: maxOutputTokens })
  }

  if (model.modalities.input.length) {
    specs.push({
      label: 'Input',
      value: model.modalities.input.join(', '),
    })
  }

  if (model.modalities.output.length) {
    specs.push({
      label: 'Output',
      value: model.modalities.output.join(', '),
    })
  }

  specs.push({ label: 'Price', value: priceValue.value })

  if (model.reasoning?.mode === 'levels' && model.reasoning.levels.length) {
    specs.push({
      label: 'Reasoning levels',
      value: model.reasoning.levels.join(', '),
    })
  }

  if (model.imageGeneration?.costEstimate) {
    specs.push({
      label: 'Image cost',
      value: model.imageGeneration.costEstimate,
    })
  }

  if (model.research) {
    specs.push({
      label: 'Research cost',
      value: model.research.costEstimate,
    })
    specs.push({
      label: 'Research time',
      value: model.research.timeEstimate,
    })
  }

  if (model.releaseDate) {
    specs.push({
      label: 'Added on',
      value: formatReleaseDate(model.releaseDate),
    })
  }

  if (model.updatedOn) {
    specs.push({
      label: 'Updated on',
      value: formatReleaseDate(model.updatedOn),
    })
  }

  return specs
})
</script>
