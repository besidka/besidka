<template>
  <div
    class="@container flex flex-col gap-6 py-4"
    data-testid="admin-organization-panel"
  >
    <UiSidePanelSkeleton v-if="status === 'pending' && !detail" />
    <div
      v-else-if="isNotFound"
      role="alert"
      class="alert alert-warning alert-soft"
      data-testid="admin-organization-not-found"
    >
      <Icon
        name="lucide:circle-alert"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>This organization does not exist.</span>
    </div>
    <div
      v-else-if="error || !detail"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-organization-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>The organization did not load.</span>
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
      <AdminOrganizationDetails :organization="detail" />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminOrganizationSeats
        :organization="detail"
        @changed="onChanged"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminOrganizationStorage
        :organization="detail"
        @changed="onChanged"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminOrganizationFeatures
        :organization="detail"
        @changed="onChanged"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminOrganizationSuspension
        :organization="detail"
        @changed="onChanged"
      />
      <div
        class="h-px bg-base-content/10"
        aria-hidden="true"
      />
      <AdminChangeHistory
        :history-key="getAdminOrganizationHistoryKey(detail.id)"
        :target="{ targetOrganizationId: detail.id }"
        :describe="describeAdminOrganizationChange"
        empty-text="No admin change for this organization yet."
        data-testid="admin-organization-history"
      />
    </template>
  </div>
</template>
<script setup lang="ts">
const props = defineProps<{
  organizationId: number
}>()

const { data: detail, status, error, refresh } = await useLazyFetch(
  () => `/api/v1/admin/organizations/${props.organizationId}`,
  { server: false },
)

const isNotFound = computed<boolean>(() => {
  const statusCode = error.value?.statusCode

  return statusCode === 404 || statusCode === 400
})

async function onChanged() {
  await Promise.all([
    refresh(),
    refreshNuxtData([
      getAdminOrganizationHistoryKey(props.organizationId),
      'admin-organizations-list',
    ]),
  ])
}
</script>
