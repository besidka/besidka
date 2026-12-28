<template>
  <div v-if="organization">
    <div class="mb-8 grid justify-items-center gap-3 text-center">
      <OrganizationLogo :logo-url="organization.logoUrl" />
      <h1
        class="max-w-full text-4xl font-bold wrap-anywhere text-balance"
        data-testid="organization-heading"
      >
        {{ organization.name }}
      </h1>
      <p class="flex flex-wrap items-center justify-center gap-2 text-sm">
        <OrganizationRoleBadge :role="organization.role" />
        <NuxtLink
          to="/profile/organizations"
          class="link"
        >
          All organizations
        </NuxtLink>
      </p>
    </div>
    <nav
      v-if="isManaging"
      aria-label="Organization sections"
      class="tabs tabs-box tabs-sm mb-12 w-full"
    >
      <NuxtLink
        v-for="tab in tabs"
        :key="tab.to"
        :to="tab.to"
        class="tab grow gap-1"
        :class="{ 'tab-active': route.path === tab.to }"
        :data-testid="`organization-tab-${tab.id}`"
      >
        <Icon :name="tab.icon" size="16" />
        <span :class="{ 'max-lg:sr-only': route.path !== tab.to }">
          {{ tab.label }}
        </span>
      </NuxtLink>
    </nav>
    <div class="grid gap-6">
      <div
        v-if="!organization.canUse"
        role="status"
        class="alert alert-info alert-soft"
        data-testid="organization-ways-out"
      >
        <Icon
          name="lucide:info"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>{{ waysOutText }}</span>
      </div>
      <OrganizationTwoFactorAlert
        v-if="isManager && organization.isTwoFactorMissing"
        purpose="manage this organization"
      />
      <NuxtPage
        :organization="organization"
        @changed="onChanged"
      />
    </div>
  </div>
  <OrganizationLoadError
    v-else-if="error"
    message="The organization did not load."
    @retry="refresh()"
  />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { buildOrganizationKeysPath } from '#shared/utils/organization-keys'
import { buildOrganizationUsagePath } from '#shared/utils/organization-usage'
import { isOrganizationManagerRole } from '#shared/utils/organizations'

definePageMeta({
  layout: 'organization',
  auth: {
    only: 'user',
  },
})

const route = useRoute()
const { refreshFeatures } = useFeatures()
const slug = computed<string>(() => String(route.params.slug))
const basePath = computed<string>(() => `/organizations/${slug.value}`)

const { data: organization, error, refresh } = await useFetch<
  OrganizationDetail
>(() => `/api/v1/organizations/${slug.value}`, {
  key: computed(() => `organization:${slug.value}`),
})

if (error.value?.status === 404) {
  throw createError({
    status: 404,
    statusText: 'Organization not found',
    fatal: true,
  })
}

useSeoMeta({
  title: () => organization.value?.name ?? 'Organization',
  robots: 'noindex, nofollow',
})

const isManager = computed<boolean>(() => {
  return isOrganizationManagerRole(organization.value?.role ?? '')
})

const isManaging = computed<boolean>(() => {
  return isManager.value && !organization.value?.isTwoFactorMissing
})

const waysOutText = computed<string>(() => {
  if (organization.value?.isSuspended) {
    const text = 'This organization is suspended. Nobody can open its chats, '
      + 'projects and files or use its keys for now. The '
      + 'suspension deleted nothing.'

    return isManager.value
      ? `${text} You can still change roles to hand it over, leave it, or `
      + 'delete it if you own it.'
      : `${text} You can still leave it.`
  }

  return isManager.value
    ? 'Organizations are turned off for your account. You can still change '
    + 'roles to hand this one over, leave it, or delete it if you own it.'
    : 'Organizations are turned off for your account. You can still leave '
      + 'this one.'
})

const tabs = computed(() => {
  return [
    {
      id: 'members',
      to: basePath.value,
      label: 'Members',
      icon: 'lucide:users',
      isShown: true,
    },
    {
      id: 'invitations',
      to: `${basePath.value}/invitations`,
      label: 'Invitations',
      icon: 'lucide:mail',
      isShown: organization.value?.canUse,
    },
    {
      id: 'keys',
      to: buildOrganizationKeysPath(slug.value),
      label: 'Keys',
      icon: 'lucide:key-round',
      isShown: organization.value?.canUse,
    },
    {
      id: 'features',
      to: `${basePath.value}/features`,
      label: 'Features',
      icon: 'lucide:sliders-horizontal',
      isShown: organization.value?.canUse,
    },
    {
      id: 'connectors',
      to: `${basePath.value}/connectors`,
      label: 'Connectors',
      icon: 'lucide:cable',
      isShown: organization.value?.canUse,
    },
    {
      id: 'usage',
      to: buildOrganizationUsagePath(slug.value),
      label: 'Usage',
      icon: 'lucide:chart-column',
      isShown: organization.value?.canUse,
    },
    {
      id: 'settings',
      to: `${basePath.value}/settings`,
      label: 'Settings',
      icon: 'lucide:settings',
      isShown: true,
    },
  ].filter(tab => tab.isShown)
})

const isTabOpen = computed<boolean>(() => {
  return !organization.value
    || route.path === basePath.value
    || (isManaging.value && tabs.value.some(tab => tab.to === route.path))
})

if (!isTabOpen.value) {
  await navigateTo(basePath.value, { replace: true })
}

watch(isTabOpen, async (isOpen) => {
  if (!isOpen) {
    await navigateTo(basePath.value, { replace: true })
  }
})

async function onChanged(newSlug?: string) {
  if (newSlug && newSlug !== slug.value) {
    await refreshFeatures()
    await navigateTo(`/organizations/${newSlug}/settings`, { replace: true })

    return
  }

  await Promise.all([refresh(), refreshFeatures()])
}
</script>
