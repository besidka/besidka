<template>
  <ChatMessage role="assistant">
    <form
      data-testid="research-start-form"
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="onSubmit"
    >
      <div
        class="flex items-center gap-2 text-xs font-medium text-base-content/90"
      >
        <Icon name="lucide:telescope" class="size-4 text-accent" />
        <span>Ready to research</span>
      </div>
      <div class="flex flex-col gap-2">
        <span
          :id="`${fieldId}-sources`"
          class="text-xs font-medium text-base-content/90"
        >
          Sources
        </span>
        <ChatInputToolsMenuSegmented
          :name="`${fieldId}-preset`"
          legend="Sources"
          :labelledby="`${fieldId}-sources`"
          :options="presetSegments"
          :model-value="preset"
          :disabled="isSubmitting"
          @update:model-value="setResearch({ preset: $event })"
        />
      </div>
      <div
        v-if="searchSegments.length > 1"
        class="flex flex-col gap-2"
      >
        <span
          :id="`${fieldId}-search`"
          class="text-xs font-medium text-base-content/90"
        >
          Search with
        </span>
        <ChatInputToolsMenuSegmented
          :name="`${fieldId}-search-provider`"
          legend="Search with"
          :labelledby="`${fieldId}-search`"
          :options="searchSegments"
          :model-value="searchProvider"
          :disabled="isSubmitting"
          @update:model-value="setResearch({ searchProvider: $event })"
        />
      </div>
      <dl
        class="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-xs"
      >
        <dt class="text-base-content/60">
          Model
        </dt>
        <dd
          data-testid="research-start-model"
          class="flex min-w-0 items-center gap-1.5 font-medium"
        >
          <ProviderIcon
            v-if="iconProviderId"
            :provider-id="iconProviderId"
            class="!size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span class="truncate">{{ modelName }}</span>
        </dd>
        <template v-if="searchSegments.length === 1">
          <dt class="text-base-content/60">
            Search
          </dt>
          <dd
            data-testid="research-start-search"
            class="flex min-w-0 items-center gap-1.5 font-medium"
          >
            <ProviderIcon
              :provider-id="searchIconProviderId"
              class="!size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span class="truncate">{{ searchLabel }}</span>
          </dd>
        </template>
        <template v-if="reasoningLevel">
          <dt class="text-base-content/60">
            Reasoning
          </dt>
          <dd
            data-testid="research-start-reasoning"
            class="flex min-w-0 items-center gap-1.5 font-medium"
          >
            <component
              :is="getReasoningLevelIconComponent(reasoningLevel)"
              class="size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span class="truncate">{{ reasoningLabel }}</span>
          </dd>
        </template>
        <dt class="text-base-content/60">
          Estimated cost
        </dt>
        <dd
          data-testid="research-start-estimate"
          class="font-medium tabular-nums"
        >
          <span
            v-if="isEstimating"
            class="skeleton skeleton-text"
          >
            Calculating…
          </span>
          <template v-else>
            {{ estimateLabel }}
          </template>
        </dd>
        <dt class="text-base-content/60">
          Time
        </dt>
        <dd class="font-medium tabular-nums">
          Up to {{ maxMinutes }} minutes
        </dd>
      </dl>
      <div
        v-if="estimate && hasKnownPrice"
        class="flex flex-col gap-2"
      >
        <label
          :for="`${fieldId}-cap`"
          class="text-xs font-medium text-base-content/90"
        >
          Cost limit
        </label>
        <label
          class="input input-sm w-32"
          :class="{ 'input-error': costCapProblem }"
        >
          <span class="text-base-content/60">$</span>
          <input
            :id="`${fieldId}-cap`"
            v-model="costCap"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            data-testid="research-start-cap"
            :aria-invalid="!!costCapProblem"
            :aria-describedby="`${fieldId}-cap-note`"
            :disabled="isSubmitting"
          >
        </label>
        <p
          :id="`${fieldId}-cap-note`"
          data-testid="research-start-cap-note"
          class="text-xs"
          :class="costCapProblem ? 'text-error' : 'text-base-content/60'"
        >
          {{ costCapProblem || costCapNote }}
        </p>
      </div>
      <div
        v-if="problem"
        data-testid="research-start-error"
        role="alert"
        class="alert alert-error alert-soft flex flex-col items-start gap-0"
      >
        <p class="font-medium">
          {{ problem.message }}
        </p>
        <p v-if="problem.why" class="text-xs opacity-80">
          {{ problem.why }}
        </p>
        <p v-if="problem.fix" class="text-xs opacity-80">
          {{ problem.fix }}
        </p>
      </div>
      <ul
        class="flex list-disc flex-col gap-1.5 pl-4 text-xs text-base-content/70 marker:text-accent"
      >
        <li>
          Runs in the background. You can close this tab, and we'll notify
          you when the report is ready.
        </li>
        <li>
          Stop it at any time to get a report from what is found so far.
        </li>
        <li v-if="!hasKnownPrice && estimate">
          {{ unknownPriceNote }}
        </li>
        <li v-if="searchProvider === 'exa'">
          Exa may use the search queries to improve its products and train its
          models.
        </li>
        <li v-if="searchProvider === 'native'">
          The provider of the model searches the web and bills its searches to
          {{ keyText }}. A part without sources is left out of the report.
        </li>
        <li>Do not research private individuals.</li>
      </ul>
      <div class="flex items-center justify-end gap-3">
        <button
          type="button"
          data-testid="research-start-cancel"
          class="btn btn-ghost btn-sm hitslop"
          :disabled="isSubmitting"
          @click="emit('cancel')"
        >
          Cancel
        </button>
        <button
          v-if="problem"
          type="button"
          data-testid="research-start-retry"
          class="btn btn-accent btn-sm hitslop"
          @click="loadEstimate"
        >
          Try again
        </button>
        <button
          v-else
          type="submit"
          data-testid="research-start-submit"
          class="btn btn-accent btn-sm hitslop"
          :disabled="!canStart"
        >
          <SvgoLoader
            v-if="isSubmitting"
            class="size-3.5"
          />
          {{ submitLabel }}
        </button>
      </div>
    </form>
  </ChatMessage>
