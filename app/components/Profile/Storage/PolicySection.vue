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
    <fieldset
      v-if="hasTransformsInPlan"
      class="grid gap-2"
      data-testid="storage-plan-format"
    >
      <legend class="mb-1 text-sm font-semibold">
        Save uploaded images as
      </legend>
      <div
        class="rounded-box border border-base-content/15 divide-y
          divide-base-content/10"
      >
        <label
          v-for="option in FORMAT_OPTIONS"
          :key="option.format"
          class="flex cursor-pointer items-start gap-3 p-3"
          :class="{ 'cursor-not-allowed opacity-60': !isSettingsLoaded }"
        >
          <input
            type="radio"
            class="radio radio-sm mt-1"
            :name="groupName"
            :value="option.format"
            :checked="imageUploadPreferences.format === option.format"
            :disabled="!isSettingsLoaded"
            :data-testid="`storage-plan-format-${option.format}`"
            @change="selectFormat(option.format)"
          >
          <span class="grid min-w-0 gap-1">
            <span class="font-bold">{{ option.label }}</span>
            <span class="text-sm text-base-content/70">
              {{ option.description }}
            </span>
          </span>
        </label>
      </div>
    </fieldset>
    <template v-if="hasTransformsInPlan && isConvertedFormat">
      <fieldset
        class="grid gap-2"
        data-testid="storage-plan-width"
      >
        <legend class="mb-1 text-sm font-semibold">
          Maximum width
        </legend>
        <div class="join w-full">
          <input
            v-for="width in IMAGE_UPLOAD_MAX_WIDTHS"
            :key="width"
            type="radio"
            class="join-item btn btn-sm btn-ghost flex-1 border-base-content/15 checked:bg-accent! checked:text-accent-content! checked:border-accent!"
            :name="`${groupName}-width`"
            :value="width"
            :aria-label="`${width} px`"
            :checked="imageUploadPreferences.maxWidth === width"
            :disabled="!isSettingsLoaded"
            :data-testid="`storage-plan-width-${width}`"
            @change="saveMaxWidth(width)"
          >
        </div>
        <p class="text-xs text-base-content/60">
          Larger images keep small text readable, for example in
          screenshots, and take more storage.
        </p>
      </fieldset>
      <div
        class="grid gap-2"
        data-testid="storage-plan-quality"
      >
        <div class="flex items-center justify-between gap-3">
          <label
            :for="`${groupName}-quality`"
            class="text-sm font-semibold"
          >
            Quality
          </label>
          <output
            :for="`${groupName}-quality`"
            class="text-sm font-medium tabular-nums"
            data-testid="storage-plan-quality-value"
          >
            {{ isQualityDisabled ? 'Lossless' : `${qualityDraft}%` }}
          </output>
        </div>
        <input
          :id="`${groupName}-quality`"
          type="range"
          class="range range-sm range-accent w-full"
          :min="IMAGE_UPLOAD_QUALITY_MIN"
          :max="IMAGE_UPLOAD_QUALITY_MAX"
          :step="IMAGE_UPLOAD_QUALITY_STEP"
          :value="qualityDraft"
          :disabled="!isSettingsLoaded || isQualityDisabled"
          :aria-valuetext="isQualityDisabled
            ? 'PNG is lossless'
            : `${qualityDraft} percent`"
          data-testid="storage-plan-quality-input"
          @input="onQualityInput"
          @change="onQualityChange"
        >
        <p class="text-xs text-base-content/60">
          {{ qualityHint }}
        </p>
      </div>
    </template>
    <p
      v-if="hasTransformsInPlan"
      class="min-h-4 -mt-2 text-xs text-base-content/60"
      role="status"
      data-testid="storage-plan-format-status"
    >
      {{ formatStatus }}
    </p>
    <p class="text-xs text-base-content/60">
      Your plan and its limits are set by the admin. Usage can take a minute
      to update here.
    </p>
  </section>
</template>

