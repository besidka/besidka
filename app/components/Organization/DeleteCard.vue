<template>
  <ProfileSecuritySectionCard
    heading="Delete the organization"
    description="Every member loses access at once, and every invitation stops
      working. All chats, projects and files in the organization are deleted,
      usually within an hour. This cannot be undone. Personal accounts and
      personal chats stay as they are."
    danger
    data-testid="organization-delete-card"
  >
    <UiCountdownButton
      text="Delete organization"
      :action-text="`Deleting ${organization.name}`"
      icon-name="lucide:trash-2"
      size="sm"
      class="hitslop"
      :disabled="isPending"
      data-testid="organization-delete"
      @confirm="deleteOrganization"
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

async function deleteOrganization() {
  const { id, name } = props.organization
  const isDeleted = await run(
    () => postOrganization('delete', { organizationId: id }),
    'The organization was not deleted',
  )

  if (!isDeleted) {
    return
  }

  useSuccessMessage(`${name} is deleted`)
  await exit(id)
}
</script>
