<template>
  <ProfileSecuritySectionCard
    heading="Leave the organization"
    :description="description"
    data-testid="organization-leave-card"
  >
    <UiCountdownButton
      text="Leave"
      action-text="Leaving the organization"
      icon-name="lucide:log-out"
      :icon-size="16"
      size="sm"
      outline
      class="hitslop"
      :disabled="isPending"
      data-testid="organization-leave"
      @confirm="leave"
    />
  </ProfileSecuritySectionCard>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const exit = useOrganizationExit()
const { isPending, run } = useOrganizationChange()

const description = computed<string>(() => {
  return props.organization.role === 'owner'
    ? 'You lose access to it and to your chats, projects and files in it. '
    + 'The only owner cannot leave: make somebody else an owner first.'
    : 'You lose access to it and to your chats, projects and files in it. '
      + 'To come back, you need a new invitation, unless your work email '
      + 'opens the organization.'
})

async function leave() {
  const { id, name } = props.organization
  const hasLeft = await run(
    () => postOrganization('leave', { organizationId: id }),
    'You could not leave the organization',
  )

  if (!hasLeft) {
    return
  }

  useSuccessMessage(`You left ${name}`)
  await exit(id)
}
</script>