</template>

<script setup lang="ts">
import type {
  CustomResearchEstimateResponse,
  CustomResearchStartOptions,
  ResearchPreset,
  ResearchSearchProvider,
} from '#shared/types/research-custom.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { ResearchAnswer } from '#shared/types/research.d'
import type { SegmentedOption } from '~/types/chat-input-tools'
import { parseError } from 'evlog'
import {
  getResearchCaps,
  RESEARCH_KEY_SEARCH_PROVIDERS,
  RESEARCH_SEARCH_PROVIDERS,
  resolveResearchSearchProvider,
} from '#shared/utils/research-custom'

const COST_CAP_NOTE = 'The search stops before this limit, and the report uses '
  + 'what is left. The last request can go slightly over.'

const NATIVE_COST_CAP_NOTE = 'This limit is approximate. The provider of the '
  + 'model runs several searches in one request, and we cannot stop it in the '
  + 'middle.'

const UNKNOWN_PRICE_NOTE = 'The price of this research is unknown, so it has no '
  + 'cost limit, only limits of searches, pages and time. Check the price with '
  + 'your providers first.'

const NATIVE_UNKNOWN_PRICE_NOTE = 'The price of this research is unknown, so it '
  + 'has no cost limit, only a time limit. The number of searches is '
  + 'approximate. Check the price with your provider first.'

const props = defineProps<{
  topic: string
  /** Missing on the page of a new chat. */
  chatSlug?: string
  answers: ResearchAnswer[]
  isSubmitting?: boolean
  /** What the user accepted before a start that failed. */
  lastOptions?: CustomResearchStartOptions | null
  /** The level that the input shows. */
  reasoning?: ReasoningLevel
}>()

const emit = defineEmits<{
  start: [options: CustomResearchStartOptions]
  cancel: []
}>()

const fieldId = useId()
const maxFeature = useFeature('research.custom.max')
const { research, setResearch } = useUserSetting()
const { hasKeyForProvider } = useUserKeys()
const { isOrganizationKey } = useKeyAccess()
const {
  hasNativeSearch,
  isNativeSearchHosted,
  isReasoningToggle,
  modelRequest,
  resolveReasoning,
} = useComposerDeepResearch()
const { name: modelName, iconProviderId } = useSelectedModelInfo()

const estimate = shallowRef<CustomResearchEstimateResponse | null>(null)
const isEstimating = shallowRef<boolean>(true)
const costCap = shallowRef<string>('')
const problem = shallowRef<{
  message: string
  why?: string
  fix?: string
} | null>(null)
let estimateController: AbortController | undefined

const preset = computed<ResearchPreset>(() => {
  return resolveAvailableResearchPreset(
    research.value.preset,
    maxFeature.value.active,
  )
})

const presetSegments = computed(() => {
  return getResearchPresetSegments(maxFeature.value.active)
})

const availableProviders = computed<ResearchSearchProvider[]>(() => {
  const keyProviders = RESEARCH_KEY_SEARCH_PROVIDERS.filter((providerId) => {
    return estimate.value
      ? estimate.value.availableSearchProviders.includes(providerId)
      : hasKeyForProvider(providerId)
  })

  return hasNativeSearch.value ? [...keyProviders, 'native'] : keyProviders
})

const searchProvider = computed<ResearchSearchProvider>(() => {
  return resolveResearchSearchProvider(
    research.value.searchProvider,
    new Set(availableProviders.value),
  ) ?? 'exa'
})

const keyText = computed<string>(() => {
  return isOrganizationKey(iconProviderId.value)
    ? 'the organization\'s key'
    : 'your key'
})

const reasoningLevel = computed<ReasoningLevel | null>(() => {
  return resolveReasoning(props.reasoning)
})

