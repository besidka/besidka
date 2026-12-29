<template>
  <LazySidebarSubmenu v-if="loggedIn">
    <template #trigger>
      <UiButton
        ghost
        icon-name="lucide:user-round"
        :icon-only="true"
        title="User Menu"
        :tooltip="null"
        circle
        tag="summary"
      />
    </template>
    <UiButton
      ghost
      mode="error"
      icon-name="lucide:log-out"
      :icon-only="true"
      title="Sign out"
      circle
      :disabled="pending"
      @click="signOut"
    />
    <SidebarThemeSwitcher
      :tips="true"
      tips-position="bottom"
    />
    <UiButton
      to="/profile/preferences"
      :disabled="$route.path === '/profile/preferences'"
      ghost
      icon-name="lucide:sliders-horizontal"
      :icon-only="true"
      title="Preferences"
      circle
    />
    <UiButton
      to="/profile/security"
      :disabled="$route.path === '/profile/security'"
      ghost
      icon-name="lucide:shield-check"
      :icon-only="true"
      title="Security"
      circle
    />
    <UiButton
      to="/profile/keys"
      :disabled="$route.path === '/profile/keys'"
      ghost
      icon-name="lucide:key-round"
      :icon-only="true"
      title="API keys"
      circle
    />
    <UiButton
      v-if="ownedOrganizations.length"
      :to="organizationLink.to"
      :disabled="$route.path === organizationLink.to"
      ghost
      icon-name="lucide:building-2"
      :icon-only="true"
      :title="organizationLink.title"
      circle
      data-testid="sidebar-organization"
    />
    <LazySidebarPushToggle />
  </LazySidebarSubmenu>
  <template v-else>
    <UiButton
      mode="accent"
      to="/signin"
      :disabled="$route.path === '/signin' || pending"
      icon-name="lucide:log-in"
      :icon-only="true"
      title="Sign in"
      circle
      tooltip-position="left"
      :class="{
        'max-sm:scale-120 max-sm:-translate-y-3': $route.path !== '/signin',
      }"
    />
    <SidebarThemeSwitcher
      :tips="true"
      tips-position="left"
    />
  </template>
</template>
<script setup lang="ts">
import type { OrganizationSummary } from '#shared/types/organizations.d'

const $auth = useAuth()
const { loggedIn } = $auth
const { spaces, organization: currentOrganization } = useSpace()

const ownedOrganizations = computed<OrganizationSummary[]>(() => {
  return spaces.value.filter(({ role }) => role === 'owner')
})

/**
 * The organization of the open space, or the only one the person owns. With
 * several and none of them open, the list lets the person pick.
 */
const organizationLink = computed<{ to: string, title: string }>(() => {
  const owned = ownedOrganizations.value
  const target = owned.find(({ id }) => id === currentOrganization.value?.id)
    ?? (owned.length === 1 ? owned[0] : undefined)

  return target
    ? {
      to: `/organizations/${target.slug}`,
      title: `Organization: ${target.name}`,
    }
    : { to: '/profile/organizations', title: 'Organizations' }
})

const pending = shallowRef<boolean>(false)
async function signOut() {
  pending.value = true

  try {
    await $auth.signOut({
      redirectTo: '/signin',
    })
  } catch (exception: any) {
    throw createError(exception)
  } finally {
    pending.value = false
  }
}
</script>
