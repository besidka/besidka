<template>
  <OrganizationMembersCard
    v-if="isManaging"
    :organization="organization"
    @changed="emit('changed')"
  />
  <template v-else>
    <ProfileSecuritySectionCard
      heading="Your membership"
      :description="`You are ${roleText} of ${organization.name}.`"
      data-testid="organization-membership"
    >
      <OrganizationVisibility />
    </ProfileSecuritySectionCard>
    <OrganizationLeaveCard :organization="organization" />
  </template>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { isOrganizationManagerRole } from '#shared/utils/organizations'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const isManaging = computed<boolean>(() => {
  return isOrganizationManagerRole(props.organization.role)
    && !props.organization.isTwoFactorMissing
})

const roleText = computed<string>(() => {
  return props.organization.role === 'member'
    ? 'a member'
    : `an ${props.organization.role}`
})
</script>
