<template>
  <div
    class="@container flex flex-col gap-6 py-4"
    data-testid="admin-user-panel"
  >
    <UiSidePanelSkeleton v-if="status === 'pending' && !detail" />
    <div
      v-else-if="isNotFound"
      role="alert"
      class="alert alert-warning alert-soft"
      data-testid="admin-user-not-found"
    >
      <Icon
        name="lucide:user-x"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>This account does not exist.</span>
    </div>
    <div
      v-else-if="error || !detail"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-user-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>The account did not load.</span>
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
    <template v-else>
      <div
        class="grid gap-1"
        data-testid="admin-user-header"
      >
        <AdminUserEmail
          :email="detail.account.email"
          class="block font-medium"
        />
        <p class="text-sm text-base-content/70 break-all">
          {{ detail.account.name }}
        </p>
        <AdminUserBadges
          class="mt-1"
          :tier="detail.storage.plan.tier"
          :roles="detail.access.roles"
          :is-env-admin="detail.account.isEnvAdmin"
          :email-verified="detail.account.emailVerified"
        />
      </div>
      <AdminUserAccount
        :account="detail.account"
        :milestones="detail.milestones"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminUserStoragePlan
        :user-id="detail.account.id"
        :storage="detail.storage"
        @saved="onChanged"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminUserAccess
        :user-id="detail.account.id"
        :access="detail.access"
        :is-env-admin="detail.account.isEnvAdmin"
        @changed="onChanged"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminUserUsage
        :user-id="detail.account.id"
        :counts="detail.counts"
        :storage-files="storageFiles"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminUserLegal
        :user-id="detail.account.id"
        :consents="detail.consents"
        :legal="detail.legal"
        @changed="onChanged"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminChangeHistory
        :history-key="getAdminUserHistoryKey(detail.account.id)"
        :target="{ targetUserId: detail.account.id }"
        :describe="describeAdminUserChange"
        empty-text="No admin change for this account yet."
        data-testid="admin-user-history"
      />
    </template>
  </div>
</template>
<script setup lang="ts">
const props = defineProps<{
  userId: number
}>()

const { data: detail, status, error, refresh } = await useLazyFetch(
  () => `/api/v1/admin/users/${props.userId}`,
  { server: false },
)

const isNotFound = computed<boolean>(() => {
  const statusCode = error.value?.statusCode

  return statusCode === 404 || statusCode === 400
})

const storageFiles = computed<number>(() => {
  return detail.value?.storage.breakdown.categories.reduce((total, row) => {
    return total + row.count
  }, 0) ?? 0
})

async function onChanged() {
  await Promise.all([
    refresh(),
    refreshNuxtData([
      getAdminUserHistoryKey(props.userId),
      'admin-users-list',
      'admin-roles',
    ]),
  ])
}
</script>
