<template>
  <div class="relative z-30">
    <div class="relative w-full max-w-4xl mx-auto py-8 px-3 sm:px-24">
      <div class="pb-24">
        <div class="mb-8 flex items-center justify-between gap-4">
          <UiButton
            to="/chats/new"
            ghost
            mode="default"
            normal-case
            size="sm"
            text="Back to Chat"
            class="group/cta hitslop"
          >
            <template #icon>
              <Icon
                name="lucide:arrow-left"
                size="20"
                class="cta-icon-left"
              />
            </template>
          </UiButton>
          <SidebarThemeSwitcher
            show-label
            mode="default"
            size="sm"
          />
        </div>
        <div class="mb-8 text-center">
          <h1 class="inline-flex items-center gap-2 text-4xl font-bold">
            <Icon
              name="lucide:shield-ellipsis"
              size="32"
              aria-hidden="true"
            />
            Admin
          </h1>
          <p class="mt-2">
            Feature access, organizations, models, keys and content reports
          </p>
        </div>
        <UiScrollTabs
          as="nav"
          aria-label="Admin sections"
          class="mb-12"
          :active="currentRoute.path"
        >
          <NuxtLink
            v-for="tab in tabs"
            :key="tab.to"
            v-tooltip="isTabActive(tab.to) ? '' : tab.label"
            :to="tab.to"
            class="tab gap-1"
            :class="{ 'tab-active': isTabActive(tab.to) }"
            :data-testid="`admin-tab-${tab.id}`"
          >
            <Icon :name="tab.icon" size="16" />
            <span :class="{ 'sr-only': !isTabActive(tab.to) }">
              {{ tab.label }}
            </span>
          </NuxtLink>
        </UiScrollTabs>
        <NuxtPage />
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
const currentRoute = useRoute()

/**
 * Twelve labels do not fit the row, so only the open tab shows its own. On a
 * phone the row scrolls, because the touch targets of 48 px do not fit either.
 */
const tabs = [
  {
    id: 'features',
    to: '/admin/features',
    label: 'Features',
    icon: 'lucide:flag',
  },
  {
    id: 'users',
    to: '/admin/users',
    label: 'Users',
    icon: 'lucide:users',
  },
  {
    id: 'organizations',
    to: '/admin/organizations',
    label: 'Organizations',
    icon: 'lucide:building-2',
  },
  {
    id: 'default-models',
    to: '/admin/default-models',
    label: 'Default models',
    icon: 'lucide:bot',
  },
  {
    id: 'site-keys',
    to: '/admin/site-keys',
    label: 'Site keys',
    icon: 'lucide:key-round',
  },
  {
    id: 'free-access',
    to: '/admin/free-access',
    label: 'Free access',
    icon: 'lucide:gift',
  },
  {
    id: 'reports',
    to: '/admin/artifact-reports',
    label: 'Reports',
    icon: 'lucide:flag-triangle-right',
  },
  {
    id: 'feedback',
    to: '/admin/feedback',
    label: 'Feedback',
    icon: 'lucide:message-square-heart',
  },
  {
    id: 'auto-search',
    to: '/admin/auto-web-search',
    label: 'Search',
    icon: 'lucide:globe',
  },
  {
    id: 'legal',
    to: '/admin/legal',
    label: 'Legal',
    icon: 'lucide:scale',
  },
  {
    id: 'funnel',
    to: '/admin/funnel',
    label: 'Funnel',
    icon: 'lucide:funnel',
  },
  {
    id: 'audit',
    to: '/admin/audit',
    label: 'Audit',
    icon: 'lucide:scroll-text',
  },
]

function isTabActive(to: string): boolean {
  return currentRoute.path === to || currentRoute.path.startsWith(`${to}/`)
}
</script>
