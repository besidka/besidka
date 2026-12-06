<template>
  <span class="contents">
    <a
      v-if="isAvailable && saved"
      ref="openLink"
      :href="saved.link"
      target="_blank"
      rel="noopener noreferrer"
      :class="classes"
      :aria-label="`Open ${fileName} in ${openLabel}`"
      :title="`Open ${fileName} in ${openLabel}`"
      data-testid="save-to-google-drive-open"
    >
      <Icon
        :name="GOOGLE_DRIVE_ICON"
        :size="iconSize"
        aria-hidden="true"
      />
      <span v-if="variant === 'button'">Open in {{ openLabel }}</span>
    </a>
    <template v-else-if="isAvailable">
      <button
        ref="saveButton"
        type="button"
        :class="classes"
        :disabled="isSaving"
        :aria-busy="isSaving"
        :aria-label="`Save ${fileName} to Google Drive`"
        :title="isSaving ? 'Saving to Google Drive' : 'Save to Google Drive'"
        data-testid="save-to-google-drive"
        @click="onSave(false)"
      >
        <span
          v-if="isSaving && !isConverting"
          class="loading loading-spinner"
          :class="variant === 'button' ? 'size-4' : 'size-3'"
          aria-hidden="true"
        />
        <Icon
          v-else
          :name="GOOGLE_DRIVE_ICON"
          :size="iconSize"
          aria-hidden="true"
        />
        <span v-if="variant === 'button'">
          {{ isSaving && !isConverting
            ? 'Saving to Google Drive'
            : 'Save to Google Drive' }}
        </span>
      </button>
      <button
        v-if="convertLabel"
        ref="convertButton"
        type="button"
        :class="classes"
        :disabled="isSaving"
        :aria-busy="isSaving"
        :aria-label="`Save ${fileName} as ${convertLabel}`"
        :title="`Save as ${convertLabel} in Google Drive`"
        data-testid="save-to-google-drive-convert"
        @click="onSave(true)"
      >
        <span
          v-if="isConverting"
          class="loading loading-spinner size-4"
          aria-hidden="true"
        />
        <Icon
          v-else
          :name="GOOGLE_DRIVE_ICON"
          :size="iconSize"
          aria-hidden="true"
        />
        <span>Save as {{ convertLabel }}</span>
      </button>
    </template>
    <span
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="save-to-google-drive-status"
    >{{ statusText }}</span>
  </span>
</template>

<script setup lang="ts">
import { GOOGLE_DRIVE_ICON } from '#shared/utils/google-brand-icons'
import type { OfficeFormat } from '#shared/utils/office-files'

const CONVERT_LABELS: Record<OfficeFormat, string> = {
  docx: 'Google Doc',
  xlsx: 'Google Sheet',
  pptx: 'Google Slides',
}

const CONVERTED_APP_NAMES: Record<OfficeFormat, string> = {
  docx: 'Google Docs',
  xlsx: 'Google Sheets',
  pptx: 'Google Slides',
}

const props = withDefaults(defineProps<{
  storageKey: string
  fileName: string
  variant?: 'icon' | 'button'
  openAppName?: string
  convertFormat?: OfficeFormat | null
}>(), {
  variant: 'icon',
  openAppName: 'Google Drive',
  convertFormat: null,
})

const { isAvailable, getSaved, save } = useGoogleDriveSave()

const isSaving = shallowRef<boolean>(false)
const isConverting = shallowRef<boolean>(false)
const statusText = shallowRef<string>('')
const saveButton = useTemplateRef<HTMLButtonElement>('saveButton')
const openLink = useTemplateRef<HTMLAnchorElement>('openLink')
const convertButton = useTemplateRef<HTMLButtonElement>('convertButton')

const saved = computed(() => {
  return getSaved(props.storageKey)
})

const convertLabel = computed<string | null>(() => {
  if (props.variant !== 'button' || !props.convertFormat) {
    return null
  }

  return CONVERT_LABELS[props.convertFormat]
})

const openLabel = computed<string>(() => {
  if (saved.value?.isConverted && props.convertFormat) {
    return CONVERTED_APP_NAMES[props.convertFormat]
  }

  return props.openAppName
})

const classes = computed<string>(() => {
  return props.variant === 'button'
    ? 'btn btn-sm btn-soft'
    : 'btn btn-circle btn-xs btn-soft'
})

const iconSize = computed<number>(() => {
  return props.variant === 'button' ? 16 : 12
})

async function onSave(convert: boolean) {
  if (isSaving.value) {
    return
  }

  const hadFocus = document.activeElement === saveButton.value
    || document.activeElement === convertButton.value

  isSaving.value = true
  isConverting.value = convert
  statusText.value = 'Saving to Google Drive'

  try {
    const result = await save(
      props.storageKey,
      convert ? { convert: true } : {},
    )

    statusText.value = result
      ? `${props.fileName} was saved to Google Drive`
      : `${props.fileName} could not be saved to Google Drive`
  } finally {
    isSaving.value = false
    isConverting.value = false
  }

  if (hadFocus) {
    await nextTick()

    const focusTarget = openLink.value ?? saveButton.value

    focusTarget?.focus()
  }
}
</script>
