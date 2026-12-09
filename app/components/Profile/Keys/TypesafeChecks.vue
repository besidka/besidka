<template>
  <details
    id="typesafe-ai-checks"
    class="group/checks mt-4 rounded-box border border-base-300
      bg-base-200/40"
    open
    data-testid="typesafe-checks"
  >
    <summary
      class="flex cursor-pointer list-none items-center gap-2 px-4 py-3
        font-bold [&::-webkit-details-marker]:hidden"
      data-testid="typesafe-checks-summary"
    >
      <Icon
        name="lucide:shield-check"
        size="16"
        class="shrink-0"
      />
      <span class="grow">TypeSafe AI checks</span>
      <Icon
        name="lucide:chevron-down"
        size="16"
        class="shrink-0 text-base-content/60 transition-transform
          group-open/checks:rotate-180"
      />
    </summary>
    <div class="grid gap-4 px-4 pb-4">
      <div
        role="alert"
        class="alert alert-soft alert-info !items-start text-sm"
        data-testid="typesafe-checks-info"
      >
        <Icon
          name="lucide:info"
          size="16"
          class="mt-0.5 shrink-0"
        />
        <p>
          TypeSafe AI, Inc. (US) receives only the text each enabled check
          needs. Data handling: SCCs, no training on API data. See the
          <NuxtLink
            :to="privacyPolicyPath"
            class="link"
            data-testid="typesafe-checks-privacy-link"
          >Privacy Policy</NuxtLink>.
        </p>
      </div>
      <ul class="grid gap-4">
        <li
          v-for="role in visibleRoleCopies"
          :key="role.id"
        >
          <label
            class="flex items-start justify-between gap-4"
            :class="{ 'cursor-pointer': isLoaded }"
          >
            <span class="grid gap-1">
              <span
                :id="`typesafe-role-${role.id}-title`"
                class="text-sm font-bold"
              >{{ role.title }}</span>
              <span
                :id="`typesafe-role-${role.id}-description`"
                class="text-sm text-base-content/70"
              >{{ role.description }}</span>
            </span>
            <span class="mt-1 inline-flex h-7 w-14 shrink-0 justify-end">
              <input
                v-if="isLoaded"
                type="checkbox"
                class="toggle"
                :aria-labelledby="`typesafe-role-${role.id}-title`"
                :aria-describedby="`typesafe-role-${role.id}-description`"
                :data-testid="`typesafe-role-toggle-${role.id}`"
                :checked="isRoleOn(role.id)"
                @change="onToggle(role.id, $event)"
              >
              <span
                v-else
                class="skeleton skeleton--default h-6 w-12 rounded-full"
                :data-testid="`typesafe-role-skeleton-${role.id}`"
              />
            </span>
          </label>
        </li>
      </ul>
    </div>
  </details>
</template>

<script setup lang="ts">
import type { JevRoleId } from '#shared/utils/jev-policy'
import type { TypesafeRoleCopy } from '~/utils/typesafe-roles'

const privacyPolicyPath = '/privacy-policy#typesafe-ai-checks'

const { isLoaded, isRoleOn, setRole } = useTypesafeRoles()
const skillsFeature = useFeature('skills')

const visibleRoleCopies = computed<TypesafeRoleCopy[]>(() => {
  return typesafeRoleCopies.filter((role) => {
    return role.feature !== 'skills' || skillsFeature.value.active
  })
})

async function onToggle(role: JevRoleId, event: Event) {
  const input = event.target as HTMLInputElement

  await setRole(role, input.checked)

  input.checked = isRoleOn(role)
}
</script>
