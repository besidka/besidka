<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-connector-history"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Changes of the connectors</h2>
      <p class="text-sm text-base-content/70">
        The last {{ ORGANIZATION_CONNECTOR_EVENTS_LIMIT }} changes, newest
        first.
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
      data-testid="organization-connector-history-empty"
    >
      Nobody changed the connectors yet.
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
    >
      <li
        v-for="item in data.events"
        :key="item.id"
        class="grid gap-1 py-3"
        :data-testid="`organization-connector-event-${item.id}`"
      >
        <span class="font-medium wrap-anywhere">
          {{ describeConnectorEvent(item) }}
        </span>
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
import type { OrganizationConnectorHistoryPayload } from '#shared/types/organization-connectors.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { ORGANIZATION_CONNECTOR_EVENTS_LIMIT } from '#shared/utils/organization-connectors'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { data, status, refresh } = await useLazyFetch<
  OrganizationConnectorHistoryPayload
>(
  () => `/api/v1/organizations/${props.organization.slug}/connectors/history`,
  {
    key: computed(() => {
      return getOrganizationConnectorHistoryKey(props.organization.slug)
    }),
  },
)
</script>
