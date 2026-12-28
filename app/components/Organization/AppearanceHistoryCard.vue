<template>
  <section
    class="bubble grid gap-4 rounded-box p-6"
    data-testid="organization-appearance-history"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Changes of the appearance</h2>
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
      data-testid="organization-appearance-history-empty"
    >
      Nobody changed the appearance yet.
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
    >
      <li
        v-for="item in data.events"
        :key="item.id"
        class="grid gap-1 py-3"
        :data-testid="`organization-appearance-event-${item.id}`"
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
  OrganizationAppearanceEventItem,
  OrganizationAppearanceHistoryPayload,
} from '#shared/types/organization-appearance.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationAppearanceAction } from '#shared/utils/organization-features'
import { getColorThemeName } from '#shared/utils/color-themes'
import { ORGANIZATION_POLICY_EVENTS_LIMIT } from '#shared/utils/organization-features'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { data, status, refresh } = await useLazyFetch<
  OrganizationAppearanceHistoryPayload
>(
  () => `/api/v1/organizations/${props.organization.slug}/appearance/history`,
  {
    key: computed(() => {
      return getOrganizationAppearanceHistoryKey(props.organization.slug)
    }),
  },
)

const ACTION_LABELS: Partial<Record<OrganizationAppearanceAction, string>> = {
  'member-colors-on': 'Members can use their own colors',
  'member-colors-off': 'Members see the colors of the organization',
  'color-mode-both': 'Light or dark: both',
  'color-mode-light': 'Light or dark: only light',
  'color-mode-dark': 'Light or dark: only dark',
}

function describeEvent(item: OrganizationAppearanceEventItem): string {
  const label = ACTION_LABELS[item.action]

  if (label) {
    return label
  }

  const name = item.colorTheme && getColorThemeName(item.colorTheme)

  return name ? `Color theme: ${name}` : 'Color theme changed'
}
</script>
