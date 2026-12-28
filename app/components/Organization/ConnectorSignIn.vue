<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-box bg-base-200/60 p-4"
    :data-testid="`organization-connector-sign-in-panel-${connector.id}`"
  >
    <component
      :is="hasChoice ? 'label' : 'div'"
      class="grid gap-1"
    >
      <span class="text-sm font-bold">How people sign in</span>
      <select
        v-if="hasChoice"
        v-model="choice"
        class="select select-sm w-full pointer-coarse:min-h-12 sm:w-80"
        :disabled="editor.isPending.value || !!connector.account"
        data-testid="organization-connector-sign-in-choice"
      >
        <option value="own">Each person signs in</option>
        <option value="shared">Everyone uses one account</option>
      </select>
      <span
        class="text-xs opacity-70"
        data-testid="organization-connector-sign-in-hint"
      >
        {{ choiceHint }}
      </span>
    </component>
    <OrganizationConnectorApp
      v-if="choice === 'own'"
      :connector="connector"
      :editor="editor"
    />
    <template v-else>
      <div
        v-if="problem"
        class="alert alert-warning alert-soft"
        role="status"
        data-testid="organization-connector-account-problem"
      >
        <Icon
          name="lucide:triangle-alert"
          size="18"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>{{ problem }}</span>
      </div>
      <p
        class="text-sm"
        data-testid="organization-connector-account-warning"
      >
        Everyone with access sees everything this account can see, and
        {{ connector.title }} shows the name of this account as the author of
        what they change.
      </p>
      <OrganizationConnectorAccess
        :connector="connector"
        :editor="editor"
        list-place="under People"
      />
      <form
        v-if="isFormOpen"
        class="grid gap-3 sm:max-w-xl"
        novalidate
        data-testid="organization-connector-account-form"
        @submit.prevent="save"
      >
        <ProfileConnectorsHeaderFields
          v-model:kind="kind"
          v-model:name="name"
          v-model:value="value"
          :host="connector.host"
          :is-disabled="editor.isPending.value"
          is-compact
        />
        <p class="text-xs text-base-content/70">
          Use an account made for this, with the fewest permissions your
          people need. Tools that change something start at "always ask".
        </p>
        <p
          class="text-sm"
          data-testid="organization-connector-account-consent-note"
        >
          You agree for {{ organization.name }}, for the chats of everyone who
          uses this connector there. Tell them about it. Each person can turn
          the connector off for themselves, and you withdraw the consent by
          deleting the key.
        </p>
        <ProfileConnectorsConsentText
          v-model:accepted="isConsentAccepted"
          :host="connector.host"
          :issuer-host="null"
          :is-disabled="editor.isPending.value"
        />
        <div class="flex flex-wrap gap-3">
          <UiButton
            type="submit"
            :text="connector.account ? 'Replace key' : 'Save key'"
            size="sm"
            normal-case
            class="hitslop pointer-coarse:min-h-12"
            :disabled="!canSave"
            data-testid="organization-connector-account-save"
          />
          <UiButton
            v-if="connector.account"
            text="Cancel"
            size="sm"
            mode="default"
            ghost
            normal-case
            class="hitslop pointer-coarse:min-h-12"
            :disabled="editor.isPending.value"
            data-testid="organization-connector-account-cancel"
            @click="closeForm"
          />
        </div>
      </form>
      <div
        v-else
        class="flex flex-wrap gap-3"
      >
        <UiButton
          text="Replace key"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          :disabled="editor.isPending.value"
          data-testid="organization-connector-account-replace"
          @click="isReplacing = true"
        />
        <UiCountdownButton
          text="Delete key"
          :action-text="`Deleting the key of ${connector.title}`"
          size="sm"
          outline
          class="hitslop pointer-coarse:min-h-12"
          :disabled="editor.isPending.value"
          data-testid="organization-connector-account-delete"
          @confirm="deleteKey"
        />
      </div>
    </template>
    <OrganizationConnectorGateway
      v-if="connector.canHaveGateway || connector.gatewayHeaderNames.length"
      :connector="connector"
      :editor="editor"
    />
  </div>
