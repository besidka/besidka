<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-key-history"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Changes of the keys</h2>
      <p class="text-sm text-base-content/70">
        The last {{ ORGANIZATION_KEY_EVENTS_LIMIT }} changes, newest first.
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
      data-testid="organization-key-history-empty"
    >
      Nobody changed a key yet.
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
    >
      <li
        v-for="item in data.events"
        :key="item.id"
        class="grid gap-1 py-3"
        :data-testid="`organization-key-event-${item.id}`"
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
  OrganizationKeyEventItem,
  OrganizationKeyHistoryPayload,
} from '#shared/types/organization-keys.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationKeyAction } from '#shared/utils/organization-keys'
import { ORGANIZATION_KEY_EVENTS_LIMIT } from '#shared/utils/organization-keys'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { data, status, refresh } = await useLazyFetch<
  OrganizationKeyHistoryPayload
>(
  () => `/api/v1/organizations/${props.organization.slug}/keys/history`,
  {
    key: computed(() => getOrganizationKeyHistoryKey(props.organization.slug)),
  },
)

const ACTION_TEXTS: Record<OrganizationKeyAction, string> = {
  'created': 'key added',
  'replaced': 'key replaced',
  'deleted': 'key deleted',
  'paid-tier-confirmed': 'key confirmed as a paid one',
  'paid-tier-withdrawn': 'key no longer confirmed as a paid one',
  'member-keys-allowed': 'Members can use their own keys',
  'member-keys-blocked': 'Members can no longer use their own keys',
  'site-keys-allowed': 'Free access turned on',
  'site-keys-blocked': 'Free access turned off',
}

function describeEvent(item: OrganizationKeyEventItem): string {
  const text = ACTION_TEXTS[item.action]

  if (!item.provider) {
    return text
  }

  const label = resolveProviderMetaByKeyProviderId(item.provider)?.label
    ?? item.provider

  return `${label} ${text}`
}
</script>
