<template>
  <div
    v-if="metadata"
    data-testid="research-meta"
    class="text-sm"
    :class="{
      'chat-row': entries.length > 0,
      '[--block-trim-bottom:0px]!': customSummary,
    }"
  >
    <div
      v-if="entries.length === 0"
      class="
        flex items-center gap-2 text-xs font-medium text-base-content/70
      "
    >
      <ProviderIcon
        v-if="hasProviderIcon"
        :provider-id="metadata.provider"
        class="!size-3.5 shrink-0"
        aria-hidden="true"
      />
      <SvgoGeminiShort
        v-else-if="metadata.provider === 'google'"
        class="size-3.5 fill-base-content/70"
      />
      <SvgoOpenai
        v-else-if="metadata.provider === 'openai'"
        class="size-3.5 fill-base-content/70"
      />
      <span>
        {{ modelName }} · {{ tierLabel }}
        <template v-if="durationLabel"> · {{ durationLabel }}</template>
      </span>
    </div>

    <details
      v-else
      :open="isExpanded"
      class="group collapse"
    >
      <summary
        :id="`research-meta-${message.id}-label`"
        data-testid="research-trace-toggle"
        :aria-controls="`research-meta-${message.id}-content`"
        class="collapse-title chat-row-label flex items-center gap-1"
        @click.prevent="toggleExpanded"
      >
        <ProviderIcon
          v-if="hasProviderIcon"
          :provider-id="metadata.provider"
          class="!size-3.5 shrink-0"
          aria-hidden="true"
        />
        <SvgoGeminiShort
          v-else-if="metadata.provider === 'google'"
          class="size-3.5 fill-base-content/70"
        />
        <SvgoOpenai
          v-else-if="metadata.provider === 'openai'"
          class="size-3.5 fill-base-content/70"
        />
        <span class="font-medium text-xs text-base-content/70">
          {{ modelName }} · {{ tierLabel }}
          <template v-if="durationLabel"> · {{ durationLabel }}</template>
        </span>
        <Icon
          name="lucide:chevron-right"
          class="
            size-4 text-base-content/60 transition-transform
            group-open:rotate-90
          "
        />
      </summary>
      <div
        :id="`research-meta-${message.id}-content`"
        class="collapse-content mt-3 pb-0 px-0 pointer-coarse:mt-0.5"
      >
        <div class="max-h-[360px] overflow-y-auto overscroll-contain pr-1">
          <ul
            class="
              timeline timeline-compact timeline-snap-icon timeline-vertical
              [&>li]:[--timeline-col-start:0]
            "
          >
            <li
              v-for="(entry, index) in parsedEntries"
              :key="`research-trace-${message.id}-${index}`"
              data-testid="research-trace-entry"
            >
              <hr
                v-if="index > 0"
                class="bg-base-100"
              >
              <div class="timeline-middle">
                <span
                  class="
                    flex size-5 items-center justify-center rounded-full
                    border border-base-100 bg-base-100
                  "
                >
                  <Icon
                    :name="iconForKind(entry.kind)"
                    class="!size-3 text-accent"
                  />
                </span>
              </div>
              <button
                v-if="entry.kind === 'read'"
                type="button"
                data-testid="research-trace-link"
                class="
                  link badge badge-soft badge-sm gap-1 no-underline
                  timeline-end my-2.5 mx-2
                "
                @click="openResearchLink(entry.url)"
              >
                <span class="max-w-40 truncate text-xs">
                  {{ entry.title }}
                </span>
              </button>
              <details
                v-else-if="entry.description.length > 0"
                :open="expandedEntryIndex === index"
                class="group/point timeline-end collapse my-2.5 mx-2 w-full"
              >
                <summary
                  data-testid="research-trace-entry-toggle"
                  class="collapse-title flex items-center gap-1 p-0 text-xs"
                  @click.prevent="toggleEntry(index)"
                >
                  <span class="min-w-0 truncate text-base-content/80">
                    {{ entry.title }}
                  </span>
                  <Icon
                    name="lucide:chevron-right"
                    class="
                      size-4 shrink-0
                      transition-transform group-open/point:rotate-90
                    "
                  />
                </summary>
                <div class="collapse-content mt-2 pb-0 px-0">
                  <p class="text-xs text-base-content/80 whitespace-pre-wrap">
                    {{ entry.description }}
                  </p>
                </div>
              </details>
              <div
                v-else
                class="timeline-end my-2.5 mx-2 text-xs text-base-content/80"
              >
                {{ entry.title }}
              </div>
              <hr
                v-if="index < parsedEntries.length - 1"
                class="bg-base-100"
              >
            </li>
          </ul>
        </div>
      </div>
    </details>
    <div
      v-if="customSummary"
      class="
        mt-2 flex flex-col gap-1 text-xs text-base-content/60
        pointer-coarse:[details:not([open])+&]:-mt-1
      "
    >
      <p
        data-testid="research-meta-custom"
        class="tabular-nums"
      >
        {{ customSummary }}
      </p>
      <p
        v-if="customNotice"
        data-testid="research-meta-notice"
      >
        {{ customNotice }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import type {
  ResearchMetadata,
  ResearchTraceEntry,
  ResearchTraceKind,
} from '#shared/types/research.d'

interface ParsedResearchTraceEntry {
  kind: ResearchTraceKind
  title: string
  description: string
  url: string
}

const KIND_ICONS: Record<ResearchTraceKind, string> = {
  thought: 'lucide:brain',
  search: 'lucide:search',
  read: 'lucide:link',
}

const props = defineProps<{
  message: Pick<UIMessage, 'id' | 'parts'>
}>()

const { stepsExpanded } = useUserSetting()
const { openResearchLink } = useResearchLink()
const gatewayCatalogCache = useGatewayCatalogCache()

const metadata = computed<ResearchMetadata | null>(() => {
  const part = props.message.parts.find((candidate) => {
    return candidate.type === 'data-research'
  })

  if (!part) {
    return null
  }

  return (part as unknown as { data: ResearchMetadata }).data
})

/** A shared chat does not tell that a run was a custom one. */
const hasProviderIcon = computed<boolean>(() => {
  return Boolean(metadata.value?.custom)
    || !['google', 'openai'].includes(metadata.value?.provider ?? '')
})

const entries = computed<ResearchTraceEntry[]>(() => {
  const part = props.message.parts.find((candidate) => {
    return candidate.type === 'data-research-trace'
  })

  if (!part) {
    return []
  }

  return (part as unknown as {
    data: { entries: ResearchTraceEntry[] }
  }).data.entries
})

const parsedEntries = computed<ParsedResearchTraceEntry[]>(() => {
  return entries.value.map((entry) => {
    if (entry.kind === 'read') {
      return {
        kind: entry.kind,
        title: formatResearchLinkLabel(entry.text),
        description: '',
        url: entry.text,
      }
    }

    const parsed = parseResearchStepText(entry.text)

    return {
      kind: entry.kind,
      title: parsed.title,
      description: parsed.description,
      url: '',
    }
  })
})

const modelName = computed<string>(() => {
  if (!metadata.value) {
    return ''
  }

  return getResearchModelName(
    metadata.value.modelId,
    metadata.value.custom?.gatewayId,
    gatewayCatalogCache.value,
  )
})

const tierLabel = computed<string>(() => {
  if (!metadata.value) {
    return ''
  }

  return getResearchLevelLabel(metadata.value.level)
})

const durationLabel = computed<string>(() => {
  const durationMs = metadata.value?.durationMs

  if (!durationMs) {
    return ''
  }

  return formatResearchElapsed(durationMs)
})

const customSummary = computed<string>(() => {
  return metadata.value?.custom
    ? formatResearchSummary(metadata.value.custom)
    : ''
})

const customNotice = computed<string>(() => {
  return metadata.value?.custom
    ? getResearchReportNotice(metadata.value.custom)
    : ''
})

const isExpanded = shallowRef<boolean>(stepsExpanded.value)
const expandedEntryIndex = shallowRef<number>(-1)

function toggleExpanded() {
  isExpanded.value = !isExpanded.value
}

function toggleEntry(index: number) {
  expandedEntryIndex.value = expandedEntryIndex.value === index ? -1 : index
}

function iconForKind(kind: ResearchTraceKind): string {
  return KIND_ICONS[kind]
}
</script>
