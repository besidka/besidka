<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="js-profile-photo-modal modal modal-bottom sm:modal-middle"
      :class="{ 'bg-transparent!': isDropping }"
      aria-labelledby="profile-photo-modal-heading"
      data-testid="profile-photo-modal"
      @close="onModalClosed"
      @cancel="onModalCancel"
    >
      <div
        class="modal-box sheet-safe-padding flex max-h-[85dvh] max-w-lg
          flex-col"
        :class="{ 'opacity-0': isDropping }"
      >
        <form method="dialog">
          <button
            class="btn btn-sm btn-circle btn-ghost hitslop absolute right-2 top-2"
            aria-label="Close"
            :disabled="phase === 'uploading'"
            data-testid="profile-photo-close"
          >
            <Icon name="lucide:x" size="16" />
          </button>
        </form>
        <h3
          id="profile-photo-modal-heading"
          class="mb-4 shrink-0 text-center text-2xl font-bold"
        >
          {{ phase === 'crop' ? 'Crop your photo' : 'Profile photo' }}
        </h3>
        <div class="-me-2 min-h-0 flex-1 overflow-y-auto pe-2">
          <div
            v-if="phase === 'pick'"
            class="grid gap-4"
            data-testid="profile-photo-pick"
          >
            <div
              tabindex="0"
              role="button"
              aria-label="Choose a photo"
              class="flex cursor-pointer items-center justify-center rounded-box
                bg-base-200 shadow-inner backdrop-blur-sm transition-colors
                hover:bg-base-300/50 focus-visible:outline-2
                focus-visible:outline-primary"
              data-testid="profile-photo-drop-zone"
              @click="fileInput?.click()"
              @keydown.enter.prevent="fileInput?.click()"
              @keydown.space.prevent="fileInput?.click()"
            >
              <div class="w-full p-8 text-center">
                <Icon
                  name="lucide:image-up"
                  size="48"
                  class="text-base-content/60"
                />
                <p class="mt-2 text-base-content/80">
                  <template v-if="$device.isDesktop">
                    Drag and drop a photo or click here to choose one
                  </template>
                  <template v-else>
                    Tap here to choose a photo
                  </template>
                </p>
                <p class="mt-2 text-sm text-base-content/60">
                  Allowed file types:
                  <strong
                    class="block font-semibold"
                    data-testid="profile-photo-formats"
                  >
                    PNG, JPEG, WebP up to {{ maxSizeLabel }}
                  </strong>
                </p>
              </div>
              <input
                ref="fileInput"
                type="file"
                class="hidden"
                :accept="PROFILE_AVATAR_MEDIA_TYPES.join(',')"
                data-testid="profile-photo-input"
                @change="onFileInputChange"
                @click.stop
              >
            </div>
            <p
              v-if="cropNote"
              class="text-center text-sm text-base-content/70"
              data-testid="profile-photo-crop-note"
            >
              {{ cropNote }}
            </p>
            <div
              v-if="errorMessage"
              role="alert"
              class="alert alert-error alert-soft text-sm"
              data-testid="profile-photo-error"
            >
              <Icon
                name="lucide:circle-alert"
                size="16"
                class="shrink-0"
              />
              <span>{{ errorMessage }}</span>
              <NuxtLink
                v-if="isStorageFull"
                to="/profile/storage"
                class="link font-medium"
                @click="close"
              >
                Free space
              </NuxtLink>
            </div>
          </div>
          <ProfilePhotoCropper
            v-else-if="phase === 'crop' && source"
            :key="source.url"
            v-model:crop="crop"
            :image-url="source.url"
            :image-size="source.size"
          />
          <div
            v-else-if="phase === 'uploading'"
            class="grid gap-4 py-4"
            data-testid="profile-photo-uploading"
          >
            <div
              v-if="previewUrl"
              class="avatar mx-auto"
            >
              <div class="w-24 rounded-full">
                <img
                  :src="previewUrl"
                  alt=""
                  class="opacity-60"
                >
              </div>
            </div>
            <progress
              class="progress progress-info w-full"
              :value="uploadProgress"
              max="100"
              aria-label="Upload progress"
              :aria-valuetext="`${uploadProgress}% uploaded`"
              data-testid="profile-photo-progress"
            />
            <p
              class="text-center text-sm text-base-content/70"
              role="status"
            >
              {{ uploadProgress < 100 ? 'Uploading…' : 'Saving…' }}
            </p>
          </div>
        </div>
        <div
          v-if="phase === 'crop'"
          class="modal-action shrink-0"
        >
          <button
            type="button"
            class="btn btn-ghost"
            data-testid="profile-photo-crop-back"
            @click="resetToPick"
          >
            Choose another
          </button>
          <button
            type="button"
            class="btn btn-primary"
            data-testid="profile-photo-crop-save"
            @click="saveCropped"
          >
            Save photo
          </button>
        </div>
        <div
          v-else-if="phase === 'pick' && hasPhoto"
          class="modal-action shrink-0 justify-center"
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
        </div>
      </div>
      <LazyChatInputFilesDropZone
        v-if="isOpen && $device.isDesktop && phase !== 'uploading'"
        :teleport="false"
        title="Drop the photo to upload"
        :description="`PNG, JPEG, WebP up to ${maxSizeLabel}`"
        @active="onDropActive"
        @files-dropped="onFilesDropped"
      />
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button :disabled="phase === 'uploading'">Close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { FilePolicyResponse } from '#shared/types/files.d'
import {
  PROFILE_AVATAR_CROP_HEADER,
  PROFILE_AVATAR_MAX_BYTES,
  PROFILE_AVATAR_MEDIA_TYPES,
  formatProfileAvatarMaxSize,
  isProfileAvatarMediaType,
} from '#shared/utils/profile-avatar'
import type { ProfileAvatarMediaType } from '#shared/utils/profile-avatar'
import {
  canTransformImages,
  hasImageTransformsInPlan,
} from '#shared/utils/image-upload-format'
import { normalizeMediaType } from '#shared/utils/files'
import type {
  AvatarCropSize,
  AvatarCropSquare,
} from '~/utils/avatar-crop'
import { createInitialCrop, roundCrop } from '~/utils/avatar-crop'
import {
  loadProfilePhotoBitmap,
  prepareProfilePhoto,
} from '~/utils/profile-photo-image'
import { UploadError, uploadWithProgress } from '~/utils/upload-with-progress'

