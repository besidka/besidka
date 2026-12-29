<template>
  <div ref="root">
    <div
      v-if="isPending"
      data-testid="gateway-models-loading"
      aria-busy="true"
    >
      <span class="sr-only">Loading {{ gatewayLabel }} models…</span>
      <ChatInputModelsTriggerSkeletonRows />
    </div>
    <div
      v-else-if="error"
      data-testid="gateway-models-error"
      class="min-h-full flex flex-col items-center justify-center gap-2 px-4 py-10 text-center"
    >
      <Icon
        name="lucide:cloud-alert"
        size="24"
        class="opacity-40"
      />
      <p class="text-xs opacity-60">
        Could not load {{ gatewayLabel }} models.
      </p>
      <p
        v-if="errorDetails?.why"
        data-testid="gateway-models-error-why"
        class="text-2xs opacity-60 break-words"
      >
        {{ errorDetails.why }}
      </p>
      <p
        v-if="errorDetails?.fix"
        data-testid="gateway-models-error-fix"
        class="text-xs break-words"
      >
        {{ errorDetails.fix }}
      </p>
      <button
        type="button"
        data-testid="gateway-models-retry"
        class="btn btn-ghost btn-xs rounded-full text-accent"
        @click="refresh()"
      >
        Try again
      </button>
    </div>
    <template v-else-if="filteredModels.length">
      <p
        v-if="gatewayId === 'cloudflare'"
        data-testid="gateway-cloudflare-catalog-note"
        class="px-2 pb-1 text-xs opacity-60 break-words"
      >
        Cloudflare AI Gateway lists Workers AI models only.
      </p>
      <div
        :id="listboxId"
        role="listbox"
        :aria-label="`${gatewayLabel} models`"
      >
        <template
          v-for="section in sections"
          :key="section.id"
        >
          <p
            v-if="section.label"
            :id="`${sectionLabelId}-${section.id}`"
            class="px-2 pt-1.5 pb-1 text-[0.65rem] font-semibold uppercase tracking-wide opacity-50"
          >
            {{ section.label }}
          </p>
          <ul
            class="flex flex-col gap-0.5"
            :role="section.label ? 'group' : 'presentation'"
            :aria-labelledby="section.label
              ? `${sectionLabelId}-${section.id}`
              : undefined
            "
          >
            <template
              v-for="model in section.entries"
              :key="model.id"
            >
              <ChatInputModelsTriggerGatewayModelItem
                :model="model"
                :is-selected="selectedModelId === model.id"
                :is-highlighted="
                  isHighlightVisible && highlightedModelId === model.id
                "
                :is-favorite="favoriteModelIds.includes(model.id)"
                :is-detail-open="detailModelId === model.id"
                :is-recommended="isRecommendedModel(model)"
                :google-data-reason="googleDataReasonFor(model.id)"
                :free-use="getModelFreeUse(model)"
                @select="emit('select', model.id)"
                @toggle-favorite="emit('toggleFavorite', model.id)"
                @toggle-detail="emit('toggleDetail', model.id)"
              />
              <li
                v-if="detailModelId === model.id"
                role="presentation"
                class="py-0.5"
              >
                <ChatInputModelsTriggerGatewayModelDetail
                  :model="model"
                  :gateway-label="gatewayLabel"
                  :payer="getModelPayer(model)"
                  @close="emit('closeDetail')"
                />
              </li>
            </template>
          </ul>
        </template>
      </div>
    </template>
    <div
      v-else
      data-testid="gateway-models-empty"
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
        data-testid="gateway-models-clear-filters"
        class="btn btn-ghost btn-xs rounded-full text-accent"
        @click="emit('clearFilters')"
      >
        Clear filters
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { FreeUse } from '~/types/free-models'
import type {
  GatewayCapabilityFilter,
  GatewayPickerSection,
  GatewayProviderGroup,
} from '~/types/models-picker'
import { getGatewayModelProviderPrefix } from '#shared/utils/gateway-model-id'
import { isGatewayModelFree } from '#shared/utils/gateway-pricing'
import type { RecommendedDirectModel } from '#shared/utils/memory-recommended-models'
import { isRecommendedGatewayModel } from '#shared/utils/memory-recommended-models'

