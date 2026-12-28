<template>
  <li
    class="list-row items-center gap-3 py-3"
    data-testid="connector-request-row"
    :data-request-id="request.id"
  >
    <ProfileConnectorsAvatar
      :title="request.title"
      :preset-id="request.presetId"
    />
    <div class="list-col-grow min-w-0">
      <p class="truncate font-medium">
        {{ request.title }}
      </p>
      <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/70">
        <span class="min-w-0 truncate">
          {{ request.host }}
        </span>
        <span
          class="badge badge-soft badge-sm"
          :class="state.badgeClass"
          data-testid="connector-request-status"
        >
          {{ state.label }}
        </span>
        <span>
          {{ request.answeredAt ? 'Answered' : 'Asked' }}
          <UiLocalDate :value="request.answeredAt ?? request.requestedAt" />
        </span>
      </div>
      <p
        class="mt-1 text-xs whitespace-normal wrap-anywhere text-base-content/70"
        data-testid="connector-request-reason"
      >
        You wrote: {{ request.reason }}
      </p>
      <p
        v-if="request.answerNote"
        class="mt-1 text-xs wrap-anywhere"
        data-testid="connector-request-note"
      >
        Answer: {{ request.answerNote }}
      </p>
    </div>
    <button
      v-if="request.status === 'pending'"
      type="button"
      class="btn btn-sm hitslop min-h-11 sm:min-h-8"
      :aria-label="`Take back the request for ${request.title}`"
      :disabled="isBusy"
      data-testid="connector-request-take-back"
      @click="emit('takeBack', request)"
    >
      Take back
    </button>
  </li>
</template>

<script setup lang="ts">
import type { MemberConnectorRequest } from '#shared/types/organization-connectors.d'

const props = withDefaults(defineProps<{
  request: MemberConnectorRequest
  isBusy?: boolean
}>(), {
  isBusy: false,
})

const emit = defineEmits<{
  takeBack: [request: MemberConnectorRequest]
}>()

const state = computed<{ label: string, badgeClass: string }>(() => {
  if (props.request.isBlocked) {
    return {
      label: 'Blocked by your organization',
      badgeClass: 'badge-error',
    }
  }

  if (props.request.status === 'approved') {
    return { label: 'Approved', badgeClass: 'badge-success' }
  }

  return props.request.status === 'declined'
    ? { label: 'Declined', badgeClass: '' }
    : { label: 'Waiting', badgeClass: 'badge-warning' }
})
</script>
