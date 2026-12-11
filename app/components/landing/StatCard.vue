<template>
  <div
    class="rounded-2xl p-4 flex flex-col items-start gap-1
      bg-base-100/50 dark:bg-base-content/5"
  >
    <div class="flex items-center gap-2.5">
      <div
        v-if="icon"
        class="size-8 shrink-0 rounded-xl bg-base-200 grid place-items-center
          text-accent"
      >
        <Icon
          :name="icon"
          class="size-4.5"
          aria-hidden="true"
        />
      </div>
      <div
        v-if="isLoading"
        class="skeleton skeleton--default h-7 w-16 rounded-md"
        aria-hidden="true"
      />
      <span
        v-else
        class="text-xl sm:text-2xl font-bold text-base-content
          tabular-nums leading-none"
        :aria-label="displayValue !== '—'
          ? `${displayValue} ${label}`
          : `${label} unavailable`"
      >
        {{ displayValue }}
      </span>
    </div>
    <p class="text-xs sm:text-sm text-base-content/70 leading-snug">
      {{ label }}
    </p>
    <div
      v-if="change && !isLoading"
      class="mt-auto pt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1"
      data-testid="stat-change"
    >
      <span class="sr-only">{{ changeAriaLabel }}</span>
      <span
        class="text-xs text-base-content/70 tabular-nums"
        aria-hidden="true"
      >
        +{{ formatCompactNumber(change.recent) }} new
      </span>
      <span
        v-if="changePercent !== null"
        class="badge badge-soft badge-xs gap-0.5 tabular-nums"
        :class="changeBadgeClass"
        data-testid="stat-change-percent"
        aria-hidden="true"
      >
        <Icon
          v-if="changeDirection !== 'flat'"
          :name="changeDirection === 'up'
            ? 'lucide:trending-up'
            : 'lucide:trending-down'"
          class="size-3"
        />
        {{ changePercentLabel }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { InjectedStats } from './StatGrid.vue'
import type { StatChange, StatMetric } from '#shared/types/landing.d'

const props = withDefaults(defineProps<{
  metric: StatMetric
  label: string
  format?: 'compact' | 'full'
  icon?: string
}>(), {
  format: 'compact',
  icon: undefined,
})

const injectedStats = inject<InjectedStats | null>('stat-grid-data', null)

const { data: ownData, pending: ownPending } = await useLazyFetch(
  '/api/v1/stats',
  {
    immediate: !injectedStats,
    query: { v: 'feature-stats-1' },
  },
)

const isLoading = computed<boolean>(() => {
  if (injectedStats) {
    return injectedStats.data.value === null
      && injectedStats.pending.value
  }

  return ownPending.value
})

const statsSource = computed<Record<string, unknown> | null>(() => {
  const source = injectedStats
    ? injectedStats.data.value
    : ownData.value

  if (!source || typeof source !== 'object') {
    return null
  }

  return source as Record<string, unknown>
})

const rawValue = computed<number | null>(() => {
  const source = statsSource.value

  if (!source) {
    return null
  }

  const value = source[props.metric]

  if (typeof value !== 'number') {
    return null
  }

  return value
})

const change = computed<StatChange | null>(() => {
  const changes = statsSource.value?.changes

  if (!changes || typeof changes !== 'object') {
    return null
  }

  const value = (changes as Record<string, unknown>)[props.metric]

  if (!value || typeof value !== 'object') {
    return null
  }

  const { recent, previous } = value as Record<string, unknown>

  if (typeof recent !== 'number' || typeof previous !== 'number') {
    return null
  }

  return { recent, previous }
})

const changePercent = computed<number | null>(() => {
  if (!change.value || change.value.previous <= 0) {
    return null
  }

  const { recent, previous } = change.value

  return Math.round(((recent - previous) / previous) * 100)
})

const changeDirection = computed<'up' | 'down' | 'flat'>(() => {
  if (changePercent.value === null || changePercent.value === 0) {
    return 'flat'
  }

  return changePercent.value > 0 ? 'up' : 'down'
})

const changeBadgeClass = computed<string>(() => {
  if (changeDirection.value === 'up') {
    return 'badge-success'
  }

  if (changeDirection.value === 'down') {
    return 'badge-error'
  }

  return 'badge-neutral'
})

const changePercentLabel = computed<string>(() => {
  if (changePercent.value === null) {
    return ''
  }

  const sign = changePercent.value > 0 ? '+' : ''

  return `${sign}${new Intl.NumberFormat('en-US').format(changePercent.value)}%`
})

const changeAriaLabel = computed<string>(() => {
  if (!change.value) {
    return ''
  }

  const added = `${change.value.recent} new in the last 30 days`

  if (changePercent.value === null) {
    return added
  }

  if (changeDirection.value === 'flat') {
    return `${added}, the same as the 30 days before`
  }

  const direction = changeDirection.value === 'up' ? 'more' : 'fewer'

  return `${added}, ${Math.abs(changePercent.value)}% ${direction}`
    + ' than the 30 days before'
})

const displayValue = computed<string>(() => {
  if (rawValue.value === null) {
    return '—'
  }

  const value = rawValue.value

  if (props.format === 'compact') {
    return formatCompactNumber(value)
  }

  return new Intl.NumberFormat('en-US').format(value)
})
</script>
