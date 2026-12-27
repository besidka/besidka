<template>
  <section
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-members"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Members</h2>
      <p
        v-if="organization.seats"
        class="text-sm text-base-content/70 tabular-nums"
        data-testid="organization-seats"
      >
        {{ describeOrganizationSeats(organization.seats) }}
      </p>
    </div>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div
        v-for="index in 3"
        :key="index"
        class="skeleton skeleton--default h-12 w-full"
      />
    </div>
    <OrganizationLoadError
      v-else-if="error || !data"
      message="The members did not load."
      @retry="refresh()"
    />
    <template v-else>
      <ul class="grid divide-y divide-base-300">
        <li
          v-for="member in data.members"
          :key="member.id"
          class="flex flex-wrap items-center justify-between gap-3 py-3"
          :data-testid="`organization-member-${member.id}`"
        >
          <div class="grid min-w-0">
            <span class="font-medium wrap-anywhere">
              {{ member.name }}
              <span
                v-if="member.isYou"
                class="font-normal opacity-70"
              >(you)</span>
            </span>
            <span class="text-xs opacity-70">
              <AdminUserEmail :email="member.email" />
            </span>
            <span class="text-xs opacity-70">
              Joined <UiLocalDate :value="member.joinedAt" />
            </span>
          </div>
          <div class="flex items-center gap-3">
            <OrganizationRoleBadge
              v-if="!canManage(member)"
              :role="member.role"
            />
            <template v-else>
              <select
                :key="selectKey"
                class="select select-sm w-auto pointer-coarse:min-h-12"
                :aria-label="`Role of ${member.name}`"
                :value="member.role"
                :disabled="isPending"
                :data-testid="`organization-member-role-${member.id}`"
                @change="onRoleChange(member, $event)"
              >
                <option
                  v-for="role in assignableRoles"
                  :key="role"
                  :value="role"
                >
                  {{ ORGANIZATION_ROLE_LABELS[role] }}
                </option>
              </select>
              <UiCountdownButton
                v-if="organization.canUse"
                text="Remove"
                :action-text="`Removing ${member.name}`"
                size="sm"
                outline
                class="hitslop pointer-coarse:min-h-12"
                :disabled="isPending"
                :data-testid="`organization-member-remove-${member.id}`"
                @confirm="removeMember(member)"
              />
            </template>
          </div>
        </li>
      </ul>
      <UiPagination
        v-if="pageCount > 1"
        :page="page"
        :page-count="pageCount"
        :to="pageLink"
      />
    </template>
  </section>
</template>
<script setup lang="ts">
import type {
  OrganizationDetail,
  OrganizationMemberItem,
  OrganizationMembersPayload,
} from '#shared/types/organizations.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import { parseAdminUsersPage } from '~/utils/admin-users'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const route = useRoute()
const page = computed<number>(() => parseAdminUsersPage(route.query.page))

const { data, status, error, refresh } = await useLazyFetch<
  OrganizationMembersPayload
>(() => `/api/v1/organizations/${props.organization.slug}/members`, {
  key: computed(() => `organization-members:${props.organization.slug}`),
  query: { page },
})

const { isPending, run } = useOrganizationChange()

/** A new key draws the select again with the saved role. */
const selectKey = shallowRef<number>(0)

const pageCount = computed<number>(() => {
  return data.value ? Math.ceil(data.value.total / data.value.pageSize) : 0
})

const assignableRoles = computed<OrganizationRole[]>(() => {
  return getAssignableOrganizationRoles(props.organization.role)
})

function pageLink(target: number) {
  return { query: { page: target > 1 ? String(target) : undefined } }
}

function canManage(member: OrganizationMemberItem): boolean {
  return !member.isYou && assignableRoles.value.includes(member.role)
}

async function finish(isSaved: boolean, message: string) {
  if (isSaved) {
    useSuccessMessage(message)
  }

  await refresh()
  selectKey.value++
  emit('changed')
}

async function onRoleChange(member: OrganizationMemberItem, event: Event) {
  const role = (event.target as HTMLSelectElement).value as OrganizationRole

  if (role === 'owner') {
    const answer = await useConfirm({
      text: `Make ${member.name} an owner?`,
      subtitle: 'An owner can change everything, remove you and delete the '
        + 'organization.',
      actions: ['Make owner'],
      labelDecline: 'Cancel',
    })

    if (!answer) {
      selectKey.value++

      return
    }
  }

  const isSaved = await run(
    () => postOrganization('update-member-role', {
      organizationId: props.organization.id,
      memberId: member.id,
      role,
    }),
    'The role was not changed',
  )

  await finish(
    isSaved,
    `${member.name} is now ${role === 'member' ? 'a' : 'an'} ${role}`,
  )
}

async function removeMember(member: OrganizationMemberItem) {
  const isSaved = await run(
    () => postOrganization('remove-member', {
      organizationId: props.organization.id,
      memberIdOrEmail: member.id,
    }),
    'The member was not removed',
  )

  await finish(isSaved, `${member.name} was removed`)
}
</script>
