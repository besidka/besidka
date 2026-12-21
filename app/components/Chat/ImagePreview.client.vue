<template>
  <Teleport to="body">
    <dialog
      ref="dialogRef"
      class="modal p-0"
      :aria-labelledby="titleId"
      aria-modal="true"
      data-testid="image-preview-modal"
      @close="onClose"
      @keydown.left="onArrowKey($event, -1)"
      @keydown.right="onArrowKey($event, 1)"
    >
      <div
        class="modal-box flex h-dvh max-h-none w-screen max-w-none flex-col rounded-none p-3 sm:h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:rounded-box sm:p-4"
      >
        <header class="mb-3 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h2
            :id="titleId"
            v-tooltip="filename"
            class="min-w-0 grow basis-0 truncate text-sm font-medium sm:text-base"
          >
            {{ filename }}
          </h2>
          <span
            v-if="isAiGenerated"
            v-tooltip="aiBadge.title"
            class="badge badge-sm shrink-0 gap-1 border-base-300 bg-base-200"
            data-testid="image-preview-ai-badge"
          >
            <Icon name="lucide:sparkles" size="12" aria-hidden="true" />
            <span class="max-sm:sr-only">{{ aiBadge.label }}</span>
            <span class="sr-only">: {{ aiBadge.description }}</span>
          </span>
          <div
            v-if="hasGallery"
            class="flex shrink-0 items-center gap-1 max-sm:order-last max-sm:w-full max-sm:justify-center"
            data-testid="image-preview-gallery"
          >
            <button
              type="button"
              class="btn btn-sm btn-circle btn-ghost"
              aria-label="Previous image"
              :aria-disabled="!hasPrevious"
              :class="{ 'btn-disabled': !hasPrevious }"
              data-testid="image-preview-previous"
              @click="navigate(-1)"
            >
              <Icon name="lucide:chevron-left" size="18" aria-hidden="true" />
            </button>
            <span
              class="min-w-12 text-center text-xs tabular-nums text-base-content/70"
              aria-live="polite"
              data-testid="image-preview-position"
            >
              {{ position!.index + 1 }} of {{ position!.total }}
            </span>
            <button
              type="button"
              class="btn btn-sm btn-circle btn-ghost"
              aria-label="Next image"
              :aria-disabled="!hasNext"
              :class="{ 'btn-disabled': !hasNext }"
              data-testid="image-preview-next"
              @click="navigate(1)"
            >
              <Icon name="lucide:chevron-right" size="18" aria-hidden="true" />
            </button>
          </div>
          <a
            :href="downloadUrl"
            class="btn btn-sm btn-accent max-xs:btn-circle"
            :aria-label="`Download ${filename}`"
            data-testid="image-preview-download"
            @click="onDownloadClick($event, {
              url: downloadUrl,
              fileName: filename,
            })"
          >
            <Icon name="lucide:download" size="15" aria-hidden="true" />
            <span class="max-xs:sr-only">Download</span>
          </a>
          <form method="dialog">
            <button
              ref="closeButtonRef"
              class="btn btn-sm btn-circle btn-ghost"
              aria-label="Close image preview"
              data-testid="image-preview-close"
            >
              <Icon name="lucide:x" size="18" aria-hidden="true" />
            </button>
          </form>
        </header>

        <div
          class="relative min-h-0 grow overflow-hidden rounded-box bg-base-200"
          data-testid="image-preview-body"
        >
          <div
            ref="zoomSurfaceRef"
            class="js-image-zoom-surface absolute inset-0 touch-none"
            data-testid="image-preview-surface"
          >
            <Transition
              :enter-from-class="slideClasses.enterFrom"
              :enter-active-class="slideClasses.active"
              :leave-to-class="slideClasses.leaveTo"
              :leave-active-class="slideClasses.active"
            >
              <div
                v-if="isDialogVisible"
                :key="src"
                class="absolute inset-0 flex items-center justify-center"
                data-testid="image-preview-slide"
              >
                <img
                  :src="src"
                  :alt="alt"
                  class="max-h-full max-w-full select-none object-contain"
                  draggable="false"
                  data-testid="image-preview-image"
                >
              </div>
            </Transition>
          </div>
        </div>
      </div>

      <form method="dialog" class="modal-backdrop">
        <button aria-label="Close image preview">Close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
