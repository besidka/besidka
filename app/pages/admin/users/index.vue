<template>
  <div class="grid gap-6">
    <section
      class="bubble rounded-box grid gap-4 p-6"
      data-testid="admin-users-list"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-lg font-bold">Accounts</h2>
        <span
          v-if="list"
          class="text-sm text-base-content/70 tabular-nums"
          data-testid="admin-users-total"
        >
          {{ formatAccounts(list.total) }}
        </span>
      </div>
      <label
        class="input w-full"
        for="admin-users-search"
      >
        <Icon
          name="lucide:search"
          size="16"
          class="opacity-60"
          aria-hidden="true"
        />
        <input
          id="admin-users-search"
          v-model="searchText"
          type="search"
          autocomplete="off"
          class="grow"
          placeholder="Email, name or account number"
          aria-label="Search accounts"
          data-testid="admin-users-search"
        >
        <span
          v-if="listStatus === 'pending' && list"
          class="loading loading-spinner loading-xs"
        />
      </label>
      <div
        v-if="listStatus === 'pending' && !list"
        class="grid gap-2"
        data-testid="admin-users-loading"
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
        data-testid="admin-users-error"
      >
        <Icon
          name="lucide:circle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>The accounts did not load.</span>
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
        v-else-if="!list.users.length"
        class="text-sm text-base-content/70"
        data-testid="admin-users-empty"
      >
        {{ searchQuery ? 'No account matches.' : 'No accounts yet.' }}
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
            data-testid="admin-users-table"
          >
            <thead>
              <tr>
                <th class="text-right">#</th>
                <th>Account</th>
                <th>Signed up</th>
                <th>Plan</th>
                <th>Roles</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="user in list.users"
                :key="user.id"
                class="cursor-pointer hover:bg-base-200/60"
                :data-testid="`admin-users-row-${user.id}`"
                @click="onRowClick($event, user.id)"
              >
                <td class="text-right tabular-nums opacity-70">
                  {{ user.id }}
                </td>
                <td>
                  <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <NuxtLink
                      :to="userLink(user.id)"
                      class="link link-hover -ml-1.5 grid min-w-0 rounded-box px-1.5 py-0.5 outline-offset-2"
                    >
                      <AdminUserEmail
                        :email="user.email"
                        class="font-medium"
                      />
                      <span class="text-xs opacity-70">{{ user.name }}</span>
                    </NuxtLink>
                    <AdminUserBadges :email-verified="user.emailVerified" />
                  </span>
                </td>
                <td class="tabular-nums whitespace-nowrap">
                  {{ user.createdDay }}
                </td>
                <td>
                  <AdminUserBadges :tier="user.tier" />
                </td>
                <td>
                  <AdminUserBadges
                    :roles="user.roles"
                    :is-env-admin="user.isEnvAdmin"
                    show-empty
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul
          class="grid divide-y divide-base-300 md:hidden"
          data-testid="admin-users-cards"
        >
          <li
            v-for="user in list.users"
            :key="user.id"
          >
            <NuxtLink
              :to="userLink(user.id)"
              class="grid gap-2 rounded-box px-2 py-3 hover:bg-base-200/60 pointer-coarse:min-h-12"
            >
              <span class="grid min-w-0">
                <AdminUserEmail
                  :email="user.email"
                  class="font-medium"
                />
                <span class="text-xs opacity-70">
                  #{{ user.id }} · {{ user.name }} · {{ user.createdDay }}
                </span>
              </span>
              <AdminUserBadges
                :tier="user.tier"
                :roles="user.roles"
                :is-env-admin="user.isEnvAdmin"
                :email-verified="user.emailVerified"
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
          data-testid="admin-users-range"
        >
          {{ rangeText }}
        </p>
      </div>
    </section>
    <section
      class="bubble rounded-box relative z-10 grid gap-4 p-6"
      data-testid="admin-add-tester"
    >
      <div class="grid gap-1">
        <h2 class="text-lg font-bold">Add a tester</h2>
        <p class="text-sm text-base-content/70">
          Testers get every feature whose rule allows the tester role. Only
          the tester role can be given here; admins come from
          <code>NUXT_ADMIN_EMAILS</code>.
        </p>
      </div>
      <AdminUserSearch @select="addTester" />
    </section>
    <section
      class="bubble rounded-box grid gap-4 p-6"
      data-testid="admin-roles"
    >
      <h2 class="text-lg font-bold">Roles</h2>
      <div
        v-if="status === 'pending' && !data"
        class="grid gap-2"
      >
        <div class="skeleton skeleton--default h-12 w-full" />
        <div class="skeleton skeleton--default h-12 w-full" />
      </div>
      <div
        v-else-if="error || !data"
        role="alert"
        class="alert alert-error alert-soft"
      >
        <span>The roles did not load.</span>
        <UiButton
          text="Retry"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          @click="refresh()"
        />
      </div>
      <ul
        v-else
        class="grid divide-y divide-base-300 text-xs"
        data-testid="admin-roles-list"
      >
        <li
          v-for="admin in data.envAdmins"
          :key="`env-${admin.id}`"
          class="flex flex-wrap items-center justify-between gap-3 py-3"
        >
          <NuxtLink
            :to="userLink(admin.id)"
            class="link link-hover -ml-1.5 grid min-w-0 rounded-box px-1.5 py-0.5 outline-offset-2"
          >
            <AdminUserEmail
              :email="admin.email"
              class="font-medium"
            />
            <span class="text-xs opacity-70">{{ admin.name }}</span>
          </NuxtLink>
          <span class="flex items-center gap-2">
            <span class="badge badge-soft badge-info badge-sm">admin</span>
            <span
              class="badge badge-soft badge-sm"
              data-testid="admin-env-badge"
            >
              from env
            </span>
          </span>
        </li>
        <li
          v-for="role in data.roles"
          :key="role.id"
          class="flex flex-wrap items-center justify-between gap-3 py-3"
        >
          <NuxtLink
            v-if="role.email"
            :to="userLink(role.userId)"
            class="link link-hover -ml-1.5 grid min-w-0 rounded-box px-1.5 py-0.5 outline-offset-2"
          >
            <AdminUserEmail
              :email="role.email"
              class="font-medium"
            />
            <span class="text-xs opacity-70">{{ role.name }}</span>
          </NuxtLink>
          <span
            v-else
            class="grid min-w-0"
          >
            <span class="font-medium break-all">
              Deleted account #{{ role.userId }}
            </span>
          </span>
          <span class="flex items-center gap-2">
            <span
              class="badge badge-soft badge-sm"
              :class="{ 'badge-info': role.role === 'admin' }"
            >
              {{ role.role }}
            </span>
            <UiCountdownButton
              v-if="isAssignable(role.role)"
              text="Remove role"
              :action-text="`Removing the ${role.role} role`"
              size="sm"
              outline
              class="hitslop"
              :disabled="isSaving"
              :data-testid="`admin-role-revoke-${role.id}`"
              @confirm="revokeRole(role)"
            />
          </span>
        </li>
        <li
          v-if="!data.envAdmins.length && !data.roles.length"
          class="py-3 text-sm text-base-content/70"
        >
          No account has a role yet.
        </li>
      </ul>
    </section>
  </div>
