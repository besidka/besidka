<template>
  <div
    class="flex flex-col"
    :class="{ 'px-2 pt-1 pb-1.5': inset }"
    data-testid="image-upload-settings"
  >
    <ChatInputToolsMenuSegmented
      :name="`${groupId}-preset`"
      legend="Image upload preset"
      :options="presetSegments"
      :model-value="selectedPreset"
      :disabled="disabled"
      @update:model-value="onSelectPreset"
    />
    <p
      class="text-xs leading-4 text-base-content/60"
      :class="captionGap"
      aria-live="polite"
      data-testid="image-upload-summary"
    >
      {{ summary }}
    </p>
    <p
      v-if="!canTransform && preferences.format !== 'original'"
      class="text-xs leading-4 text-warning"
      :class="captionGap"
      data-testid="image-upload-no-transforms"
    >
      No image transforms are left right now, so new images are kept as you
      upload them.
    </p>
    <ChatInputToolsMenuReveal :is-open="isCustom">
      <div
        class="grid gap-3 pt-3"
        data-testid="image-upload-custom"
      >
        <div class="grid gap-1.5">
          <p
            :id="`${groupId}-type-label`"
            class="text-xs font-semibold leading-4"
          >
            File type
          </p>
          <ChatInputToolsMenuSegmented
            :name="`${groupId}-type`"
            legend="File type"
            :labelledby="`${groupId}-type-label`"
            :options="formatSegments"
            :model-value="preferences.format"
            :disabled="disabled"
            @update:model-value="onSelectFormat"
          />
          <p class="text-xs leading-4 text-base-content/60">
            {{ FORMAT_HINTS[preferences.format] }}
          </p>
        </div>
        <div
          v-if="preferences.format !== 'original'"
          class="grid gap-1.5"
        >
          <p
            :id="`${groupId}-size-label`"
            class="text-xs font-semibold leading-4"
          >
            Size
          </p>
          <ChatInputToolsMenuSegmented
            :name="`${groupId}-size`"
            legend="Size"
            :labelledby="`${groupId}-size-label`"
            :options="widthSegments"
            :model-value="String(preferences.maxWidth)"
            :disabled="disabled"
            @update:model-value="onSelectMaxWidth"
          />
          <p class="text-xs leading-4 text-base-content/60">
            Wider images are scaled down to this width. Smaller images are
            never enlarged.
          </p>
        </div>
        <div
          v-if="isQualityShown"
          class="grid gap-1.5"
        >
          <div class="flex items-center justify-between gap-2">
            <label
              :for="`${groupId}-quality`"
              class="text-xs font-semibold leading-4"
            >
              Quality
            </label>
            <output
              :for="`${groupId}-quality`"
              class="text-xs leading-4 font-medium tabular-nums"
              data-testid="image-upload-quality-value"
            >
              {{ qualityDraft }}%
            </output>
          </div>
          <input
            :id="`${groupId}-quality`"
            type="range"
            class="range range-xs range-accent w-full"
            :min="IMAGE_UPLOAD_QUALITY_MIN"
            :max="IMAGE_UPLOAD_QUALITY_MAX"
            :step="IMAGE_UPLOAD_QUALITY_STEP"
            :value="qualityDraft"
            :disabled="disabled"
            :aria-valuetext="`${qualityDraft} percent`"
            data-testid="image-upload-quality-input"
            @input="onQualityInput"
            @change="onQualityChange"
          >
          <p class="text-xs leading-4 text-base-content/60">
            Lower quality saves space but blurs small text.
          </p>
        </div>
      </div>
    </ChatInputToolsMenuReveal>
    <p
      class="text-xs leading-4 text-base-content/60"
      :class="status ? captionGap : 'sr-only'"
      role="status"
      data-testid="image-upload-status"
    >
      {{ status }}
    </p>
  </div>
</template>

<script setup lang="ts">
import type {
  ImageUploadFormat,
  ImageUploadPreferences,
  ImageUploadPreset,
} from '#shared/utils/image-upload-format'
import {
  IMAGE_UPLOAD_FORMATS,
  IMAGE_UPLOAD_FORMAT_LABELS,
  IMAGE_UPLOAD_MAX_WIDTHS,
  IMAGE_UPLOAD_PRESETS,
  IMAGE_UPLOAD_PRESET_LABELS,
  IMAGE_UPLOAD_PRESET_PREFERENCES,
  IMAGE_UPLOAD_QUALITY_MAX,
  IMAGE_UPLOAD_QUALITY_MIN,
  IMAGE_UPLOAD_QUALITY_STEP,
  describeImageUploadPreferences,
  getImageUploadPreset,
  parseImageUploadMaxWidth,
  parseImageUploadQuality,
} from '#shared/utils/image-upload-format'
import type { SegmentedOption } from '~/types/chat-input-tools'

