<template>
  <section
    class="bubble grid grid-cols-[minmax(0,1fr)] gap-4 p-6"
    data-testid="organization-telemetry"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Send to your monitoring service</h2>
      <p class="text-sm text-base-content/70">
        Any service that takes OpenTelemetry (OTLP) logs works, such as Axiom,
        Datadog or Grafana. New records arrive within a few minutes.
      </p>
    </div>
    <div class="grid gap-3 rounded-box bg-base-200/60 p-4 text-sm">
      <p>
        <strong>What is sent:</strong>
        for each request on the organization's keys, the person and their email
        address, the exact time, the feature, provider and model, tokens, cost,
        and the kind and status code of an error. Also who changes what in the
        organization and when, with the member, provider, host or domain it is
        about.
      </p>
      <p>
        <strong>Never sent:</strong>
        what is in chats, projects and files, where a person is, and the words
        of an error. Members see on the page of the organization where their
        data goes.
      </p>
    </div>
    <div
      v-if="!data && editor.status.value === 'pending'"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!data"
      message="The address did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <div
        v-if="telemetry?.lastError"
        class="alert alert-warning alert-soft"
        role="status"
        data-testid="organization-telemetry-problem"
      >
        <Icon
          name="lucide:triangle-alert"
          size="18"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>
          {{ TELEMETRY_DELIVERY_ERROR_TEXTS[telemetry.lastError] }}
          <template v-if="telemetry.lastError === 'records-refused'">
            Those are not sent again.
          </template>
          <template v-else>
            Besidka tries again by itself and keeps records for
            {{ TELEMETRY_EVENT_TTL_HOURS }} hours.
          </template>
        </span>
      </div>
      <dl
        v-if="telemetry"
        class="grid gap-2 text-sm"
        data-testid="organization-telemetry-details"
      >
        <div class="grid gap-0.5">
          <dt class="text-xs text-base-content/70">Address</dt>
          <dd class="wrap-anywhere">{{ telemetry.endpoint }}</dd>
        </div>
        <div class="grid gap-0.5">
          <dt class="text-xs text-base-content/70">Last delivery</dt>
          <dd data-testid="organization-telemetry-delivered">
            <UiLocalDate
              v-if="telemetry.lastDeliveredAt"
              :value="telemetry.lastDeliveredAt"
              with-time
            />
            <template v-else>None yet</template>
          </dd>
        </div>
        <div
          v-if="telemetry.lastErrorAt"
          class="grid gap-0.5"
        >
          <dt class="text-xs text-base-content/70">Last failure</dt>
          <dd>
            <UiLocalDate
              :value="telemetry.lastErrorAt"
              with-time
            />
          </dd>
        </div>
      </dl>
      <div
        v-if="telemetry && !isOpen"
        class="flex flex-wrap items-center gap-4"
      >
        <UiButton
          :text="isChecking ? 'Checking...' : 'Check'"
          normal-case
          :disabled="isLocked"
          data-testid="organization-telemetry-check"
          @click="check"
        />
        <UiButton
          text="Replace"
          mode="default"
          outline
          normal-case
          :disabled="isLocked"
          data-testid="organization-telemetry-replace"
          @click="open"
        />
        <UiCountdownButton
          text="Delete"
          action-text="Deleting the address and what still waits"
          outline
          :disabled="isLocked"
          data-testid="organization-telemetry-delete"
          @confirm="deleteTelemetry"
        />
      </div>
      <form
        v-else
        class="grid grid-cols-[minmax(0,1fr)] gap-4"
        novalidate
        data-testid="organization-telemetry-form"
        @submit.prevent="save"
      >
        <label class="grid gap-1">
          <span class="text-sm font-medium">OTLP address</span>
          <input
            v-model="endpoint"
            type="url"
            inputmode="url"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            placeholder="https://api.axiom.co"
            class="input w-full"
            :class="{ 'input-error': isEndpointWrong }"
            :aria-invalid="isEndpointWrong"
            :aria-describedby="`${id}-endpoint-hint`"
            :maxlength="TELEMETRY_ENDPOINT_MAX_LENGTH"
            :disabled="isLocked"
            data-testid="organization-telemetry-endpoint"
          >
          <span
            :id="`${id}-endpoint-hint`"
            class="text-xs"
            :class="isEndpointWrong ? 'text-error' : 'text-base-content/70'"
          >
            Starts with https://. With or without /v1/logs at the end.
            Owners and admins see it, so put a key only in the field below.
          </span>
        </label>
        <div class="grid gap-1">
          <label
            :for="`${id}-headers`"
            class="text-sm font-medium"
          >
            Key, as headers
          </label>
          <label
            class="input w-full"
            :class="{ 'input-error': areHeadersWrong }"
          >
            <input
              :id="`${id}-headers`"
              v-model="headers"
              type="password"
              autocomplete="new-password"
              placeholder="Authorization=Bearer TOKEN"
              class="grow"
              :aria-invalid="areHeadersWrong"
              :aria-describedby="`${id}-headers-hint`"
              :maxlength="TELEMETRY_HEADERS_MAX_LENGTH"
              :disabled="isLocked"
              data-testid="organization-telemetry-headers"
            >
            <UiFormPasteButton
              :disabled="isLocked"
              @paste="headers = $event"
            />
          </label>
          <div
            :id="`${id}-headers-hint`"
            class="grid gap-1 text-xs text-base-content/70"
          >
            <p :class="{ 'text-error': areHeadersWrong }">
              Write name=value, with a comma between two.
            </p>
            <p>
              Stored encrypted and sent only to this address. Besidka never
              shows it again.
            </p>
            <ul class="grid gap-1">
              <li
                v-for="example in EXAMPLES"
                :key="example.service"
                class="wrap-anywhere"
              >
                {{ example.service }}: <code>{{ example.headers }}</code>
              </li>
            </ul>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-4">
          <UiButton
            type="submit"
            :text="editor.isPending.value ? 'Checking...' : 'Check and save'"
            normal-case
            :disabled="!canSave || isLocked"
            data-testid="organization-telemetry-save"
          />
          <UiButton
            v-if="telemetry"
            text="Cancel"
            mode="default"
            ghost
            normal-case
            :disabled="isLocked"
            data-testid="organization-telemetry-cancel"
            @click="close"
          />
        </div>
      </form>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationTelemetryEditor } from '~/composables/organization-telemetry'
