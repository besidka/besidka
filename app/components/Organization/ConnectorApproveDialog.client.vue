<template>
  <ProfileConnectorsDialog
    title="Add the requested connector"
    hook-class="js-organization-connector-approve-modal"
    test-id="organization-connector-approve-dialog"
    :is-busy="isBusy"
    @close="emit('close')"
  >
    <form
      class="grid grid-cols-[minmax(0,1fr)] gap-4"
      novalidate
      data-testid="organization-connector-approve-form"
      @submit.prevent="emit('save', { title: title.trim() })"
    >
      <div class="grid gap-1 text-sm">
        <span class="font-medium">Server address</span>
        <span
          class="font-mono text-xs wrap-anywhere text-base-content/70"
          data-testid="organization-connector-approve-address"
        >
          {{ request.address }}
        </span>
      </div>
      <div
        v-if="!request.isFromDirectory"
        role="note"
        class="alert alert-soft alert-warning !items-start"
        data-testid="organization-connector-approve-typed"
      >
        <Icon
          name="lucide:shield-alert"
          size="20"
          class="mt-0.5 shrink-0"
        />
        <p class="min-w-0 text-sm">
          A member typed this address and the name. It is not in the
          directory. Check that you know the server and the whole address:
          what people send to the connector goes there.
        </p>
      </div>
      <div class="grid gap-1">
        <label
          for="organization-connector-approve-title"
          class="text-sm font-medium"
        >
          Name
        </label>
        <input
          id="organization-connector-approve-title"
          v-model="title"
          type="text"
          :maxlength="CONNECTOR_TITLE_MAX_LENGTH"
          autocomplete="off"
          class="input w-full"
          data-testid="organization-connector-approve-title"
        >
      </div>
      <p class="text-sm text-base-content/70">
        Every member can use the connector, not only those who asked. You can
        choose people after it is on the list. Its tools stay off until you
        review them in the next step.
      </p>
      <button
        type="submit"
        class="btn btn-primary min-h-11 sm:min-h-8"
        :disabled="isBusy || !title.trim()"
        data-testid="organization-connector-approve-submit"
      >
        Add to the list
      </button>
    </form>
  </ProfileConnectorsDialog>
</template>
<script setup lang="ts">
import type { OrganizationConnectorRequestItem } from '#shared/types/organization-connectors.d'
import { CONNECTOR_TITLE_MAX_LENGTH } from '#shared/utils/connectors-policy'

const props = defineProps<{
  request: OrganizationConnectorRequestItem
  isBusy: boolean
}>()

const emit = defineEmits<{
  save: [answer: { title: string }]
  close: []
}>()

const title = shallowRef<string>(props.request.title)
</script>
