<template>
  <section
    class="grid gap-1"
    aria-labelledby="connectors-requests-heading"
    data-testid="connectors-requests"
  >
    <h3
      id="connectors-requests-heading"
      class="px-1 text-sm font-medium"
    >
      Your requests
    </h3>
    <ul
      v-if="organization.requests.length"
      class="list"
    >
      <ProfileConnectorsRequestRow
        v-for="request in organization.requests"
        :key="request.id"
        :request="request"
        :is-busy="busyId !== null"
        @take-back="takeBack"
      />
    </ul>
    <div
      v-if="organization.canAsk"
      class="mt-2 flex flex-wrap items-center justify-between gap-3 px-1"
    >
      <p class="text-sm wrap-anywhere text-base-content/70">
        Ask the owners and admins of {{ organization.organizationName }} for a
        connector that is missing.
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-sm hitslop min-h-11 sm:min-h-8"
          data-testid="connectors-requests-address"
          @click="ask.open()"
        >
          Request by address
        </button>
        <button
          v-if="canBrowse"
          type="button"
          class="btn btn-primary btn-sm hitslop min-h-11 sm:min-h-8"
          data-testid="connectors-requests-browse"
          @click="emit('browse')"
        >
          Find a connector
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type {
  MemberConnectorRequest,
  MemberOrganizationConnectors,
} from '#shared/types/organization-connectors.d'

defineProps<{
  organization: MemberOrganizationConnectors
  canBrowse: boolean
}>()

const emit = defineEmits<{
  browse: []
}>()

const ask = useConnectorAsk()
const busyId = shallowRef<string | null>(null)

async function takeBack(request: MemberConnectorRequest) {
  busyId.value = request.id

  try {
    await $fetch(`/api/v1/connectors/requests/${request.id}`, {
      method: 'DELETE',
    })
    useSuccessMessage(`Your request for ${request.title} is taken back`)
  } catch (exception) {
    reportConnectorError(exception, 'The request was not taken back')
  } finally {
    await refreshConnectors()
    busyId.value = null
  }
}
</script>
