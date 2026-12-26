<template>
  <section
    class="grid gap-4"
    aria-labelledby="admin-user-access-heading"
    data-testid="admin-user-access"
  >
    <div class="grid gap-1">
      <h3
        id="admin-user-access-heading"
        class="font-medium"
      >
        Roles and feature access
      </h3>
      <p class="text-xs text-base-content/70">
        Testers get every feature whose rule allows the tester role. Only the
        tester role can be given here; admins come from
        <code>NUXT_ADMIN_EMAILS</code>.
      </p>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-4">
      <AdminUserBadges
        :roles="access.roles"
        :is-env-admin="isEnvAdmin"
        show-empty
      />
      <UiCountdownButton
        v-if="testerRole"
        text="Remove tester role"
        action-text="Removing the tester role"
        size="sm"
        outline
        class="hitslop"
        :disabled="isSaving"
        data-testid="admin-user-tester-remove"
        @confirm="removeTester"
      />
      <UiButton
        v-else
        text="Make tester"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        :disabled="isSaving"
        data-testid="admin-user-tester-add"
        @click="addTester"
      />
    </div>
    <div class="grid gap-2">
      <h4 class="text-xs text-base-content/70">Per-user grants</h4>
      <ul
        v-if="access.grants.length"
        class="grid divide-y divide-base-300"
        data-testid="admin-user-grants"
      >
        <li
          v-for="grant in access.grants"
          :key="grant.id"
          class="flex flex-wrap items-center justify-between gap-3 py-2"
        >
          <NuxtLink
            :to="`/admin/features/${grant.flag}`"
            class="link link-hover min-w-0 break-all"
          >
            <code class="text-sm">{{ grant.flag }}</code>
          </NuxtLink>
          <span class="flex flex-wrap items-center gap-2 text-xs">
            <span
              class="badge badge-soft badge-sm"
              :class="grant.effect === 'allow' ? 'badge-success' : 'badge-error'"
            >
              {{ grant.effect }}
            </span>
            <span
              v-if="grant.variant"
              class="badge badge-soft badge-sm"
            >
              {{ grant.variant }}
            </span>
            <span
              v-if="grant.isExpired"
              class="badge badge-soft badge-warning badge-sm"
            >
              expired
            </span>
            <span
              v-else-if="grant.expiresAt"
              class="text-base-content/70"
            >
              until <UiLocalDate :value="grant.expiresAt * 1000" />
            </span>
          </span>
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-base-content/70"
      >
        No grants. Grants are set on each feature's page.
      </p>
    </div>
    <div class="grid gap-2">
      <h4 class="text-xs text-base-content/70">Labs switches</h4>
      <ul
        v-if="access.optIns.length"
        class="flex flex-wrap gap-2"
        data-testid="admin-user-opt-ins"
      >
        <li
          v-for="optIn in access.optIns"
          :key="optIn.flag"
          class="badge badge-soft badge-sm"
          :class="{ 'badge-success': optIn.optedIn }"
        >
          {{ optIn.flag }}: {{ optIn.optedIn ? 'on' : 'off' }}
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-base-content/70"
      >
        No Labs switch changed yet.
      </p>
    </div>
  </section>
</template>
<script setup lang="ts">
import type { AdminUserAccess } from '#shared/types/admin-users.d'
import { parseError } from 'evlog'

const props = defineProps<{
  userId: number
  access: AdminUserAccess
  isEnvAdmin: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const isSaving = shallowRef<boolean>(false)

const testerRole = computed(() => {
  return props.access.roles.find((role) => {
    return role.role === 'tester'
  }) ?? null
})

async function addTester() {
  isSaving.value = true

  try {
    await withAdminStepUp(() => {
      return $fetch('/api/v1/admin/roles', {
        method: 'POST',
        body: { userId: props.userId, role: 'tester' },
      })
    })
    useSuccessMessage('This account is now a tester')
    emit('changed')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to add the tester role',
      parsedException.why,
    )
  } finally {
    isSaving.value = false
  }
}

async function removeTester() {
  if (!testerRole.value) {
    return
  }

  const roleId = testerRole.value.id

  isSaving.value = true

  try {
    await withAdminStepUp(() => {
      return $fetch(`/api/v1/admin/roles/${roleId}/revoke`, {
        method: 'POST',
      })
    })
    useSuccessMessage('Tester role removed')
    emit('changed')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to remove the tester role',
      parsedException.why,
    )
  } finally {
    isSaving.value = false
  }
}
</script>
