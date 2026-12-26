<template>
  <span
    class="badge badge-soft badge-sm"
    :class="{ 'badge-info': role !== 'member' }"
    data-testid="organization-role"
  >
    {{ ORGANIZATION_ROLE_LABELS[role] }}
  </span>
</template>
<script setup lang="ts">
import type { OrganizationRole } from '#shared/utils/organizations'

defineProps<{
  role: OrganizationRole
}>()
</script>
