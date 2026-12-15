<template>
  <section
    class="grid gap-3"
    aria-labelledby="admin-user-usage-heading"
    data-testid="admin-user-usage"
  >
    <h3
      id="admin-user-usage-heading"
      class="font-medium"
    >
      Usage
    </h3>
    <dl class="grid grid-cols-2 gap-x-6 gap-y-3 @lg:grid-cols-3">
      <div
        v-for="row in countRows"
        :key="row.id"
        class="grid gap-0.5"
      >
        <dt class="text-xs text-base-content/70">{{ row.label }}</dt>
        <dd
          class="text-sm tabular-nums"
          :data-testid="`admin-user-count-${row.id}`"
        >
          {{ row.value }}
        </dd>
      </div>
    </dl>
    <div class="grid gap-1">
      <h4 class="text-xs text-base-content/70">Keys</h4>
      <ul
        v-if="counts.keyProviders.length"
        class="flex flex-wrap gap-2"
        data-testid="admin-user-key-providers"
      >
        <li
          v-for="provider in counts.keyProviders"
          :key="provider"
          class="badge badge-soft badge-sm"
        >
          {{ provider }}
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-base-content/70"
      >
        No keys.
      </p>
    </div>
    <div class="grid gap-3">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h4 class="text-xs text-base-content/70">Message stats</h4>
        <div
          class="tabs tabs-box tabs-sm flex-nowrap"
          role="tablist"
          aria-label="Period"
        >
          <button
            v-for="option in PERIOD_OPTIONS"
            :key="option.value"
            type="button"
            role="tab"
            class="tab pointer-coarse:min-h-12"
            :class="{ 'tab-active': period === option.value }"
            :aria-selected="period === option.value"
            :data-testid="`admin-user-usage-period-${option.value}`"
            @click="period = option.value"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
      <div
        v-if="isSkeletonVisible"
        class="grid grid-cols-2 gap-3 @lg:grid-cols-3"
        aria-hidden="true"
      >
        <div
          v-for="index in 3"
          :key="index"
          class="skeleton skeleton--default h-10 w-full"
        />
      </div>
      <div
        v-else-if="usageError && !usage"
        role="alert"
        class="alert alert-error alert-soft"
        data-testid="admin-user-usage-error"
      >
        <span>The message stats did not load.</span>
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
      <template v-else-if="usage">
        <dl class="grid grid-cols-2 gap-x-6 gap-y-3 @lg:grid-cols-3">
          <div
            v-for="row in usageRows"
            :key="row.id"
            class="grid gap-0.5"
          >
            <dt class="text-xs text-base-content/70">{{ row.label }}</dt>
            <dd
              class="text-sm tabular-nums"
              :data-testid="`admin-user-usage-${row.id}`"
            >
              {{ row.value }}
            </dd>
          </div>
        </dl>
        <ul
          v-if="usage.models.length"
          class="grid gap-1 text-sm"
          data-testid="admin-user-usage-models"
        >
          <li
            v-for="model in usage.models"
            :key="model.model"
            class="flex items-center justify-between gap-3"
          >
            <code class="text-xs break-all">{{ model.model }}</code>
            <span class="tabular-nums text-base-content/70">
              {{ model.replies }}
              {{ model.replies === 1 ? 'reply' : 'replies' }}
            </span>
          </li>
        </ul>
        <p class="text-xs text-base-content/70">
          Counts chat replies on the account's own keys only. Cached for up to
          an hour.
        </p>
      </template>
    </div>
  </section>
</template>
<script setup lang="ts">
import type {
  AdminUserCounts,
  AdminUserUsagePeriod,
} from '#shared/types/admin-users.d'

const props = defineProps<{
  userId: number
  counts: AdminUserCounts
  storageFiles: number
}>()

const PERIOD_OPTIONS: Array<{ value: AdminUserUsagePeriod, label: string }> = [
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
]
const SKELETON_DELAY_MS = 300

const period = shallowRef<AdminUserUsagePeriod>('30d')
const isSkeletonVisible = shallowRef<boolean>(false)

const {
  data: usage,
  status: usageStatus,
  error: usageError,
  refresh,
} = await useLazyFetch(() => `/api/v1/admin/users/${props.userId}/usage`, {
  query: computed(() => {
    return { period: period.value }
  }),
  server: false,
})

watch(usageStatus, (status, _previous, onCleanup) => {
  if (status !== 'pending') {
    isSkeletonVisible.value = false

    return
  }

  const timer = setTimeout(() => {
    isSkeletonVisible.value = true
  }, SKELETON_DELAY_MS)

  onCleanup(() => {
    clearTimeout(timer)
  })
}, { immediate: true })

function formatWithDetail(value: number, detail: string | null): string {
  return detail ? `${value} (${detail})` : String(value)
}

const countRows = computed(() => {
  const { counts } = props

  return [
    {
      id: 'chats',
      label: 'Chats',
      value: formatWithDetail(
        counts.chats,
        counts.chatsInProjects || counts.sharedChats
          ? `${counts.chatsInProjects} in projects, ${counts.sharedChats} shared`
          : null,
      ),
    },
    { id: 'projects', label: 'Projects', value: String(counts.projects) },
    { id: 'files', label: 'Stored items', value: String(props.storageFiles) },
    {
      id: 'artifacts',
      label: 'Artifacts',
      value: formatWithDetail(
        counts.artifacts,
        counts.artifactShareLinks
          ? `${counts.artifactShareLinks} public links`
          : null,
      ),
    },
    { id: 'documents', label: 'Documents', value: String(counts.documents) },
    { id: 'skills', label: 'Skills', value: String(counts.skills) },
    {
      id: 'connectors',
      label: 'Connectors',
      value: formatWithDetail(
        counts.connectors,
        counts.connectors ? `${counts.connectorsEnabled} on` : null,
      ),
    },
    {
      id: 'memory',
      label: 'Memory entries',
      value: String(counts.memoryEntries),
    },
    {
      id: 'knowledge',
      label: 'Knowledge items',
      value: String(counts.knowledgeItems),
    },
    {
      id: 'research',
      label: 'Research jobs',
      value: String(counts.researchJobs),
    },
    {
      id: 'apps',
      label: 'Connected apps',
      value: String(counts.connectedApps),
    },
    { id: 'feedback', label: 'Feedback', value: String(counts.feedback) },
    {
      id: 'google',
      label: 'Google connected',
      value: counts.googleConnected ? 'Yes' : 'No',
    },
  ]
})

const usageRows = computed(() => {
  if (!usage.value) {
    return []
  }

  const cost = usage.value.cost
  const costText = cost
    ? `$${cost.total.toFixed(2)}${cost.isEstimated ? ' (estimated)' : ''}`
    : 'No price data'

  return [
    { id: 'messages', label: 'Messages', value: String(usage.value.messages) },
    { id: 'replies', label: 'Replies', value: String(usage.value.replies) },
    {
      id: 'active-chats',
      label: 'Active chats',
      value: String(usage.value.chatsActive),
    },
    { id: 'spend', label: 'Spend on own keys', value: costText },
    {
      id: 'unpriced',
      label: 'Replies without a price',
      value: String(usage.value.unpricedReplies),
    },
  ]
})
</script>
