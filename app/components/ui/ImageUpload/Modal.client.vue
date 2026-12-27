<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="modal modal-bottom sm:modal-middle"
      :class="{ 'bg-transparent!': isDropping }"
      :aria-labelledby="headingId"
      :data-testid="`${testId}-modal`"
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
            :data-testid="`${testId}-close`"
          >
            <Icon name="lucide:x" size="16" />
          </button>
        </form>
        <h3
          :id="headingId"
          class="mb-4 shrink-0 text-center text-2xl font-bold"
        >
          {{ phase === 'crop' ? cropHeading : heading }}
        </h3>
        <div class="-me-2 min-h-0 flex-1 overflow-y-auto pe-2">
          <div
            v-if="phase === 'pick'"
            class="grid gap-4"
            :data-testid="`${testId}-pick`"
          >
            <div
              tabindex="0"
              role="button"
              :aria-label="`Choose a ${noun}`"
              class="flex cursor-pointer items-center justify-center rounded-box
                bg-base-200 shadow-inner backdrop-blur-sm transition-colors
                hover:bg-base-300/50 focus-visible:outline-2
                focus-visible:outline-primary"
              :data-testid="`${testId}-drop-zone`"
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
                    Drag and drop a {{ noun }} or click here to choose one
                  </template>
                  <template v-else>
                    Tap here to choose a {{ noun }}
                  </template>
                </p>
                <p class="mt-2 text-sm text-base-content/60">
                  Allowed file types:
                  <strong
                    class="block font-semibold"
                    :data-testid="`${testId}-formats`"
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
                :data-testid="`${testId}-input`"
                @change="onFileInputChange"
                @click.stop
              >
            </div>
            <p
              v-if="note"
              class="text-center text-sm text-base-content/70"
              :data-testid="`${testId}-crop-note`"
            >
              {{ note }}
            </p>
            <div
              v-if="errorMessage"
              role="alert"
              class="alert alert-error alert-soft text-sm"
              :data-testid="`${testId}-error`"
            >
              <Icon
                name="lucide:circle-alert"
                size="16"
                class="shrink-0"
              />
              <span>{{ errorMessage }}</span>
              <slot name="errorAction" />
            </div>
          </div>
          <ProfilePhotoCropper
            v-else-if="phase === 'crop' && source"
            :key="source.url"
            v-model:crop="crop"
            :shape="shape"
            :image-url="source.url"
            :image-size="source.size"
          />
          <div
            v-else-if="phase === 'uploading'"
            class="grid gap-4 py-4"
            :data-testid="`${testId}-uploading`"
          >
            <div
              v-if="previewUrl"
              class="avatar mx-auto"
            >
              <div
                class="w-24"
                :class="shape === 'circle' ? 'rounded-full' : 'rounded-box'"
              >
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
              :data-testid="`${testId}-progress`"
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
            :data-testid="`${testId}-crop-back`"
            @click="resetToPick"
          >
            Choose another
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :data-testid="`${testId}-crop-save`"
            @click="saveCropped"
          >
            Save {{ noun }}
          </button>
        </div>
        <div
          v-else-if="phase === 'pick' && $slots.pickAction"
          class="modal-action shrink-0 justify-center"
        >
          <slot name="pickAction" />
        </div>
      </div>
      <LazyChatInputFilesDropZone
        v-if="isOpen && $device.isDesktop && phase !== 'uploading'"
        :teleport="false"
        :title="`Drop the ${noun} to upload`"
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
import { parseError } from 'evlog'
import {
  PROFILE_AVATAR_MAX_BYTES,
  PROFILE_AVATAR_MEDIA_TYPES,
  formatProfileAvatarMaxSize,
  isProfileAvatarMediaType,
} from '#shared/utils/profile-avatar'
import type { ProfileAvatarMediaType } from '#shared/utils/profile-avatar'
import { normalizeMediaType } from '#shared/utils/files'
import type { ImageUploadInput } from '~/types/image-upload.d'
import type {
  AvatarCropSize,
  AvatarCropSquare,
} from '~/utils/avatar-crop'
import { createInitialCrop, roundCrop } from '~/utils/avatar-crop'
import {
  loadProfilePhotoBitmap,
  prepareProfilePhoto,
} from '~/utils/profile-photo-image'

type Phase = 'pick' | 'crop' | 'uploading'

interface ImageSource {
  file: File
  mediaType: ProfileAvatarMediaType
  bitmap: ImageBitmap
  url: string
  size: AvatarCropSize
}

interface PrepareAttempt {
  maxSide?: number
  mediaType: ProfileAvatarMediaType
}

