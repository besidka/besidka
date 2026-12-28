<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-4"
    :data-testid="`organization-connector-gateway-block-${connector.id}`"
  >
    <div class="grid gap-1">
      <h3 class="text-sm font-bold">Gateway in front of the server</h3>
      <p class="text-xs text-base-content/70">
        {{ hasGateway
          ? 'Every request to this server has these headers, next to the '
            + 'sign-in of each person.'
          : 'Optional. Add the headers that a gateway of your company, such '
            + 'as Cloudflare Access, needs to let Besidka through.' }}
      </p>
    </div>
    <dl
      v-if="hasGateway"
      class="grid gap-2 text-sm"
      data-testid="organization-connector-gateway-details"
    >
      <div class="grid gap-0.5">
        <dt class="text-xs text-base-content/70">Headers</dt>
        <dd class="wrap-anywhere">
          {{ connector.gatewayHeaderNames.join(', ') }}
        </dd>
      </div>
      <div class="grid gap-0.5">
        <dt class="text-xs text-base-content/70">They go only to</dt>
        <dd class="wrap-anywhere">{{ connector.host }}</dd>
      </div>
    </dl>
    <div
      v-if="!isOpen"
      class="flex flex-wrap gap-3"
    >
      <UiButton
        :text="hasGateway ? 'Replace headers' : 'Add headers'"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :disabled="editor.isPending.value"
        data-testid="organization-connector-gateway-open"
        @click="open"
      />
      <UiCountdownButton
        v-if="hasGateway"
        text="Delete headers"
        :action-text="`Deleting the gateway headers of ${connector.title}`"
        size="sm"
        outline
        class="hitslop pointer-coarse:min-h-12"
        :disabled="editor.isPending.value"
        data-testid="organization-connector-gateway-delete"
        @confirm="deleteHeaders"
      />
    </div>
    <form
      v-else
      class="grid grid-cols-[minmax(0,1fr)] gap-4 sm:max-w-xl"
      novalidate
      data-testid="organization-connector-gateway-form"
      @submit.prevent="save"
    >
      <ol
        class="grid list-decimal gap-2 ps-5 text-sm"
        data-testid="organization-connector-gateway-steps"
      >
        <li class="wrap-anywhere">
          In Cloudflare, open Zero Trust, Access controls, Service
          credentials, and create a service token.
          <a
            :href="SERVICE_TOKEN_GUIDE_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="link"
          >How service tokens work</a>
        </li>
        <li class="wrap-anywhere">
          In the Access application of {{ connector.host }}, add a policy with
          the action Service Auth that includes this token.
        </li>
        <li class="wrap-anywhere">
          Paste the client ID and the client secret below. For another
          gateway, use the header names that it asks for.
        </li>
      </ol>
      <fieldset
        v-for="(header, index) in headers"
        :key="index"
        class="grid grid-cols-[minmax(0,1fr)] gap-3"
        :disabled="editor.isPending.value"
      >
        <legend class="sr-only">Header {{ index + 1 }}</legend>
        <div class="grid gap-1">
          <label
            :for="`${id}-name-${index}`"
            class="text-sm font-bold"
          >
            {{ index ? 'Second header name (optional)' : 'Header name' }}
          </label>
          <input
            :id="`${id}-name-${index}`"
            v-model="header.name"
            type="text"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            maxlength="64"
            class="input input-sm w-full pointer-coarse:min-h-12"
            :data-testid="`organization-connector-gateway-name-${index}`"
          >
        </div>
        <div class="grid gap-1">
          <label
            :for="`${id}-value-${index}`"
            class="text-sm font-bold"
          >
            {{ index ? 'Second value' : 'Value' }}
          </label>
          <label class="input input-sm w-full pointer-coarse:min-h-12">
            <input
              :id="`${id}-value-${index}`"
              v-model="header.value"
              type="password"
              autocomplete="new-password"
              class="grow"
              :maxlength="CONNECTOR_HEADER_VALUE_MAX_BYTES"
              :aria-describedby="`${id}-help`"
              :data-testid="`organization-connector-gateway-value-${index}`"
            >
            <UiFormPasteButton
              :disabled="editor.isPending.value"
              @paste="header.value = $event"
            />
          </label>
        </div>
      </fieldset>
      <p
        :id="`${id}-help`"
        class="text-xs text-base-content/70"
        data-testid="organization-connector-gateway-help"
      >
        Stored encrypted and sent only to {{ connector.host }}. Besidka never
        shows the values again.
      </p>
      <div class="flex flex-wrap gap-3">
        <UiButton
          type="submit"
          :text="hasGateway ? 'Replace headers' : 'Save headers'"
          size="sm"
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          :disabled="!canSave"
          data-testid="organization-connector-gateway-save"
        />
        <UiButton
          text="Cancel"
          size="sm"
          mode="default"
          ghost
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          :disabled="editor.isPending.value"
          data-testid="organization-connector-gateway-cancel"
          @click="close"
        />
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import type { OrganizationConnectorItem } from '#shared/types/organization-connectors.d'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'
import { CONNECTOR_HEADER_VALUE_MAX_BYTES } from '#shared/utils/connectors-policy'

const SERVICE_TOKEN_GUIDE_URL
  = 'https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/'
/** Cloudflare Access is the most common one, so its names are filled in. */
const DEFAULT_NAMES = ['CF-Access-Client-Id', 'CF-Access-Client-Secret']

const props = defineProps<{
  connector: OrganizationConnectorItem
  editor: OrganizationConnectorsEditor
}>()

const id = useId()

const isOpen = shallowRef<boolean>(false)
const headers = ref<{ name: string, value: string }[]>([])

const hasGateway = computed<boolean>(() => {
  return props.connector.gatewayHeaderNames.length > 0
})

/** The second header counts only when it has a value. */
const filledHeaders = computed(() => {
  return headers.value
    .map(({ name, value }) => ({ name: name.trim(), value: value.trim() }))
    .filter(({ value }, index) => index === 0 || value)
})

const canSave = computed<boolean>(() => {
  return !props.editor.isPending.value
    && filledHeaders.value.every(({ name, value }) => name && value)
})

function close() {
  isOpen.value = false
  headers.value = []
}

function open() {
  const names = hasGateway.value
    ? props.connector.gatewayHeaderNames
    : DEFAULT_NAMES

  headers.value = DEFAULT_NAMES.map((_name, index) => {
    return { name: names[index] ?? '', value: '' }
  })
  isOpen.value = true
}

async function save() {
  if (!canSave.value) {
    return
  }

  const { id: connectorId, title } = props.connector
  const isReplaced = hasGateway.value

  if (!await props.editor.change(
    `/${connectorId}/gateway`,
    'PUT',
    'The headers were not saved',
    { headers: filledHeaders.value },
  )) {
    return
  }

  close()
  useSuccessMessage(
    isReplaced
      ? `The gateway headers of ${title} are replaced`
      : `The gateway lets Besidka through to ${title}`,
  )
}

async function deleteHeaders() {
  const { id: connectorId, title } = props.connector

  if (await props.editor.change(
    `/${connectorId}/gateway`,
    'DELETE',
    'The headers were not deleted',
  )) {
    useSuccessMessage(
      `The gateway headers of ${title} are deleted`,
      'Delete the token at the gateway too.',
    )
  }
}
</script>
