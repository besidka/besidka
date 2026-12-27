<template>
  <div class="grid gap-6">
    <section
      class="bubble rounded-box grid gap-4 p-6"
      data-testid="admin-organizations-list"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-lg font-bold">Organizations</h2>
        <span
          v-if="list"
          class="text-sm text-base-content/70 tabular-nums"
          data-testid="admin-organizations-total"
        >
          {{ formatOrganizations(list.total) }}
        </span>
      </div>
      <label
        class="input w-full"
        for="admin-organizations-search"
      >
        <Icon
          name="lucide:search"
          size="16"
          class="opacity-60"
          aria-hidden="true"
        />
        <input
          id="admin-organizations-search"
          v-model="searchText"
          type="search"
          autocomplete="off"
          class="grow"
          placeholder="Name, address, owner or number"
          aria-label="Search organizations"
          data-testid="admin-organizations-search"
        >
        <span
          v-if="listStatus === 'pending' && list"
          class="loading loading-spinner loading-xs"
        />
      </label>
      <div
        v-if="listStatus === 'pending' && !list"
        class="grid gap-2"
        data-testid="admin-organizations-loading"
      >
        <div
          v-for="index in 5"
          :key="index"
          class="skeleton skeleton--default h-12 w-full"
        />
      </div>
      <div
        v-else-if="listError || !list"
        role="alert"
        class="alert alert-error alert-soft"
        data-testid="admin-organizations-error"
      >
        <Icon
          name="lucide:circle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>The organizations did not load.</span>
        <UiButton
          text="Retry"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          @click="refreshList()"
        />
      </div>
      <p
        v-else-if="!list.organizations.length"
        class="text-sm text-base-content/70"
        data-testid="admin-organizations-empty"
      >
        {{ searchQuery ? 'No organization matches.' : 'No organizations yet.' }}
      </p>
      <div
        v-else
        class="grid gap-4"
        :class="{ 'opacity-60': listStatus === 'pending' }"
        :aria-busy="listStatus === 'pending'"
      >
        <div class="overflow-x-auto max-md:hidden">
          <table
            class="table table-sm"
            data-testid="admin-organizations-table"
          >
            <thead>
              <tr>
                <th class="text-right">#</th>
                <th>Organization</th>
                <th>Owner</th>
                <th>Members</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="organization in list.organizations"
                :key="organization.id"
                class="cursor-pointer hover:bg-base-200/60"
                :data-testid="`admin-organizations-row-${organization.id}`"
                @click="onRowClick($event, organization.id)"
              >
                <td class="text-right tabular-nums opacity-70">
                  {{ organization.id }}
                </td>
                <td>
                  <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <NuxtLink
                      :to="rowLink(organization.id)"
                      class="link link-hover -ml-1.5 grid min-w-0 rounded-box px-1.5 py-0.5 outline-offset-2"
                    >
                      <span class="font-medium wrap-anywhere">
                        {{ organization.name }}
                      </span>
                      <span class="text-xs wrap-anywhere opacity-70">
                        {{ organization.slug }}
                      </span>
                    </NuxtLink>
                    <OrganizationSuspendedBadge
                      v-if="organization.isSuspended"
                    />
                  </span>
                </td>
                <td class="wrap-anywhere">
                  {{ formatOwners(organization) }}
                </td>
                <td class="tabular-nums whitespace-nowrap">
                  {{ organization.members }} of {{ organization.seats }}
                </td>
                <td class="tabular-nums whitespace-nowrap">
                  {{ organization.createdDay }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul
          class="grid divide-y divide-base-300 md:hidden"
          data-testid="admin-organizations-cards"
        >
          <li
            v-for="organization in list.organizations"
            :key="organization.id"
          >
            <NuxtLink
              :to="rowLink(organization.id)"
              class="grid gap-2 rounded-box px-2 py-3 hover:bg-base-200/60 pointer-coarse:min-h-12"
            >
              <span class="grid min-w-0">
                <span class="font-medium wrap-anywhere">
                  {{ organization.name }}
                </span>
                <span class="text-xs wrap-anywhere opacity-70">
                  #{{ organization.id }} · {{ formatOwners(organization) }} ·
                  <span class="whitespace-nowrap">
                    {{ organization.members }} of {{ organization.seats }} seats
                  </span> ·
                  <span class="whitespace-nowrap">
                    {{ organization.createdDay }}
                  </span>
                </span>
              </span>
              <OrganizationSuspendedBadge
                v-if="organization.isSuspended"
                class="justify-self-start"
              />
            </NuxtLink>
          </li>
        </ul>
        <UiPagination
          :page="list.page"
          :page-count="list.pageCount"
          :to="pageLink"
        />
        <p
          class="text-center text-xs text-base-content/70 tabular-nums"
          data-testid="admin-organizations-range"
        >
          {{ rangeText }}
        </p>
      </div>
    </section>
    <AdminOrganizationCreation />
  </div>
</template>
<script setup lang="ts">
import { LazyAdminOrganizationPanel } from '#components'

definePageMeta({
  layout: 'admin',
  middleware: ['admin'],
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Organizations · Admin',
  robots: 'noindex, nofollow',
})

const {
  searchQuery,
  searchText,
  listQuery,
  rowLink,
  onRowClick,
  pageLink,
  keepPageInRange,
} = useAdminList({
  panelParam: 'organization',
  viewKeyPrefix: ADMIN_ORGANIZATION_VIEW_KEY_PREFIX,
  buildPanel: (organizationId) => {
    return {
      title: `Organization #${organizationId}`,
      component: LazyAdminOrganizationPanel,
      props: { organizationId },
    }
  },
})

const {
  data: list,
  status: listStatus,
  error: listError,
  refresh: refreshList,
} = await useLazyFetch('/api/v1/admin/organizations', {
  key: 'admin-organizations-list',
  query: listQuery,
})

const rangeText = computed<string>(() => {
  return list.value
    ? formatAdminListRange(list.value, list.value.organizations.length)
    : ''
})

keepPageInRange(list)

function formatOrganizations(total: number): string {
  return `${total} ${total === 1 ? 'organization' : 'organizations'}`
}

function formatOwners(organization: {
  owners: { email: string }[]
  ownersTotal: number
}): string {
  const [first] = organization.owners

  if (!first) {
    return 'No owner'
  }

  return organization.ownersTotal > 1
    ? `${first.email} and ${organization.ownersTotal - 1} more`
    : first.email
}
</script>
