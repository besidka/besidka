<template>
  <OrganizationFeaturesCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationProvidersCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationModelsCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationPolicyHistoryCard :organization="organization" />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const editor = useOrganizationPolicy(props.organization.slug)
</script>
