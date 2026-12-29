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
    <SidebarSpace v-if="hasSpaces" />
    <SidebarMenuItem
      v-for="page in pages"
      :key="page.id"
      :to="page.to"
      :label="page.label"
      :icon="page.icon"
      :data-testid="`sidebar-${page.id}`"
    />
    <template #footer>
      <SidebarThemeSwitcher menu-item />
      <LazySidebarPushToggle />
      <SidebarMenuItem
        compact
        danger
        label="Sign out"
        icon="lucide:log-out"
        :disabled="pending"
        @click="signOut"
      />
    </template>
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
import type { AppPage } from '~/composables/app-pages'

const $auth = useAuth()
const { loggedIn } = $auth
const { hasSpaces } = useSpace()
const { settingsPages, managedOrganizationPage } = useAppPages()

/** The organization stands before Labs, as in the tabs of the profile. */
const pages = computed<AppPage[]>(() => {
  const organizationPage = managedOrganizationPage.value

  if (!organizationPage) {
    return settingsPages
  }

  return settingsPages.flatMap((page) => {
    return page.id === 'labs' ? [organizationPage, page] : [page]
  })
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