</template>
<script setup lang="ts">
import { parseError } from 'evlog'
import { ASSIGNABLE_FEATURE_ROLES } from '#shared/utils/features/admin-schemas'
import { LazyAdminUserPanel } from '#components'
import { parseAdminUsersPage } from '~/utils/admin-users'
import type { AdminSearchUser } from '~/utils/admin-features'

interface AdminRoleRow {
  id: number
  userId: number
  role: string
  email: string | null
}

definePageMeta({
  layout: 'admin',
  middleware: ['admin'],
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Users · Admin',
  robots: 'noindex, nofollow',
})

const route = useRoute()

const currentPage = computed<number>(() => {
  return parseAdminUsersPage(route.query.page)
})
const searchQuery = computed<string>(() => {
  return typeof route.query.q === 'string' ? route.query.q.trim() : ''
})
const searchText = shallowRef<string>(searchQuery.value)

const listQuery = computed(() => {
  return {
    page: currentPage.value,
    q: searchQuery.value || undefined,
  }
})

const {
  data: list,
  status: listStatus,
  error: listError,
  refresh: refreshList,
} = await useLazyFetch('/api/v1/admin/users', {
  key: 'admin-users-list',
  query: listQuery,
})

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/roles',
  { key: 'admin-roles' },
)

const isSaving = shallowRef<boolean>(false)

