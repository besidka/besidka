<template>
  <div data-testid="models-picker-voice-list">
    <div
      :id="listboxId"
      role="listbox"
      aria-label="Voice input models"
    >
      <ul
        v-if="isAutomaticVisible"
        class="flex flex-col gap-0.5"
        role="presentation"
      >
        <li
          :id="AUTOMATIC_OPTION_ID"
          role="option"
          class="models-picker-row"
          :aria-selected="!selectedModelId"
        >
          <div
            class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 pointer-coarse:min-h-12 transition-colors"
            :class="getRowClass(AUTOMATIC_OPTION_ID, !selectedModelId, false)"
          >
            <button
              type="button"
              data-testid="voice-model-automatic"
              class="grow min-w-0 flex items-center gap-2 py-1 text-left cursor-pointer pointer-coarse:min-h-12"
              @click="select(null)"
            >
              <Icon
                name="lucide:sparkles"
                size="14"
                class="shrink-0 text-base-content/40"
              />
              <span
                class="truncate text-sm font-medium"
                :class="{ 'text-accent': !selectedModelId }"
              >
                Automatic
              </span>
              <span class="min-w-0 truncate text-xs text-base-content/60">
                {{ automaticHint }}
              </span>
            </button>
          </div>
        </li>
      </ul>
      <template
        v-for="section in sections"
        :key="section.id"
      >
        <p
          v-if="section.label"
          :id="`${listboxId}-${section.id}-label`"
          class="px-2 pt-1.5 pb-1 text-[0.65rem] font-semibold uppercase tracking-wide opacity-50"
        >
          {{ section.label }}
        </p>
        <ul
          class="flex flex-col gap-0.5"
          :role="section.label ? 'group' : 'presentation'"
          :aria-labelledby="section.label
            ? `${listboxId}-${section.id}-label`
            : undefined
          "
        >
          <template
            v-for="entry in section.entries"
            :key="entry.id"
          >
            <li
              :id="getOptionId(entry.id)"
              role="option"
              class="models-picker-row"
              :aria-selected="isDisabled(entry)
                ? false
                : selectedModelId === entry.id"
              :aria-disabled="isDisabled(entry) ? true : undefined"
            >
              <div
                class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 pointer-coarse:min-h-12 transition-colors"
                :class="getRowClass(
                  getOptionId(entry.id),
                  selectedModelId === entry.id,
                  isDisabled(entry),
                )"
              >
                <component
                  :is="isDisabled(entry) ? 'div' : 'button'"
                  :type="isDisabled(entry) ? undefined : 'button'"
                  :data-testid="`voice-model-${entry.id}`"
                  :aria-label="isDisabled(entry)
                    ? undefined
                    : `Choose ${entry.model.name}`"
                  class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1 text-left"
                  :class="isDisabled(entry) ? 'opacity-50' : 'cursor-pointer'"
                  @click="isDisabled(entry) ? undefined : select(entry.id)"
                >
                  <span
                    v-if="isMissingKey(entry)"
                    class="sr-only"
                  >
                    Add your {{ entry.providerName }} API key to use this
                    model.
                  </span>
                  <span
                    class="w-full xs:w-auto min-w-0 flex items-center gap-1.5"
                  >
                    <ProviderIcon
                      :provider-id="entry.provider"
                      :label="entry.provider"
                      class="!size-3.5 shrink-0 text-base-content/40"
                    />
                    <span
                      class="truncate text-sm font-medium"
                      :class="{ 'text-accent': selectedModelId === entry.id }"
                    >
                      {{ entry.model.name }}
                    </span>
                  </span>
                  <span
                    v-if="isMissingKey(entry)"
                    data-testid="voice-model-key-required"
                    class="badge badge-xs badge-soft badge-warning shrink-0 gap-1 font-semibold max-xs:ml-5"
                  >
                    <Icon
                      name="lucide:key-round"
                      size="10"
                    />
                    Key required
                  </span>
                  <span
                    v-if="entry.model.priceTier"
                    v-tooltip:bottom="entry.model.price.display"
                    :data-testid="`voice-model-price-${entry.id}`"
                    class="badge badge-xs badge-soft shrink-0 font-semibold"
                    :class="[
                      getPriceTierClass(entry.model.priceTier),
                      { 'max-xs:ml-5': !isMissingKey(entry) },
                    ]"
                    data-tooltip-soft
                    :data-tooltip-tone="getPriceTierTone(entry.model.priceTier)"
                  >
                    {{ entry.model.priceTier }}
                    <span class="sr-only">
                      {{ entry.model.price.display }}
                    </span>
                  </span>
                  <span
                    v-if="languageWarning(entry)"
                    data-testid="voice-model-language-warning"
                    class="badge badge-xs badge-soft badge-warning shrink-0 font-semibold"
                  >
                    {{ languageWarning(entry) }}
                  </span>
                  <span
                    v-if="languageTier(entry) !== 'single'"
                    class="shrink-0 flex gap-1 items-center xs:ml-auto"
                  >
                    <span
                      v-tooltip:bottom="languageTooltip(entry)"
                      :data-testid="`voice-model-languages-${entry.id}`"
                      :data-tier="languageTier(entry)"
                      role="img"
                      :aria-label="languageTooltip(entry)"
                      class="capability-chip shrink-0 flex items-center p-1 rounded-full"
                      :class="languageIconClass(entry)"
                      data-tooltip-soft
                      :data-tooltip-tone="languageTone(entry)"
                    >
                      <Icon
                        name="lucide:languages"
                        size="12"
                      />
                    </span>
                  </span>
                </component>
                <span
                  data-testid="voice-model-actions"
                  class="shrink-0 flex items-center gap-1 pointer-coarse:gap-4"
                >
                  <button
                    type="button"
                    :data-testid="`voice-model-info-${entry.id}`"
                    class="btn btn-ghost btn-xs btn-circle shrink-0 pointer-coarse:[--size:calc(var(--size-field)_*_7)] hitslop pointer-fine:before:min-w-0"
                    :class="{ 'text-accent btn-active': detailId === entry.id }"
                    :aria-label="`About ${entry.model.name}`"
                    :aria-expanded="detailId === entry.id"
                    @click.stop="toggleDetail(entry.id)"
                  >
                    <Icon
                      name="lucide:info"
                      size="14"
                    />
                  </button>
                  <button
                    v-if="!isLegacy(entry)"
                    v-tooltip="isFavorite(entry)
                      ? 'Remove from favorites'
                      : 'Add to favorites'"
                    type="button"
                    :data-testid="`voice-model-favorite-${entry.id}`"
                    class="btn btn-ghost btn-ghost-legacy btn-xs btn-circle shrink-0 pointer-coarse:[--size:calc(var(--size-field)_*_7)] hitslop pointer-fine:before:min-w-0"
                    :class="{ 'text-warning': isFavorite(entry) }"
                    :aria-label="isFavorite(entry)
                      ? `Remove ${entry.model.name} from favorites`
                      : `Add ${entry.model.name} to favorites`"
                    :aria-pressed="isFavorite(entry)"
                    @click.stop="emit('toggleFavorite', entry.id)"
                  >
                    <Icon
                      name="lucide:star"
                      mode="svg"
                      size="14"
                      :class="{ '[&_path]:fill-current': isFavorite(entry) }"
                    />
                  </button>
                </span>
              </div>
            </li>
            <li
              v-if="detailId === entry.id"
              role="presentation"
              class="py-0.5"
            >
              <div
                :data-testid="`voice-model-detail-${entry.id}`"
                class="p-3 rounded-2xl bg-base-100/95 backdrop-blur-lg border border-base-content/10 shadow-xl text-xs"
              >
                <div class="flex items-center gap-2">
                  <h3 class="grow text-sm font-semibold">
                    {{ entry.model.name }}
                  </h3>
                  <span
                    v-if="entry.model.priceTier"
                    v-tooltip:bottom="entry.model.price.display"
                    class="badge badge-soft shrink-0 font-semibold"
                    :class="getPriceTierClass(entry.model.priceTier)"
                    data-tooltip-soft
                    :data-tooltip-tone="getPriceTierTone(entry.model.priceTier)"
                  >
                    {{ entry.model.priceTier }}
                  </span>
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
                  {{ entry.model.description }}
                </p>
                <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt class="text-base-content/50">
                    Price
                  </dt>
                  <dd>{{ entry.model.price.display }}</dd>
                  <dt class="text-base-content/50">
                    Languages
                  </dt>
                  <dd>{{ describeLanguages(entry) }}</dd>
                  <template v-if="entry.gateway">
                    <dt class="text-base-content/50">
                      Runs through
                    </dt>
                    <dd>{{ entry.providerName }}, on your own account</dd>
                  </template>
                  <template v-if="isLegacy(entry) || entry.model.status">
                    <dt class="text-base-content/50">
                      Status
                    </dt>
                    <dd>{{ describeStatus(entry) }}</dd>
                  </template>
                  <template v-if="entry.model.releaseDate">
                    <dt class="text-base-content/50">
                      Released
                    </dt>
                    <dd>{{ entry.model.releaseDate }}</dd>
                  </template>
                </dl>
                <p
                  v-if="entry.model.dataNote"
                  class="mt-2 text-warning"
                >
                  {{ entry.model.dataNote }}
                </p>
                <p class="mt-2 text-base-content/50">
                  Price checked {{ entry.model.priceCheckedAt }}.
                  <a
                    :href="entry.model.priceSource"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="link"
                  >
                    Source
                  </a>
                </p>
              </div>
            </li>
          </template>
        </ul>
      </template>
    </div>
    <div
      v-if="!activeEntries.length && !isAutomaticVisible"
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
      <div
        v-if="gatewayMatches.length"
        data-testid="voice-gateway-matches"
        class="flex flex-col items-center gap-2"
      >
        <p class="text-xs opacity-60">
          Found in gateways:
        </p>
        <div class="flex flex-wrap justify-center gap-3">
          <button
            v-for="match in gatewayMatches"
            :key="match.id"
            type="button"
            :data-testid="`voice-gateway-match-${match.id}`"
            class="btn btn-ghost btn-xs rounded-full text-accent hitslop"
            @click="emit('openGateway', match.id)"
          >
            {{ match.label }} ({{ match.count }})
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type {
  TranscriptionModelEntry,
  VoiceInputLanguageTier,
} from '#shared/utils/voice-input'
import {
  countVoiceInputLanguages,
  getVoiceInputLanguageTier,
  resolveVoiceInputModel,
} from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'
import type { GatewayId } from '#shared/types/gateways.d'
import type { VoiceGatewaySearchMatch } from '~/types/models-picker'
import { getPriceTierClass, getPriceTierTone } from '~/utils/models-picker'

