<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-4"
    data-testid="organization-google-client"
  >
    <dl
      v-if="google.client"
      class="grid gap-2 text-sm"
      data-testid="organization-google-client-details"
    >
      <div class="grid gap-0.5">
        <dt class="text-xs text-base-content/70">Client ID</dt>
        <dd class="wrap-anywhere">{{ google.client.clientId }}</dd>
      </div>
      <div class="grid gap-0.5">
        <dt class="text-xs text-base-content/70">Connected members</dt>
        <dd
          class="tabular-nums"
          data-testid="organization-google-members"
        >
          {{ google.client.connectedMembers }}
        </dd>
      </div>
    </dl>
    <div
      v-if="!isOpen"
      class="flex flex-wrap gap-3"
    >
      <UiButton
        :text="google.client ? 'Replace client' : 'Add your Google client'"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :disabled="isDisabled"
        data-testid="organization-google-client-open"
        @click="open"
      />
      <UiCountdownButton
        v-if="google.client"
        text="Delete client"
        :action-text="`Deleting the Google client, its rules${
          google.client.connectedMembers ? ' and the sign-ins of members' : ''
        }`"
        size="sm"
        outline
        class="hitslop pointer-coarse:min-h-12"
        :disabled="isDisabled"
        data-testid="organization-google-client-delete"
        @confirm="deleteClient"
      />
    </div>
    <form
      v-else
      class="grid grid-cols-[minmax(0,1fr)] gap-4 sm:max-w-xl"
      novalidate
      data-testid="organization-google-client-form"
      @submit.prevent="save"
    >
      <ol
        class="grid list-decimal gap-3 ps-5 text-sm"
        data-testid="organization-google-client-steps"
      >
        <li>
          <a
            v-bind="EXTERNAL_LINK"
            :href="GOOGLE_CLOUD_CONSOLE_LINKS.createProject.url"
          >Create a project</a>
          in Google Cloud, under the Google Workspace organization of your
          company.
        </li>
        <li>
          Turn on the API of each service you want:
          <template
            v-for="(api, index) in APIS"
            :key="api.url"
          >
            <template v-if="index">, </template>
            <a
              v-bind="EXTERNAL_LINK"
              :href="api.url"
            >{{ api.label }}</a>
          </template>.
        </li>
        <li data-testid="organization-google-client-audience">
          Set up
          <a
            v-bind="EXTERNAL_LINK"
            :href="GOOGLE_CLOUD_CONSOLE_LINKS.branding.url"
          >the consent screen</a>
          and choose the audience <strong>Internal</strong>. Then only
          accounts of your Google Workspace can connect, and Google does not
          review the client.
          <details
            class="mt-2 rounded-box border border-base-content/10"
            data-testid="organization-google-client-external"
          >
            <summary class="cursor-pointer px-3 py-2 pointer-coarse:py-3.5">
              No Google Workspace?
            </summary>
            <p class="px-3 pb-3 text-xs text-base-content/70">
              Choose External, then press Publish app on the
              <a
                v-bind="EXTERNAL_LINK"
                :href="GOOGLE_CLOUD_CONSOLE_LINKS.audience.url"
              >Audience page</a>.
              While the app stays in Testing, Google ends every connection
              after 7 days. Google shows each member a warning that it has
              not verified the app, and lets at most 100 people in total
              connect through the project. That number never goes down.
            </p>
          </details>
        </li>
        <li>
          Add these scopes on the
          <a
            v-bind="EXTERNAL_LINK"
            :href="GOOGLE_CLOUD_CONSOLE_LINKS.dataAccess.url"
          >Data access page</a>,
          for the services you want.
          <ul
            class="mt-2 grid gap-2"
            data-testid="organization-google-client-scopes"
          >
            <li
              v-for="group in scopeGroups"
              :key="group.capability"
              class="grid gap-0.5"
            >
              <span class="text-xs text-base-content/70">
                {{ group.label }}
              </span>
              <code
                v-for="scope in group.scopes"
                :key="scope"
                class="text-xs break-all"
              >{{ scope }}</code>
            </li>
          </ul>
        </li>
        <li>
          <a
            v-bind="EXTERNAL_LINK"
            :href="GOOGLE_CLOUD_CONSOLE_LINKS.clients.url"
          >Create a client</a>
          of the type Web application, with this redirect address.
        </li>
        <li>
          If your Google Workspace limits which apps people can use, a
          Workspace admin also has to trust this client, in the
          <a
            v-bind="EXTERNAL_LINK"
            :href="GOOGLE_WORKSPACE_APP_ACCESS_URL"
          >Admin console</a>
          under API controls.
        </li>
      </ol>
      <div class="grid gap-1">
        <span class="text-sm font-bold">Redirect address</span>
        <div class="flex items-center gap-3">
          <code
            class="min-w-0 flex-1 rounded-box bg-base-100 px-3 py-2 text-xs
              break-all"
            data-testid="organization-google-client-redirect"
          >{{ google.redirectUri }}</code>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-circle hitslop"
            aria-label="Copy the redirect address"
            data-testid="organization-google-client-copy"
            @click="copyRedirectUri"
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
          :maxlength="GOOGLE_OAUTH_CLIENT_ID_MAX_LENGTH"
          class="input input-sm w-full pointer-coarse:min-h-12"
          :aria-describedby="`${id}-client-id-help`"
          :disabled="isDisabled"
          data-testid="organization-google-client-id"
        >
        <p
          :id="`${id}-client-id-help`"
          class="text-xs text-base-content/70"
        >
          It ends with .apps.googleusercontent.com.
        </p>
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
            :maxlength="GOOGLE_OAUTH_CLIENT_SECRET_MAX_LENGTH"
            :aria-describedby="`${id}-client-secret-help`"
            :disabled="isDisabled"
            data-testid="organization-google-client-secret"
          >
          <UiFormPasteButton
            :disabled="isDisabled"
            @paste="clientSecret = $event"
          />
        </label>
        <p
          :id="`${id}-client-secret-help`"
          class="text-xs text-base-content/70"
        >
          Stored encrypted and sent only to Google. Besidka never shows it
          again.
        </p>
      </div>
      <p
        v-if="google.client"
        class="text-sm"
        data-testid="organization-google-client-warning"
      >
        Saving ends the Google connection of every member, also when you save
        the same client again. Each person connects again. The services and
        tools stay as they are.
      </p>
      <div class="flex flex-wrap gap-3">
        <UiButton
          type="submit"
          :text="google.client ? 'Replace client' : 'Save client'"
          size="sm"
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          :disabled="!canSave"
          data-testid="organization-google-client-save"
        />
        <UiButton
          text="Cancel"
          size="sm"
          mode="default"
          ghost
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          :disabled="editor.isPending.value"
          data-testid="organization-google-client-cancel"
          @click="close"
        />
      </div>
    </form>
  </div>
</template>
<script setup lang="ts">
import type { OrganizationGooglePayload } from '#shared/types/organization-google.d'
import type { OrganizationGoogleEditor } from '~/composables/organization-google'
import {
  GOOGLE_OAUTH_CLIENT_ID_MAX_LENGTH,
  GOOGLE_OAUTH_CLIENT_SECRET_MAX_LENGTH,
  isGoogleOAuthClientId,
  isGoogleOAuthClientSecret,
} from '#shared/utils/google-byo'
import {
  GOOGLE_BYO_GUIDE_APIS,
  GOOGLE_CLOUD_CONSOLE_LINKS,
  getGoogleByoGuideScopeGroups,
} from '#shared/utils/google-byo-guide'

const GOOGLE_WORKSPACE_APP_ACCESS_URL = 'https://admin.google.com/ac/owl'

const EXTERNAL_LINK = {
  target: '_blank',
  rel: 'noopener noreferrer',
  class: 'link',
} as const

/** The tools that change a Doc or a Sheet in place do not work here. */
const APIS = GOOGLE_BYO_GUIDE_APIS.filter(({ label }) => {
  return !['Google Docs API', 'Google Sheets API'].includes(label)
})

const props = defineProps<{
  editor: OrganizationGoogleEditor
  google: OrganizationGooglePayload
  isLocked: boolean
}>()

const { copy } = useClipboard({ legacy: true })
const id = useId()
const scopeGroups = getGoogleByoGuideScopeGroups()
const isOpen = shallowRef<boolean>(false)
const clientId = shallowRef<string>('')
const clientSecret = shallowRef<string>('')

const isDisabled = computed<boolean>(() => {
  return props.isLocked || props.editor.isPending.value
})

const canSave = computed<boolean>(() => {
  return !isDisabled.value
    && isGoogleOAuthClientId(clientId.value.trim())
    && isGoogleOAuthClientSecret(clientSecret.value.trim())
})

function close() {
  isOpen.value = false
  clientId.value = ''
  clientSecret.value = ''
}

function open() {
  clientId.value = props.google.client?.clientId ?? ''
  isOpen.value = true
}

async function copyRedirectUri() {
  await copy(props.google.redirectUri)
  useSuccessMessage('The redirect address is copied')
}

async function save() {
  if (!canSave.value) {
    return
  }

  const isReplaced = !!props.google.client
  const isSaved = await props.editor.change(
    '/client',
    'PUT',
    'The Google client was not saved',
    {
      clientId: clientId.value.trim(),
      clientSecret: clientSecret.value.trim(),
    },
  )

  if (!isSaved) {
    return
  }

  close()

  if (isReplaced) {
    useSuccessMessage(
      'The Google client is replaced',
      'Each member connects again.',
    )

    return
  }

  useSuccessMessage(
    'The Google client is saved',
    'Turn on the services next, then connect your own account to check it.',
  )
}

async function deleteClient() {
  if (await props.editor.change(
    '/client',
    'DELETE',
    'The Google client was not deleted',
  )) {
    useSuccessMessage(
      'The Google client is deleted from Besidka',
      'Delete it in Google Cloud too, that ends all of its access.',
    )
  }
}
</script>
