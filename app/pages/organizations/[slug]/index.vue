<template>
  <template v-if="isManaging">
    <OrganizationMembersCard
      :organization="organization"
      @changed="onChanged"
    />
    <OrganizationSpaceCard
      :key="spaceCardKey"
      :organization="organization"
    />
    <OrganizationOwnerlessProjectsCard
      v-if="organization.role === 'owner' && organization.canUse"
      :key="`ownerless-${spaceCardKey}`"
      :organization="organization"
    />
  </template>
  <template v-else>
    <ProfileSecuritySectionCard
      heading="Your membership"
      :description="`You are ${roleText} of ${organization.name}.`"
      data-testid="organization-membership"
    >
      <OrganizationVisibility :telemetry-host="organization.telemetryHost" />
    </ProfileSecuritySectionCard>
    <OrganizationOwnUsageCard
      v-if="organization.canUse"
      :organization="organization"
    />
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

/**
 * A person who was just removed appears among the former members, and their
 * shared projects need a new owner.
 */
const spaceCardKey = shallowRef<number>(0)

function onChanged() {
  spaceCardKey.value++
  emit('changed')
}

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