const props = withDefaults(defineProps<{
  /** Prefix of the test ids, for example `profile-photo`. */
  testId: string
  /** What the user picks, for example "photo". */
  noun: string
  heading: string
  cropHeading: string
  note?: string
  shape?: 'circle' | 'square'
  /** Largest file that `upload` takes. A bigger one is resized first. */
  maxUploadBytes?: number
  /** Longest side of the first try. Without it the original size is kept. */
  maxSide?: number
  /** Whether this picture can be cut. It may wait for the server. */
  canCrop?: () => boolean | Promise<boolean>
  /** Saves the picture. An error it throws is shown in the dialog. */
  upload: (input: ImageUploadInput) => Promise<void>
}>(), {
  note: '',
  shape: 'circle',
  maxUploadBytes: PROFILE_AVATAR_MAX_BYTES,
  maxSide: undefined,
  canCrop: () => true,
})

const emit = defineEmits<{
  opened: []
  reset: []
}>()

const isOpen = defineModel<boolean>('open', { required: true })

const modal = useTemplateRef<HTMLDialogElement>('modal')
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const headingId = useId()

const phase = shallowRef<Phase>('pick')
const source = shallowRef<ImageSource | null>(null)
const crop = ref<AvatarCropSquare>({ x: 0, y: 0, size: 0 })
const previewUrl = shallowRef<string>('')
const uploadProgress = shallowRef<number>(0)
const errorMessage = shallowRef<string>('')
const isDropping = shallowRef<boolean>(false)

const maxSizeLabel = formatProfileAvatarMaxSize()

function close() {
  isOpen.value = false
}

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

function clearError() {
  errorMessage.value = ''
  emit('reset')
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
    errorMessage.value = `"${file.name}" is not a PNG, JPEG or WebP image.`

    return null
  }

  if (file.size > PROFILE_AVATAR_MAX_BYTES) {
    errorMessage.value = `"${file.name}" is larger than ${maxSizeLabel}. `
      + `Choose a smaller ${props.noun}.`

    return null
  }

  return mediaType
}

async function handleFile(file: File) {
  clearError()

  const mediaType = validateFile(file)

  if (!mediaType) {
    return
  }

  let bitmap: ImageBitmap

  try {
    bitmap = await loadProfilePhotoBitmap(file)
  } catch {
    errorMessage.value = `"${file.name}" could not be opened as an image.`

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

  if (await props.canCrop()) {
    crop.value = createInitialCrop(source.value.size)
    phase.value = 'crop'

    return
  }

  await save(null)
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
  await save(roundCrop(crop.value, source.value!.size))
}

async function prepareUpload(
  image: ImageSource,
  cropSquare: AvatarCropSquare | null,
): Promise<File> {
  const attempts: PrepareAttempt[] = props.maxSide
    ? [
      { maxSide: props.maxSide, mediaType: image.mediaType },
      { maxSide: props.maxSide, mediaType: 'image/jpeg' },
    ]
    : [
      { mediaType: image.mediaType },
      { maxSide: 2048, mediaType: image.mediaType },
      { maxSide: 1024, mediaType: 'image/jpeg' },
    ]

  for (const attempt of attempts) {
    const prepared = await prepareProfilePhoto({
      bitmap: image.bitmap,
      fileName: image.file.name,
      mediaType: attempt.mediaType,
      crop: cropSquare,
      maxSide: attempt.maxSide,
    })

    if (prepared.file.size <= props.maxUploadBytes) {
      return prepared.file
    }
  }

  throw new Error(`The ${props.noun} is still too large after resizing. `
    + 'Try a smaller image.')
}

async function save(cropSquare: AvatarCropSquare | null) {
  const image = source.value

  if (!image) {
    return
  }

  clearError()
  uploadProgress.value = 0
  phase.value = 'uploading'

  try {
    const file = await prepareUpload(image, cropSquare)

    clearPreview()
    previewUrl.value = URL.createObjectURL(file)

    await props.upload({
      file,
      isCropped: cropSquare !== null,
      onProgress: (percent) => {
        uploadProgress.value = percent
      },
    })
    close()
  } catch (exception) {
    resetToPick()
    errorMessage.value = parseError(exception).message
      || `The ${props.noun} could not be saved.`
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
  clearError()
}

useOpenDialog(isOpen, modal)

watch(isOpen, (open) => {
  if (!open) {
    return
  }

  resetToPick()
  clearError()
  emit('opened')
}, { immediate: true })

onBeforeUnmount(() => {
  clearSource()
  clearPreview()
})
</script>
