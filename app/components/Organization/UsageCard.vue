<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-usage"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Usage</h2>
      <p class="text-sm text-base-content/70">
        What the keys of this organization cost. You see totals, never a
        title or text of somebody's chat.
      </p>
    </div>
    <div
      v-if="!usage && editor.status.value === 'pending'"
      class="grid gap-3"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-16 w-full" />
      <div class="skeleton skeleton--default h-32 w-full" />
    </div>
    <OrganizationLoadError
      v-else-if="!usage"
      message="The usage did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <div class="grid gap-3 sm:grid-cols-2">
        <select
          class="select select-sm w-full pointer-coarse:min-h-12"
          aria-label="Month"
          :value="usage.month"
          data-testid="organization-usage-month"
          @change="onMonthChange"
        >
          <option
            v-for="month in months"
            :key="month"
            :value="month"
          >
            {{ formatUsageMonth(month) }}
          </option>
        </select>
        <select
          class="select select-sm w-full pointer-coarse:min-h-12"
          aria-label="Person"
          :value="usage.member ?? ''"
          data-testid="organization-usage-member"
          @change="onMemberChange"
        >
          <option value="">Everyone</option>
          <option
            v-for="member in people"
            :key="member.userId"
            :value="member.userId"
          >
            {{ member.name }}
          </option>
        </select>
      </div>
      <dl
        class="grid grid-cols-2 gap-3 sm:grid-cols-4"
        data-testid="organization-usage-totals"
      >
        <div
          v-for="total in totals"
          :key="total.label"
          class="rounded-box bg-base-200/60 p-3"
        >
          <dt class="text-xs text-base-content/70">{{ total.label }}</dt>
          <dd class="text-lg font-bold tabular-nums">{{ total.value }}</dd>
        </div>
      </dl>
      <p
        v-if="!usage.totals.requests"
        class="text-sm text-base-content/70"
        data-testid="organization-usage-empty"
      >
        No request used a key of the organization in this month.
      </p>
      <div
        v-for="list in lists"
        :key="list.id"
        class="grid gap-1"
        :data-testid="`organization-usage-${list.id}`"
      >
        <h3 class="font-bold">{{ list.heading }}</h3>
        <ul class="grid divide-y divide-base-300">
          <li
            v-for="row in list.rows"
            :key="row.id"
            class="flex items-center justify-between gap-3 py-3"
          >
            <span class="grid min-w-0">
              <span class="font-medium wrap-anywhere">{{ row.name }}</span>
              <span
                v-if="row.note"
                class="text-xs opacity-70"
              >{{ row.note }}</span>
            </span>
            <span class="grid shrink-0 text-right tabular-nums">
              <span class="font-medium">{{ row.cost }}</span>
              <span class="text-xs opacity-70">{{ row.requests }}</span>
            </span>
          </li>
        </ul>
      </div>
      <p class="text-xs text-base-content/70">
        {{ gaps }}
        Months are in UTC. Requests on a member's own key are not counted. The
        bill of the provider is what counts.
      </p>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { KeyUsageTotals } from '#shared/types/organization-usage.d'
import type { OrganizationUsageEditor } from '~/composables/organization-usage'
import {
  KEY_USAGE_FEATURE_LABELS,
  formatUsageMonth,
} from '#shared/utils/key-usage'
import { formatTokenCount } from '#shared/utils/message-format'
import { formatUsageCost } from '#shared/utils/organization-usage'

const props = defineProps<{
  editor: OrganizationUsageEditor
  organization: OrganizationDetail
}>()

const usage = computed(() => props.editor.usage.value)

/** A month without numbers can be open from an old link. */
const months = computed<string[]>(() => {
  const { month, months: saved } = usage.value!

  return saved.includes(month) ? saved : [month, ...saved]
})

const people = computed(() => {
  return usage.value!.members.map(({ name, role, userId }) => {
    const title = name ?? 'Deleted accounts'

    return {
      userId,
      name: role === null && name ? `${title} (left)` : title,
    }
  })
})

const totals = computed(() => {
  const { cost, inputTokens, outputTokens, requests } = usage.value!.totals

  return [
    { label: 'Cost', value: formatUsageCost(cost) },
    { label: 'Requests', value: requests.toLocaleString('en-US') },
    { label: 'Input tokens', value: formatTokenCount(inputTokens) },
    { label: 'Output tokens', value: formatTokenCount(outputTokens) },
  ]
})

const gaps = computed<string | null>(() => {
  return describeUsageGaps(usage.value!.totals)
})

function toRow(id: string, name: string, usageOf: KeyUsageTotals) {
  const isUnpriced = usageOf.unpricedRequests === usageOf.requests

  return {
    id,
    name,
    cost: isUnpriced ? 'Unknown' : formatUsageCost(usageOf.cost),
    requests: describeRequests(usageOf.requests),
  }
}

const lists = computed(() => {
  const { features, models } = usage.value!

  return [
    {
      id: 'features',
      heading: 'By feature',
      rows: features.map((item) => {
        return {
          ...toRow(
            item.feature,
            KEY_USAGE_FEATURE_LABELS[item.feature] ?? item.feature,
            item,
          ),
          note: null,
        }
      }),
    },
    {
      id: 'models',
      heading: 'By model',
      rows: models.map((item) => {
        return {
          ...toRow(
            `${item.provider}:${item.model}`,
            getUsageModelName(item.model),
            item,
          ),
          note: getUsageProviderName(item.provider),
        }
      }),
    },
  ].filter(list => list.rows.length > 0)
})

async function onMonthChange(event: Event) {
  await props.editor.select({
    month: (event.target as HTMLSelectElement).value,
  })
}

async function onMemberChange(event: Event) {
  await props.editor.select({
    member: (event.target as HTMLSelectElement).value || undefined,
  })
}
</script>
