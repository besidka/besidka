<template>
  <OrganizationUsageCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationUsageMembersCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationLimitCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationLimitHistoryCard :organization="organization" />
  <OrganizationTelemetryCard
    :editor="telemetryEditor"
    :organization="organization"
  />
  <OrganizationTelemetryHistoryCard :editor="telemetryEditor" />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const editor = useOrganizationUsage(props.organization.slug)
const telemetryEditor = useOrganizationTelemetry(props.organization.slug)
</script>
