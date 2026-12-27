<template>
  <OrganizationGeneralCard
    v-if="organization.canUse"
    :organization="organization"
    @changed="(slug?: string) => emit('changed', slug)"
  />
  <OrganizationHandOverCard
    v-if="organization.role === 'owner'"
    :organization="organization"
    @changed="emit('changed')"
  />
  <OrganizationLeaveCard :organization="organization" />
  <OrganizationDeleteCard
    v-if="organization.role === 'owner'"
    :organization="organization"
  />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'

defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: [slug?: string]
}>()
</script>
