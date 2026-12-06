<template>
  <div class="px-2 pt-1 pb-1.5">
    <ChatInputToolsMenuSegmented
      class="js-image-upload-format-group"
      :name="`${groupId}-format`"
      legend="Save uploaded images as"
      :options="formatSegments"
      :model-value="selected.format"
      @update:model-value="onSelectFormat"
    />
  </div>
  <div class="px-2 pb-1.5">
    <p
      :id="`${groupId}-width-label`"
      class="mb-1 text-xs leading-4 text-base-content/70"
    >
      Maximum width
    </p>
    <ChatInputToolsMenuSegmented
      class="js-image-upload-width-group"
      :name="`${groupId}-width`"
      legend="Maximum width"
      :labelledby="`${groupId}-width-label`"
      :options="widthSegments"
      :model-value="String(selected.maxWidth)"
      @update:model-value="onSelectMaxWidth"
    />
  </div>
  <div class="px-2 pb-1.5">
    <div class="flex items-center justify-between gap-2 mb-1">
      <label
        :for="`${groupId}-quality`"
        class="text-xs leading-4 text-base-content/70"
      >
        Quality
      </label>
      <output
        :for="`${groupId}-quality`"
        class="text-xs leading-4 font-medium tabular-nums"
        :class="isQualityDisabled ? 'text-base-content/50' : ''"
        data-testid="image-upload-quality-value"
      >
        {{ isQualityDisabled ? 'Lossless' : `${qualityDraft}%` }}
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
      :disabled="isQualityDisabled"
      :aria-valuetext="isQualityDisabled
        ? 'PNG is lossless'
        : `${qualityDraft} percent`"
      data-testid="image-upload-quality-input"
      @input="onQualityInput"
      @change="onQualityChange"
    >
  </div>
  <div class="px-2 pb-1.5">
    <p
      class="min-h-4 text-xs leading-4 text-base-content/60"
      data-testid="image-upload-default-caption"
    >
      <template v-if="isSavedAsDefault">
        {{ defaultLabel }} is your default
      </template>
      <template v-else>
        Your default is {{ defaultLabel }} &middot;
        <ChatInputToolsMenuInlineButton
          :is-pending="isSavePending"
          data-testid="image-upload-save-default-button"
          @click="onSaveDefault"
        >
          {{ isSavePending ? 'Saving…' : 'Save as default' }}
        </ChatInputToolsMenuInlineButton>
      </template>
    </p>
    <p class="mt-1 text-xs leading-4 text-base-content/60">
      Applies to your next image uploads. A wider size and a higher quality
      keep small text readable. PNG and JPEG work in documents as they are.
    </p>
  </div>
</template>

<script setup lang="ts">
import type {
  ConvertedImageUploadFormat,
  ImageUploadMaxWidth,
  ImageUploadPreferences,
} from '#shared/utils/image-upload-format'
import {
  CHAT_IMAGE_UPLOAD_FORMATS,
  IMAGE_UPLOAD_FORMAT_LABELS,
  IMAGE_UPLOAD_MAX_WIDTHS,
  IMAGE_UPLOAD_QUALITY_MAX,
  IMAGE_UPLOAD_QUALITY_MIN,
  IMAGE_UPLOAD_QUALITY_STEP,
  formatImageUploadPreferences,
  isSameImageUploadPreferences,
  parseImageUploadMaxWidth,
  parseImageUploadQuality,
} from '#shared/utils/image-upload-format'
import type { ChatImageUploadPreferences } from '~/composables/image-upload-format'
import type { SegmentedOption } from '~/types/chat-input-tools'

const props = defineProps<{
  selected: ChatImageUploadPreferences
  defaults: ImageUploadPreferences
}>()

const FORMAT_HINTS: Record<ConvertedImageUploadFormat, string> = {
  webp: 'Smallest files',
  png: 'Lossless, keeps transparency',
  jpeg: 'Widely compatible',
}

const WIDTH_HINTS: Record<ImageUploadMaxWidth, string> = {
  800: 'Smallest files',
  1600: 'Readable screenshots',
  2400: 'Fine detail and small text',
}

const groupId = useId()
const {
  selectFormat,
  selectMaxWidth,
  selectQuality,
  saveAsDefault,
} = useImageUploadFormat()
const isSavePending = shallowRef<boolean>(false)
const qualityDraft = shallowRef<number>(props.selected.quality)

const formatSegments = computed<SegmentedOption<ConvertedImageUploadFormat>[]>(
  () => {
    return CHAT_IMAGE_UPLOAD_FORMATS.map((format) => {
      return {
        value: format,
        label: IMAGE_UPLOAD_FORMAT_LABELS[format],
        tooltip: FORMAT_HINTS[format],
        testId: `image-upload-format-${format}`,
      }
    })
  },
)

const widthSegments = computed<SegmentedOption<string>[]>(() => {
  return IMAGE_UPLOAD_MAX_WIDTHS.map((width) => {
    return {
      value: String(width),
      label: `${width} px`,
      title: `${width} pixels wide`,
      tooltip: WIDTH_HINTS[width],
      testId: `image-upload-width-${width}`,
    }
  })
})

const isQualityDisabled = computed<boolean>(() => {
  return props.selected.format === 'png'
})

const isSavedAsDefault = computed<boolean>(() => {
  return isSameImageUploadPreferences(props.selected, props.defaults)
})

const defaultLabel = computed<string>(() => {
  return formatImageUploadPreferences(props.defaults)
})

watch(() => props.selected.quality, (quality) => {
  qualityDraft.value = quality
})

watch(() => [props.selected, props.defaults], () => {
  isSavePending.value = false
})

function onSelectFormat(format: ConvertedImageUploadFormat) {
  if (format === props.selected.format) {
    return
  }

  selectFormat(format)
}

function onSelectMaxWidth(value: string) {
  const width = parseImageUploadMaxWidth(value)

  if (!width || width === props.selected.maxWidth) {
    return
  }

  selectMaxWidth(width)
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

  if (quality === null || quality === props.selected.quality) {
    return
  }

  selectQuality(quality)
}

async function onSaveDefault() {
  if (isSavedAsDefault.value || isSavePending.value) {
    return
  }

  isSavePending.value = true

  try {
    await saveAsDefault()
  } finally {
    isSavePending.value = false
  }
}
</script>