const reasoningLabel = computed<string>(() => {
  if (!reasoningLevel.value) {
    return ''
  }

  const label = getReasoningLevelLabel(
    reasoningLevel.value,
    isReasoningToggle.value,
  )

  return props.reasoning === 'off' && reasoningLevel.value !== 'off'
    ? `${label}, Off is not available here`
    : label
})

const searchLabel = computed<string>(() => {
  return searchProvider.value === 'native'
    ? 'Model\'s built-in search'
    : RESEARCH_SEARCH_PROVIDER_LABELS[searchProvider.value]
})

const searchIconProviderId = computed<string>(() => {
  return getSearchIconProviderId(searchProvider.value)
})

const isSearchInsideAnswer = computed<boolean>(() => {
  return searchProvider.value === 'native' && isNativeSearchHosted.value
})

const costCapNote = computed<string>(() => {
  return isSearchInsideAnswer.value ? NATIVE_COST_CAP_NOTE : COST_CAP_NOTE
})

const unknownPriceNote = computed<string>(() => {
  return isSearchInsideAnswer.value
    ? NATIVE_UNKNOWN_PRICE_NOTE
    : UNKNOWN_PRICE_NOTE
})

const searchSegments = computed<
  SegmentedOption<ResearchSearchProvider>[]
>(() => {
  return RESEARCH_SEARCH_PROVIDERS
    .filter(value => availableProviders.value.includes(value))
    .map((value) => {
      return {
        value,
        label: RESEARCH_SEARCH_PROVIDER_LABELS[value],
        ...(value === 'native' ? { title: 'Model\'s built-in search' } : {}),
        providerId: getSearchIconProviderId(value),
        testId: `research-search-${value}`,
      }
    })
})

const hasKnownPrice = computed<boolean>(() => {
  return estimate.value?.suggestedCostCapUsd != null
})

const estimateLabel = computed<string>(() => {
  return estimate.value
    ? formatResearchEstimate(estimate.value.estimate)
    : 'Not available'
})

const maxMinutes = computed<number>(() => {
  const caps = getResearchCaps(
    preset.value,
    searchProvider.value,
    reasoningLevel.value,
  )

  return caps.hardWallClockMs / 60_000
})

const costCapUsd = computed<number | null>(() => {
  return hasKnownPrice.value ? parseResearchCostCap(costCap.value) : null
})

const costCapProblem = computed<string>(() => {
  if (!estimate.value || !hasKnownPrice.value) {
    return ''
  }

  return getResearchCostCapProblem(
    costCapUsd.value,
    estimate.value.minCostCapUsd,
  )
})

const canStart = computed<boolean>(() => {
  return !!estimate.value
    && !isEstimating.value
    && !costCapProblem.value
    && !props.isSubmitting
})

const submitLabel = computed<string>(() => {
  return costCapUsd.value !== null && !costCapProblem.value
    ? `Start research, up to ${formatResearchUsd(costCapUsd.value)}`
    : 'Start research'
})

function getSearchIconProviderId(provider: ResearchSearchProvider): string {
  return provider === 'native' ? iconProviderId.value ?? '' : provider
}

/** The limit of a failed start, as long as nothing else has changed. */
function getLastCostCap(): string | undefined {
  const last = props.lastOptions

  return last?.preset === preset.value
    && last.searchProvider === searchProvider.value
    && last.gateway === modelRequest.value.gateway
    && last.reasoning === props.reasoning
    ? last.costCapUsd?.toString()
    : undefined
}

async function loadEstimate() {
  estimateController?.abort()

  const controller = new AbortController()

  estimateController = controller
  isEstimating.value = true
  problem.value = null

  try {
    const response = await $fetch('/api/v1/chats/research/estimate', {
      method: 'POST',
      body: {
        ...modelRequest.value,
        preset: preset.value,
        searchProvider: searchProvider.value,
        reasoning: props.reasoning,
        topic: props.topic,
        chatSlug: props.chatSlug,
        answers: props.answers,
      },
      signal: controller.signal,
    })

    estimate.value = response
    costCap.value = getLastCostCap()
      ?? response.suggestedCostCapUsd?.toFixed(2)
      ?? ''
  } catch (exception) {
    if (controller.signal.aborted) {
      return
    }

    const { fix, message, why } = parseError(exception)

    estimate.value = null
    problem.value = {
      message: message || 'Could not estimate this research.',
      why,
      fix,
    }
  } finally {
    if (estimateController === controller) {
      isEstimating.value = false
    }
  }
}

watch(
  [preset, searchProvider, modelRequest, reasoningLevel],
  (next, previous) => {
    if (JSON.stringify(next) !== JSON.stringify(previous)) {
      loadEstimate()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  estimateController?.abort()
})

function onSubmit() {
  if (!canStart.value) {
    return
  }

  const { gateway } = modelRequest.value

  emit('start', {
    ...(gateway ? { gateway } : {}),
    preset: preset.value,
    searchProvider: searchProvider.value,
    ...(props.reasoning ? { reasoning: props.reasoning } : {}),
    costCapUsd: costCapUsd.value,
  })
}
</script>
