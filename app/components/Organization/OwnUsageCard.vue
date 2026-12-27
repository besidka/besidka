<template>
  <ProfileSecuritySectionCard
    heading="Your usage this month"
    description="What your requests in this organization cost it. Requests on
      your own keys are not counted."
    data-testid="organization-own-usage"
  >
    <div
      v-if="status === 'pending' && !data"
      class="skeleton skeleton--default h-16 w-full"
    />
    <OrganizationLoadError
      v-else-if="error || !data"
      message="Your usage did not load."
      @retry="refresh()"
    />
    <div
      v-else
      class="grid gap-4"
    >
      <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
        v-if="data.monthlyLimit !== null"
        class="text-sm text-base-content/70"
        data-testid="organization-own-usage-limit"
      >
        {{ limitText }}
      </p>
    </div>
  </ProfileSecuritySectionCard>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationOwnUsagePayload } from '#shared/types/organization-usage.d'
import { formatUsageResetDay } from '#shared/utils/key-usage'
import {
  formatLimitAmount,
  formatUsageCost,
} from '#shared/utils/organization-usage'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { data, status, error, refresh } = await useLazyFetch<
  OrganizationOwnUsagePayload
>(() => `/api/v1/organizations/${props.organization.slug}/usage/mine`, {
  key: computed(() => `organization-own-usage:${props.organization.slug}`),
})

const totals = computed(() => {
  const { cost, monthlyLimit, requests } = data.value!

  return [
    { label: 'Cost', value: formatUsageCost(cost) },
    { label: 'Requests', value: requests.toLocaleString('en-US') },
    {
      label: 'Monthly limit',
      value: monthlyLimit === null
        ? 'None'
        : formatLimitAmount(monthlyLimit),
    },
  ]
})

const limitText = computed<string>(() => {
  const { cost, monthlyLimit } = data.value!
  const resetDay = formatUsageResetDay(new Date())

  return monthlyLimit !== null && cost >= monthlyLimit
    ? `You reached the limit. New requests here stop until ${resetDay} (UTC). `
    + 'Ask an owner or admin to raise it, or switch to your personal space.'
    : `The limit starts again on ${resetDay} (UTC).`
})
</script>
