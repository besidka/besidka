<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-4"
    :data-testid="`organization-connector-app-block-${connector.id}`"
  >
    <div
      v-if="problem"
      class="alert alert-warning alert-soft"
      role="status"
      data-testid="organization-connector-app-problem"
    >
      <Icon
        name="lucide:triangle-alert"
        size="18"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>{{ problem }}</span>
    </div>
    <div class="grid gap-1">
      <h3 class="text-sm font-bold">Your organization's own app</h3>
      <p class="text-xs text-base-content/70">
        {{ intro }}
      </p>
    </div>
    <dl
      v-if="connector.app"
      class="grid gap-2 text-sm"
      data-testid="organization-connector-app-details"
    >
      <div
        v-for="detail in details"
        :key="detail.name"
        class="grid gap-0.5"
      >
        <dt class="text-xs text-base-content/70">{{ detail.name }}</dt>
        <dd class="wrap-anywhere">{{ detail.value }}</dd>
      </div>
    </dl>
    <div
      v-if="!isOpen"
      class="flex flex-wrap gap-3"
    >
      <UiButton
        :text="connector.app ? 'Replace app' : 'Add your app'"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :disabled="editor.isPending.value"
        data-testid="organization-connector-app-open"
        @click="open"
      />
      <UiCountdownButton
        v-if="connector.app"
        text="Delete app"
        :action-text="`Deleting your app for ${connector.title}${
          connector.connectedMembers ? ' and the sign-ins of members' : ''}`"
        size="sm"
        outline
        class="hitslop pointer-coarse:min-h-12"
        :disabled="editor.isPending.value"
        data-testid="organization-connector-app-delete"
        @confirm="deleteApp"
      />
    </div>
    <div
      v-else-if="loadError"
      class="grid gap-3 text-sm"
      role="alert"
      data-testid="organization-connector-app-error"
    >
      <div class="grid gap-1">
        <p class="font-bold wrap-anywhere">{{ loadError.message }}</p>
        <p>{{ [loadError.why, loadError.fix].filter(Boolean).join('. ') }}</p>
      </div>
      <div class="flex flex-wrap gap-3">
        <UiButton
          v-if="loadError.code !== 'CONNECTOR_ORGANIZATION_APP_UNSUPPORTED'"
          text="Try again"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          data-testid="organization-connector-app-retry"
          @click="open"
        />
        <UiButton
          text="Cancel"
          size="sm"
          mode="default"
          ghost
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          @click="close"
        />
      </div>
    </div>
    <div
      v-else-if="!setup"
      class="grid gap-2"
      aria-hidden="true"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <form
      v-else
      class="grid grid-cols-[minmax(0,1fr)] gap-4 sm:max-w-xl"
      novalidate
      data-testid="organization-connector-app-form"
      @submit.prevent="save"
    >
      <ol
        class="grid list-decimal gap-2 ps-5 text-sm"
        data-testid="organization-connector-app-steps"
      >
        <li
          v-for="step in steps"
          :key="step.text"
          class="wrap-anywhere"
        >
          {{ step.text }}
          <a
            v-if="step.link"
            :href="step.link.url"
            target="_blank"
            rel="noopener noreferrer"
            class="link"
            :data-testid="`organization-connector-app-link-${step.link.id}`"
          >{{ step.link.text }}</a>
        </li>
      </ol>
      <div class="grid gap-1">
        <span class="text-sm font-bold">Redirect address</span>
        <div class="flex items-center gap-3">
          <code
            class="min-w-0 flex-1 rounded-box bg-base-100 px-3 py-2 text-xs
              break-all"
            data-testid="organization-connector-app-redirect"
          >{{ setup.redirectUrl }}</code>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-circle hitslop"
            aria-label="Copy the redirect address"
            data-testid="organization-connector-app-copy"
            @click="copyRedirectUrl"
          >
            <Icon
              name="lucide:copy"
              size="16"
            />
          </button>
        </div>
      </div>
      <div class="grid gap-1">
        <label
          :for="`${id}-client-id`"
          class="text-sm font-bold"
        >
          Client ID
        </label>
        <input
          :id="`${id}-client-id`"
          v-model="clientId"
          type="text"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :maxlength="MAX_CONNECTOR_APP_CLIENT_ID_LENGTH"
          class="input input-sm w-full pointer-coarse:min-h-12"
          :disabled="editor.isPending.value"
          data-testid="organization-connector-app-client-id"
        >
      </div>
      <div class="grid gap-1">
        <label
          :for="`${id}-client-secret`"
          class="text-sm font-bold"
        >
          Client secret
        </label>
        <label class="input input-sm w-full pointer-coarse:min-h-12">
          <input
            :id="`${id}-client-secret`"
            v-model="clientSecret"
            type="password"
            autocomplete="new-password"
            class="grow"
            :maxlength="MAX_CONNECTOR_APP_SECRET_LENGTH"
            :aria-describedby="`${id}-client-secret-help`"
            :disabled="editor.isPending.value"
            data-testid="organization-connector-app-client-secret"
          >
          <UiFormPasteButton
            :disabled="editor.isPending.value"
            @paste="clientSecret = $event"
          />
        </label>
        <p
          :id="`${id}-client-secret-help`"
          class="text-xs text-base-content/70"
          data-testid="organization-connector-app-secret-help"
        >
          Stored encrypted and sent only to {{ tokenHost }}. Besidka never
          shows it again.
        </p>
      </div>
      <div class="grid gap-1">
        <label
          :for="`${id}-scopes`"
          class="text-sm font-bold"
        >
          Permissions (scopes)
        </label>
        <textarea
          :id="`${id}-scopes`"
          v-model="scopes"
          rows="4"
          autocapitalize="off"
          spellcheck="false"
          :maxlength="CONNECTOR_SCOPE_MAX_LENGTH"
          class="textarea textarea-sm w-full font-mono text-xs"
          :aria-describedby="`${id}-scopes-help`"
          :disabled="editor.isPending.value"
          data-testid="organization-connector-app-scopes"
        />
        <p
          :id="`${id}-scopes-help`"
          class="text-xs text-base-content/70"
          data-testid="organization-connector-app-scopes-help"
        >
          {{ scopesHelp }}
        </p>
      </div>
      <p
        v-if="connector.app || connector.connectedMembers"
        class="text-sm"
        data-testid="organization-connector-app-warning"
      >
        Saving ends every sign-in that members have now. Each person signs in
        again.
      </p>
      <div class="flex flex-wrap gap-3">
        <UiButton
          type="submit"
          :text="connector.app ? 'Replace app' : 'Save app'"
          size="sm"
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          :disabled="!canSave"
          data-testid="organization-connector-app-save"
        />
        <UiButton
          text="Cancel"
          size="sm"
          mode="default"
          ghost
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          :disabled="editor.isPending.value"
          data-testid="organization-connector-app-cancel"
          @click="close"
        />
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import type {
  OrganizationConnectorAppSetup,
  OrganizationConnectorItem,
} from '#shared/types/organization-connectors.d'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'
import { parseError } from 'evlog'
import { CONNECTOR_SCOPE_MAX_LENGTH } from '#shared/utils/connectors-policy'
import {
  CONNECTOR_APP_FIELD_PATTERN,
  CONNECTOR_APP_SCOPES_PATTERN,
  MAX_CONNECTOR_APP_CLIENT_ID_LENGTH,
  MAX_CONNECTOR_APP_SECRET_LENGTH,
} from '#shared/utils/organization-connectors'
import { findConnectorAppService } from '~~/config/connector-apps'

const props = defineProps<{
  connector: OrganizationConnectorItem
  editor: OrganizationConnectorsEditor
}>()

const { copy } = useClipboard({ legacy: true })
const id = useId()

const isOpen = shallowRef<boolean>(false)
const setup = shallowRef<OrganizationConnectorAppSetup | null>(null)
const loadError = shallowRef<ReturnType<typeof parseError> | null>(null)
const clientId = shallowRef<string>('')
const clientSecret = shallowRef<string>('')
const scopes = shallowRef<string>('')
let latestLoad = 0

const service = computed(() => findConnectorAppService(props.connector.host))

const problem = computed<string>(() => {
  const { app, title } = props.connector

  if (app?.isRejected) {
    return `${title} does not accept this app any more, so members cannot `
      + 'sign in. Replace the app.'
  }

  return isConnectorAppMissing(props.connector)
    ? `${title} lets people sign in only through an app of their own `
    + 'company. Nobody can sign in until you add yours.'
    : ''
})

const intro = computed<string>(() => {
  if (props.connector.app) {
    return 'Members sign in through this app, and only through it.'
  }

  const benefit = 'Members sign in through it. Your company decides what it '
    + 'can do and can end it there.'

  return service.value?.isAppRequired
    ? `Register an app at ${props.connector.title}. ${benefit}`
    : `Optional. Register an app at ${props.connector.title}. ${benefit}`
})

const details = computed<{ name: string, value: string }[]>(() => {
  const { app } = props.connector

  return app
    ? [
      { name: 'Client ID', value: app.clientId },
      { name: 'The client secret goes only to', value: app.tokenHost },
      {
        name: 'Permissions (scopes)',
        value: app.scopes || 'None asked for, the app itself decides',
      },
    ]
    : []
})

const tokenHost = computed<string>(() => {
  return setup.value ? new URL(setup.value.tokenEndpoint).host : ''
})

const scopeList = computed<string[]>(() => {
  return scopes.value.split(/[\s,]+/).filter(Boolean)
})

const steps = computed<ConnectorAppStep[]>(() => {
  return getConnectorAppSteps(service.value?.id ?? null, {
    redirectUrl: setup.value?.redirectUrl ?? '',
    scopes: scopeList.value,
  })
})

const scopesHelp = computed<string>(() => {
  if (service.value?.id === 'github') {
    return 'Leave this empty for a GitHub App: its permissions decide. An '
      + 'OAuth App needs scopes here, and "repo" also lets people change code.'
  }

  const suggested = setup.value?.suggestedScopes ?? []

  if (!suggested.length) {
    return 'With a space between them. Start with those that only read. Leave '
      + 'this empty if the service sets them in the app.'
  }

  return scopeList.value.every(scope => suggested.includes(scope))
    ? 'These only read. Add others if people also need to change something, '
    + 'and give the app the same ones.'
    : 'Some of these may let people change something. Give the app the same '
      + 'ones.'
})

const canSave = computed<boolean>(() => {
  return !props.editor.isPending.value
    && CONNECTOR_APP_FIELD_PATTERN.test(clientId.value.trim())
    && CONNECTOR_APP_FIELD_PATTERN.test(clientSecret.value.trim())
    && CONNECTOR_APP_SCOPES_PATTERN.test(scopes.value)
})

function close() {
  latestLoad += 1
  isOpen.value = false
  setup.value = null
  loadError.value = null
  clientId.value = ''
  clientSecret.value = ''
  scopes.value = ''
}

/** Asks the service where its sign-in is, each time the form opens. */
async function open() {
  close()
  isOpen.value = true

  const load = latestLoad

  try {
    const loaded: OrganizationConnectorAppSetup = await $fetch(
      `${props.editor.path}/${props.connector.id}/app/discover` as string,
      { method: 'POST' },
    )

    if (load !== latestLoad) {
      return
    }

    setup.value = loaded
    clientId.value = props.connector.app?.clientId ?? ''
    scopes.value = props.connector.app?.scopes
      ?? loaded.suggestedScopes.join(' ')
  } catch (exception) {
    if (load === latestLoad) {
      loadError.value = parseError(exception)
    }
  }
}

async function copyRedirectUrl() {
  await copy(setup.value?.redirectUrl ?? '')
  useSuccessMessage('The redirect address is copied')
}

async function save() {
  if (!canSave.value || !setup.value) {
    return
  }

  const { app, id: connectorId, title } = props.connector
  const isSaved = await props.editor.change(
    `/${connectorId}/app`,
    'PUT',
    'The app was not saved',
    {
      clientId: clientId.value.trim(),
      clientSecret: clientSecret.value.trim(),
      scopes: scopes.value.trim(),
      tokenEndpoint: setup.value.tokenEndpoint,
    },
  )

  if (!isSaved) {
    return
  }

  close()
  useSuccessMessage(
    app
      ? `Your app for ${title} is replaced`
      : `Members sign in to ${title} through your app now`,
    'Sign in yourself first to check it and to review the tools.',
  )
}

async function deleteApp() {
  const { id: connectorId, title } = props.connector

  if (await props.editor.change(
    `/${connectorId}/app`,
    'DELETE',
    'The app was not deleted',
  )) {
    useSuccessMessage(
      `Your app for ${title} is deleted from Besidka`,
      'Delete it at the service too, that ends all of its access.',
    )
  }
}
</script>
