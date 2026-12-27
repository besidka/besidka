<template>
  <UiBubble class="grow sm:w-lg max-w-full">
    <OrganizationLoadError
      v-if="!organization && error && error.status !== 404"
      message="The organization did not load."
      @retry="refresh()"
    />
    <div
      v-else-if="!organization"
      class="grid gap-4 p-3 text-center"
      data-testid="organization-join-unavailable"
    >
      <h1 class="text-2xl font-bold">
        No organization to join
      </h1>
      <p class="opacity-80">
        No organization is open to
        <strong><AdminUserEmail :email="user?.email ?? ''" /></strong>. You may
        be a member already. Otherwise ask an owner or admin for an invitation.
      </p>
      <UiButton
        to="/profile/organizations"
        mode="default"
        outline
        block
        normal-case
        text="Your organizations"
      />
    </div>
    <div
      v-else
      class="grid gap-6 p-3"
      data-testid="organization-join"
    >
      <div class="grid justify-items-center gap-3 text-center">
        <OrganizationLogo :logo-url="organization.logoUrl" />
        <h1 class="max-w-full text-2xl font-bold wrap-anywhere text-balance">
          Join {{ organization.organizationName }}
        </h1>
        <p class="max-w-full text-sm wrap-anywhere opacity-80">
          It is open to people with an address at
          <strong>{{ organization.domain }}</strong>. Yours is
          <strong><AdminUserEmail :email="user?.email ?? ''" /></strong>.
        </p>
      </div>
      <p
        class="text-sm wrap-anywhere opacity-80"
        data-testid="organization-join-note"
      >
        {{ note }}
      </p>
      <OrganizationVisibility />
      <div
        class="grid gap-3"
        :class="{ 'grid-cols-2': organization.requestState !== 'declined' }"
      >
        <UiButton
          to="/profile/organizations"
          mode="default"
          outline
          block
          text="Back"
        />
        <UiButton
          v-if="organization.requestState === 'pending'
            && organization.joinMode === 'approval'"
          mode="default"
          block
          normal-case
          text="Cancel request"
          :disabled="isPending"
          data-testid="organization-join-cancel"
          @click="cancel"
        />
        <UiButton
          v-else-if="organization.requestState !== 'declined'"
          mode="primary"
          block
          normal-case
          :text="actionText"
          :disabled="isPending"
          data-testid="organization-join-submit"
          @click="join"
        />
      </div>
    </div>
  </UiBubble>
</template>
<script setup lang="ts">
import type { OrganizationJoinResult } from '#shared/types/organization-domains.d'

definePageMeta({
  layout: 'auth',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Join an organization',
  robots: 'noindex, nofollow',
})

const JOIN_API_PATH = '/api/v1/organizations/join'

const { user } = useAuth()
const { refreshFeatures } = useFeatures()
const { isPending, run } = useOrganizationChange()

const { data: organization, error, refresh } = await useFetch(JOIN_API_PATH, {
  key: 'organization-join',
})

const isJoiningAtOnce = computed<boolean>(() => {
  return organization.value?.joinMode === 'join'
})

const actionText = computed<string>(() => {
  if (isJoiningAtOnce.value) {
    return isPending.value ? 'Joining...' : 'Join'
  }

  return isPending.value ? 'Asking...' : 'Ask to join'
})

const note = computed<string>(() => {
  if (organization.value?.requestState === 'declined') {
    return 'Your request was declined. Ask an owner or admin for an '
      + 'invitation.'
  }

  if (isJoiningAtOnce.value) {
    return 'You become a member at once.'
  }

  return organization.value?.requestState === 'pending'
    ? 'Your request waits for an owner or admin. We send you an email when '
    + 'it is approved.'
    : 'An owner or admin has to approve you first. They see your name and '
      + 'your email address.'
})

async function join() {
  const { organizationId, organizationName } = organization.value!
  let result: OrganizationJoinResult | null = null
  const isDone = await run(async () => {
    result = await $fetch<OrganizationJoinResult>(JOIN_API_PATH, {
      method: 'POST',
      body: { organizationId },
    })
  }, 'You could not join')

  if (!isDone) {
    await refresh()

    return
  }

  if (isJoined(result)) {
    useSuccessMessage(`You joined ${organizationName}`)
    await refreshFeatures()
    await navigateTo('/profile/organizations')

    return
  }

  useSuccessMessage('Your request is sent')
  await refresh()
}

function isJoined(result: OrganizationJoinResult | null): boolean {
  return result?.state === 'joined'
}

async function cancel() {
  const isCanceled = await run(
    () => $fetch(JOIN_API_PATH, { method: 'DELETE' }),
    'The request was not canceled',
  )

  if (isCanceled) {
    useSuccessMessage('The request is canceled')
  }

  await refresh()
}
</script>
