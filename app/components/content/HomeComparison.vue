<template>
  <div
    v-if="resolvedComparison"
    class="flex flex-col gap-4 max-md:[--block-trim-top:0.25rem]"
  >
    <LandingComparisonTable
      :caption="resolvedComparison.caption"
      :columns="resolvedComparison.columns"
      :rows="mainRows"
      data-testid="landing-comparison-main"
    />

    <LandingDisclosure
      v-if="rowGroups.length"
      :label="resolvedComparison.moreLabel || 'Compare more features'"
      data-testid="landing-comparison-more"
    >
      <div class="flex flex-col gap-6">
        <LandingComparisonTable
          v-for="group in rowGroups"
          :key="group.name"
          :caption="group.name"
          :heading="group.name"
          :columns="resolvedComparison.columns"
          :rows="group.rows"
        />
      </div>
    </LandingDisclosure>

    <ul
      class="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-base-content/70"
      aria-hidden="true"
    >
      <li
        v-for="mark in legend"
        :key="mark.icon"
        class="flex items-center gap-1"
      >
        <Icon :name="mark.icon" class="text-base" />
        {{ mark.label }}
      </li>
    </ul>

    <p
      v-if="resolvedComparison.note"
      class="text-sm text-base-content/80 leading-relaxed"
    >
      {{ resolvedComparison.note }}
    </p>

    <LandingDisclosure
      v-if="hasMethod"
      :label="methodLabel"
      data-testid="landing-comparison-method"
    >
      <div
        class="flex flex-col gap-2.5 text-sm text-base-content/70
          leading-relaxed"
      >
        <p v-if="resolvedComparison.method">
          {{ resolvedComparison.method }}
        </p>
        <p
          v-if="priceDateLabel"
          data-testid="landing-comparison-price-date"
        >
          {{ priceDateLabel }}.
        </p>
        <p
          v-if="resolvedComparison.sources?.length"
          data-testid="landing-comparison-sources"
        >
          Sources:
          <span
            v-for="(source, sourceIndex) in resolvedComparison.sources"
            :key="source.url"
          >
            <a
              v-if="isSafeExternalUrl(source.url)"
              :href="source.url"
              target="_blank"
              rel="noopener noreferrer"
              class="link"
            >
              {{ source.label }}
              <span class="sr-only">(opens in new tab)</span>
            </a>
            <template v-else>
              {{ source.label }}
            </template>{{ getSourceSeparator(sourceIndex) }}
          </span>
        </p>
      </div>
    </LandingDisclosure>
  </div>
</template>

<script setup lang="ts">
import type { MaybeRefOrGetter } from 'vue'
import type { ComparisonData, ComparisonRow } from '#shared/types/landing.d'
import { isSafeExternalUrl } from '#shared/utils/external-url'

type HomeDataShape = {
  comparison?: ComparisonData | null
}

const data = inject<MaybeRefOrGetter<HomeDataShape>>(
  'home:data',
  {},
)

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const resolvedComparison = computed<ComparisonData | null>(() => {
  return toValue(data)?.comparison ?? null
})

const legend = [
  { icon: 'lucide:check', label: 'yes' },
  { icon: 'lucide:x', label: 'no' },
  { icon: 'lucide:minus', label: 'not listed by the company' },
]

const mainRows = computed<ComparisonRow[]>(() => {
  return (resolvedComparison.value?.rows ?? []).filter((row) => {
    return !row.group
  })
})

const rowGroups = computed(() => {
  const groups = new Map<string, ComparisonRow[]>()

  for (const row of resolvedComparison.value?.rows ?? []) {
    if (!row.group) {
      continue
    }

    groups.set(row.group, [...groups.get(row.group) ?? [], row])
  }

  return [...groups].map(([name, rows]) => {
    return { name, rows }
  })
})

const methodLabel = computed<string>(() => {
  const sourcesCount = resolvedComparison.value?.sources?.length ?? 0

  if (!sourcesCount) {
    return 'How we compared'
  }

  return `How we compared, ${sourcesCount} `
    + (sourcesCount === 1 ? 'source' : 'sources')
})

function getSourceSeparator(sourceIndex: number): string {
  const sourcesCount = resolvedComparison.value?.sources?.length ?? 0

  return sourceIndex < sourcesCount - 1 ? ', ' : '.'
}

const priceDateLabel = computed<string>(() => {
  const priceDate = resolvedComparison.value?.priceDate

  if (!priceDate) {
    return ''
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(priceDate)
  const monthName = match ? MONTH_NAMES[Number(match[2]) - 1] : undefined

  if (!match || !monthName) {
    return `Checked ${priceDate}`
  }

  return `Checked ${Number(match[3])} ${monthName} ${match[1]}`
})

const hasMethod = computed<boolean>(() => {
  return Boolean(
    resolvedComparison.value?.method
    || resolvedComparison.value?.sources?.length
    || priceDateLabel.value,
  )
})
</script>
