<template>
  <section
    class="grid gap-4"
    aria-labelledby="admin-organization-details-heading"
    data-testid="admin-organization-details"
  >
    <div class="grid gap-1">
      <h3
        id="admin-organization-details-heading"
        class="font-medium wrap-anywhere"
      >
        {{ organization.name }}
      </h3>
      <OrganizationSuspendedBadge
        v-if="organization.isSuspended"
        class="mt-1 justify-self-start"
      />
    </div>
    <dl class="grid gap-x-6 gap-y-3 @lg:grid-cols-2">
      <div
        v-for="row in rows"
        :key="row.id"
        class="grid gap-0.5"
      >
        <dt class="text-xs text-base-content/70">{{ row.label }}</dt>
        <dd
          class="text-sm wrap-anywhere"
          :data-testid="`admin-organization-details-${row.id}`"
        >
          {{ row.value }}
        </dd>
      </div>
    </dl>
    <div class="grid gap-2">
      <h4 class="text-xs text-base-content/70">Owners</h4>
      <ul
        v-if="organization.owners.length"
        class="grid gap-2"
        data-testid="admin-organization-owners"
      >
        <li
          v-for="owner in organization.owners"
          :key="owner.id"
        >
          <NuxtLink
            :to="{ path: '/admin/users', query: { user: String(owner.id) } }"
            class="link link-hover -ml-1.5 inline-grid min-w-0 rounded-box px-1.5 py-0.5 outline-offset-2 pointer-coarse:min-h-12"
          >
            <AdminUserEmail
              :email="owner.email"
              class="text-sm font-medium"
            />
            <span class="text-xs wrap-anywhere opacity-70">
              {{ owner.name }}
            </span>
          </NuxtLink>
        </li>
        <li
          v-if="hiddenOwners > 0"
          class="text-xs text-base-content/70"
        >
          And {{ hiddenOwners }} more
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-base-content/70"
      >
        No owner.
      </p>
    </div>
    <p class="text-xs text-base-content/70">
      You see owners, numbers and settings here. Chats, files, keys and the
      list of members stay inside the organization.
    </p>
  </section>
</template>
<script setup lang="ts">
import type { AdminOrganizationDetail } from '#shared/types/admin-organizations.d'

const props = defineProps<{
  organization: AdminOrganizationDetail
}>()

const hiddenOwners = computed<number>(() => {
  return props.organization.ownersTotal - props.organization.owners.length
})

const rows = computed(() => {
  const { organization } = props

  return [
    { id: 'slug', label: 'Address', value: organization.slug },
    { id: 'created', label: 'Created', value: organization.createdDay },
    {
      id: 'members',
      label: 'Members',
      value: formatMembersByRole(organization.membersByRole),
    },
    {
      id: 'invitations',
      label: 'Open invitations',
      value: String(organization.openInvitations),
    },
  ]
})
</script>
