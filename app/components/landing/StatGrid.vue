<template>
  <div>
    <div
      class="
        grid grid-cols-2 gap-2
        md:grid-cols-3
      "
    >
      <LandingStatCard
        v-for="(item, index) in visibleMetrics"
        :key="item.metric"
        :class="{ 'max-md:col-span-2': isFullWidthCard(index) }"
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
      "New" counts the last 30 days. The percentage compares it with the 30
      days before.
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
    minValue?: number
  }[]
}>(), {})

const { data, pending } = await useLazyFetch('/api/v1/stats', {
  query: { v: 'feature-stats-1' },
})

const visibleMetrics = computed(() => {
  return props.metrics.filter((item) => {
    if (!item.minValue) {
      return true
    }

    const source = data.value as Record<string, unknown> | null | undefined
    const value = source?.[item.metric]

    return typeof value === 'number' && value >= item.minValue
  })
})

const hasChanges = computed<boolean>(() => {
  const source = data.value as Record<string, unknown> | null | undefined
  const changes = source?.changes

  return !!changes
    && typeof changes === 'object'
    && Object.keys(changes).length > 0
})

function isFullWidthCard(index: number): boolean {
  return index === visibleMetrics.value.length - 1
    && visibleMetrics.value.length % 2 === 1
}

provide<InjectedStats>('stat-grid-data', { data, pending })
</script>