type PresetChoice = ImageUploadPreset | 'custom'

const props = defineProps<{
  preferences: ImageUploadPreferences
  canTransform?: boolean
  disabled?: boolean
  inset?: boolean
}>()

const captionGap = computed<string>(() => {
  return props.inset ? 'mt-1.5' : 'mt-2'
})

const PRESET_HINTS: Record<ImageUploadPreset, string> = {
  small: 'Smallest files. Best for photos; small text may be hard to read.',
  balanced: 'Good for most screenshots.',
  sharp: 'Best for documents and small print. Larger files.',
}

const FORMAT_HINTS: Record<ImageUploadFormat, string> = {
  webp: 'Smallest files. Converted to PNG when a document needs it.',
  png: 'PNG adds no compression loss. Scaling down still removes detail.',
  jpeg: 'Widely compatible. JPEG has no transparency, so transparent areas '
    + 'turn white.',
  original: 'Images are kept exactly as you upload them and use no '
    + 'transform. Large photos take more storage.',
}

const groupId = useId()
const { savePreferences } = useImageUploadFormat()
const isCustomChosen = shallowRef<boolean>(false)
const qualityDraft = shallowRef<number>(props.preferences.quality)
const status = shallowRef<string>('')

const matchedPreset = computed<ImageUploadPreset | null>(() => {
  return getImageUploadPreset(props.preferences)
})

const isCustom = computed<boolean>(() => {
  return isCustomChosen.value || matchedPreset.value === null
})

const selectedPreset = computed<PresetChoice>(() => {
  return isCustom.value ? 'custom' : matchedPreset.value ?? 'custom'
})

const summary = computed<string>(() => {
  const description = describeImageUploadPreferences(props.preferences)

  if (isCustom.value || !matchedPreset.value) {
    return description
  }

  return `${description} ${PRESET_HINTS[matchedPreset.value]}`
})

const isQualityShown = computed<boolean>(() => {
  return props.preferences.format === 'webp'
    || props.preferences.format === 'jpeg'
})

const presetSegments = computed<SegmentedOption<PresetChoice>[]>(() => {
  return [
    ...IMAGE_UPLOAD_PRESETS.map((preset) => {
      return {
        value: preset,
        label: IMAGE_UPLOAD_PRESET_LABELS[preset],
        tooltip: PRESET_HINTS[preset],
        testId: `image-upload-preset-${preset}`,
      }
    }),
    {
      value: 'custom',
      label: 'Custom',
      tooltip: 'Choose the file type, size and quality yourself',
      testId: 'image-upload-preset-custom',
    },
  ]
})

const formatSegments = computed<SegmentedOption<ImageUploadFormat>[]>(() => {
  return IMAGE_UPLOAD_FORMATS.map((format) => {
    return {
      value: format,
      label: IMAGE_UPLOAD_FORMAT_LABELS[format],
      testId: `image-upload-format-${format}`,
    }
  })
})

const widthSegments = computed<SegmentedOption<string>[]>(() => {
  return IMAGE_UPLOAD_MAX_WIDTHS.map((width) => {
    return {
      value: String(width),
      label: `${width} px`,
      title: `Up to ${width} pixels wide`,
      testId: `image-upload-width-${width}`,
    }
  })
})

watch(() => props.preferences.quality, (quality) => {
  qualityDraft.value = quality
})

async function save(preferences: Partial<ImageUploadPreferences>) {
  status.value = 'Saving…'

  const isSaved = await savePreferences(preferences)

  status.value = isSaved ? 'Saved for your next uploads.' : ''
}

function onSelectPreset(choice: PresetChoice) {
  if (choice === 'custom') {
    isCustomChosen.value = true

    return
  }

  isCustomChosen.value = false

  if (choice === matchedPreset.value) {
    return
  }

  save({ ...IMAGE_UPLOAD_PRESET_PREFERENCES[choice] })
}

function onSelectFormat(format: ImageUploadFormat) {
  if (format === props.preferences.format) {
    return
  }

  save({ format })
}

function onSelectMaxWidth(value: string) {
  const width = parseImageUploadMaxWidth(value)

  if (!width || width === props.preferences.maxWidth) {
    return
  }

  save({ maxWidth: width })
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

function onQualityChange(event: Event) {
  const quality = readQuality(event)

  if (quality === null || quality === props.preferences.quality) {
    return
  }

  save({ quality })
}
</script>
