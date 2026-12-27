<template>
  <OrganizationLoadError
    v-if="error && !data"
    message="The requests to join did not load."
    @retry="refresh()"
  />
  <section
    v-else-if="data?.requests.length"
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-join-requests"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Asking to join</h2>
      <p class="text-sm text-base-content/70">
        These people confirmed an address on your domain. Check that you know
        each of them.
      </p>
    </div>
    <ul class="grid divide-y divide-base-300">
      <li
        v-for="request in data.requests"
        :key="request.id"
        class="flex flex-wrap items-center justify-between gap-3 py-3"
        :data-testid="`organization-join-request-${request.id}`"
      >
        <div class="grid min-w-0">
          <span class="font-medium wrap-anywhere">{{ request.name }}</span>
          <span class="text-xs opacity-70">
            <AdminUserEmail :email="request.email" />
          </span>
          <span class="text-xs opacity-70">
            Asked <UiLocalDate :value="request.requestedAt" />
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <UiButton
            text="Approve"
            size="sm"
            normal-case
            class="hitslop"
            :disabled="isPending"
            :data-testid="`organization-join-approve-${request.id}`"
            @click="approve(request)"
          />
          <UiCountdownButton
            text="Decline"
            :action-text="`Declining the request of ${request.name}`"
            size="sm"
            outline
            class="hitslop"
            :disabled="isPending"
            :data-testid="`organization-join-decline-${request.id}`"
            @confirm="decline(request)"
          />
        </div>
      </li>
    </ul>
    <p class="text-xs text-base-content/70">
      A person you decline can then join only by an invitation.
    </p>
  </section>
</template>
<script setup lang="ts">
import type {
  OrganizationJoinRequestItem,
  OrganizationJoinRequestsPayload,
} from '#shared/types/organization-domains.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { isPending, run } = useOrganizationChange()
const { data, error, refresh } = await useLazyFetch<
  OrganizationJoinRequestsPayload
>(() => `/api/v1/organizations/${props.organization.slug}/join-requests`, {
  key: computed(() => {
    return `organization-join-requests:${props.organization.slug}`
  }),
})

async function answer(
  request: OrganizationJoinRequestItem,
  action: 'approve' | 'decline',
  failureMessage: string,
): Promise<boolean> {
  const isSaved = await run(() => changeOrganization(
    `/api/v1/organizations/${props.organization.slug}/join-requests/${
      request.id
    }/${action}`,
    'POST',
  ), failureMessage)

  await refresh()
  emit('changed')

  return isSaved
}

async function approve(request: OrganizationJoinRequestItem) {
  if (await answer(request, 'approve', 'The request was not approved')) {
    useSuccessMessage(`${request.name} is a member now`)
  }
}

async function decline(request: OrganizationJoinRequestItem) {
  if (await answer(request, 'decline', 'The request was not declined')) {
    useSuccessMessage(`The request of ${request.name} is declined`)
  }
}
</script>
