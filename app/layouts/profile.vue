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
          <div class="flex items-center gap-2">
            <SidebarThemeSwitcher
              show-label
              mode="default"
              size="sm"
            />
            <UiButton
              ghost
              normal-case
              size="sm"
              text="Sign out"
              class="group/cta hitslop"
              :disabled="isSigningOut"
              data-testid="settings-sign-out"
              @click="signOut"
            >
              <template #icon>
                <Icon
                  name="lucide:log-out"
                  size="20"
                  class="cta-icon order-last"
                />
              </template>
            </UiButton>
          </div>
        </div>
        <div class="grid gap-8">
          <div
            class="flex flex-col items-center gap-3 text-center"
          >
            <div class="relative">
              <div
                class="avatar rounded-full"
                :class="{ 'avatar-placeholder': !hasAvatarImage }"
              >
                <div
                  class="bubble w-20 rounded-full bg-base-100 dark:bg-base-content/50 text-text dark:text-base-100 shadow-none"
                >
                  <img
                    v-if="hasAvatarImage"
                    :alt="user?.name"
                    :src="user?.image ?? undefined"
                    data-testid="profile-avatar-image"
                    @error="hasAvatarFailed = true"
                  >
                  <Icon
                    v-else
                    name="lucide:user-round"
                    size="32"
                  />
                </div>
              </div>
              <ProfilePhotoEditButton :has-photo="!!user?.image" />
            </div>
            <div class="grid gap-1">
              <p class="text-lg font-bold">{{ user?.name }}</p>
              <p class="badge badge-primary">{{ user?.email }}</p>
            </div>
          </div>
          <div class="min-w-0">
            <UiScrollTabs
              as="nav"
              aria-label="Account sections"
              class="mb-12"
              :active="currentRoute.path"
            >
              <NuxtLink
                v-for="tab in tabs"
                :key="tab.to"
                v-tooltip="isTabActive(tab) || !isCompact ? '' : tab.label"
                :to="tab.to"
                class="tab gap-1"
                :class="{ 'tab-active': isTabActive(tab) }"
              >
                <Icon :name="tab.icon" size="16" />
                <span
                  :class="{
                    'max-lg:sr-only': !isTabActive(tab),
                    'sr-only': !isTabActive(tab) && isCompact,
                  }"
                >
                  {{ tab.label }}
                </span>
              </NuxtLink>
            </UiScrollTabs>
            <NuxtPage />
          </div>
        </div>
      </div>
    </div>
    <LazyProfilePhotoModal />
  </div>
</template>
<script setup lang="ts">
import { parseError } from 'evlog'

const $auth = useAuth()
const { user } = $auth
const currentRoute = useRoute()

const hasAvatarFailed = shallowRef<boolean>(false)

const hasAvatarImage = computed<boolean>(() => {
  return !!user.value?.image && !hasAvatarFailed.value
})

watch(() => user.value?.image, () => {
  hasAvatarFailed.value = false
})

const isSigningOut = shallowRef<boolean>(false)

interface ProfileTab {
  to: string
  label: string
  icon: string
  childRoutes: string[]
}

const hasOrganizations = useHasOrganizations()

const tabs = computed<ProfileTab[]>(() => [
  {
    to: '/profile/security',
    label: 'Security',
    icon: 'lucide:shield-check',
    childRoutes: ['/profile/email', '/profile/password'],
  },
  {
    to: '/profile/keys',
    label: 'API Keys',
    icon: 'lucide:key-round',
    childRoutes: [],
  },
  {
    to: '/profile/memory',
    label: 'Memory',
    icon: 'lucide:book-user',
    childRoutes: [],
  },
  {
    to: '/profile/preferences',
    label: 'Preferences',
    icon: 'lucide:sliders-horizontal',
    childRoutes: [],
  },
  {
    to: '/profile/storage',
    label: 'Storage',
    icon: 'lucide:hard-drive',
    childRoutes: [],
  },
  {
    to: '/profile/connected-apps',
    label: 'Connected apps',
    icon: 'lucide:plug',
    childRoutes: [],
  },
  ...(hasOrganizations.value
    ? [{
      to: '/profile/organizations',
      label: 'Organizations',
      icon: 'lucide:building-2',
      childRoutes: [],
    }]
    : []),
  {
    to: '/profile/labs',
    label: 'Labs',
    icon: 'lucide:flask-conical',
    childRoutes: [],
  },
])

/** An eighth label does not fit the row, so only the open tab keeps its own. */
const isCompact = computed<boolean>(() => tabs.value.length > 7)

function isTabActive(tab: ProfileTab) {
  if (currentRoute.path === tab.to) {
    return true
  }

  if (currentRoute.path.startsWith(`${tab.to}/`)) {
    return true
  }

  return tab.childRoutes.includes(currentRoute.path)
}

async function signOut() {
  isSigningOut.value = true

  try {
    await $auth.signOut({
      redirectTo: '/signin',
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to sign out.',
      parsedException.why,
    )
  } finally {
    isSigningOut.value = false
  }
}
</script>
