<template>
  <li
    class="list-row relative items-center gap-3 py-3 transition-colors"
    :class="isSelected ? 'bg-base-200' : 'hover:bg-base-200/60'"
    data-testid="connector-row"
    :data-connector-id="connector.id"
  >
    <ProfileConnectorsAvatar
      :title="connector.title"
      :connector-id="connector.id"
      :preset-id="connector.presetId"
      :is-icon-available="hasConnectorIcon(connector)"
    />
    <div class="list-col-grow min-w-0">
      <button
        type="button"
        class="link no-underline block w-full cursor-pointer truncate text-left font-medium after:absolute after:inset-0 after:rounded-box after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-primary"
        data-testid="connector-row-open"
        @click="emit('open', connector)"
      >
        {{ connector.title }}
      </button>
      <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/70">
        <span
          class="min-w-0 truncate"
          data-testid="connector-row-host"
        >
          {{ connector.host }}
        </span>
        <span
          class="badge badge-soft badge-sm"
          :class="STATUS_BADGE_CLASS[status.tone]"
          data-testid="connector-row-status"
        >
          {{ status.label }}
        </span>
        <span
          v-if="connector.createdVia === 'mcp'"
          class="badge badge-soft badge-warning badge-sm"
          data-testid="connector-row-mcp-badge"
        >
          Added by a connected app
        </span>
        <span
          v-if="connector.enabled"
          class="badge badge-soft badge-sm"
          data-testid="connector-row-mode"
        >
          {{ CONNECTOR_TOOL_MODE_LABELS[connector.toolMode] }}
        </span>
        <span
          v-if="isShared"
          data-testid="connector-row-account"
        >
          {{ ORGANIZATION_ACCOUNT_TEXT }}
        </span>
        <span
          v-if="toolsLine"
          data-testid="connector-row-tools"
        >
          {{ toolsLine }}
        </span>
      </div>
      <p
        v-if="refusalText"
        class="mt-1 text-xs text-base-content/70"
        data-testid="connector-row-refusal"
      >
        {{ refusalLine }}
      </p>
      <span
        v-if="requestState === 'requested'"
        class="badge badge-soft badge-warning badge-sm mt-1"
        data-testid="connector-row-requested"
      >
        Requested
      </span>
      <button
        v-else-if="requestState === 'request'"
        type="button"
        class="btn btn-sm hitslop relative z-10 mt-2 min-h-11 sm:min-h-8"
        :aria-label="`Request ${connector.title}`"
        :disabled="isBusy"
        data-testid="connector-row-request"
        @click="emit('request', connector)"
      >
        Request
      </button>
      <p
        v-if="connector.addedByApp"
        class="mt-1 text-xs text-base-content/70"
        data-testid="connector-row-added-by"
      >
        Added by {{ connector.addedByApp }}, not by you in the app
      </p>
    </div>
    <div
      v-if="needsConnect"
      class="flex flex-col items-stretch gap-1 sm:flex-row sm:items-center sm:gap-2"
    >
      <button
        v-if="isUnfinished"
        type="button"
        class="btn btn-sm btn-ghost hitslop relative z-10 min-h-11 sm:min-h-8"
        :disabled="isBusy"
        data-testid="connector-row-remove"
        @click="emit('remove', connector)"
      >
        Remove
      </button>
      <button
        type="button"
        class="btn btn-sm btn-primary hitslop relative z-10 min-h-11 sm:min-h-8"
        :disabled="isBusy"
        data-testid="connector-row-connect"
        @click="emit('connect', connector)"
      >
        {{ connectLabel }}
      </button>
    </div>
    <button
      v-else-if="needsReview"
      type="button"
      class="btn btn-sm hitslop relative z-10 min-h-11 sm:min-h-8"
      :disabled="isBusy"
      data-testid="connector-row-review"
      @click="emit('open', connector)"
    >
      Review
    </button>
    <label
      v-else
      class="relative z-10 flex items-center gap-2 text-sm"
    >
      <span class="sr-only">Use {{ connector.title }} in chats</span>
      <input
        type="checkbox"
        class="toggle toggle-sm"
        :checked="connector.enabled"
        :disabled="isBusy || !canEnable"
        data-testid="connector-row-toggle"
        @change="onToggle"
      >
    </label>
  </li>
</template>

<script setup lang="ts">
import type { ConnectorPageItem } from '#shared/types/connectors.d'
import { CONNECTOR_TOOL_MODE_LABELS } from '#shared/utils/connectors-policy'
import { ORGANIZATION_ACCOUNT_TEXT } from '#shared/utils/organization-connectors'

const STATUS_BADGE_CLASS: Record<ConnectorStatusTone, string> = {
  success: 'badge-success',
  warning: 'badge-warning',
  error: 'badge-error',
  neutral: 'badge-neutral',
}

const props = withDefaults(defineProps<{
  connector: ConnectorPageItem
  isBusy?: boolean
  isSelected?: boolean
  /** Why the organization of the open space does not allow it. */
  refusalText?: string
  /** Whether the person can ask the organization for it, or did. */
  requestState?: 'request' | 'requested' | null
}>(), {
  requestState: null,
  refusalText: '',
  isBusy: false,
  isSelected: false,
})

const emit = defineEmits<{
  open: [connector: ConnectorPageItem]
  connect: [connector: ConnectorPageItem]
  remove: [connector: ConnectorPageItem]
  toggle: [connector: ConnectorPageItem, enabled: boolean]
  request: [connector: ConnectorPageItem]
}>()

const status = computed<ConnectorStatusLabel>(() => {
  return getConnectorStatusLabel(props.connector)
})

const isOfOrganization = computed<boolean>(() => {
  return props.connector.organizationConnectorId !== null
})

const isShared = computed<boolean>(() => {
  return props.connector.authType === 'shared'
})

const isUnfinished = computed<boolean>(() => {
  return !isOfOrganization.value && !isConnectorConnected(props.connector)
})

const connectLabel = computed<string>(() => {
  if (isOfOrganization.value && props.connector.status === 'needs-auth') {
    return 'Sign in'
  }

  return isUnfinished.value ? 'Finish connecting' : 'Connect'
})

const needsConnect = computed<boolean>(() => {
  return !isShared.value && (
    props.connector.status === 'needs-auth'
    || props.connector.consent.state !== 'current'
  )
})

/** The organization reviews the tools of its own connectors. */
const needsReview = computed<boolean>(() => {
  return !isOfOrganization.value && (
    props.connector.status === 'drifted'
    || (!props.connector.enabled && !props.connector.tools.isBaselined)
  )
})

const refusalLine = computed<string>(() => {
  return isOfOrganization.value
    ? `${props.refusalText}.`
    : `${props.refusalText}. It still works in your personal space.`
})

const canEnable = computed<boolean>(() => {
  const { consent, enabled, status } = props.connector

  return enabled
    || (status === 'ready' && (!isShared.value || consent.state === 'current'))
})

const toolsLine = computed<string>(() => {
  const { tools } = props.connector

  if (
    isOfOrganization.value
    || !tools.isBaselined
    || props.connector.status === 'needs-auth'
  ) {
    return ''
  }

  return `${tools.enabled} of ${tools.total} tools on`
})

function onToggle(event: Event) {
  const target = event.target as HTMLInputElement

  emit('toggle', props.connector, target.checked)
  target.checked = props.connector.enabled
}
</script>
