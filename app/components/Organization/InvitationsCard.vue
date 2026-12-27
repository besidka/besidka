<template>
  <section
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-invitations"
  >
    <h2 class="text-lg font-bold">Waiting for an answer</h2>
    <div
      v-if="isLoading && !data"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <OrganizationLoadError
      v-else-if="!data"
      message="The invitations did not load."
      @retry="emit('changed')"
    />
    <p
      v-else-if="!data.invitations.length"
      class="text-sm text-base-content/70"
      data-testid="organization-invitations-empty"
    >
      Nobody is invited right now.
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
    >
      <li
        v-for="invitation in data.invitations"
        :key="invitation.id"
        class="flex flex-wrap items-center justify-between gap-3 py-3"
        :data-testid="`organization-invitation-${invitation.id}`"
      >
        <div class="grid min-w-0 gap-1">
          <span class="flex flex-wrap items-center gap-2">
            <AdminUserEmail
              :email="invitation.email"
              class="min-w-0 font-medium"
            />
            <OrganizationRoleBadge :role="invitation.role" />
            <span
              v-if="invitation.state !== 'open'"
              class="badge badge-soft badge-warning badge-sm"
            >
              {{ STATE_LABELS[invitation.state] }}
            </span>
          </span>
          <span class="text-xs wrap-anywhere opacity-70">
            {{ invitation.state === 'expired' ? 'Ended' : 'Ends' }}
            <UiLocalDate :value="invitation.expiresAt" /><template
              v-if="invitation.inviterName"
            >, sent by {{ invitation.inviterName }}</template>
          </span>
          <span
            v-if="invitation.state === 'blocked'"
            class="text-xs opacity-70"
          >
            The sender can no longer invite people. Send it again to make it
            work.
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <UiButton
            v-if="invitation.state === 'open'"
            text="Copy link"
            size="sm"
            mode="default"
            outline
            normal-case
            class="hitslop"
            :data-testid="`organization-invitation-copy-${invitation.id}`"
            @click="copyLink(invitation)"
          />
          <UiButton
            text="Send again"
            size="sm"
            mode="default"
            outline
            normal-case
            class="hitslop"
            :disabled="isPending"
            :data-testid="`organization-invitation-resend-${invitation.id}`"
            @click="resend(invitation)"
          />
          <UiCountdownButton
            text="Cancel"
            cancel-text="Keep it"
            :action-text="`Canceling the invitation of ${invitation.email}`"
            size="sm"
            outline
            class="hitslop"
            :disabled="isPending"
            :data-testid="`organization-invitation-cancel-${invitation.id}`"
            @confirm="cancelInvitation(invitation)"
          />
        </div>
      </li>
    </ul>
  </section>
</template>
<script setup lang="ts">
import type {
  OrganizationDetail,
  OrganizationInvitationItem,
  OrganizationInvitationsPayload,
  OrganizationInvitationState,
  SentOrganizationInvitation,
} from '#shared/types/organizations.d'
import { buildOrganizationInvitationPath } from '#shared/utils/organizations'

const props = defineProps<{
  organization: OrganizationDetail
  data: OrganizationInvitationsPayload | null
  isLoading: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const STATE_LABELS: Record<
  Exclude<OrganizationInvitationState, 'open'>,
  string
> = {
  expired: 'Expired',
  blocked: 'Not valid',
}

const { isPending, run } = useOrganizationChange()
const { copy } = useClipboard({ legacy: true })
const { origin } = useRequestURL()

async function copyLink(invitation: OrganizationInvitationItem) {
  await copy(`${origin}${buildOrganizationInvitationPath(invitation.id)}`)
  useSuccessMessage('The link is copied', `It works only for ${
    invitation.email
  }.`)
}

async function resend(invitation: OrganizationInvitationItem) {
  let sent: SentOrganizationInvitation | null = null
  const isSaved = await run(async () => {
    sent = await postOrganization<SentOrganizationInvitation>(
      'invite-member',
      {
        organizationId: props.organization.id,
        email: invitation.email,
        role: invitation.role,
        resend: true,
      },
    )
  }, 'The invitation was not sent')

  if (isSaved) {
    announceInvitation(sent)
  }

  emit('changed')
}

async function cancelInvitation(invitation: OrganizationInvitationItem) {
  const isSaved = await run(
    () => postOrganization('cancel-invitation', {
      invitationId: invitation.id,
    }),
    'The invitation was not canceled',
  )

  if (isSaved) {
    useSuccessMessage(`The invitation of ${invitation.email} is canceled`)
  }

  emit('changed')
}
</script>
