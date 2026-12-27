<template>
  <div class="mb-8 text-center">
    <h1 class="text-4xl font-bold">Organizations</h1>
    <h2 class="mt-2">
      Work together with other people in one place.
    </h2>
  </div>
  <div class="grid gap-6">
    <template v-if="status === 'pending' && !data">
      <div class="skeleton skeleton--default h-36 w-full rounded-box" />
    </template>
    <OrganizationLoadError
      v-else-if="error || !data"
      message="Your organizations did not load."
      @retry="refresh()"
    />
    <template v-else>
      <div
        v-if="!data.canUse"
        role="status"
        class="alert alert-info alert-soft"
        data-testid="organizations-ways-out"
      >
        <Icon
          name="lucide:info"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>
          Organizations are turned off for your account. You can still leave
          the ones you are in, and hand over or delete the ones you own.
        </span>
      </div>
      <ProfileSecuritySectionCard
        v-if="data.invitations.length"
        heading="Invitations"
        data-testid="organizations-invitations"
      >
        <ul class="grid divide-y divide-base-300">
          <li
            v-for="invitation in data.invitations"
            :key="invitation.id"
            class="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div class="flex min-w-0 items-center gap-3">
              <OrganizationLogo
                :logo-url="invitation.logoUrl"
                size="sm"
              />
              <div class="grid min-w-0">
                <span class="font-medium wrap-anywhere">
                  {{ invitation.organizationName }}
                </span>
                <span class="text-xs wrap-anywhere opacity-70">
                  From {{ invitation.inviterName }}, ends
                  <UiLocalDate :value="invitation.expiresAt" />
                </span>
              </div>
            </div>
            <UiButton
              :to="buildOrganizationInvitationPath(invitation.id)"
              text="See invitation"
              size="sm"
              normal-case
              class="hitslop"
              :data-testid="`organizations-invitation-${invitation.id}`"
            />
          </li>
        </ul>
      </ProfileSecuritySectionCard>
      <ProfileSecuritySectionCard
        v-if="data.joinable"
        heading="Open to your work email"
        data-testid="organizations-joinable"
      >
        <div class="flex flex-wrap items-center justify-between gap-3 py-3">
          <div class="flex min-w-0 items-center gap-3">
            <OrganizationLogo
              :logo-url="data.joinable.logoUrl"
              size="sm"
            />
            <div class="grid min-w-0">
              <span class="font-medium wrap-anywhere">
                {{ data.joinable.organizationName }}
              </span>
              <span
                class="text-xs wrap-anywhere opacity-70"
                data-testid="organizations-joinable-note"
              >
                {{ describeJoinable(data.joinable) }}
              </span>
            </div>
          </div>
          <UiButton
            v-if="data.joinable.requestState !== 'declined'"
            :to="ORGANIZATION_JOIN_PATH"
            :text="data.joinable.requestState === 'pending'
              ? 'See request'
              : 'See organization'"
            size="sm"
            normal-case
            class="hitslop"
            data-testid="organizations-join"
          />
        </div>
      </ProfileSecuritySectionCard>
      <ProfileSecuritySectionCard
        heading="Your organizations"
        data-testid="organizations-list"
      >
        <div class="grid gap-4">
          <p
            v-if="!data.organizations.length"
            class="text-sm text-base-content/70"
            data-testid="organizations-empty"
          >
            You are not in an organization yet.
          </p>
          <ul
            v-else
            class="grid divide-y divide-base-300"
          >
            <li
              v-for="organization in data.organizations"
              :key="organization.id"
              class="py-1"
            >
              <NuxtLink
                :to="`/organizations/${organization.slug}`"
                class="flex items-center justify-between gap-3 rounded-box px-2 py-2 -mx-2 hover:bg-base-200/60 pointer-coarse:min-h-12"
                :data-testid="`organizations-item-${organization.slug}`"
              >
                <span class="flex min-w-0 items-center gap-3">
                  <OrganizationLogo
                    :logo-url="organization.logoUrl"
                    size="sm"
                  />
                  <span class="min-w-0 font-medium wrap-anywhere">
                    {{ organization.name }}
                  </span>
                  <OrganizationRoleBadge :role="organization.role" />
                  <OrganizationSuspendedBadge v-if="organization.isSuspended" />
                </span>
                <Icon
                  name="lucide:chevron-right"
                  size="20"
                  class="shrink-0"
                  aria-hidden="true"
                />
              </NuxtLink>
            </li>
          </ul>
          <template v-if="data.canCreate">
            <OrganizationTwoFactorAlert
              v-if="data.isTwoFactorMissing"
              purpose="create an organization"
            />
            <div v-else>
              <UiButton
                to="/profile/organizations/new"
                text="Create organization"
                icon-name="lucide:plus"
                :icon-size="16"
                size="sm"
                mode="default"
                outline
                normal-case
                class="hitslop"
                data-testid="organizations-create"
              />
            </div>
          </template>
        </div>
      </ProfileSecuritySectionCard>
    </template>
  </div>
</template>
<script setup lang="ts">
import { ORGANIZATION_JOIN_PATH } from '#shared/utils/organization-domains'
import { buildOrganizationInvitationPath } from '#shared/utils/organizations'

definePageMeta({
  layout: 'profile',
  middleware: ['organizations'],
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Organizations',
  robots: 'noindex, nofollow',
})

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/organizations',
  { key: 'organizations' },
)
</script>