type Phase = 'pick' | 'crop' | 'uploading'

interface PhotoSource {
  file: File
  mediaType: ProfileAvatarMediaType
  bitmap: ImageBitmap
  url: string
  size: AvatarCropSize
}

const { isOpen, close } = useProfilePhotoModal()
const auth = useAuth()
const { user } = auth

const modal = useTemplateRef<HTMLDialogElement>('modal')
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

const phase = shallowRef<Phase>('pick')
const source = shallowRef<PhotoSource | null>(null)
const crop = ref<AvatarCropSquare>({ x: 0, y: 0, size: 0 })
const previewUrl = shallowRef<string>('')
const uploadProgress = shallowRef<number>(0)
const errorMessage = shallowRef<string>('')
const isStorageFull = shallowRef<boolean>(false)
const { isDeleting, deletePhoto } = useProfilePhotoDeletion()
const filePolicy = shallowRef<FilePolicyResponse | null>(null)

const maxSizeLabel = formatProfileAvatarMaxSize()

const hasPhoto = computed<boolean>(() => {
  return !!user.value?.image
})

const hasCropInPlan = computed<boolean>(() => {
  return !!filePolicy.value
    && hasImageTransformsInPlan(filePolicy.value.policy)
})

const canCrop = computed<boolean>(() => {
  return !!filePolicy.value
    && canTransformImages(
      filePolicy.value.policy,
      filePolicy.value.globalTransformRemainingMonth,
    )
})

const cropNote = computed<string>(() => {
  if (!hasCropInPlan.value) {
    return ''
  }

  return canCrop.value
    ? 'You can crop and zoom the photo before it is saved.'
    : 'No image transforms are left, so the photo is saved without '
      + 'cropping.'
})

const isDropping = shallowRef<boolean>(false)

function onDropActive(isActive: boolean) {
  isDropping.value = isActive
}

function onFilesDropped(files: File[]) {
  const [file] = files

  isDropping.value = false

  if (file) {
    handleFile(file)
  }
}

let filePolicyRequest: Promise<void> | null = null

async function fetchFilePolicy() {
  try {
    filePolicy.value = await $fetch('/api/v1/files/policy')
  } catch {
    filePolicy.value = null
  }
}

async function loadFilePolicy() {
  filePolicyRequest = fetchFilePolicy()

  await filePolicyRequest
}

function setError(message: string, storageFull = false) {
  errorMessage.value = message
  isStorageFull.value = storageFull
}

function clearSource() {
  if (source.value) {
    URL.revokeObjectURL(source.value.url)
    source.value.bitmap.close()
  }

  source.value = null
}

function clearPreview() {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
  }

  previewUrl.value = ''
}

function resetToPick() {
  clearSource()
  clearPreview()
  crop.value = { x: 0, y: 0, size: 0 }
  uploadProgress.value = 0
  phase.value = 'pick'
}