<script setup lang="ts">
import type { StorageStats } from '#shared/types/files.d'
import type {
  ImageUploadFormat,
  ImageUploadMaxWidth,
  ImageUploadPreferences,
} from '#shared/utils/image-upload-format'
import {
  IMAGE_UPLOAD_MAX_WIDTHS,
  IMAGE_UPLOAD_QUALITY_MAX,
  IMAGE_UPLOAD_QUALITY_MIN,
  IMAGE_UPLOAD_QUALITY_STEP,
  formatImageUploadPreferences,
  hasImageTransformsInPlan,
  parseImageUploadQuality,
} from '#shared/utils/image-upload-format'
import { formatFileSize } from '#shared/utils/files'

interface FormatOption {
  format: ImageUploadFormat
  label: string
  description: string
}

interface LimitRow {
  id: string
  label: string
  value: string
}

const props = defineProps<{
  stats: StorageStats
}>()

const FORMAT_OPTIONS: readonly FormatOption[] = [
  {
    format: 'webp',
    label: 'WebP (default)',
    description: 'Smallest files. Converted to PNG when a document needs '
      + 'it.',
  },
  {
    format: 'png',
    label: 'PNG',
    description: 'Lossless and keeps transparency. Larger files.',
  },
  {
    format: 'jpeg',
    label: 'JPEG',
    description: 'Widely compatible. Transparent areas turn white.',
  },
  {
    format: 'original',
    label: 'Off',
    description: 'Keep images as you upload them and use no transform. '
      + 'Large photos take more storage and may be scaled down when a '
      + 'document uses them.',
  },
]

const groupName = `storage-image-format-${useId()}`
const {
  imageUploadPreferences,
  isSettingsLoaded,
  setImageUploadPreferences,
} = useUserSetting()
const formatStatus = shallowRef<string>('')
const qualityDraft = shallowRef<number>(
  imageUploadPreferences.value.quality,
)

const isConvertedFormat = computed<boolean>(() => {
  return imageUploadPreferences.value.format !== 'original'
})

const isQualityDisabled = computed<boolean>(() => {
  return imageUploadPreferences.value.format === 'png'
})

const qualityHint = computed<string>(() => {
  if (isQualityDisabled.value) {
    return 'PNG is lossless, so quality does not apply.'
  }

  return 'Applies to WebP and JPEG. Lower quality makes smaller files; '
    + 'small text needs 80% or more.'
})

watch(() => imageUploadPreferences.value.quality, (quality) => {
  qualityDraft.value = quality
})

const hasTransformsInPlan = computed<boolean>(() => {
  return hasImageTransformsInPlan(props.stats)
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

async function savePreferences(
  preferences: Partial<ImageUploadPreferences>,
) {
  formatStatus.value = 'Saving…'

  const isSaved = await setImageUploadPreferences(preferences)

  if (!isSaved) {
    formatStatus.value = ''

    return
  }

  formatStatus.value = imageUploadPreferences.value.format === 'original'
    ? 'Saved. New images are kept as you upload them.'
    : `Saved. New images are saved as ${
      formatImageUploadPreferences(imageUploadPreferences.value)
    }.`
}

async function selectFormat(format: ImageUploadFormat) {
  if (format === imageUploadPreferences.value.format) {
    return
  }

  await savePreferences({ format })
}

async function saveMaxWidth(maxWidth: ImageUploadMaxWidth) {
  if (maxWidth === imageUploadPreferences.value.maxWidth) {
    return
  }

  await savePreferences({ maxWidth })
}

function readQuality(event: Event): number | null {
  return parseImageUploadQuality((event.target as HTMLInputElement).value)
}

function onQualityInput(event: Event) {
  const quality = readQuality(event)

  if (quality !== null) {
    qualityDraft.value = quality
  }
}

async function onQualityChange(event: Event) {
  const quality = readQuality(event)

  if (quality === null || quality === imageUploadPreferences.value.quality) {
    return
  }

  await savePreferences({ quality })
}
</script>