const rangeText = computed<string>(() => {
  if (!list.value || !list.value.users.length) {
    return ''
  }

  const first = (list.value.page - 1) * list.value.pageSize + 1
  const last = first + list.value.users.length - 1

  return `${first} to ${last} of ${list.value.total}`
})

const applySearch = useDebounceFn(async (text: string) => {
  const trimmed = text.trim()

  if (trimmed === searchQuery.value) {
    return
  }

  await navigateTo({
    query: {
      q: trimmed || undefined,
      user: route.query.user,
    },
  }, { replace: true })
}, 300)

watch(searchText, (text) => {
  applySearch(text)
})

watch(searchQuery, (query) => {
  if (query !== searchText.value.trim()) {
    searchText.value = query
  }
})

watch(list, async (value) => {
  if (!value || value.page <= value.pageCount) {
    return
  }

  await navigateTo({
    query: { ...route.query, page: pageQueryValue(value.pageCount) },
  }, { replace: true })
}, { immediate: true })

const sidePanel = useSidePanel()

const openUserId = computed<number | null>(() => {
  const raw = Array.isArray(route.query.user)
    ? route.query.user[0]
    : route.query.user

  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    return null
  }

  const id = Number(raw)

  return Number.isSafeInteger(id) && id > 0 ? id : null
})

function userLink(userId: number) {
  return { query: { ...route.query, user: String(userId) } }
}

function syncPanelWithRoute() {
  const userId = openUserId.value
  const currentKey = sidePanel.viewKey.value
  const isUserView = currentKey?.startsWith(ADMIN_USER_VIEW_KEY_PREFIX)

  if (userId === null) {
    if (isUserView) {
      sidePanel.close()
    }

    return
  }

  const viewKey = `${ADMIN_USER_VIEW_KEY_PREFIX}${userId}`

  if (currentKey === viewKey) {
    return
  }

  sidePanel.open({
    viewKey,
    title: `Account #${userId}`,
    mode: 'detail',
    component: LazyAdminUserPanel,
    props: { userId },
  })
}

onMounted(() => {
  syncPanelWithRoute()
})

watch(openUserId, () => {
  syncPanelWithRoute()
})

watch(sidePanel.viewKey, async (viewKey) => {
  if (openUserId.value === null) {
    return
  }

  if (viewKey?.startsWith(ADMIN_USER_VIEW_KEY_PREFIX)) {
    return
  }

  const query = { ...route.query }

  delete query.user

  await navigateTo({ query }, { replace: true })
})

onBeforeUnmount(() => {
  if (sidePanel.viewKey.value?.startsWith(ADMIN_USER_VIEW_KEY_PREFIX)) {
    sidePanel.close()
  }
})

async function onRowClick(event: MouseEvent, userId: number) {
  const target = event.target as HTMLElement | null

  if (target?.closest('a, button')) {
    return
  }

  if (window.getSelection()?.toString()) {
    return
  }

  await navigateTo(userLink(userId))
}

function pageQueryValue(page: number): string | undefined {
  return page > 1 ? String(page) : undefined
}

function pageLink(page: number) {
  return {
    query: {
      ...route.query,
      page: pageQueryValue(page),
    },
  }
}

function formatAccounts(total: number): string {
  return `${total} ${total === 1 ? 'account' : 'accounts'}`
}

function isAssignable(role: string): boolean {
  return (ASSIGNABLE_FEATURE_ROLES as readonly string[]).includes(role)
}

async function addTester(user: AdminSearchUser) {
  if (user.roles.some(role => role.role === 'tester')) {
    useSuccessMessage(`${user.email} is already a tester`)

    return
  }

  isSaving.value = true

  try {
    await withAdminStepUp(() => {
      return $fetch('/api/v1/admin/roles', {
        method: 'POST',
        body: { userId: user.id, role: 'tester' },
      })
    })
    await Promise.all([refresh(), refreshList()])
    useSuccessMessage(`${user.email} is now a tester`)
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to add the tester',
      parsedException.why,
    )
  } finally {
    isSaving.value = false
  }
}

async function revokeRole(role: AdminRoleRow) {
  isSaving.value = true

  try {
    await withAdminStepUp(() => {
      return $fetch(`/api/v1/admin/roles/${role.id}/revoke`, { method: 'POST' })
    })
    await Promise.all([refresh(), refreshList()])
    useSuccessMessage('Role removed')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to remove the role',
      parsedException.why,
    )
  } finally {
    isSaving.value = false
  }
}
</script>
