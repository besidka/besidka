<template>
  <ProfileSecuritySectionCard
    heading="Hand over"
    description="Make another member the owner. You stay as an admin and can
      leave after that."
    data-testid="organization-hand-over"
  >
    <div
      v-if="status === 'pending' && !data"
      class="skeleton skeleton--default h-10 w-full"
    />
    <OrganizationLoadError
      v-else-if="error || !data"
      message="The members did not load."
      @retry="refresh()"
    />
    <p
      v-else-if="!candidates.length"
      class="text-sm text-base-content/70"
      data-testid="organization-hand-over-empty"
    >
      There is nobody to hand the organization over to. Invite a person first.
    </p>
    <div
      v-else
      class="flex flex-wrap items-center gap-3"
    >
      <select
        v-model="memberId"
        class="select select-sm w-full overflow-clip pointer-coarse:min-h-12 sm:w-96 [overflow-clip-margin:content-box]"
        aria-label="New owner"
        :disabled="isPending"
        data-testid="organization-hand-over-member"
      >
        <option
          value=""
          disabled
        >
          Choose a member
        </option>
        <option
          v-for="member in candidates"
          :key="member.id"
          :value="member.id"
        >
          {{ member.name }} ({{ member.email }})
        </option>
      </select>
      <UiButton
        text="Hand over"
        icon-name="lucide:crown"
        :icon-size="16"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :disabled="isPending || !memberId"
        data-testid="organization-hand-over-submit"
        @click="handOver"
      />
    </div>
  </ProfileSecuritySectionCard>
</template>
<script setup lang="ts">
import type {
  OrganizationDetail,
  OrganizationMemberItem,
  OrganizationMembersPayload,
} from '#shared/types/organizations.d'
import type { OrganizationRole } from '#shared/utils/organizations'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { data, status, error, refresh } = await useLazyFetch<
  OrganizationMembersPayload
>(() => `/api/v1/organizations/${props.organization.slug}/members`, {
  key: computed(() => `organization-hand-over:${props.organization.slug}`),
})

const { isPending, run } = useOrganizationChange()
const memberId = shallowRef<string>('')

const candidates = computed<OrganizationMemberItem[]>(() => {
  return data.value?.members.filter(member => !member.isYou) ?? []
})

function changeRole(member: OrganizationMemberItem, role: OrganizationRole) {
  return postOrganization('update-member-role', {
    organizationId: props.organization.id,
    memberId: member.id,
    role,
  })
}

async function handOver() {
  const target = candidates.value.find(({ id }) => id === memberId.value)
  const you = data.value?.members.find(member => member.isYou)

  if (!target || !you) {
    return
  }

  const answer = await useConfirm({
    text: `Hand ${props.organization.name} over to ${target.name}?`,
    subtitle: `${target.name} becomes the owner and you become an admin. `
      + 'Only the new owner can give the role back to you.',
    actions: ['Hand over'],
    labelDecline: 'Cancel',
  })

  if (!answer) {
    return
  }

  const isSaved = await run(async () => {
    if (target.role !== 'owner') {
      await changeRole(target, 'owner')
    }

    await changeRole(you, 'admin')
  }, 'The organization was not handed over')

  if (isSaved) {
    useSuccessMessage(`${target.name} now owns ${props.organization.name}`)
  }

  memberId.value = ''
  await refresh()
  emit('changed')
}
</script>