const props = withDefaults(defineProps<{
  gatewayId: GatewayId
  gatewayLabel: string
  searchTerm: string
  isFavoritesOnly: boolean
  isFreeOnly: boolean
  isVisionOnly: boolean
  capabilityFilters: GatewayCapabilityFilter[]
  activeProviderPrefix: string | null
  favoriteModelIds: string[]
  selectedModelId: string | null
  detailModelId: string | null
  listboxId: string
  filterModel?: (model: GatewayModel) => boolean
  /** The organization turned it off, so no model shows it as a feature. */
  isWebSearchOff?: boolean
  recommendedDirectModels?: RecommendedDirectModel[]
  recommendedOnly?: boolean
  isHighlightVisible?: boolean
  googleDataReasonFor?: (modelId: string) => string
}>(), {
  filterModel: undefined,
  isWebSearchOff: false,
  recommendedDirectModels: () => [],
  recommendedOnly: false,
  isHighlightVisible: true,
  googleDataReasonFor: () => '',
})

const emit = defineEmits<{
  select: [modelId: string]
  toggleFavorite: [modelId: string]
  toggleDetail: [modelId: string]
  closeDetail: []
  clearFilters: []
  highlight: [optionId: string | null]
  pendingChange: [isPending: boolean]
  providerGroupsChange: [groups: GatewayProviderGroup[]]
}>()

const { getPayer } = useKeyAccess()
const { getFreeUse } = useFreeAccess()
const { hasKeyForProvider } = useUserKeys()

function getModelFreeUse({ id: modelId }: GatewayModel): FreeUse | null {
  return getFreeUse({ gatewayId: props.gatewayId, modelId })
}

function getModelPayer(model: GatewayModel): string | null {
  const freeUse = getModelFreeUse(model)

  return freeUse ? describeFreePayer(freeUse) : getPayer(props.gatewayId)
}

const {
  models: catalogModels,
  pending,
  error,
  refresh,
} = useGatewayCatalog(toRef(props, 'gatewayId'), {
  isFullListNeeded: () => hasKeyForProvider(props.gatewayId),
})

const models = computed<GatewayModel[]>(() => {
  return props.isWebSearchOff
    ? catalogModels.value.map((model) => {
      return { ...model, supportsWebSearch: undefined }
    })
    : catalogModels.value
})

const highlightedModelId = shallowRef<string | null>(null)
const root = useTemplateRef<HTMLDivElement>('root')
const sectionLabelId = useId()

const isPending = computed<boolean>(() => {
  return pending.value && !models.value.length
})

function isRecommendedModel(model: GatewayModel): boolean {
  return isRecommendedGatewayModel(model.id, props.recommendedDirectModels)
}

const errorDetails = computed(() => {
  return error.value ? parseError(error.value) : null
})

/**
 * What the provider strip describes: the catalog minus the filters that
 * outlive a search, and deliberately NOT minus the search term or the
 * strip's own choice. Narrowing by the picked provider would make every
 * other count read zero, and letting a search narrow it would make a
 * provider with no hit for the current term vanish from the groups — which
 * the parent reads as "this provider is gone" and answers by dropping the
 * filter the user set before they started typing. `capabilityFilters` AND
 * together the same way Free and Vision do, through
 * `matchesGatewayCapabilityFilters()`. A caller's `filterModel` runs first,
 * so a model it hides never reaches the groups, the counts or the search.
 */
const groupableModels = computed<GatewayModel[]>(() => {
  return models.value.filter((model) => {
    if (props.filterModel && !props.filterModel(model)) {
      return false
    }

    if (props.recommendedOnly && !isRecommendedModel(model)) {
      return false
    }

    if (props.isFavoritesOnly && !props.favoriteModelIds.includes(model.id)) {
      return false
    }

    if (
      props.isFreeOnly
      && !isGatewayModelFree(model)
      && !getModelFreeUse(model)
    ) {
      return false
    }

    if (props.isVisionOnly && !model.modalities?.input.includes('image')) {
      return false
    }

    return matchesGatewayCapabilityFilters(model, props.capabilityFilters)
  })
})

const providerGroups = computed<GatewayProviderGroup[]>(() => {
  return getGatewayProviderGroups(groupableModels.value)
})

/**
 * A search suspends the provider filter rather than compounding with it,
 * matching `ProviderRail.vue`'s rail filter in provider mode: the strip is
 * hidden while searching, and a filter nothing on screen can explain is
 * worse than a wider result set. The choice survives the search and applies
 * again the moment the field is cleared.
 */
const filteredModels = computed<GatewayModel[]>(() => {
  const term = props.searchTerm.trim().toLowerCase()
  const prefix = term ? null : props.activeProviderPrefix
  const matching = groupableModels.value.filter((model) => {
    if (prefix && getGatewayModelProviderPrefix(model.id) !== prefix) {
      return false
    }

    if (!term) {
      return true
    }

    return model.name.toLowerCase().includes(term)
      || model.id.toLowerCase().includes(term)
  })

  return sortGatewayModelsByProvider(matching, providerGroups.value)
})

