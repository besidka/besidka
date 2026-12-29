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
    <label class="flex items-center justify-between gap-3 pointer-coarse:min-h-12">
      <span class="grid gap-0.5">
        <span class="text-sm font-medium">Free access</span>
        <span class="text-xs text-base-content/70">
          {{ freeAccessHint }}
        </span>
      </span>
      <input
        type="checkbox"
        class="toggle"
        :checked="!freeAccessBlock"
        :disabled="isSaving"
        aria-label="Let this account use the free models of the site"
        data-testid="admin-user-free-access"
        @change="toggleFreeAccess"
      >
    </label>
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
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'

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

/** The grant that takes free access away, when an admin did that. */
const freeAccessBlock = computed(() => {
  return props.access.grants.find((grant) => {
    return grant.flag === FREE_ACCESS_FEATURE_KEY
      && grant.effect === 'deny'
      && !grant.isExpired
  }) ?? null
})

const freeAccessHint = computed<string>(() => {
  return freeAccessBlock.value
    ? 'Off: the site pays for nothing here. Keys of their own still work.'
    : 'Follows the rule of the feature. Turn it off if this account misuses '
      + 'the free models.'
})

async function toggleFreeAccess(event: Event) {
  const block = freeAccessBlock.value

  isSaving.value = true

  try {
    await withAdminStepUp<unknown>(() => {
      return block
        ? $fetch(`/api/v1/admin/features/grants/${block.id}/revoke`, {
          method: 'POST',
        })
        : $fetch(`/api/v1/admin/features/${FREE_ACCESS_FEATURE_KEY}/grants`, {
          method: 'POST',
          body: { userId: props.userId, effect: 'deny' },
        })
    })
    useSuccessMessage(block
      ? 'Free access is no longer blocked for this account'
      : 'Free access is off for this account')
    emit('changed')
  } catch (exception) {
    const parsedException = parseError(exception)

    if (event.target instanceof HTMLInputElement) {
      event.target.checked = !block
    }

    useErrorMessage(
      parsedException.message || 'Failed to change free access',
      parsedException.why,
    )
  } finally {
    isSaving.value = false
  }
}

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
