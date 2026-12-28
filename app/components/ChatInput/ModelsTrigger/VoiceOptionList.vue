<template>
  <div :data-testid="`models-picker-${testIdPrefix}-list`">
    <div
      :id="listboxId"
      role="listbox"
      :aria-label="listLabel"
    >
      <ul
        class="flex flex-col gap-0.5"
        role="presentation"
      >
        <template
          v-for="row in rows"
          :key="row.id"
        >
          <li
            :id="getOptionId(row.id)"
            role="option"
            class="models-picker-row"
            :aria-selected="row.isSelected"
            :aria-disabled="row.isMissingKey ? true : undefined"
          >
            <div
              class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 pointer-coarse:min-h-12 transition-colors"
              :class="getRowClass(row)"
            >
              <component
                :is="row.isMissingKey ? 'div' : 'button'"
                :type="row.isMissingKey ? undefined : 'button'"
                :data-testid="`${testIdPrefix}-model-${row.id}`"
                :aria-label="row.isMissingKey
                  ? undefined
                  : `Choose ${row.name}`"
                class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1 text-left"
                :class="row.isMissingKey ? 'opacity-50' : 'cursor-pointer'"
                @click="row.isMissingKey ? undefined : emit('select', row.id)"
              >
                <span
                  v-if="row.isMissingKey"
                  class="sr-only"
                >
                  This model needs an API key for {{ row.providerName }}.
                </span>
                <span class="w-full xs:w-auto min-w-0 flex items-center gap-1.5">
                  <Icon
                    v-if="row.iconName"
                    :name="row.iconName"
                    class="!size-3.5 shrink-0 text-base-content/40"
                  />
                  <ProviderIcon
                    v-else
                    :provider-id="row.vendorId"
                    :label="row.vendorId"
                    class="!size-3.5 shrink-0 text-base-content/40"
                  />
                  <span
                    class="truncate text-sm font-medium"
                    :class="{ 'text-(--color-accent-text)': row.isSelected }"
                  >
                    {{ row.name }}
                  </span>
                </span>
                <span
                  v-if="row.isMissingKey"
                  :data-testid="`${testIdPrefix}-model-key-required`"
                  class="badge badge-xs badge-soft badge-warning shrink-0 gap-1 font-semibold max-xs:ml-5"
                >
                  <Icon
                    name="lucide:key-round"
                    size="10"
                  />
                  Key required
                </span>
                <span
                  v-tooltip:bottom="row.price"
                  :data-testid="`${testIdPrefix}-model-price-${row.id}`"
                  class="badge badge-xs badge-soft shrink-0 font-semibold"
                  :class="{ 'max-xs:ml-5': !row.isMissingKey }"
                  data-tooltip-soft
                >
                  {{ row.priceSummary }}
                  <span class="sr-only">{{ row.price }}</span>
                </span>
              </component>
              <button
                type="button"
                :data-testid="`${testIdPrefix}-model-info-${row.id}`"
                class="btn btn-ghost btn-xs btn-circle shrink-0 pointer-coarse:[--size:calc(var(--size-field)_*_7)] hitslop pointer-fine:before:min-w-0"
                :class="{ 'text-accent btn-active': detailId === row.id }"
                :aria-label="`About ${row.name}`"
                :aria-expanded="detailId === row.id"
                @click.stop="toggleDetail(row.id)"
              >
                <Icon
                  name="lucide:info"
                  size="14"
                />
              </button>
            </div>
          </li>
          <li
            v-if="detailId === row.id"
            role="presentation"
            class="py-0.5"
          >
            <div
              :data-testid="`${testIdPrefix}-model-detail-${row.id}`"
              class="p-3 rounded-2xl bg-base-100/95 backdrop-blur-lg border border-base-content/10 shadow-xl text-xs"
            >
              <div class="flex items-center gap-2">
                <h3 class="grow text-sm font-semibold">
                  {{ row.name }}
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
                {{ row.description }}
              </p>
              <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt class="text-base-content/50">
                  Price
                </dt>
                <dd>{{ row.price }}</dd>
                <dt class="text-base-content/50">
                  Voices
                </dt>
                <dd>{{ row.voices }}</dd>
                <template v-if="row.isGateway">
                  <dt class="text-base-content/50">
                    Runs through
                  </dt>
                  <dd>{{ row.providerName }}, on your own account</dd>
                </template>
              </dl>
              <p
                v-if="row.dataNote"
                class="mt-2 text-warning"
              >
                {{ row.dataNote }}
              </p>
              <p
                v-if="row.priceSource"
                class="mt-2 text-base-content/50"
              >
                Price checked {{ row.priceCheckedAt }}.
                <a
                  :href="row.priceSource"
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
            v-if="row.isSelected"
            role="presentation"
            class="py-0.5"
          >
            <div
              :data-testid="`${testIdPrefix}-model-voice`"
              class="grid gap-1.5 p-3 rounded-2xl bg-base-100/95 border border-base-content/10"
            >
              <slot name="selected" />
            </div>
          </li>
        </template>
      </ul>
    </div>
    <div
      v-if="!rows.length"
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
import type { VoiceOptionRow } from '~/types/voice-option'

const props = withDefaults(defineProps<{
  rows: VoiceOptionRow[]
  listboxId: string
  listLabel: string
  testIdPrefix: string
  isHighlightVisible?: boolean
  hasActiveFilters?: boolean
  emptyMessage?: string
}>(), {
  isHighlightVisible: true,
  hasActiveFilters: false,
  emptyMessage: 'No voice models match.',
})

const emit = defineEmits<{
  clearFilters: []
  highlight: [optionId: string | null]
  select: [modelId: string]
}>()

const detailId = shallowRef<string | null>(null)
const highlightedOptionId = shallowRef<string | null>(null)

const selectedModelId = computed<string | null>(() => {
  return props.rows.find(row => row.isSelected)?.id ?? null
})

const selectableOptionIds = computed<string[]>(() => {
  return props.rows
    .filter(row => !row.isMissingKey)
    .map(row => getOptionId(row.id))
})

const rowIds = computed<string>(() => {
  return props.rows.map(row => row.id).join(' ')
})

function getOptionId(modelId: string): string {
  return `${props.testIdPrefix}-option-${modelId.replace(/[^\w-]/g, '_')}`
}

function getRowClass(row: VoiceOptionRow): Record<string, boolean> {
  const { isMissingKey: isDisabled, isSelected } = row
  const isHighlighted = props.isHighlightVisible
    && highlightedOptionId.value === getOptionId(row.id)

  return {
    'bg-accent/15': isSelected && !isDisabled,
    'bg-base-content/10': isHighlighted && !isSelected && !isDisabled,
    'hover:bg-base-content/5': !isSelected && !isHighlighted && !isDisabled,
  }
}

function toggleDetail(modelId: string) {
  detailId.value = detailId.value === modelId ? null : modelId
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
  const row = props.rows.find((candidate) => {
    return getOptionId(candidate.id) === highlightedOptionId.value
  })

  if (row && !row.isMissingKey) {
    emit('select', row.id)
  }
}

function resetHighlight() {
  const selectedId = selectedModelId.value
    ? getOptionId(selectedModelId.value)
    : null
  const ids = selectableOptionIds.value

  setHighlight(selectedId && ids.includes(selectedId) ? selectedId : null)
}

watch([rowIds, selectedModelId], () => {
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
