<template>
  <section
    class="grid gap-4"
    aria-labelledby="admin-organization-features-heading"
    data-testid="admin-organization-features"
  >
    <div class="grid gap-1">
      <h3
        id="admin-organization-features-heading"
        class="font-medium"
      >
        Features it may use
      </h3>
      <p class="text-xs text-base-content/70">
        A feature that is off here is off for every member, whatever the
        organization chose. Its own choice stays saved.
      </p>
    </div>
    <ul class="grid divide-y divide-base-300">
      <li
        v-for="key in ORGANIZATION_FEATURE_GROUP_KEYS"
        :key="key"
        class="py-3 first:pt-0 last:pb-0"
      >
        <label
          class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
        >
          <span class="grid gap-0.5">
            <span class="text-sm font-medium">
              {{ ORGANIZATION_FEATURE_GROUPS[key].title }}
            </span>
            <span class="text-xs text-base-content/70">
              {{ ORGANIZATION_FEATURE_GROUPS[key].description }}
            </span>
          </span>
          <input
            type="checkbox"
            class="toggle mt-1 shrink-0"
            :checked="isAllowed(key)"
            :disabled="isPending"
            :data-testid="`admin-organization-feature-${key}`"
            @change="onToggle(key, $event)"
          >
        </label>
      </li>
    </ul>
  </section>
</template>
<script setup lang="ts">
import type { AdminOrganizationDetail } from '#shared/types/admin-organizations.d'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import {
  ORGANIZATION_FEATURE_GROUPS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
} from '#shared/utils/organization-features'

const props = defineProps<{
  organization: AdminOrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { isPending, run } = useOrganizationChange()

function isAllowed(feature: OrganizationFeatureGroupKey): boolean {
  return !props.organization.blockedFeatures.includes(feature)
}

async function onToggle(feature: OrganizationFeatureGroupKey, event: Event) {
  const input = event.target as HTMLInputElement
  const isNowAllowed = input.checked
  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch(
        `/api/v1/admin/organizations/${props.organization.id}/features`,
        { method: 'PUT', body: { feature, isAllowed: isNowAllowed } },
      )
    })
  }, 'Failed to change the feature')

  if (!isSaved) {
    input.checked = isAllowed(feature)

    return
  }

  const { title } = ORGANIZATION_FEATURE_GROUPS[feature]

  useSuccessMessage(`${title} ${isNowAllowed ? 'allowed' : 'blocked'}`)
  emit('changed')
}
</script>
