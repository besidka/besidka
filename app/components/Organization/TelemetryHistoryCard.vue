<template>
  <section
    v-if="events.length"
    class="bubble grid gap-4 p-6"
    data-testid="organization-telemetry-history"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Changes of the monitoring service</h2>
      <p class="text-sm text-base-content/70">
        The last {{ ORGANIZATION_POLICY_EVENTS_LIMIT }} changes, newest first.
      </p>
    </div>
    <ul class="grid divide-y divide-base-300">
      <li
        v-for="item in events"
        :key="item.id"
        class="grid gap-1 py-3"
        :data-testid="`organization-telemetry-event-${item.id}`"
      >
        <span class="font-medium wrap-anywhere">
          {{ ACTION_TEXTS[item.action] }}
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
import type { OrganizationTelemetryAction } from '#shared/utils/organization-features'
import type { OrganizationTelemetryEditor } from '~/composables/organization-telemetry'
import { ORGANIZATION_POLICY_EVENTS_LIMIT } from '#shared/utils/organization-features'

const props = defineProps<{
  editor: OrganizationTelemetryEditor
}>()

const ACTION_TEXTS: Readonly<Record<OrganizationTelemetryAction, string>> = {
  'telemetry-saved': 'Address and key saved',
  'telemetry-replaced': 'Address and key replaced',
  'telemetry-deleted': 'Address and key deleted',
}

const events = computed(() => props.editor.data.value?.events ?? [])
</script>