interface VoiceModelSection {
  id: string
  label: string
  entries: TranscriptionModelEntry[]
}

const AUTOMATIC_OPTION_ID = 'voice-option-automatic'

const props = withDefaults(defineProps<{
  entries: TranscriptionModelEntry[]
  favoriteIds: string[]
  listboxId: string
  showAutomatic?: boolean
  isHighlightVisible?: boolean
  hasActiveFilters?: boolean
  emptyMessage?: string
  gatewayMatches?: VoiceGatewaySearchMatch[]
}>(), {
  showAutomatic: false,
  isHighlightVisible: true,
  hasActiveFilters: false,
  emptyMessage: 'No voice models match.',
  gatewayMatches: () => [],
})

const emit = defineEmits<{
  selected: []
  toggleFavorite: [entryId: string]
  clearFilters: []
  highlight: [optionId: string | null]
  openGateway: [gatewayId: GatewayId]
}>()

const { voiceInput, setVoiceInput } = useUserSetting()
const {
  canChooseAutomatic,
  isRouteKeyed,
  selectedModelId,
} = useVoiceInputKeys()
const { providers } = getProviders()

const detailId = shallowRef<string | null>(null)
const highlightedOptionId = shallowRef<string | null>(null)

function isLegacy(entry: TranscriptionModelEntry): boolean {
  return entry.model.status === 'deprecated'
}

