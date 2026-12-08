<template>
  <section
    class="grid gap-4"
    aria-labelledby="storage-plan-heading"
    data-testid="storage-plan"
  >
    <div class="flex items-center justify-between gap-3">
      <h3
        id="storage-plan-heading"
        class="text-lg font-bold"
      >
        Plan and limits
      </h3>
      <span
        class="badge badge-soft"
        :class="stats.tier === 'vip' ? 'badge-accent' : ''"
        data-testid="storage-plan-tier"
      >
        {{ stats.tier === 'vip' ? 'VIP' : 'Free' }}
      </span>
    </div>
    <div
      v-if="hasTransformsInPlan"
      class="grid gap-3"
    >
      <div
        class="grid gap-1.5"
        data-testid="storage-plan-transforms"
      >
        <div class="flex items-center justify-between gap-3 text-sm">
          <span class="font-medium">Image transforms</span>
          <span
            class="text-base-content/70"
            data-testid="storage-plan-transforms-text"
          >
            {{ transformsText }}
          </span>
        </div>
        <progress
          v-if="transformsPercentage !== null"
          class="progress w-full"
          :class="getStorageProgressClass(transformsPercentage)"
          :value="Math.min(transformsPercentage, 100)"
          max="100"
          aria-label="Image transforms used"
          data-testid="storage-plan-transforms-progress"
        />
      </div>
      <div
        class="grid gap-1.5"
        data-testid="storage-plan-pool"
      >
        <div class="flex items-center justify-between gap-3 text-sm">
          <span class="font-medium">Shared transforms this month</span>
          <span
            class="text-base-content/70"
            data-testid="storage-plan-pool-text"
          >
            {{ poolText }}
          </span>
        </div>
        <progress
          class="progress w-full"
          :class="getStorageProgressClass(poolPercentage)"
          :value="Math.min(poolPercentage, 100)"
          max="100"
          aria-label="Shared transforms used this month"
          data-testid="storage-plan-pool-progress"
        />
        <p class="text-xs text-base-content/60">
          Every account with transforms draws from this pool. Converting
          images for documents uses it too.
        </p>
      </div>
    </div>
    <dl
      class="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]"
      data-testid="storage-plan-limits"
    >
      <template
        v-for="row in limitRows"
        :key="row.id"
      >
        <dt class="text-base-content/70">
          {{ row.label }}
        </dt>
        <dd
          class="font-medium max-sm:mb-1"
          :data-testid="`storage-plan-${row.id}`"
        >
          {{ row.value }}
        </dd>
      </template>
    </dl>
    <section
      v-if="hasTransformsInPlan"
      class="grid gap-2"
      aria-labelledby="storage-plan-images-heading"
      data-testid="storage-plan-format"
    >
      <h4
        id="storage-plan-images-heading"
        class="text-sm font-semibold"
      >
        Image uploads
      </h4>
      <SettingsImageUploads
        :preferences="imageUploadPreferences"
        :can-transform="canTransform"
        :disabled="!isSettingsLoaded"
      />
    </section>
    <p class="text-xs text-base-content/60">
      Your plan and its limits are set by the admin. Usage can take a minute
      to update here.
    </p>
  </section>
</template>

<script setup lang="ts">
import type { StorageStats } from '#shared/types/files.d'
import {
  canTransformImages,
  hasImageTransformsInPlan,
} from '#shared/utils/image-upload-format'
import { formatFileSize } from '#shared/utils/files'

interface LimitRow {
  id: string
  label: string
  value: string
}

const props = defineProps<{
  stats: StorageStats
}>()

const { imageUploadPreferences, isSettingsLoaded } = useUserSetting()

const hasTransformsInPlan = computed<boolean>(() => {
  return hasImageTransformsInPlan(props.stats)
})

const canTransform = computed<boolean>(() => {
  return canTransformImages(
    props.stats,
    props.stats.globalTransformRemainingMonth,
  )
})

const transformsPercentage = computed<number | null>(() => {
  const limit = props.stats.imageTransformLimitTotal

  if (limit === null || limit <= 0) {
    return null
  }

  return Math.round((props.stats.imageTransformUsedTotal / limit) * 100)
})

const transformsText = computed<string>(() => {
  const limit = props.stats.imageTransformLimitTotal
  const used = props.stats.imageTransformUsedTotal

  if (limit === null) {
    return `${used} used · Unlimited`
  }

  return `${Math.min(used, limit)} of ${limit} used`
})

const poolUsed = computed<number>(() => {
  return Math.max(
    props.stats.globalTransformLimitMonth
    - props.stats.globalTransformRemainingMonth,
    0,
  )
})

const poolPercentage = computed<number>(() => {
  const limit = props.stats.globalTransformLimitMonth

  return limit > 0 ? Math.round((poolUsed.value / limit) * 100) : 100
})

const poolText = computed<string>(() => {
  return `${props.stats.globalTransformRemainingMonth} of `
    + `${props.stats.globalTransformLimitMonth} left`
})

const limitRows = computed<LimitRow[]>(() => {
  const retentionDays = props.stats.fileRetentionDays

  return [
    {
      id: 'storage',
      label: 'Storage allowance',
      value: formatFileSize(props.stats.maxStorageBytes),
    },
    {
      id: 'files-per-message',
      label: 'Files per message',
      value: String(props.stats.maxFilesPerMessage),
    },
    {
      id: 'message-files-bytes',
      label: 'Attachments per message',
      value: `Up to ${formatFileSize(props.stats.maxMessageFilesBytes)}`,
    },
    {
      id: 'retention',
      label: 'Uploaded files',
      value: retentionDays === null
        ? 'Kept until you delete them'
        : `Deleted after ${retentionDays} ${
          retentionDays === 1 ? 'day' : 'days'
        }`,
    },
    {
      id: 'transforms-plan',
      label: 'Image transforms',
      value: hasTransformsInPlan.value
        ? 'Included'
        : 'Not in your plan. Images are kept as you upload them.',
    },
  ]
})
</script>
