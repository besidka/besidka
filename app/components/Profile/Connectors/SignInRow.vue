<template>
  <li
    class="list-row items-center gap-3 py-3"
    data-testid="connector-sign-in-row"
    :data-organization-connector-id="connector.id"
  >
    <ProfileConnectorsAvatar
      :title="connector.title"
      :preset-id="connector.presetId"
    />
    <div class="list-col-grow min-w-0">
      <p class="truncate font-medium">
        {{ connector.title }}
      </p>
      <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/70">
        <span class="min-w-0 truncate">
          {{ connector.host }}
        </span>
        <span class="badge badge-soft badge-warning badge-sm">
          Needs sign-in
        </span>
      </div>
    </div>
    <button
      type="button"
      class="btn btn-sm btn-primary hitslop min-h-11 sm:min-h-8"
      :aria-label="`Sign in to ${connector.title}`"
      data-testid="connector-sign-in-row-action"
      @click="emit('signIn', connector)"
    >
      Sign in
    </button>
  </li>
</template>

<script setup lang="ts">
import type { OrganizationListedConnector } from '#shared/types/organization-connectors.d'

defineProps<{
  connector: OrganizationListedConnector
}>()

const emit = defineEmits<{
  signIn: [connector: OrganizationListedConnector]
}>()
</script>
