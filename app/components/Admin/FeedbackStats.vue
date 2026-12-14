<template>
  <section
    class="grid gap-3"
    data-testid="admin-feedback-stats"
  >
    <div
      v-if="status === 'pending' && !stats"
      class="grid grid-cols-1 gap-3 sm:grid-cols-3"
    >
      <div
        v-for="index in 3"
        :key="index"
        class="skeleton skeleton--default h-20 w-full"
      />
    </div>
    <div
      v-else-if="error || !stats"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-feedback-stats-error"
    >
      <span>The stats did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        @click="refresh()"
      />
    </div>
    <template v-else>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div
          class="bubble rounded-box grid gap-1 p-4"
          data-testid="admin-feedback-stats-average"
        >
          <span class="text-sm text-base-content/70">Average rating</span>
          <span class="text-2xl font-semibold">
            {{ stats.average ?? '—' }}
          </span>
          <span class="text-xs text-base-content/70">
            from {{ stats.accounts }}
            {{ stats.accounts === 1 ? 'account' : 'accounts' }}, the latest
            rating of each
          </span>
        </div>
        <div
          class="bubble rounded-box grid gap-1 p-4"
          data-testid="admin-feedback-stats-recent"
        >
          <span class="text-sm text-base-content/70">Last 30 days (UTC)</span>
          <span class="text-2xl font-semibold">
            {{ stats.last30Days.count }}
          </span>
          <span class="text-xs text-base-content/70">
            {{ stats.last30Days.count === 1 ? 'rating' : 'ratings' }}, average
            {{ stats.last30Days.average ?? '—' }}
          </span>
        </div>
        <div
          class="bubble rounded-box grid gap-1 p-4"
          data-testid="admin-feedback-stats-open"
        >
          <span class="text-sm text-base-content/70">Open</span>
          <span class="text-2xl font-semibold">{{ stats.open }}</span>
          <span class="text-xs text-base-content/70">
            waiting for a look or a reply
          </span>
        </div>
      </div>

      <div class="grid gap-3 lg:grid-cols-2">
        <div class="bubble rounded-box grid content-start gap-2 p-4">
          <h2 class="text-sm font-medium">
            Ratings by stars
          </h2>
          <ul
            class="grid gap-1.5"
            data-testid="admin-feedback-stats-stars"
          >
            <li
              v-for="entry in [...stats.perStar].reverse()"
              :key="entry.rating"
              class="grid grid-cols-[3rem_1fr_2.5rem] items-center gap-2 text-sm"
            >
              <span class="flex items-center gap-1">
                {{ entry.rating }}
                <Icon
                  name="lucide:star"
                  size="12"
                  aria-hidden="true"
                />
                <span class="sr-only">
                  {{ entry.rating === 1 ? 'star' : 'stars' }}
                </span>
              </span>
              <progress
                class="progress progress-primary w-full"
                :value="entry.count"
                :max="Math.max(stats.accounts, 1)"
                :aria-label="`${entry.rating} stars`"
              />
              <span class="text-right tabular-nums">{{ entry.count }}</span>
            </li>
          </ul>
        </div>

        <div class="bubble rounded-box grid content-start gap-2 p-4">
          <h2 class="text-sm font-medium">
            How opinions change
          </h2>
          <div class="overflow-x-auto">
            <table
              class="table table-sm"
              data-testid="admin-feedback-stats-changes"
            >
              <thead>
                <tr>
                  <th />
                  <th class="text-right">
                    30 days
                  </th>
                  <th class="text-right">
                    All time
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="change in CHANGE_ORDER"
                  :key="change"
                >
                  <td>{{ FEEDBACK_CHANGE_LABELS[change] }}</td>
                  <td class="text-right tabular-nums">
                    {{ stats.changes.last30Days[change] }}
                  </td>
                  <td class="text-right tabular-nums">
                    {{ stats.changes.allTime[change] }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="text-xs text-base-content/70">
            {{ stats.changes.accountsChanged }}
            {{ stats.changes.accountsChanged === 1 ? 'account' : 'accounts' }}
            changed their rating.
            <template v-if="stats.changes.averageShift !== null">
              Average change {{ formatShift(stats.changes.averageShift) }}
              stars.
            </template>
          </p>
        </div>
      </div>

      <div
        v-if="stats.transitions.length"
        class="grid gap-3 lg:grid-cols-2"
      >
        <div class="bubble rounded-box grid content-start gap-2 p-4">
          <h2 class="text-sm font-medium">
            From and to
          </h2>
          <ul
            class="grid gap-1 text-sm"
            data-testid="admin-feedback-stats-transitions"
          >
            <li
              v-for="transition in stats.transitions"
              :key="`${transition.from}-${transition.to}`"
              class="flex items-center gap-2"
            >
              <span class="tabular-nums">{{ transition.from }}</span>
              <Icon
                name="lucide:arrow-right"
                size="14"
                aria-hidden="true"
              />
              <span class="sr-only">to</span>
              <span class="tabular-nums">{{ transition.to }}</span>
              <span
                class="badge badge-soft badge-sm"
                :class="transition.to > transition.from
                  ? 'badge-success'
                  : 'badge-error'"
              >
                {{ transition.to > transition.from ? 'Better' : 'Worse' }}
              </span>
              <span class="ml-auto tabular-nums">{{ transition.count }}</span>
            </li>
          </ul>
        </div>
        <div class="bubble rounded-box grid content-start gap-2 p-4">
          <h2 class="text-sm font-medium">
            Latest changes
          </h2>
          <ul
            class="grid gap-1 text-sm"
            data-testid="admin-feedback-stats-recent-changes"
          >
            <li
              v-for="(change, index) in stats.recentChanges"
              :key="index"
              class="flex flex-wrap items-center gap-2"
            >
              <span class="tabular-nums">
                {{ change.from }} → {{ change.to }}
              </span>
              <span class="text-xs text-base-content/70">
                {{ FEEDBACK_CHANNEL_LABELS[change.channel] }}
              </span>
              <span class="ml-auto text-xs text-base-content/70">
                <UiLocalDate :value="change.createdAt" />
              </span>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { FEEDBACK_CHANNEL_LABELS } from '#shared/utils/feedback'
import { FEEDBACK_CHANGE_LABELS } from '~/utils/admin-feedback'

const props = defineProps<{
  refreshKey?: number
}>()

const CHANGE_ORDER = ['up', 'down', 'same', 'first'] as const

const { data: stats, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/feedback-stats',
  { key: 'admin-feedback-stats' },
)

watch(() => props.refreshKey, () => {
  refresh()
})

function formatShift(value: number): string {
  return value > 0 ? `+${value}` : String(value)
}
</script>
