<template>
  <ProfileConnectorsDialog
    :title="ask ? `Request ${ask.title}` : 'Request a connector'"
    hook-class="js-connector-ask-modal"
    test-id="connector-ask-dialog"
    :is-busy="isSending"
    @close="emit('close')"
  >
    <form
      class="grid grid-cols-[minmax(0,1fr)] gap-4"
      novalidate
      data-testid="connector-ask-form"
      @submit.prevent="send"
    >
      <p
        v-if="ask && !isAddressNeeded"
        class="text-sm wrap-anywhere"
      >
        <span class="font-medium">{{ ask.title }}</span>
        <span class="block font-mono text-xs text-base-content/70">
          {{ ask.host }}
        </span>
      </p>
      <template v-else>
        <div class="grid gap-1">
          <label
            for="connector-ask-url"
            class="text-sm font-medium"
          >
            Server address
          </label>
          <input
            id="connector-ask-url"
            ref="urlInputRef"
            v-model="url"
            type="url"
            inputmode="url"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            placeholder="https://mcp.example.com/mcp"
            class="input w-full"
            :class="{ 'input-error': !!urlError }"
            :aria-invalid="!!urlError"
            aria-describedby="connector-ask-url-help"
            data-testid="connector-ask-url"
          >
          <p
            id="connector-ask-url-help"
            class="text-xs"
            :class="urlError ? 'text-error' : 'text-base-content/70'"
            :role="urlError ? 'alert' : undefined"
          >
            {{ urlError || 'The https address of a remote MCP server.' }}
          </p>
        </div>
        <div class="grid gap-1">
          <label
            for="connector-ask-title"
            class="text-sm font-medium"
          >
            Name (optional)
          </label>
          <input
            id="connector-ask-title"
            v-model="title"
            type="text"
            :maxlength="CONNECTOR_TITLE_MAX_LENGTH"
            autocomplete="off"
            class="input w-full"
            data-testid="connector-ask-title"
          >
        </div>
      </template>
      <div class="grid gap-1">
        <label
          for="connector-ask-reason"
          class="text-sm font-medium"
        >
          What do you need it for?
        </label>
        <textarea
          id="connector-ask-reason"
          v-model="reason"
          class="textarea w-full"
          rows="3"
          :maxlength="CONNECTOR_REQUEST_REASON_MAX_LENGTH"
          placeholder="I want to plan my sprint from the chat"
          data-testid="connector-ask-reason"
        />
      </div>
      <p class="text-xs wrap-anywhere text-base-content/70">
        The owners and admins of {{ organizationName }} see your name, your
        email address, the whole address of the server and this text. If they
        approve, everybody there uses the same address, so do not ask for one
        with a personal key in it.
      </p>
      <button
        type="submit"
        class="btn btn-primary min-h-11 sm:min-h-8"
        :disabled="isSending || !reason.trim() || (isTyped && !url.trim())"
        data-testid="connector-ask-submit"
      >
        Send request
      </button>
    </form>
  </ProfileConnectorsDialog>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import { CONNECTOR_TITLE_MAX_LENGTH } from '#shared/utils/connectors-policy'
import { CONNECTOR_REQUEST_REASON_MAX_LENGTH } from '#shared/utils/organization-connectors'

const props = defineProps<{
  /** Null asks for the address too. */
  ask: ConnectorAsk | null
  organizationName: string
}>()

const emit = defineEmits<{
  sent: []
  close: []
}>()

const url = shallowRef<string>('')
const title = shallowRef<string>('')
const reason = shallowRef<string>('')
const urlError = shallowRef<string>('')
const isSending = shallowRef<boolean>(false)
/** The saved address of one's own connection can have a key in it. */
const isAddressNeeded = shallowRef<boolean>(false)
const urlInputRef = useTemplateRef<HTMLInputElement>('urlInputRef')

const isTyped = computed<boolean>(() => !props.ask || isAddressNeeded.value)

function readTarget(): Record<string, string> | null {
  if (props.ask && !isAddressNeeded.value) {
    return props.ask.target
  }

  const address = url.value.trim()

  urlError.value = address.toLowerCase().startsWith('https://')
    ? ''
    : 'Use the server\'s public https address.'

  if (urlError.value) {
    return null
  }

  return {
    url: address,
    ...(title.value.trim() ? { title: title.value.trim() } : {}),
  }
}

async function showFailure(exception: unknown) {
  const { code, message } = parseError(exception)

  if (code === 'CONNECTOR_REQUEST_ADDRESS_NEEDED') {
    isAddressNeeded.value = true
    title.value = props.ask?.title ?? ''
  } else if (code !== 'CONNECTOR_REQUEST_ADDRESS_QUERY') {
    reportConnectorError(exception, 'The request was not sent')

    return
  }

  urlError.value = message
  await nextTick()
  urlInputRef.value?.focus()
}

async function send() {
  const target = readTarget()

  if (!target) {
    return
  }

  isSending.value = true

  try {
    await $fetch('/api/v1/connectors/requests', {
      method: 'POST',
      body: { ...target, reason: reason.value.trim() },
    })
    await refreshConnectors()
    useSuccessMessage(
      'Your request is sent',
      `The owners and admins of ${props.organizationName} will answer it.`,
    )
    emit('sent')
  } catch (exception) {
    await showFailure(exception)
  } finally {
    isSending.value = false
  }
}
</script>