const hasActiveFilters = computed<boolean>(() => {
  return props.isFreeOnly
    || props.recommendedOnly
    || props.isVisionOnly
    || props.capabilityFilters.length > 0
    || props.isFavoritesOnly
    || !!props.activeProviderPrefix
    || !!props.searchTerm.trim()
})

const sections = computed<GatewayPickerSection[]>(() => {
  const favorites = filteredModels.value.filter((model) => {
    return props.favoriteModelIds.includes(model.id)
  })
  const others = filteredModels.value.filter((model) => {
    return !props.favoriteModelIds.includes(model.id)
  })

  if (!favorites.length || !others.length) {
    return [{ id: 'all', label: '', entries: [...favorites, ...others] }]
  }

  return [
    { id: 'favorites', label: 'Favorites', entries: favorites },
    { id: 'others', label: 'Other models', entries: others },
  ]
})

/**
 * The rendered order, which the favorites section reshuffles away from the
 * provider clustering — arrow keys and Enter walk this, so the highlight
 * follows the rows the user can actually see moving.
 */
const orderedModels = computed<GatewayModel[]>(() => {
  return sections.value.flatMap((section) => {
    return section.entries
  })
})

const emptyMessage = computed<string>(() => {
  if (props.isFavoritesOnly) {
    return `No favorite ${props.gatewayLabel} models yet.`
  }

  if (props.searchTerm.trim()) {
    return `No models match “${props.searchTerm.trim()}”.`
  }

  if (hasActiveFilters.value) {
    return 'No models match the selected filters.'
  }

  return `${props.gatewayLabel} returned no models.`
})

async function scrollHighlightedIntoView() {
  await nextTick()

  if (!highlightedModelId.value) {
    return
  }

  const element = root.value?.querySelector<HTMLElement>(
    `[id="gateway-model-option-${highlightedModelId.value}"]`,
  )

  element?.scrollIntoView?.({ block: 'nearest' })
}

function setHighlight(modelId: string | null) {
  emit('closeDetail')
  highlightedModelId.value = modelId
  scrollHighlightedIntoView()
}

function highlightFirst() {
  setHighlight(orderedModels.value[0]?.id ?? null)
}

function highlightLast() {
  const entries = orderedModels.value

  setHighlight(entries[entries.length - 1]?.id ?? null)
}

function moveHighlight(step: number) {
  const entries = orderedModels.value

  if (!entries.length) {
    return
  }

  const currentIndex = entries.findIndex((model) => {
    return model.id === highlightedModelId.value
  })

  const nextIndex = currentIndex === -1
    ? 0
    : (currentIndex + step + entries.length) % entries.length

  setHighlight(entries[nextIndex]?.id ?? null)
}

function selectHighlighted() {
  if (!highlightedModelId.value) {
    return
  }

  emit('select', highlightedModelId.value)
}

/**
 * Re-highlights the selected model if it's visible, else the first row,
 * scrolls it into view, and re-emits `highlight` unconditionally. Called on
 * every open because the panel stays mounted across close/reopen, so a
 * highlight set before close would otherwise never re-announce itself.
 */
function resetHighlight() {
  const selectedIsVisible = orderedModels.value.some((model) => {
    return model.id === props.selectedModelId
  })

  setHighlight(
    selectedIsVisible
      ? props.selectedModelId
      : orderedModels.value[0]?.id ?? null,
  )
  emit(
    'highlight',
    highlightedModelId.value
      ? `gateway-model-option-${highlightedModelId.value}`
      : null,
  )
}

watch(highlightedModelId, (value) => {
  emit('highlight', value ? `gateway-model-option-${value}` : null)
}, { immediate: true })

watch(isPending, (value) => {
  emit('pendingChange', value)
}, { immediate: true })

watch(providerGroups, (groups) => {
  emit('providerGroupsChange', groups)
}, { immediate: true })

watch(orderedModels, (entries) => {
  const stillVisible = entries.some((model) => {
    return model.id === highlightedModelId.value
  })

  if (stillVisible) {
    return
  }

  const selectedIsVisible = entries.some((model) => {
    return model.id === props.selectedModelId
  })

  highlightedModelId.value = selectedIsVisible
    ? props.selectedModelId
    : entries[0]?.id ?? null
}, { immediate: true })

defineExpose({
  moveHighlight,
  highlightFirst,
  highlightLast,
  selectHighlighted,
  resetHighlight,
})
</script>
