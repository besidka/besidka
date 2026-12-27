<template>
  <UiBubble class="grow sm:w-lg max-w-full">
    <OrganizationLoadError
      v-if="!invitation && error && error.status !== 404"
      message="The invitation did not load."
      @retry="refresh()"
    />
    <div
      v-else-if="!invitation"
      class="grid gap-4 p-3 text-center"
      data-testid="organization-invitation-unavailable"
    >
      <h1 class="text-2xl font-bold">
        This invitation is not available
      </h1>
      <p class="opacity-80">
        It may have ended, been used or been canceled, or it was sent to
        another address. You are signed in as
        <strong><AdminUserEmail :email="user?.email ?? ''" /></strong>. Ask the
        sender
        for a new one, or sign in with the address that got the email.
      </p>
      <div class="grid gap-3 sm:grid-cols-2">
        <UiButton
          mode="default"
          outline
          block
          normal-case
          text="Use a different account"
          :disabled="isPending"
          data-testid="organization-invitation-switch"
          @click="switchAccount"
        />
        <UiButton
          to="/chats/new"
          mode="default"
          outline
          block
          normal-case
          text="Back to Besidka"
        />
      </div>
    </div>
    <div
      v-else
      class="grid gap-6 p-3"
      data-testid="organization-invitation"
    >
      <div class="grid justify-items-center gap-3 text-center">
        <OrganizationLogo :logo-url="invitation.logoUrl" />
        <h1 class="max-w-full text-2xl font-bold wrap-anywhere text-balance">
          Join {{ invitation.organizationName }}
        </h1>
        <p class="max-w-full text-sm wrap-anywhere opacity-80">
          <strong>{{ invitation.inviterName }}</strong>
          (<AdminUserEmail :email="invitation.inviterEmail" />) invited you as
          <strong>{{ roleText }}</strong>.
        </p>
        <p class="text-xs opacity-70">
          The invitation ends
          <UiLocalDate
            :value="invitation.expiresAt"
            with-time
          />. Accept it only if you know the sender.
        </p>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          Signed in as
          <strong><AdminUserEmail :email="user?.email ?? ''" /></strong>
        </span>
        <button
          type="button"
          class="hitslop underline hover:no-underline"
          :disabled="isPending"
          @click="switchAccount"
        >
          Use a different account
        </button>
      </div>
      <OrganizationVisibility />
      <p
        v-if="invitation.role !== 'member'"
        class="text-sm opacity-80"
      >
        Owners and admins need two-factor authentication. You can turn it on
        after you join.
      </p>
      <div class="grid grid-cols-2 gap-3">
        <UiButton
          mode="default"
          outline
          block
          text="Decline"
          :disabled="isPending"
          data-testid="organization-invitation-decline"
          @click="decline"
        />
        <UiButton
          mode="primary"
          block
          :text="isPending ? 'Joining...' : 'Join'"
          :disabled="isPending"
          data-testid="organization-invitation-accept"
          @click="accept"
        />
      </div>
    </div>
  </UiBubble>
</template>
<script setup lang="ts">
import { buildOrganizationInvitationPath } from '#shared/utils/organizations'

definePageMeta({
  layout: 'auth',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Invitation',
  robots: 'noindex, nofollow',
})

const route = useRoute()
const $auth = useAuth()
const { user } = $auth
const { refreshFeatures } = useFeatures()
const { saveSpace } = useSpace()
const { isPending, run } = useOrganizationChange()

const invitationId = String(route.params.id)

const { data: invitation, error, refresh } = await useFetch(
  `/api/v1/organizations/invitations/${invitationId}`,
  { key: `organization-invitation:${invitationId}` },
)

const roleText = computed<string>(() => {
  const role = invitation.value?.role

  return role === 'member' ? 'a member' : `an ${role}`
})

async function answer(action: string, failureMessage: string) {
  return await run(
    () => postOrganization(action, { invitationId }),
    failureMessage,
  )
}

async function accept() {
  const { organizationName } = invitation.value!

  if (!await answer('accept-invitation', 'You could not join')) {
    return
  }

  useSuccessMessage(`You joined ${organizationName}`)
  await saveSpace()
  await refreshFeatures()
  await navigateTo('/profile/organizations')
}

async function decline() {
  if (!await answer('reject-invitation', 'The invitation was not declined')) {
    return
  }

  useSuccessMessage('The invitation is declined')
  await navigateTo('/chats/new')
}

async function switchAccount() {
  await $auth.signOut()
  await navigateTo({
    path: '/signin',
    query: { next: buildOrganizationInvitationPath(invitationId) },
  })
}
</script>