function validateFile(file: File): ProfileAvatarMediaType | null {
  const mediaType = normalizeMediaType(file.type) || ''

  if (!isProfileAvatarMediaType(mediaType)) {
    setError(`"${file.name}" is not a PNG, JPEG or WebP image.`)

    return null
  }

  if (file.size > PROFILE_AVATAR_MAX_BYTES) {
    setError(
      `"${file.name}" is larger than ${maxSizeLabel}. `
      + 'Choose a smaller photo.',
    )

    return null
  }

  return mediaType
}

async function handleFile(file: File) {
  setError('')

  const mediaType = validateFile(file)

  if (!mediaType) {
    return
  }

  let bitmap: ImageBitmap

  try {
    bitmap = await loadProfilePhotoBitmap(file)
  } catch {
    setError(`"${file.name}" could not be opened as an image.`)

    return
  }

  clearSource()
  source.value = {
    file,
    mediaType,
    bitmap,
    url: URL.createObjectURL(file),
    size: { width: bitmap.width, height: bitmap.height },
  }

  await filePolicyRequest

  if (canCrop.value) {
    crop.value = createInitialCrop(source.value.size)
    phase.value = 'crop'

    return
  }

  await upload(null)
}

function onFileInputChange(event: Event) {
  const target = event.target as HTMLInputElement
  const [file] = target.files ? Array.from(target.files) : []

  target.value = ''

  if (file) {
    handleFile(file)
  }
}

async function saveCropped() {
  await upload(roundCrop(crop.value, source.value!.size))
}

async function prepareUpload(
  photo: PhotoSource,
  cropSquare: AvatarCropSquare | null,
): Promise<File> {
  const attempts: {
    maxSide?: number
    mediaType: ProfileAvatarMediaType
  }[] = [
    { mediaType: photo.mediaType },
    { maxSide: 2048, mediaType: photo.mediaType },
    { maxSide: 1024, mediaType: 'image/jpeg' },
  ]

  for (const attempt of attempts) {
    const prepared = await prepareProfilePhoto({
      bitmap: photo.bitmap,
      fileName: photo.file.name,
      mediaType: attempt.mediaType,
      crop: cropSquare,
      maxSide: attempt.maxSide,
    })

    if (prepared.file.size <= PROFILE_AVATAR_MAX_BYTES) {
      return prepared.file
    }
  }

  throw new Error(`The photo is still larger than ${maxSizeLabel} after `
    + 'resizing. Try a smaller image.')
}

async function upload(cropSquare: AvatarCropSquare | null) {
  const photo = source.value

  if (!photo) {
    return
  }

  setError('')
  uploadProgress.value = 0
  phase.value = 'uploading'

  try {
    const file = await prepareUpload(photo, cropSquare)

    clearPreview()
    previewUrl.value = URL.createObjectURL(file)

    const headers: Record<string, string> = {
      'Content-Type': file.type,
      'X-Filename': encodeURIComponent(file.name),
      'X-Filesize': file.size.toString(),
    }

    if (cropSquare) {
      headers[PROFILE_AVATAR_CROP_HEADER] = '1'
    }

    await uploadWithProgress({
      url: '/api/v1/profiles/avatar',
      file,
      headers,
      onProgress: (percent) => {
        uploadProgress.value = percent
      },
    })

    await auth.fetchSession({ disableCookieCache: true })
    await refreshNuxtData('profile-storage')
    useSuccessMessage('Profile photo updated')
    close()
  } catch (exception) {
    const status = exception instanceof UploadError
      ? exception.status
      : undefined
    const message = exception instanceof Error && exception.message
      ? exception.message
      : 'The photo could not be saved.'

    resetToPick()
    setError(
      status === 413 && message === 'Storage is full'
        ? 'Storage is full. Free some space to change your photo.'
        : message,
      status === 413 && message === 'Storage is full',
    )
  }
}

async function onDeletePhoto() {
  setError('')

  const isDeleted = await deletePhoto()

  if (isDeleted) {
    close()
  }
}

function onModalCancel(event: Event) {
  if (phase.value === 'uploading') {
    event.preventDefault()
  }
}

function onModalClosed() {
  isDropping.value = false
  close()
  resetToPick()
  setError('')
}

watch(isOpen, async (open) => {
  if (!open) {
    if (modal.value?.open) {
      modal.value.close()
    }

    return
  }

  resetToPick()
  setError('')
  modal.value?.showModal()
  await loadFilePolicy()
}, { flush: 'post' })

onBeforeUnmount(() => {
  clearSource()
  clearPreview()
})
</script>
