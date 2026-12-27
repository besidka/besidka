<template>
  <OrganizationJoinRequestsCard
    :organization="organization"
    @changed="onChanged"
  />
  <OrganizationInviteCard
    :organization="organization"
    @invited="onChanged"
  />
  <OrganizationInvitationsCard
    :organization="organization"
    :data="data ?? null"
    :is-loading="status === 'pending'"
    @changed="onChanged"
  />
  <OrganizationDomainsCard :organization="organization" />
</template>
<script setup lang="ts">
import type {
  OrganizationDetail,
  OrganizationInvitationsPayload,
} from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { data, status, refresh } = await useLazyFetch<
  OrganizationInvitationsPayload
>(() => `/api/v1/organizations/${props.organization.slug}/invitations`, {
  key: computed(() => `organization-invitations:${props.organization.slug}`),
})

async function onChanged() {
  emit('changed')
  await refresh()
}
</script>
