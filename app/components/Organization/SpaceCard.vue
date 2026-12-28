<template>
  <section
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-space"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Chats and files</h2>
      <p class="text-sm text-base-content/70">
        Totals of everybody. Nobody but the author sees what is inside.
      </p>
    </div>
    <div
      v-if="status === 'pending' && !data"
      class="skeleton skeleton--default h-16 w-full"
    />
    <OrganizationLoadError
      v-else-if="error || !data"
      message="The totals did not load."
      @retry="refresh()"
    />
    <template v-else>
      <dl
        class="grid grid-cols-2 gap-3 sm:grid-cols-4"
        data-testid="organization-totals"
      >
        <div
          v-for="total in totals"
          :key="total.label"
          class="rounded-box bg-base-200/60 p-3"
        >
          <dt class="text-xs text-base-content/70">{{ total.label }}</dt>
          <dd class="text-lg font-bold tabular-nums">{{ total.value }}</dd>
        </div>
      </dl>
      <div
        v-if="data.formerMembers.length"
        class="grid gap-1"
        data-testid="organization-former-members"
      >
        <h3 class="font-bold">Left by former members</h3>
        <p class="text-sm text-base-content/70">
          Nobody can open these any more. If the person joins again, they get
          them back.
        </p>
        <ul class="grid divide-y divide-base-300">
          <li
            v-for="member in data.formerMembers"
            :key="member.userId"
            class="flex flex-wrap items-center justify-between gap-3 py-3"
            :data-testid="`organization-former-member-${member.userId}`"
          >
            <div class="grid min-w-0">
              <span class="font-medium wrap-anywhere">{{ member.name }}</span>
              <span class="text-xs opacity-70">
                <AdminUserEmail :email="member.email" />
              </span>
              <span class="text-xs opacity-70 tabular-nums">
                {{ describeLeftData(member) }}
              </span>
            </div>
            <UiCountdownButton
              v-if="organization.canUse"
              text="Delete"
              :action-text="`Deleting everything of ${member.name}`"
              size="sm"
              outline
              class="hitslop pointer-coarse:min-h-12"
              :disabled="isPending"
              :data-testid="`organization-former-delete-${member.userId}`"
              @confirm="deleteLeftData(member)"
            />
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>
<script setup lang="ts">
import type {
  OrganizationDetail,
  OrganizationFormerMember,
  OrganizationFormerMemberDeletion,
  OrganizationSpacePayload,
} from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { data, status, error, refresh } = await useLazyFetch<
  OrganizationSpacePayload
>(
  () => `/api/v1/organizations/${props.organization.slug}/space`,
  { key: computed(() => `organization-space:${props.organization.slug}`) },
)

const { isPending, run } = useOrganizationChange()

const totals = computed(() => {
  const counts = data.value?.totals

  if (!counts) {
    return []
  }

  return [
    { label: 'Chats', value: counts.chats.toLocaleString('en-US') },
    { label: 'Projects', value: counts.projects.toLocaleString('en-US') },
    { label: 'Files', value: counts.files.toLocaleString('en-US') },
    { label: 'Size of files', value: formatFileSize(counts.filesBytes) },
  ]
})

function describeCount(
  count: number,
  one: string,
  many: string = `${one}s`,
): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
}

function describeLeftData(member: OrganizationFormerMember): string {
  return [
    describeCount(member.chats, 'chat'),
    describeCount(member.projects, 'project'),
    describeCount(member.files, 'file'),
    ...(member.memoryEntries > 0
      ? [describeCount(member.memoryEntries, 'memory entry', 'memory entries')]
      : []),
  ].join(', ')
}

function deleteNextPart(member: OrganizationFormerMember) {
  return withAdminStepUp(() => {
    return $fetch<OrganizationFormerMemberDeletion>(
      `/api/v1/organizations/${props.organization.slug}/space`
      + `/former-members/${member.userId}`,
      { method: 'DELETE' },
    )
  })
}

/** The server deletes one part a request, so a long list never times out. */
async function deleteLeftData(member: OrganizationFormerMember) {
  const isDeleted = await run(async () => {
    let hasMore = true

    while (hasMore) {
      hasMore = (await deleteNextPart(member)).hasMore
    }
  }, 'The data was not deleted')

  if (isDeleted) {
    useSuccessMessage(`Everything that ${member.name} left is deleted`)
  }

  await refresh()
}
</script>
