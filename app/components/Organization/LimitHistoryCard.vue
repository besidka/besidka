<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-limit-history"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Changes of the limits</h2>
      <p class="text-sm text-base-content/70">
        The last {{ ORGANIZATION_POLICY_EVENTS_LIMIT }} changes, newest first.
      </p>
    </div>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <OrganizationLoadError
      v-else-if="!data"
      message="The changes did not load."
      @retry="refresh()"
    />
    <p
      v-else-if="!data.events.length"
      class="text-sm text-base-content/70"
      data-testid="organization-limit-history-empty"
    >
      Nobody changed a limit yet.
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
    >
      <li
        v-for="item in data.events"
        :key="item.id"
        class="grid gap-1 py-3"
        :data-testid="`organization-limit-event-${item.id}`"
      >
        <span class="font-medium wrap-anywhere">{{ describeEvent(item) }}</span>
        <span class="text-xs wrap-anywhere opacity-70">
          <UiLocalDate
            :value="item.createdAt"
            with-time
          />,
          {{ item.actorName ?? 'a deleted account' }}
        </span>
      </li>
    </ul>
  </section>
</template>
<script setup lang="ts">
import type {
  OrganizationLimitEventItem,
  OrganizationLimitHistoryPayload,
} from '#shared/types/organization-usage.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { ORGANIZATION_POLICY_EVENTS_LIMIT } from '#shared/utils/organization-features'
import { formatLimitAmount } from '#shared/utils/organization-usage'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { data, status, refresh } = await useLazyFetch<
  OrganizationLimitHistoryPayload
>(
  () => `/api/v1/organizations/${props.organization.slug}/usage/history`,
  {
    key: computed(() => {
      return getOrganizationLimitHistoryKey(props.organization.slug)
    }),
  },
)

function describeEvent(item: OrganizationLimitEventItem): string {
  const amount = item.amount === null ? '' : formatLimitAmount(item.amount)
  const member = item.memberName ?? 'a deleted account'

  switch (item.action) {
    case 'limit-set':
      return `Limit for each member: ${amount}`
    case 'limit-removed':
      return 'Limit for each member removed'
    case 'member-limit-set':
      return `Limit of ${member}: ${amount}`
    case 'member-limit-none':
      return `No limit for ${member}`
    default:
      return `Limit of ${member}: same as everybody`
  }
}
</script>
