<template>
  <button
    v-if="!hasPhoto"
    v-tooltip="'Add photo'"
    type="button"
    :class="TRIGGER_CLASS"
    class="absolute -bottom-1 -right-1"
    aria-label="Add profile photo"
    data-testid="profile-avatar-edit"
    @click="openPhotoModal"
  >
    <Icon name="lucide:pencil" size="16" />
  </button>
  <details
    v-else
    ref="dropdown"
    class="dropdown dropdown-bottom dropdown-center absolute -bottom-1
      -right-1 z-20"
    data-testid="profile-avatar-menu"
    @toggle="onToggle"
  >
    <summary
      v-tooltip="'Edit photo'"
      :class="TRIGGER_CLASS"
      aria-label="Edit profile photo"
      data-testid="profile-avatar-edit"
    >
      <Icon name="lucide:pencil" size="16" />
    </summary>
    <div class="dropdown-content z-50 w-52 pt-2">
      <ul
        class="menu menu-sm w-52 rounded-box bg-base-100 p-1 shadow-lg"
        data-testid="profile-avatar-menu-list"
      >
        <li>
          <button
            type="button"
            :class="ROW_CLASS"
            data-testid="profile-avatar-change"
            @click="onChange"
          >
            <Icon name="lucide:image-up" size="14" />
            Change photo
          </button>
        </li>
        <li>
          <button
            ref="deleteButton"
            type="button"
            class="text-error"
            :class="[ROW_CLASS, { 'bg-error/10': isCounting }]"
            :disabled="isDeleting"
            :aria-label="isCounting ? activeLabel : 'Delete photo'"
            :data-countdown-state="isCounting ? 'counting' : 'idle'"
            data-testid="profile-avatar-delete"
            @click="onDeleteClick"
            @keydown.esc="onEscape"
          >
            <UiCountdownRing
              v-if="isCounting"
              :seconds-left="secondsLeft"
              :seconds="countdownSeconds"
              size="sm"
              class="-mx-0.5"
            />
            <Icon
              v-else
              name="lucide:trash-2"
              size="14"
            />
            {{ isCounting ? cancelText : 'Delete photo' }}
          </button>
        </li>
      </ul>
      <span
        class="sr-only"
        aria-live="assertive"
        role="status"
      >
        {{ announcement }}
      </span>
    </div>
  </details>
</template>

<script setup lang="ts">
defineProps<{
  hasPhoto: boolean
}>()

const TRIGGER_CLASS = 'btn btn-circle btn-ghost btn-xs hitslop '
  + 'border-base-300 bg-base-100/90 backdrop-blur-sm hover:bg-base-200'

const ROW_CLASS = 'pointer-coarse:min-h-12 pointer-coarse:content-center'

const dropdown = useTemplateRef<HTMLDetailsElement>('dropdown')
const deleteButton = useTemplateRef<HTMLButtonElement>('deleteButton')

const { open: openPhotoModal } = useProfilePhotoModal()
const { isDeleting, deletePhoto } = useProfilePhotoDeletion()

const {
  isCounting,
  secondsLeft,
  seconds: countdownSeconds,
  cancelText,
  announcement,
  activeLabel,
  toggle,
  cancel,
  onEscape,
} = useCountdownConfirm({
  actionText: 'Deleting your photo',
  disabled: isDeleting,
  onConfirm,
})

useDropdownKeyboard(dropdown)

onClickOutside(dropdown, (event) => {
  if (!event.isTrusted || !dropdown.value?.open) {
    return
  }

  closeMenu()
})

function closeMenu() {
  cancel()

  if (dropdown.value) {
    dropdown.value.open = false
  }
}

function onToggle() {
  if (dropdown.value?.open) {
    return
  }

  cancel()
}

function onChange() {
  closeMenu()
  openPhotoModal()
}

async function onDeleteClick() {
  toggle()

  await nextTick()
  deleteButton.value?.focus()
}

async function onConfirm() {
  if (dropdown.value) {
    dropdown.value.open = false
  }

  await deletePhoto()
}
</script>
