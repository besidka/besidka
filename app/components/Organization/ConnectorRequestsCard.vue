<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-connector-requests"
  >
    <div class="grid gap-1">
      <h2 class="flex items-center gap-2 text-lg font-bold">
        Requests
        <span
          v-if="data?.requests.length"
          class="badge badge-soft badge-warning badge-sm"
          data-testid="organization-connector-requests-count"
        >
          {{ data.requests.length }}
        </span>
      </h2>
      <p class="text-sm text-base-content/70">
        What members ask to have on the list. Owners and admins get a push for
        each request and at most one email a day.
      </p>
    </div>
    <div
      v-if="!data && editor.status.value === 'pending'"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!data"
      message="The requests did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <label
        class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
      >
        <span class="grid gap-1">
          <span class="font-bold">Members can ask for connectors</span>
          <span class="text-sm text-base-content/70">
            Turn it off to take no new requests. The open ones stay here until
            you answer them.
          </span>
        </span>
        <input
          type="checkbox"
          class="toggle mt-1 shrink-0"
          data-testid="organization-connector-requests-toggle"
          :checked="data.areRequestsOn"
          :disabled="isLocked"
          @change="onToggle"
        >
      </label>
      <p
        v-if="!data.requests.length"
        class="text-sm text-base-content/70"
        data-testid="organization-connector-requests-empty"
      >
        No request is waiting.
      </p>
      <ul
        v-else
        class="grid divide-y divide-base-300"
      >
        <OrganizationConnectorRequestRow
          v-for="request in data.requests"
          :key="request.id"
          :request="request"
          :is-locked="isLocked"
          @approve="approving = request"
          @decline="declining = request"
        />
      </ul>
    </template>
    <LazyOrganizationConnectorApproveDialog
      v-if="approving"
      :request="approving"
      :is-busy="editor.isPending.value"
      @save="approve(approving, $event)"
      @close="approving = null"
    />
    <LazyOrganizationConnectorDeclineDialog
      v-if="declining"
      :request="declining"
      :listed="listedOnHost"
      :is-busy="editor.isPending.value"
      @save="decline(declining, $event)"
      @close="declining = null"
    />
  </section>
</template>
<script setup lang="ts">
import type { OrganizationConnectorRequestItem } from '#shared/types/organization-connectors.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { isHostUnder } from '#shared/utils/organization-connectors'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'

const props = defineProps<{
  editor: OrganizationConnectorsEditor
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  /** The id of the connector that is on the list now. */
  added: [connectorId: string]
}>()

const approving = shallowRef<OrganizationConnectorRequestItem | null>(null)
const declining = shallowRef<OrganizationConnectorRequestItem | null>(null)

const data = computed(() => props.editor.data.value)

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.organization.canUse
})

/** What stops too when the host of the request is blocked. */
const listedOnHost = computed<string[]>(() => {
  const host = declining.value?.host

  return host
    ? (data.value?.connectors ?? [])
      .filter(connector => isHostUnder(connector.host, host))
      .map(({ title }) => title)
    : []
})

async function onToggle(event: Event) {
  const input = event.target as HTMLInputElement
  const areRequestsOn = input.checked
  const isSaved = await props.editor.change(
    '/requests',
    'PUT',
    'The setting was not saved',
    { areRequestsOn },
  )

  input.checked = data.value?.areRequestsOn ?? true

  if (isSaved) {
    useSuccessMessage(areRequestsOn
      ? 'Members can ask for connectors'
      : 'Members cannot ask for connectors')
  }
}

async function approve(
  request: OrganizationConnectorRequestItem,
  answer: { title: string },
) {
  const added = await props.editor.add(
    `/requests/${request.id}/approve`,
    answer,
  )

  if (!added) {
    return
  }

  approving.value = null
  emit('added', added.id)
}

async function decline(
  request: OrganizationConnectorRequestItem,
  answer: { note: string, isBlocking: boolean },
) {
  if (!await props.editor.change(
    `/requests/${request.id}/decline`,
    'POST',
    'The request was not declined',
    answer,
  )) {
    return
  }

  declining.value = null
  useSuccessMessage(answer.isBlocking
    ? `${request.title} is declined and ${request.host} is blocked`
    : `The request for ${request.title} is declined`)
}
</script>
