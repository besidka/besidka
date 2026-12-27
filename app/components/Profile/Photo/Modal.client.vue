<template>
  <UiImageUploadModal
    v-model:open="isOpen"
    test-id="profile-photo"
    noun="photo"
    heading="Profile photo"
    crop-heading="Crop your photo"
    :note="cropNote"
    :can-crop="waitForCrop"
    :upload="upload"
    @opened="loadFilePolicy"
    @reset="isStorageFull = false"
  >
    <template #errorAction>
      <NuxtLink
        v-if="isStorageFull"
        to="/profile/storage"
        class="link font-medium"
        @click="close"
      >
        Free space
      </NuxtLink>
    </template>
    <template
      v-if="hasPhoto"
      #pickAction
    >
      <UiCountdownButton
        text="Delete photo"
        action-text="Deleting your photo"
        icon-name="lucide:trash-2"
        :icon-size="16"
        size="sm"
        outline
        class="hitslop"
        :disabled="isDeleting"
        data-testid="profile-photo-delete"
        @confirm="onDeletePhoto"
      />
    </template>
  </UiImageUploadModal>
</template>

<script setup lang="ts">
import type { FilePolicyResponse } from '#shared/types/files.d'
import { PROFILE_AVATAR_CROP_HEADER } from '#shared/utils/profile-avatar'
import {
  canTransformImages,
  hasImageTransformsInPlan,
} from '#shared/utils/image-upload-format'
import type { ImageUploadInput } from '~/types/image-upload.d'
import { UploadError, uploadWithProgress } from '~/utils/upload-with-progress'

const { isOpen, close } = useProfilePhotoModal()
const auth = useAuth()
const { user } = auth

const isStorageFull = shallowRef<boolean>(false)
const { isDeleting, deletePhoto } = useProfilePhotoDeletion()
const filePolicy = shallowRef<FilePolicyResponse | null>(null)

const hasPhoto = computed<boolean>(() => {
  return !!user.value?.image
})

const canCrop = computed<boolean>(() => {
  return !!filePolicy.value
    && canTransformImages(
      filePolicy.value.policy,
      filePolicy.value.globalTransformRemainingMonth,
    )
})

const cropNote = computed<string>(() => {
  if (
    !filePolicy.value
    || !hasImageTransformsInPlan(filePolicy.value.policy)
  ) {
    return ''
  }

  return canCrop.value
    ? 'You can crop and zoom the photo before it is saved.'
    : 'No image transforms are left, so the photo is saved without '
      + 'cropping.'
})

let filePolicyRequest: Promise<void> | null = null

async function fetchFilePolicy() {
  try {
    filePolicy.value = await $fetch('/api/v1/files/policy')
  } catch {
    filePolicy.value = null
  }
}

function loadFilePolicy() {
  filePolicyRequest = fetchFilePolicy()
}

async function waitForCrop(): Promise<boolean> {
  await filePolicyRequest

  return canCrop.value
}

async function upload({ file, isCropped, onProgress }: ImageUploadInput) {
  const headers: Record<string, string> = {
    'Content-Type': file.type,
    'X-Filename': encodeURIComponent(file.name),
    'X-Filesize': file.size.toString(),
  }

  if (isCropped) {
    headers[PROFILE_AVATAR_CROP_HEADER] = '1'
  }

  try {
    await uploadWithProgress({
      url: '/api/v1/profiles/avatar',
      file,
      headers,
      onProgress,
    })
  } catch (exception) {
    isStorageFull.value = exception instanceof UploadError
      && exception.status === 413
      && exception.message === 'Storage is full'

    throw isStorageFull.value
      ? new Error('Storage is full. Free some space to change your photo.')
      : exception
  }

  await auth.fetchSession({ disableCookieCache: true })
  await refreshNuxtData('profile-storage')
  useSuccessMessage('Profile photo updated')
}

async function onDeletePhoto() {
  if (await deletePhoto()) {
    close()
  }
}
</script>
