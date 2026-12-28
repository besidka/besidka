<template>
  <OrganizationConnectorRuleCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationConnectorsCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationBlockedHostsCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationConnectorHistoryCard :organization="organization" />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const editor = useOrganizationConnectors(props.organization.slug)
</script>
