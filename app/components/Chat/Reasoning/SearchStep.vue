<template>
  <div
    data-testid="reasoning-search-step"
    class="my-2.5 min-w-0 flex-1"
    :class="isExpandable
      ? 'pointer-coarse:-mt-1.5 pointer-coarse:mb-2'
      : undefined
    "
  >
    <button
      type="button"
      :aria-expanded="isExpandable ? isExpanded : undefined"
      :aria-controls="isExpandable && isExpanded ? contentId : undefined"
      :disabled="!isExpandable"
      data-testid="reasoning-search-step-trigger"
      class="
        flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5
        text-left text-xs disabled:cursor-default
      "
      :class="isExpandable
        ? [
          'cursor-pointer pointer-coarse:min-h-12 pointer-coarse:pt-4',
          'pointer-coarse:content-start pointer-coarse:pb-2',
        ]
        : undefined
      "
      @click="toggle"
    >
      <ChatReasoningStepIcon
        :icon="icon ?? null"
        class="order-0"
      />
      <span
        data-testid="reasoning-search-step-title"
        class="order-1 min-w-0"
        :class="
          props.pending
            ? 'skeleton skeleton-text reasoning-main-title-skeleton'
            : undefined
        "
      >
        {{ title }}{{ props.pending ? '…' : '' }}
      </span>
      <Icon
        v-if="isExpandable"
        name="lucide:chevron-right"
        class="
          order-2 size-4 shrink-0 transition-transform sm:order-3
        "
        :class="isExpanded ? 'rotate-90' : undefined"
      />
      <span
        v-if="hasMeta"
        data-testid="reasoning-search-step-meta"
        class="
          order-3 flex min-w-0 basis-full items-center gap-1.5
          sm:order-2 sm:basis-auto
        "
      >
        <span
          v-if="data.query.length > 0"
          v-tooltip="data.query"
          data-testid="reasoning-search-step-query"
          class="min-w-0 truncate text-base-content/60"
        >
          “{{ data.query }}”
        </span>
        <span
          v-if="data.freshness"
          :data-tip="freshnessTooltip"
          :aria-label="`${freshnessLabel}. ${freshnessTooltip}`"
          data-testid="reasoning-search-step-freshness-tooltip"
          class="tooltip tooltip-bottom shrink-0 before:font-normal"
        >
          <span
            data-testid="reasoning-search-step-freshness"
            class="badge badge-soft badge-xs"
          >
            {{ freshnessLabel }}
          </span>
        </span>
        <span
          v-if="countLabel.length > 0"
          data-testid="reasoning-search-step-count"
          class="shrink-0 text-base-content/60"
        >
          {{ countLabel }}
        </span>
      </span>
    </button>
    <div
      v-if="isExpanded"
      :id="contentId"
      class="mt-2 min-w-0"
    >
      <p
        v-if="data.state === 'failed'"
        data-testid="reasoning-search-step-error"
        class="text-xs text-error/80 break-words"
      >
        {{ data.errorReason }}
      </p>
      <ul
        v-else
        data-testid="reasoning-search-step-results"
        class="flex flex-col gap-1.5 pointer-coarse:-mt-2 pointer-coarse:gap-0"
      >
        <li
          v-for="(result, resultIndex) in visibleResults"
          :key="`${resultIndex}-${result.url}`"
          class="flex min-w-0 items-baseline gap-2 text-xs"
        >
          <span
            v-if="!result.internalPath"
            data-testid="reasoning-search-step-host"
            class="max-w-28 shrink-0 truncate text-base-content/60"
          >
            {{ result.host }}
          </span>
          <NuxtLink
            v-if="result.internalPath"
            v-tooltip="result.title"
            :to="result.internalPath"
            data-testid="reasoning-search-step-chat-link"
            class="
              link link-hover min-w-0 truncate text-left
              pointer-coarse:min-h-12 pointer-coarse:min-w-12
              pointer-coarse:content-center
            "
          >
            {{ result.title }}
          </NuxtLink>
          <button
            v-else-if="result.isLink"
            v-tooltip="result.title"
            type="button"
            data-testid="reasoning-search-step-link"
            class="
              link link-hover min-w-0 truncate text-left
              pointer-coarse:min-h-12 pointer-coarse:min-w-12
            "
            @click="openResearchLink(result.url)"
          >
            {{ result.title }}
          </button>
          <span
            v-else
            v-tooltip="result.title"
            data-testid="reasoning-search-step-text"
            class="min-w-0 truncate"
          >
            {{ result.title }}
          </span>
          <span
            v-if="result.date.length > 0"
            data-testid="reasoning-search-step-date"
            class="ml-auto shrink-0 text-base-content/60"
          >
            {{ result.date }}
          </span>
        </li>
        <li
          v-if="hiddenResultsCount > 0"
          data-testid="reasoning-search-step-more"
          class="text-xs text-base-content/60"
        >
          +{{ hiddenResultsCount }} more
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { isHttpUrl } from '#shared/utils/http-url'
import type { SearchStepData, SearchStepResult } from '~/types/search-step.d'
import type { ReasoningStepIcon } from '~/utils/reasoning-step-icons'

