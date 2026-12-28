<template>
  <section
    class="grid gap-3"
    :aria-labelledby="headingId"
    data-testid="admin-change-history"
  >
    <component
      :is="isCard ? 'h2' : 'h3'"
      :id="headingId"
      :class="isCard ? 'text-lg font-bold' : 'font-medium'"
    >
      Admin changes
    </component>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
      aria-hidden="true"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
    >
      <span>The changes did not load.</span>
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
    <p
      v-else-if="!entries.length"
      class="text-sm text-base-content/70"
    >
      {{ emptyText }}
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
      data-testid="admin-change-history-list"
    >
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="grid gap-0.5 py-2"
        :data-testid="`admin-change-history-${entry.id}`"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-x-3">
          <span class="text-sm font-medium">{{ entry.summary.title }}</span>
          <span class="text-xs text-base-content/70 tabular-nums">
            {{ entry.time }}
          </span>
        </div>
        <p
          v-if="entry.summary.details"
          class="text-xs text-base-content/70 break-words"
        >
          {{ entry.summary.details }}
        </p>
      </li>
    </ul>
    <p class="text-xs text-base-content/70">
      The latest {{ HISTORY_LIMIT }} changes. The full log is on the Audit tab.
    </p>
  </section>
</template>
<script setup lang="ts">
import type { AdminChangeEntry, AdminChangeSummary } from '~/utils/admin-list'

const props = defineProps<{
  /** Lets the panel load the list again after a change. */
  historyKey: string
  target:
    | { targetUserId: number }
    | { targetOrganizationId: number }
    | { action: string }
  describe: (entry: AdminChangeEntry) => AdminChangeSummary
  emptyText: string
  /** A card of its own on a page, not a part of a panel with a title. */
  isCard?: boolean
}>()

const HISTORY_LIMIT = 10

const headingId = useId()

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/audit',
  {
    key: props.historyKey,
    query: computed(() => props.target),
  },
)

const entries = computed(() => {
  return (data.value?.entries ?? []).slice(0, HISTORY_LIMIT).map((entry) => {
    return {
      id: entry.id,
      summary: props.describe(entry),
      time: entry.createdAt ? formatAdminChangeTime(entry.createdAt) : '',
    }
  })
})
</script>
