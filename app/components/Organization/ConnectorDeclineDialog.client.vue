<template>
  <ProfileConnectorsDialog
    :title="`Decline ${request.title}`"
    hook-class="js-organization-connector-decline-modal"
    test-id="organization-connector-decline-dialog"
    :is-busy="isBusy"
    @close="emit('close')"
  >
    <form
      class="grid grid-cols-[minmax(0,1fr)] gap-4"
      novalidate
      data-testid="organization-connector-decline-form"
      @submit.prevent="emit('save', { note: note.trim(), isBlocking })"
    >
      <div class="grid gap-1">
        <label
          for="organization-connector-decline-note"
          class="text-sm font-medium"
        >
          Note (optional)
        </label>
        <textarea
          id="organization-connector-decline-note"
          v-model="note"
          class="textarea w-full"
          rows="3"
          :maxlength="CONNECTOR_REQUEST_NOTE_MAX_LENGTH"
          aria-describedby="organization-connector-decline-note-help"
          data-testid="organization-connector-decline-note"
        />
        <p
          id="organization-connector-decline-note-help"
          class="text-xs text-base-content/70"
        >
          {{ request.people.length === 1
            ? 'The person who asked sees it.'
            : `The ${request.people.length} people who asked see it.` }}
        </p>
      </div>
      <label
        class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
      >
        <span class="grid min-w-0 gap-1">
          <span class="text-sm font-medium wrap-anywhere">
            Also block {{ request.host }}
          </span>
          <span class="text-xs wrap-anywhere text-base-content/70">
            Nobody can ask for it again or use a connector there, until you
            unblock it.
            <template v-if="listed.length">
              This also stops {{ listed.join(', ') }} on your list and deletes
              the sign-ins to it.
            </template>
          </span>
        </span>
        <input
          v-model="isBlocking"
          type="checkbox"
          class="toggle mt-1 shrink-0"
          data-testid="organization-connector-decline-block"
        >
      </label>
      <button
        type="submit"
        class="btn btn-error min-h-11 sm:min-h-8"
        :disabled="isBusy"
        data-testid="organization-connector-decline-submit"
      >
        {{ isBlocking ? 'Decline and block' : 'Decline' }}
      </button>
    </form>
  </ProfileConnectorsDialog>
</template>
<script setup lang="ts">
import type { OrganizationConnectorRequestItem } from '#shared/types/organization-connectors.d'
import { CONNECTOR_REQUEST_NOTE_MAX_LENGTH } from '#shared/utils/organization-connectors'

defineProps<{
  request: OrganizationConnectorRequestItem
  /** The names of listed connectors that a block stops too. */
  listed: string[]
  isBusy: boolean
}>()

const emit = defineEmits<{
  save: [answer: { note: string, isBlocking: boolean }]
  close: []
}>()

const note = shallowRef<string>('')
const isBlocking = shallowRef<boolean>(false)
</script>
