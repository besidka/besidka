<template>
  <div :class="{ '[--block-trim-bottom:0.25rem]': hasChanges }">
    <div
      class="
        grid grid-cols-2 gap-2
        md:grid-cols-12
      "
    >
      <LandingStatCard
        v-for="(item, index) in visibleMetrics"
        :key="item.metric"
        :class="[
          isInRowOfFour(index) ? 'md:col-span-3' : 'md:col-span-4',
          { 'max-md:col-span-2': isFullWidthCard(index) },
        ]"
        :metric="item.metric"
        :label="item.label"
        :icon="item.icon"
        :format="item.format"
      />
    </div>
    <small
      v-if="hasChanges"
      class="mt-2 block text-xs text-base-content/70"
      data-testid="stat-change-note"
    >
      The small number is what was added in the last 30 days. The badge
      shows growth against the 30 days before: in percent, or as a
      difference when that count was under 5.
    </small>
  </div>
</template>

<script setup lang="ts">
import type { AsyncData } from 'nuxt/app'
import type { StatMetric } from '#shared/types/landing.d'

export type InjectedStats = {
  data: AsyncData<unknown, unknown>['data']
  pending: AsyncData<unknown, unknown>['pending']
}

const props = withDefaults(defineProps<{
  metrics: {
    metric: StatMetric
    label: string
    icon?: string
    format?: 'compact' | 'full'
    /** Shows the card only when the answer has this number. */
    isOptional?: boolean
  }[]
}>(), {})

const { data, pending } = await useLazyFetch('/api/v1/stats', {
  query: { v: 'feature-stats-2' },
})

const hasChanges = computed<boolean>(() => {
  const source = data.value as Record<string, unknown> | null | undefined
  const changes = source?.changes

  return !!changes
    && typeof changes === 'object'
    && Object.keys(changes).length > 0
})

const visibleMetrics = computed(() => {
  const source = data.value as Record<string, unknown> | null | undefined

  return props.metrics.filter((item) => {
    return !item.isOptional || typeof source?.[item.metric] === 'number'
  })
})

function isFullWidthCard(index: number): boolean {
  const count = visibleMetrics.value.length

  return index === count - 1 && count % 2 === 1
}

/**
 * On desktop a row has three cards. When one card would be left alone, the
 * last row takes four, so there is no extra row and no empty cell.
 */
function isInRowOfFour(index: number): boolean {
  const count = visibleMetrics.value.length

  return count % 3 === 1 && count >= 4 && index >= count - 4
}

provide<InjectedStats>('stat-grid-data', { data, pending })
</script>