const props = defineProps<{
  src: string
  downloadUrl: string
  alt: string
  filename: string
  isAiGenerated?: boolean
  isAiEdited?: boolean
  position?: { index: number, total: number }
}>()

const aiBadge = computed(() => {
  return getAiImageBadge(props.isAiEdited === true)
})

const emit = defineEmits<{
  navigate: [direction: -1 | 1]
}>()

const { onDownloadClick } = useFileDownload()
const isOpen = defineModel<boolean>('open', { required: true })
const dialogRef = useTemplateRef<HTMLDialogElement>('dialogRef')
const closeButtonRef = useTemplateRef<HTMLButtonElement>('closeButtonRef')
const zoomSurfaceRef = useTemplateRef<HTMLElement>('zoomSurfaceRef')
const titleId = useId()
const previouslyFocusedElement = shallowRef<HTMLElement | null>(null)
const isDialogVisible = shallowRef<boolean>(false)
const {
  setup: setupZoom,
  destroy: destroyZoom,
} = useImageZoom(zoomSurfaceRef, {
  onSwipe(direction) {
    if (!hasGallery.value) {
      return
    }

    navigate(direction)
  },
})

const hasGallery = computed<boolean>(() => {
  return !!props.position && props.position.total > 1
})

const hasPrevious = computed<boolean>(() => {
  return hasGallery.value && props.position!.index > 0
})

const hasNext = computed<boolean>(() => {
  return hasGallery.value
    && props.position!.index < props.position!.total - 1
})

const slideDirection = shallowRef<-1 | 0 | 1>(0)

const slideClasses = computed(() => {
  if (slideDirection.value === 0) {
    return {
      enterFrom: '',
      leaveTo: '',
      active: '',
    }
  }

  const active = 'transition-transform duration-300 ease-out '
    + 'motion-reduce:transition-none'

  if (slideDirection.value === 1) {
    return {
      enterFrom: 'translate-x-full',
      leaveTo: '-translate-x-full',
      active,
    }
  }

  return {
    enterFrom: '-translate-x-full',
    leaveTo: 'translate-x-full',
    active,
  }
})

function navigate(direction: -1 | 1) {
  if (direction === -1 ? !hasPrevious.value : !hasNext.value) {
    return
  }

  slideDirection.value = direction
  emit('navigate', direction)
}

function onArrowKey(event: KeyboardEvent, direction: -1 | 1) {
  if (!hasGallery.value) {
    return
  }

  event.preventDefault()
  navigate(direction)
}

function restoreFocus() {
  previouslyFocusedElement.value?.focus()
  previouslyFocusedElement.value = null
}

async function updateDialog(shouldOpen: boolean) {
  const dialog = dialogRef.value

  if (!dialog) {
    return
  }

  if (!shouldOpen) {
    if (dialog.open) {
      dialog.close()
    }

    isDialogVisible.value = false

    return
  }

  if (dialog.open) {
    isDialogVisible.value = true

    return
  }

  previouslyFocusedElement.value = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null
  slideDirection.value = 0
  dialog.showModal()
  isDialogVisible.value = true

  await nextTick()

  if (isOpen.value) {
    closeButtonRef.value?.focus()
  }
}

function onClose() {
  slideDirection.value = 0
  destroyZoom()
  isDialogVisible.value = false
  isOpen.value = false
  restoreFocus()
}

onBeforeUnmount(() => {
  if (dialogRef.value?.open) {
    dialogRef.value.close()
  }

  isDialogVisible.value = false
  restoreFocus()
})

onMounted(async () => {
  await updateDialog(isOpen.value)
})

watch(isOpen, updateDialog, {
  flush: 'post',
})

watch(
  [isDialogVisible, () => props.src],
  ([isVisible]) => {
    if (!isVisible) {
      destroyZoom()

      return
    }

    setupZoom()
  },
  { flush: 'post' },
)
</script>
