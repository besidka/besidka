<template>
  <li
    class="grid grid-cols-[minmax(0,1fr)] gap-3 py-4 first:pt-0 last:pb-0"
    :data-testid="`organization-connector-${connector.id}`"
  >
    <div class="flex items-start gap-3">
      <ProfileConnectorsAvatar
        :title="connector.title"
        :preset-id="connector.presetId"
        class="mt-1"
      />
      <label
        class="flex min-w-0 grow cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
      >
        <span class="grid min-w-0 gap-1">
          <span class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 font-bold wrap-anywhere">
              {{ connector.title }}
            </span>
            <span
              v-if="connector.isBlocked"
              class="badge badge-soft badge-error badge-sm"
              :data-testid="`organization-connector-blocked-${connector.id}`"
            >
              Address blocked
            </span>
            <span
              v-if="connector.hasNewTools || !toolCount"
              class="badge badge-soft badge-warning badge-sm"
              :data-testid="`organization-connector-review-${connector.id}`"
            >
              Tools to review
            </span>
            <span
              v-if="accountBadge"
              class="badge badge-soft badge-error badge-sm"
              :data-testid="`organization-connector-account-${connector.id}`"
            >
              {{ accountBadge }}
            </span>
            <span
              v-if="isConnectorAppMissing(connector)"
              class="badge badge-soft badge-warning badge-sm"
              :data-testid="`organization-connector-app-${connector.id}`"
            >
              Needs your app
            </span>
          </span>
          <span class="text-sm wrap-anywhere text-base-content/70">
            {{ connector.host }}
          </span>
          <span
            class="text-sm text-base-content/70"
            :data-testid="`organization-connector-summary-${connector.id}`"
          >
            {{ summary }}
          </span>
          <span
            class="text-sm text-base-content/70 tabular-nums"
            :data-testid="`organization-connector-usage-${connector.id}`"
          >
            {{ usage }}
          </span>
        </span>
        <input
          type="checkbox"
          class="toggle mt-1 shrink-0"
          :aria-label="`Members can use ${connector.title}`"
          :checked="connector.isEnabled"
          :disabled="isLocked"
          :data-testid="`organization-connector-toggle-${connector.id}`"
          @change="onToggle"
        >
      </label>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <UiButton
        v-for="panel in PANELS"
        :key="panel.id"
        :text="panel.label"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :aria-expanded="openPanel === panel.id"
        :aria-label="`${panel.label} of ${connector.title}`"
        :disabled="isLocked"
        :data-testid="`organization-connector-${panel.id}-${connector.id}`"
        @click="emit('panel', panel.id)"
      />
      <UiCountdownButton
        text="Delete"
        :action-text="`Deleting ${connector.title}, its rules${
          connector.account ? ', its key' : connector.app ? ', your app' : ''
        }${
          connector.gatewayHeaderNames.length ? ', its gateway headers' : ''
        } and sign-ins`"
        size="sm"
        outline
        class="hitslop pointer-coarse:min-h-12"
        :disabled="isLocked"
        :data-testid="`organization-connector-delete-${connector.id}`"
        @confirm="deleteConnector"
      />
    </div>
    <OrganizationConnectorTools
      v-if="openPanel === 'tools'"
      :organization="organization"
      :connector="connector"
      :editor="editor"
    />
    <OrganizationConnectorSignIn
      v-else-if="openPanel === 'sign-in'"
      :organization="organization"
      :connector="connector"
      :editor="editor"
    />
    <OrganizationConnectorPeople
      v-else-if="openPanel === 'people'"
      :connector="connector"
      :editor="editor"
    />
  </li>
</template>
<script setup lang="ts">
import type { OrganizationConnectorItem } from '#shared/types/organization-connectors.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { ORGANIZATION_CONNECTOR_CALLS_DAYS } from '#shared/utils/organization-connectors'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'
import type { OrganizationConnectorPanel } from '~/components/Organization/ConnectorsCard.vue'

const PANELS: readonly { id: OrganizationConnectorPanel, label: string }[] = [
  { id: 'tools', label: 'Tools' },
  { id: 'people', label: 'People' },
  { id: 'sign-in', label: 'Sign-in' },
]

const props = defineProps<{
  connector: OrganizationConnectorItem
  editor: OrganizationConnectorsEditor
  organization: OrganizationDetail
  canChange: boolean
  openPanel: OrganizationConnectorPanel | null
}>()

const emit = defineEmits<{
  panel: [panel: OrganizationConnectorPanel]
}>()

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.canChange
})

const accountBadge = computed<string>(() => {
  switch (props.connector.account) {
    case 'rejected':
      return 'Key not accepted'
    case 'consent-outdated':
      return 'Needs your consent'
    default:
      return props.connector.app?.isRejected ? 'App not accepted' : ''
  }
})

const toolCount = computed<number>(() => {
  const { allow, ask, off } = props.connector.tools

  return allow + ask + off
})

const summary = computed<string>(() => {
  const { access, people, tools } = props.connector
  const who = access === 'everyone'
    ? 'Everyone'
    : `${people} chosen ${people === 1 ? 'person' : 'people'}`

  return toolCount.value
    ? `${who}. Tools: ${tools.allow} allowed, ${tools.ask} always ask, `
    + `${tools.off} off.`
    : `${who}. All tools are off until you review them.`
})

const usage = computed<string>(() => {
  const { account, connectedMembers, recentCalls } = props.connector
  const calls = `${recentCalls.toLocaleString('en-US')} ${
    recentCalls === 1 ? 'call' : 'calls'
  } in the last ${ORGANIZATION_CONNECTOR_CALLS_DAYS} days.`

  return account
    ? `One account for everyone. ${calls}`
    : `${connectedMembers.toLocaleString('en-US')} ${
      connectedMembers === 1 ? 'member' : 'members'
    } signed in. ${calls}`
})

async function onToggle(event: Event) {
  const input = event.target as HTMLInputElement
  const isEnabled = input.checked
  const isSaved = await props.editor.change(
    `/${props.connector.id}`,
    'PUT',
    'The connector was not changed',
    { isEnabled },
  )

  input.checked = props.connector.isEnabled

  if (isSaved) {
    useSuccessMessage(
      `${props.connector.title} is ${isEnabled ? 'on' : 'off'} for members`,
    )
  }
}

async function deleteConnector() {
  const { account, app, id, title } = props.connector

  if (await props.editor.change(
    `/${id}`,
    'DELETE',
    'The connector was not deleted',
  )) {
    useSuccessMessage(
      `${title} is deleted from the list`,
      account
        ? 'Its key is deleted here. Delete it at the service too.'
        : `The sign-ins of its members are deleted too.${
          app ? ' Delete your app at the service.' : ''
        }`,
    )
  }
}
</script>