function isMissingKey(entry: TranscriptionModelEntry): boolean {
  return !isRouteKeyed(entry.route)
}

function isDisabled(entry: TranscriptionModelEntry): boolean {
  return isLegacy(entry) || isMissingKey(entry)
}

function isFavorite(entry: TranscriptionModelEntry): boolean {
  return props.favoriteIds.includes(entry.id)
}

const isAutomaticVisible = computed<boolean>(() => {
  return props.showAutomatic && canChooseAutomatic.value
})

const activeEntries = computed<TranscriptionModelEntry[]>(() => {
  return props.entries.filter((entry) => {
    return !isLegacy(entry)
  })
})

/**
 * The same split as the chat list in `Panel.vue`: a Favorites and an Other
 * models heading only when both have rows. Legacy models sit last, under
 * their own heading, and cannot be chosen.
 */
const sections = computed<VoiceModelSection[]>(() => {
  const favorites = activeEntries.value.filter(isFavorite)
  const others = activeEntries.value.filter((entry) => {
    return !isFavorite(entry)
  })
  const legacy = props.entries.filter(isLegacy)
  const result: VoiceModelSection[] = favorites.length && others.length
    ? [
      { id: 'favorites', label: 'Favorites', entries: favorites },
      { id: 'others', label: 'Other models', entries: others },
    ]
    : [{ id: 'all', label: '', entries: [...favorites, ...others] }]

  if (legacy.length) {
    result.push({ id: 'legacy', label: 'Legacy', entries: legacy })
  }

  return result.filter((section) => {
    return section.entries.length > 0
  })
})

