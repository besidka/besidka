<template>
  <OrganizationGeneralCard
    v-if="organization.canUse"
    :organization="organization"
    @changed="(slug?: string) => emit('changed', slug)"
  />
  <template v-if="organization.canUse && colorThemeFeature.active">
    <OrganizationAppearanceCard :organization="organization" />
    <OrganizationAppearanceHistoryCard :organization="organization" />
  </template>
  <OrganizationHandOverCard
    v-if="organization.role === 'owner'"
    :organization="organization"
    @changed="emit('changed')"
  />
  <OrganizationLeaveCard :organization="organization" />
  <OrganizationDeleteCard
    v-if="organization.role === 'owner'"
    :organization="organization"
  />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { COLOR_THEMES_FEATURE_KEY } from '#shared/utils/color-themes'

defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: [slug?: string]
}>()

const colorThemeFeature = useFeature(COLOR_THEMES_FEATURE_KEY)
</script>