const props = defineProps<{
  data: SearchStepData
  title: string
  pending: boolean
  searchedAt?: string | number | Date
  icon?: ReasoningStepIcon | null
}>()

interface SearchStepResultRow {
  url: string
  title: string
  host: string
  date: string
  isLink: boolean
  internalPath?: string
}

const { openResearchLink } = useResearchLink()

const contentId = useId()

const isExpanded = shallowRef<boolean>(false)

const visibleResults = computed<SearchStepResultRow[]>(() => {
  return props.data.results
    .slice(0, SEARCH_STEP_MAX_RESULTS)
    .map((result) => {
      const internalPath = isInternalChatPath(result.internalPath)
        ? result.internalPath
        : undefined

      return {
        url: result.url,
        title: getResultTitle(result, internalPath),
        host: internalPath ? '' : formatResearchLinkLabel(result.url),
        date: formatSearchResultDate(result.publishedDate ?? ''),
        isLink: !internalPath && isHttpUrl(result.url),
        internalPath,
      }
    })
})

const hiddenResultsCount = computed<number>(() => {
  return Math.max(props.data.results.length - SEARCH_STEP_MAX_RESULTS, 0)
})

const isExpandable = computed<boolean>(() => {
  if (props.data.state === 'failed') {
    return true
  }

  return props.data.hasOutput && visibleResults.value.length > 0
})

const isChatStep = computed<boolean>(() => {
  return props.data.toolName === 'search_chats'
    || props.data.toolName === 'read_chat'
})

const countLabel = computed<string>(() => {
  if (
    props.data.state === 'failed'
    || !props.data.hasOutput
    || props.data.preRetrieval === true
  ) {
    return ''
  }

  return isChatStep.value
    ? formatChatResultCount(props.data.results.length)
    : formatSearchResultCount(props.data.results.length)
})

const freshnessLabel = computed<string>(() => {
  return props.data.freshness
    ? getSearchFreshnessLabel(props.data.freshness)
    : ''
})

const freshnessTooltip = computed<string>(() => {
  return props.data.freshness
    ? getSearchFreshnessTooltip(props.data.freshness, props.searchedAt)
    : ''
})

const hasMeta = computed<boolean>(() => {
  return props.data.query.length > 0
    || !!props.data.freshness
    || countLabel.value.length > 0
})

watch(isExpandable, (expandable) => {
  if (!expandable) {
    isExpanded.value = false
  }
})

function toggle() {
  if (!isExpandable.value) {
    return
  }

  isExpanded.value = !isExpanded.value
}

function getResultTitle(
  result: SearchStepResult,
  internalPath: string | undefined,
): string {
  const title = result.title.trim()

  if (title) {
    return title
  }

  return internalPath ? 'Untitled chat' : formatResearchLinkLabel(result.url)
}
</script>
