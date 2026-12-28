<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-policy-history"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Changes of the features, providers and models</h2>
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
      data-testid="organization-policy-history-empty"
    >
      Nobody changed a feature, a provider or the models yet.
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
    >
      <li
        v-for="item in data.events"
        :key="item.id"
        class="grid gap-1 py-3"
        :data-testid="`organization-policy-event-${item.id}`"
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
  OrganizationPolicyEventItem,
  OrganizationPolicyHistoryPayload,
} from '#shared/types/organization-policy.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationPolicyAction } from '#shared/utils/organization-features'
import {
  ORGANIZATION_POLICY_EVENTS_LIMIT,
  getOrganizationFeatureTitle,
} from '#shared/utils/organization-features'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { data, status, refresh } = await useLazyFetch<
  OrganizationPolicyHistoryPayload
>(
  () => `/api/v1/organizations/${props.organization.slug}/policy/history`,
  {
    key: computed(() => {
      return getOrganizationPolicyHistoryKey(props.organization.slug)
    }),
  },
)

const ACTION_TEXTS: Record<OrganizationPolicyAction, string> = {
  'feature-off': 'turned off',
  'feature-allowed': 'left to each member',
  'feature-on': 'turned on for everyone',
  'models-chosen': 'chosen',
  'models-all': 'Every model allowed',
  'price-limited': 'Models above',
  'price-any': 'Models of any price allowed',
  'provider-off': 'turned off',
  'provider-on': 'turned on',
}

function describeEvent(item: OrganizationPolicyEventItem): string {
  const text = ACTION_TEXTS[item.action]

  if (item.feature) {
    return `${getOrganizationFeatureTitle(item.feature) ?? item.feature} ${text}`
  }

  if (item.action === 'price-limited') {
    return `${text} ${item.detail} hidden`
  }

  if (item.detail) {
    const { label } = resolveProviderMetaByKeyProviderId(item.detail)
      ?? { label: item.detail }

    return `${label} ${text}`
  }

  if (item.models !== null) {
    return `${item.models} ${item.models === 1 ? 'model' : 'models'} ${text}`
  }

  return text
}
</script>
