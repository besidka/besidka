<template>
  <div
    class="group rounded-2xl p-4 flex flex-col gap-2
      bg-base-100/50 dark:bg-base-content/5"
  >
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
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
      <span
        v-if="change && !isLoading"
        class="flex items-center gap-1.5 max-sm:basis-full"
        data-testid="stat-change"
      >
        <span class="sr-only">{{ changeAriaLabel }}</span>
        <span
          class="text-sm font-semibold text-base-content/70 tabular-nums
            leading-none"
          aria-hidden="true"
        >
          +{{ formatCompactNumber(change.recent) }}
        </span>
        <span
          v-if="changeBadge"
          class="badge badge-soft badge-xs gap-0.5 tabular-nums grayscale-50
            transition-[filter] duration-300
            [@media(hover:hover)]:grayscale
            [@media(hover:hover)]:group-hover:grayscale-0"
          :class="changeBadgeClass"
          data-testid="stat-change-percent"
          aria-hidden="true"
        >
          <Icon
            v-if="changeBadge.direction !== 'flat'"
            :name="changeBadge.direction === 'up'
              ? 'lucide:trending-up'
              : 'lucide:trending-down'"
            class="size-3"
          />
          {{ changeBadge.label }}
        </span>
      </span>
    </div>
    <div class="flex items-start gap-1.5">
      <Icon
        v-if="icon"
        :name="icon"
        class="mt-px size-4 shrink-0 text-accent sm:mt-0.5"
        aria-hidden="true"
      />
      <p class="text-xs sm:text-sm text-base-content/70 leading-snug">
        {{ label }}
      </p>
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
    query: { v: 'feature-stats-2' },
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

const MIN_PREVIOUS_FOR_PERCENT = 5

type ChangeBadge = {
  label: string
  direction: 'up' | 'down' | 'flat'
  percent: boolean
  amount: number
}

const changeBadge = computed<ChangeBadge | null>(() => {
  if (!change.value) {
    return null
  }

  const { recent, previous } = change.value

  if (recent === previous) {
    return null
  }

  if (previous === 0) {
    return { label: 'New', direction: 'up', percent: false, amount: recent }
  }

  const usesPercent = previous >= MIN_PREVIOUS_FOR_PERCENT
  const amount = usesPercent
    ? Math.round(((recent - previous) / previous) * 100)
    : recent - previous
  const direction = amount > 0 ? 'up' : amount < 0 ? 'down' : 'flat'
  const sign = amount > 0 ? '+' : ''
  const formatted = new Intl.NumberFormat('en-US').format(amount)

  return {
    label: `${sign}${formatted}${usesPercent ? '%' : ''}`,
    direction,
    percent: usesPercent,
    amount,
  }
})

const changeBadgeClass = computed<string>(() => {
  if (changeBadge.value?.direction === 'up') {
    return 'badge-success'
  }

  if (changeBadge.value?.direction === 'down') {
    return 'badge-error'
  }

  return 'badge-neutral'
})

const changeAriaLabel = computed<string>(() => {
  if (!change.value) {
    return ''
  }

  const added = `${change.value.recent} new in the last 30 days`
  const badge = changeBadge.value

  if (!badge && change.value.recent === change.value.previous
    && change.value.recent > 0) {
    return `${added}, the same as the 30 days before`
  }

  if (!badge) {
    return added
  }

  if (badge.direction === 'flat') {
    return `${added}, about the same as the 30 days before`
  }

  if (change.value.previous === 0) {
    return `${added}, none in the 30 days before`
  }

  const direction = badge.direction === 'up' ? 'more' : 'fewer'
  const size = badge.percent
    ? `${Math.abs(badge.amount)}%`
    : `${Math.abs(badge.amount)}`

  return `${added}, ${size} ${direction} than the 30 days before`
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
