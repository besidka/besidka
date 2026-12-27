<template>
  <div
    v-if="space"
    role="status"
    class="rounded-box border border-dashed border-base-300 px-6 py-12 text-center"
    data-testid="space-feature-off"
  >
    <Icon
      name="lucide:building-2"
      size="40"
      class="mx-auto mb-3 opacity-60"
      aria-hidden="true"
    />
    <p class="font-medium text-balance">
      {{ space.name }} {{ isBlocked ? 'cannot use' : 'turned off' }} {{ noun }}
    </p>
    <p class="mx-auto mt-2 max-w-md text-sm text-base-content/70 text-balance">
      {{ isBlocked
        ? 'The site admin turned it off for this organization.'
        : 'An owner or admin decides what members can use here.' }}
      Nothing was deleted, and it still works in your personal space.
    </p>
  </div>
</template>
<script setup lang="ts">
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import { ORGANIZATION_FEATURE_GROUPS } from '#shared/utils/organization-features'

const props = defineProps<{
  group: OrganizationFeatureGroupKey
}>()

const { space, isFeatureGroupBlocked } = useSpacePolicy()

const isBlocked = computed<boolean>(() => {
  return isFeatureGroupBlocked(props.group)
})

const noun = computed<string>(() => {
  return ORGANIZATION_FEATURE_GROUPS[props.group].noun
})
</script>