import {
  TELEMETRY_DELIVERY_ERROR_TEXTS,
  TELEMETRY_ENDPOINT_MAX_LENGTH,
  TELEMETRY_EVENT_TTL_HOURS,
  TELEMETRY_HEADERS_MAX_LENGTH,
  normalizeTelemetryEndpoint,
  parseTelemetryHeaders,
} from '#shared/utils/organization-telemetry'

const props = defineProps<{
  editor: OrganizationTelemetryEditor
  organization: OrganizationDetail
}>()

const EXAMPLES = [
  {
    service: 'Axiom',
    headers: 'Authorization=Bearer TOKEN,X-Axiom-Dataset=NAME',
  },
  { service: 'Datadog', headers: 'dd-api-key=KEY' },
  { service: 'Grafana Cloud', headers: 'Authorization=Basic%20TOKEN' },
]

const id = useId()
const isOpen = shallowRef<boolean>(false)
const isChecking = shallowRef<boolean>(false)
const endpoint = shallowRef<string>('')
const headers = shallowRef<string>('')

const data = computed(() => props.editor.data.value)
const telemetry = computed(() => data.value?.telemetry ?? null)

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.organization.canUse
})

const isEndpointWrong = computed<boolean>(() => {
  return endpoint.value.trim().length > 'https://'.length
    && normalizeTelemetryEndpoint(endpoint.value) === null
})

const areHeadersWrong = computed<boolean>(() => {
  return headers.value !== '' && parseTelemetryHeaders(headers.value) === null
})

const canSave = computed<boolean>(() => {
  return normalizeTelemetryEndpoint(endpoint.value) !== null
    && parseTelemetryHeaders(headers.value) !== null
})

function open() {
  endpoint.value = telemetry.value?.endpoint ?? ''
  headers.value = ''
  isOpen.value = true
}

function close() {
  isOpen.value = false
  endpoint.value = ''
  headers.value = ''
}

async function save() {
  if (!canSave.value || isLocked.value) {
    return
  }

  if (await props.editor.save({
    endpoint: endpoint.value.trim(),
    headers: headers.value,
  })) {
    close()
    useSuccessMessage(
      'The address is saved',
      'Your service got a test record.',
    )
  }
}

async function check() {
  isChecking.value = true

  const result = await props.editor.check()

  isChecking.value = false

  if (!result) {
    return
  }

  if (result.error) {
    useErrorMessage(
      'The check failed',
      TELEMETRY_DELIVERY_ERROR_TEXTS[result.error],
    )

    return
  }

  useSuccessMessage('It works', 'Your service got a test record.')
}

async function deleteTelemetry() {
  if (await props.editor.deleteTelemetry()) {
    useSuccessMessage('Nothing more is sent')
  }
}
</script>
