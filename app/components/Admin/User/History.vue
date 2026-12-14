<template>
  <section
    class="grid gap-3"
    aria-labelledby="admin-user-history-heading"
    data-testid="admin-user-history"
  >
    <h3
      id="admin-user-history-heading"
      class="font-medium"
    >
      Admin changes
    </h3>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
      aria-hidden="true"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
    >
      <span>The changes did not load.</span>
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
    <p
      v-else-if="!entries.length"
      class="text-sm text-base-content/70"
    >
      No admin change for this account yet.
    </p>
    <ul
      v-else
      class="grid divide-y divide-base-300"
      data-testid="admin-user-history-list"
    >
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="grid gap-1 py-2"
      >
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="badge badge-soft badge-sm">{{ entry.action }}</span>
          <code
            v-if="entry.flag"
            class="text-xs"
          >{{ entry.flag }}</code>
          <span class="ml-auto text-xs text-base-content/70">
            <UiLocalDate
              v-if="entry.createdAt"
              :value="entry.createdAt * 1000"
              with-time
            />
          </span>
        </div>
        <pre
          v-if="entry.after"
          class="bg-base-200/60 rounded-box p-2 text-xs whitespace-pre-wrap break-all"
        >{{ formatAuditSnapshot(entry.after) }}</pre>
      </li>
    </ul>
    <p class="text-xs text-base-content/70">
      The latest {{ HISTORY_LIMIT }} changes. The full log is on the Audit tab.
    </p>
  </section>
</template>
<script setup lang="ts">
const props = defineProps<{
  userId: number
}>()

const HISTORY_LIMIT = 10

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/audit',
  {
    key: getAdminUserHistoryKey(props.userId),
    query: computed(() => {
      return { targetUserId: props.userId }
    }),
    server: false,
  },
)

const entries = computed(() => {
  return (data.value?.entries ?? []).slice(0, HISTORY_LIMIT)
})

</script>