</template>

<script setup lang="ts">
import type {
  OrganizationConnectorAccountState,
  OrganizationConnectorItem,
} from '#shared/types/organization-connectors.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { resolveHeaderAuthDefault } from '#shared/utils/connectors-auth'
import type { ConnectorHeaderAuthKind } from '#shared/utils/connectors-auth'
import { CONNECTOR_CONSENT_VERSION } from '#shared/utils/connectors-policy'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'
import { findConnectorPreset } from '~~/config/connectors-catalog'

const PROBLEMS: Record<OrganizationConnectorAccountState, string> = {
  'ready': '',
  'rejected': 'The service does not accept this key any more, so nobody can '
    + 'use the connector. Replace the key.',
  'consent-outdated': 'The consent text changed, so nobody can use the '
    + 'connector. Agree to the new text and save a key again.',
}

const props = defineProps<{
  connector: OrganizationConnectorItem
  editor: OrganizationConnectorsEditor
  organization: OrganizationDetail
}>()

const choice = shallowRef<'own' | 'shared'>(
  props.connector.account ? 'shared' : 'own',
)
const isReplacing = shallowRef<boolean>(false)
const isConsentAccepted = shallowRef<boolean>(false)
const kind = shallowRef<ConnectorHeaderAuthKind>('bearer')
const name = shallowRef<string>('')
const value = shallowRef<string>('')

const isFormOpen = computed<boolean>(() => {
  return !props.connector.account || isReplacing.value
})

/** Another owner or admin can save or delete the key while this is open. */
watch(() => !!props.connector.account, (isShared) => {
  choice.value = isShared ? 'shared' : 'own'
  closeForm()
})

const problem = computed<string>(() => {
  return props.connector.account ? PROBLEMS[props.connector.account] : ''
})

/** Some services allow only a sign-in of each person. */
const hasChoice = computed<boolean>(() => {
  return props.connector.canShareAccount || props.connector.account !== null
})

const choiceHint = computed<string>(() => {
  if (props.connector.account) {
    return 'Delete the key to let each person sign in again.'
  }

  return choice.value === 'own'
    ? 'Everyone works with their own account and sees only what it can see.'
    : 'You add one key and nobody has to sign in. The sign-ins that members '
      + `have now are deleted${
        props.connector.app ? ', and so is the app of your organization' : ''
      }.`
})

const draft = computed<ConnectorHeaderDraft>(() => {
  return { kind: kind.value, name: name.value, value: value.value }
})

const canSave = computed<boolean>(() => {
  return !props.editor.isPending.value
    && isConsentAccepted.value
    && isHeaderAuthComplete(draft.value)
})

function resetForm() {
  const { presetId } = props.connector
  const headerName = presetId
    ? findConnectorPreset(presetId)?.headerName
    : null
  const fallback = resolveHeaderAuthDefault(headerName ? [headerName] : [])

  kind.value = fallback.kind
  name.value = fallback.name
  value.value = ''
  isConsentAccepted.value = false
}

function closeForm() {
  isReplacing.value = false
  resetForm()
}

async function save() {
  if (!canSave.value) {
    return
  }

  const { account, id, title } = props.connector
  const isSaved = await props.editor.change(
    `/${id}/account`,
    'PUT',
    'The key was not saved',
    {
      auth: toHeaderAuthInput(draft.value),
      consent: {
        accepted: true,
        version: CONNECTOR_CONSENT_VERSION,
        issuerHost: null,
      },
    },
  )

  if (!isSaved) {
    return
  }

  closeForm()
  useSuccessMessage(
    account
      ? `The key of ${title} is replaced`
      : `Everyone uses one account for ${title}`,
    account ? undefined : 'Check its tools next.',
  )
}

async function deleteKey() {
  const { id, title } = props.connector

  if (await props.editor.change(
    `/${id}/account`,
    'DELETE',
    'The key was not deleted',
  )) {
    choice.value = 'own'
    useSuccessMessage(
      `The key of ${title} is deleted`,
      'Delete it at the service too. Each person signs in now.',
    )
  }
}

resetForm()
</script>
