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
  >
    <summary
      v-tooltip="'Edit photo'"
      :class="TRIGGER_CLASS"
      aria-label="Edit profile photo"
      data-testid="profile-avatar-edit"
    >
      <Icon name="lucide:pencil" size="16" />
    </summary>
    <div class="dropdown-content z-50 pt-2">
      <div
        class="grid w-52 gap-0.5 rounded-box bg-base-100 p-1 shadow-lg"
        data-testid="profile-avatar-menu-list"
      >
        <UiButton
          text="Change photo"
          icon-name="lucide:image-up"
          :icon-size="14"
          size="sm"
          ghost-new
          block
          normal-case
          class="justify-start pointer-coarse:min-h-12"
          data-testid="profile-avatar-change"
          @click="onChange"
        />
        <UiCountdownButton
          ref="deleteButton"
          text="Delete photo"
          action-text="Deleting your photo"
          icon-name="lucide:trash-2"
          :icon-size="14"
          size="sm"
          ghost-new
          block
          class="justify-start pointer-coarse:min-h-12"
          :disabled="isDeleting"
          data-testid="profile-avatar-delete"
          @confirm="onDelete"
        />
      </div>
    </div>
  </details>
</template>

<script setup lang="ts">
defineProps<{
  hasPhoto: boolean
}>()

const TRIGGER_CLASS = 'btn btn-circle btn-ghost btn-xs hitslop '
  + 'border-base-300 bg-base-100/90 backdrop-blur-sm hover:bg-base-200'

const dropdown = useTemplateRef<HTMLDetailsElement>('dropdown')

const { open: openPhotoModal } = useProfilePhotoModal()
const { isDeleting, deletePhoto } = useProfilePhotoDeletion()
const deleteButton = useTemplateRef<{ cancel: () => void }>('deleteButton')

onClickOutside(dropdown, (event) => {
  if (!event.isTrusted || !dropdown.value?.open) {
    return
  }

  closeMenu()
})

function closeMenu() {
  deleteButton.value?.cancel()

  if (dropdown.value) {
    dropdown.value.open = false
  }
}

function onChange() {
  closeMenu()
  openPhotoModal()
}

async function onDelete() {
  if (dropdown.value) {
    dropdown.value.open = false
  }

  await deletePhoto()
}
</script>
