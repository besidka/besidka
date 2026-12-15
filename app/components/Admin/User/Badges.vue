<template>
  <span class="flex flex-wrap items-center gap-1.5">
    <span
      v-if="tier"
      class="badge badge-soft badge-sm"
      :class="{ 'badge-accent': tier === 'vip' }"
      data-testid="admin-user-badge-tier"
    >
      {{ tier === 'vip' ? 'VIP' : 'Free' }}
    </span>
    <span
      v-for="role in roles"
      :key="role.id"
      class="badge badge-soft badge-sm"
      :class="{ 'badge-info': role.role === 'admin' }"
    >
      {{ role.role }}
    </span>
    <span
      v-if="isEnvAdmin"
      class="badge badge-soft badge-info badge-sm"
    >
      admin from env
    </span>
    <span
      v-if="emailVerified === false"
      class="badge badge-soft badge-warning badge-sm"
    >
      unverified
    </span>
    <span
      v-if="showEmpty && !tier && !roles.length && !isEnvAdmin"
      class="text-xs text-base-content/70"
    >
      None
    </span>
  </span>
</template>
<script setup lang="ts">
import type { AdminUserRole } from '#shared/types/admin-users.d'

withDefaults(defineProps<{
  tier?: 'free' | 'vip'
  roles?: AdminUserRole[]
  isEnvAdmin?: boolean
  emailVerified?: boolean
  showEmpty?: boolean
}>(), {
  tier: undefined,
  roles: () => [],
  isEnvAdmin: false,
  emailVerified: undefined,
  showEmpty: false,
})
</script>