const selectableOptionIds = computed<string[]>(() => {
  const ids = sections.value.flatMap((section) => {
    return section.entries
      .filter((entry) => {
        return !isDisabled(entry)
      })
      .map((entry) => {
        return getOptionId(entry.id)
      })
  })

  return isAutomaticVisible.value ? [AUTOMATIC_OPTION_ID, ...ids] : ids
})

const automaticHint = computed<string>(() => {
  const resolved = resolveVoiceInputModel(providers, null, isRouteKeyed)

  return resolved ? `Now ${resolved.model.name}` : ''
})

function getOptionId(entryId: string): string {
  return `voice-option-${entryId.replace(/[^\w-]/g, '_')}`
}

function getRowClass(
  optionId: string,
  isSelected: boolean,
  disabled: boolean,
): Record<string, boolean> {
  const isHighlighted = props.isHighlightVisible
    && highlightedOptionId.value === optionId

  return {
    'bg-accent/15': isSelected && !disabled,
    'bg-base-content/10': isHighlighted && !isSelected && !disabled,
    'hover:bg-base-content/5': !isSelected && !isHighlighted && !disabled,
  }
}

function languageTier(entry: TranscriptionModelEntry): VoiceInputLanguageTier {
  return getVoiceInputLanguageTier(entry.model.languages)
}

function languageIconClass(entry: TranscriptionModelEntry): string {
  switch (languageTier(entry)) {
    case 'many':
      return 'text-success'
    case 'few':
      return 'text-warning'
    default:
      return 'text-base-content/60'
  }
}

function languageTone(
  entry: TranscriptionModelEntry,
): 'success' | 'warning' | undefined {
  switch (languageTier(entry)) {
    case 'many':
      return 'success'
    case 'few':
      return 'warning'
    default:
      return undefined
  }
}

function languageTooltip(entry: TranscriptionModelEntry): string {
  const { languages } = entry.model

  if (languages.coverage === 'unknown') {
    return 'Language count not published'
  }

  const count = countVoiceInputLanguages(languages)

  return count ? `${count} languages` : 'Many languages'
}

function describeLanguages(entry: TranscriptionModelEntry): string {
  const { languages } = entry.model

  if (languages.coverage === 'unknown') {
    return 'Not published by the provider'
  }

  const count = languages.coverage === 'listed'
    ? (languages.codes ?? []).join(', ')
    : languages.count
      ? `${languages.count} languages`
      : 'Most languages'
  const detect = languages.autoDetect ? ', detected automatically' : ''

  return `${count}${detect}`
}

function describeStatus(entry: TranscriptionModelEntry): string {
  if (isLegacy(entry)) {
    return entry.model.retiredAt
      ? `Legacy, shuts down ${entry.model.retiredAt}`
      : 'Legacy'
  }

  return entry.model.status === 'beta' ? 'Beta' : 'Preview'
}

function languageWarning(entry: TranscriptionModelEntry): string | null {
  const language = voiceInput.value.language
  const { languages } = entry.model

  if (!language || languages.coverage !== 'listed') {
    return null
  }

  const base = language.split('-')[0] ?? language

  return languages.codes?.includes(base) ? null : 'Language not listed'
}

function toggleDetail(entryId: string) {
  detailId.value = detailId.value === entryId ? null : entryId
}

async function select(entryId: string | null) {
  const saved = await setVoiceInput({ model: entryId })

  if (!saved) {
    return
  }

  const entry = entryId
    ? props.entries.find(candidate => candidate.id === entryId)
    : null
  const name = entry
    ? entry.gateway
      ? `${entry.model.name} via ${entry.providerName}`
      : entry.model.name
    : 'Automatic'

  useSuccessMessage(`Voice input now uses ${name}`)
  emit('selected')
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
  const ids = selectableOptionIds.value

  setHighlight(ids[ids.length - 1] ?? null)
}

function selectHighlighted() {
  const optionId = highlightedOptionId.value

  if (!optionId) {
    return
  }

  if (optionId === AUTOMATIC_OPTION_ID) {
    select(null)

    return
  }

  const entry = props.entries.find((candidate) => {
    return getOptionId(candidate.id) === optionId
  })

  if (!entry || isDisabled(entry)) {
    return
  }

  select(entry.id)
}

/**
 * Starts on the chosen model when the list shows it, otherwise on the first
 * row that can be chosen, the same as the chat list.
 */
function resetHighlight() {
  const selectedId = selectedModelId.value
    ? getOptionId(selectedModelId.value)
    : AUTOMATIC_OPTION_ID
  const ids = selectableOptionIds.value

  setHighlight(ids.includes(selectedId) ? selectedId : ids[0] ?? null)
}

watch(() => props.entries, () => {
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
