<template>
  <section
    class="grid gap-4"
    aria-labelledby="admin-organization-storage-heading"
    data-testid="admin-organization-storage"
  >
    <div class="flex items-center justify-between gap-3">
      <h3
        id="admin-organization-storage-heading"
        class="font-medium"
      >
        Storage of shared projects
      </h3>
      <span
        class="text-sm text-base-content/70 tabular-nums"
        data-testid="admin-organization-storage-usage"
      >
        {{ usage }}
      </span>
    </div>
    <form
      class="grid gap-3"
      novalidate
      @submit.prevent="save"
    >
      <label class="grid gap-1">
        <span class="text-sm font-medium">Storage in GB</span>
        <input
          v-model.number="gigabytes"
          type="number"
          inputmode="numeric"
          min="1"
          :max="MAX_ORGANIZATION_STORAGE_GIGABYTES"
          step="1"
          class="input w-full"
          :class="{ 'input-error': !isValid }"
          :aria-invalid="!isValid"
          aria-describedby="admin-organization-storage-hint"
          data-testid="admin-organization-storage-input"
        >
        <span
          id="admin-organization-storage-hint"
          class="text-xs"
          :class="isValid ? 'text-base-content/70' : 'text-error'"
          data-testid="admin-organization-storage-hint"
        >
          {{ hint }}
        </span>
      </label>
      <div class="flex flex-wrap justify-end gap-4">
        <UiButton
          v-if="!organization.isDefaultStorage"
          text="Use the default"
          size="sm"
          mode="default"
          ghost
          normal-case
          class="hitslop"
          :disabled="isPending"
          data-testid="admin-organization-storage-default"
          @click="change(null)"
        />
        <UiButton
          type="submit"
          text="Save storage"
          size="sm"
          normal-case
          class="hitslop"
          :disabled="!isDirty || !isValid || isPending"
          data-testid="admin-organization-storage-save"
        />
      </div>
    </form>
  </section>
</template>
<script setup lang="ts">
import type { AdminOrganizationDetail } from '#shared/types/admin-organizations.d'
import {
  DEFAULT_ORGANIZATION_STORAGE_GIGABYTES,
  MAX_ORGANIZATION_STORAGE_GIGABYTES,
  ORGANIZATION_STORAGE_GIGABYTE,
} from '#shared/utils/organization-storage'
import { formatKnowledgeBytes } from '~/utils/project-knowledge-ui'

const props = defineProps<{
  organization: AdminOrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { isPending, run } = useOrganizationChange()

const savedGigabytes = computed<number>(() => {
  return props.organization.storage.totalBytes / ORGANIZATION_STORAGE_GIGABYTE
})

const usage = computed<string>(() => {
  const { usedBytes, totalBytes } = props.organization.storage

  return `${formatKnowledgeBytes(usedBytes)} of `
    + `${formatKnowledgeBytes(totalBytes)} used`
})

const gigabytes = shallowRef<number | string>(savedGigabytes.value)

/** Another change reloads the organization, a typed number has to stay. */
watch(
  [() => props.organization.id, savedGigabytes],
  () => {
    gigabytes.value = savedGigabytes.value
  },
)

const isDirty = computed<boolean>(() => {
  return gigabytes.value !== savedGigabytes.value
})

const isValid = computed<boolean>(() => {
  return typeof gigabytes.value === 'number'
    && Number.isInteger(gigabytes.value)
    && gigabytes.value >= 1
    && gigabytes.value <= MAX_ORGANIZATION_STORAGE_GIGABYTES
})

const hint = computed<string>(() => {
  if (!isValid.value) {
    return 'Enter a whole number from 1 to '
      + `${MAX_ORGANIZATION_STORAGE_GIGABYTES}`
  }

  const bytes = Number(gigabytes.value) * ORGANIZATION_STORAGE_GIGABYTE

  if (bytes < props.organization.storage.usedBytes) {
    return 'Nothing is deleted. New files can be added once there is free '
      + 'storage.'
  }

  return `The default is ${DEFAULT_ORGANIZATION_STORAGE_GIGABYTES} GB`
})

async function save() {
  if (!isDirty.value || !isValid.value || isPending.value) {
    return
  }

  await change(Number(gigabytes.value))
}

async function change(next: number | null) {
  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch(
        `/api/v1/admin/organizations/${props.organization.id}/storage`,
        { method: 'PUT', body: { gigabytes: next } },
      )
    })
  }, 'Failed to save the storage')

  if (isSaved) {
    gigabytes.value = next ?? DEFAULT_ORGANIZATION_STORAGE_GIGABYTES
    useSuccessMessage('Storage saved')
    emit('changed')
  }
}
</script>
