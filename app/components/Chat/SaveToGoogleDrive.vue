<template>
  <span class="contents">
    <a
      v-if="isAvailable && saved"
      ref="openLink"
      v-tooltip="`Open ${fileName} in ${openLabel}`"
      :href="saved.link"
      target="_blank"
      rel="noopener noreferrer"
      :class="classes"
      :aria-label="`Open ${fileName} in ${openLabel}`"
      data-testid="save-to-google-drive-open"
    >
      <Icon
        :name="GOOGLE_DRIVE_ICON"
        :size="iconSize"
        aria-hidden="true"
      />
      <span v-if="variant === 'button'">Open in {{ openLabel }}</span>
    </a>
    <details
      v-else-if="isAvailable && convertLabel"
      ref="saveMenu"
      class="dropdown dropdown-end"
      :class="isFlippedUp ? 'dropdown-top' : 'dropdown-bottom'"
      data-testid="save-to-google-drive-menu"
      @toggle="updatePlacement"
      @keydown.esc="onMenuEscape"
      @focusout="onMenuFocusOut"
    >
      <summary
        v-tooltip="'Save to Google Drive'"
        :class="classes"
        :aria-busy="isSaving"
        :aria-disabled="isSaving"
        :aria-label="`Save ${fileName} to Google Drive`"
        data-testid="save-to-google-drive"
        @click="onMenuToggle"
      >
        <span
          v-if="isSaving"
          class="loading loading-spinner size-4"
          aria-hidden="true"
        />
        <Icon
          v-else
          :name="GOOGLE_DRIVE_ICON"
          :size="iconSize"
          aria-hidden="true"
        />
        <span>
          {{ isSaving ? 'Saving to Google Drive' : 'Save to Google Drive' }}
        </span>
        <Icon
          name="lucide:chevron-down"
          size="14"
          aria-hidden="true"
        />
      </summary>
      <div
        class="dropdown-content z-50 w-64"
        :class="isFlippedUp ? 'pb-2' : 'pt-2'"
        @mousedown.prevent
      >
        <ul class="menu menu-sm w-64 rounded-box bg-base-100 p-1 shadow-lg">
          <li>
            <button
              type="button"
              data-testid="save-to-google-drive-convert"
              @click="onSave(true)"
            >
              <Icon
                :name="GOOGLE_DRIVE_ICON"
                size="14"
                aria-hidden="true"
              />
              {{ convertLabel }}
            </button>
          </li>
          <li>
            <button
              type="button"
              data-testid="save-to-google-drive-original"
              @click="onSave(false)"
            >
              <Icon
                name="lucide:file"
                size="14"
                aria-hidden="true"
              />
              {{ officeLabel }}
            </button>
          </li>
        </ul>
      </div>
    </details>
    <button
      v-else-if="isAvailable"
      ref="saveButton"
      v-tooltip="isSaving ? 'Saving to Google Drive' : 'Save to Google Drive'"
      type="button"
      :class="classes"
      :disabled="isSaving"
      :aria-busy="isSaving"
      :aria-label="`Save ${fileName} to Google Drive`"
      data-testid="save-to-google-drive"
      @click="onSave(false)"
    >
      <span
        v-if="isSaving"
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
        {{ isSaving ? 'Saving to Google Drive' : 'Save to Google Drive' }}
      </span>
    </button>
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

const OFFICE_LABELS: Record<OfficeFormat, string> = {
  docx: 'Word file (.docx)',
  xlsx: 'Excel file (.xlsx)',
  pptx: 'PowerPoint file (.pptx)',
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
const statusText = shallowRef<string>('')
const saveButton = useTemplateRef<HTMLButtonElement>('saveButton')
const openLink = useTemplateRef<HTMLAnchorElement>('openLink')
const saveMenu = useTemplateRef<HTMLDetailsElement>('saveMenu')
const { isFlippedUp, updatePlacement } = useDropdownPlacement(saveMenu)

onClickOutside(saveMenu, closeMenu)

const saved = computed(() => {
  return getSaved(props.storageKey)
})

const convertLabel = computed<string | null>(() => {
  if (props.variant !== 'button' || !props.convertFormat) {
    return null
  }

  return CONVERT_LABELS[props.convertFormat]
})

const officeLabel = computed<string>(() => {
  return props.convertFormat ? OFFICE_LABELS[props.convertFormat] : ''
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

function onMenuToggle(event: MouseEvent) {
  if (isSaving.value) {
    event.preventDefault()
  }
}

function closeMenu() {
  if (saveMenu.value) {
    saveMenu.value.open = false
  }
}

function onMenuEscape(event: KeyboardEvent) {
  if (!saveMenu.value?.open) {
    return
  }

  event.preventDefault()
  closeMenu()
  saveMenu.value.querySelector<HTMLElement>('summary')?.focus()
}

function onMenuFocusOut(event: FocusEvent) {
  const nextTarget = event.relatedTarget

  if (!(nextTarget instanceof Node) || saveMenu.value?.contains(nextTarget)) {
    return
  }

  closeMenu()
}

async function onSave(convert: boolean) {
  if (isSaving.value) {
    return
  }

  const hadFocus = document.activeElement === saveButton.value
    || !!saveMenu.value?.contains(document.activeElement)

  closeMenu()
  isSaving.value = true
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
  }

  if (hadFocus) {
    await nextTick()

    const focusTarget = openLink.value
      ?? saveButton.value
      ?? saveMenu.value?.querySelector<HTMLElement>('summary')

    focusTarget?.focus()
  }
}
</script>
