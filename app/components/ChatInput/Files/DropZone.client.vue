<template>
  <div :class="{ contents: !teleport }">
    <Teleport
      to="body"
      :disabled="!teleport"
    >
      <div
        ref="dropZoneRef"
        class="fixed inset-0"
        data-testid="drop-zone-overlay"
        :class="{
          '-z-10 hidden pointer-events-none': !isDraggingOverWindow,
          'z-60 pointer-events-auto': isDraggingOverWindow
        }"
      >
        <Transition
          enter-active-class="transition-opacity duration-200"
          leave-active-class="transition-opacity duration-200"
          enter-from-class="opacity-0"
          leave-to-class="opacity-0"
        >
          <div
            v-show="isOverDropZone"
            class="absolute inset-0 bg-base-100/60 backdrop-blur-sm flex items-center justify-center"
          >
            <div class="text-center p-8">
              <Icon name="lucide:upload-cloud" size="48" />
              <h3 class="mb-2 text-2xl font-bold">
                {{ title }}
              </h3>
              <p class="text-base-content/80">
                {{ description }}
              </p>
            </div>
          </div>
        </Transition>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  title?: string
  description?: string
  /**
   * Off inside a modal `<dialog>`: the top layer would cover an overlay
   * teleported to `body`, so the overlay renders inside the dialog.
   */
  teleport?: boolean
}>(), {
  title: 'Drop files to upload',
  description: 'Files will be attached to your message',
  teleport: true,
})

const emit = defineEmits<{
  filesDropped: [files: File[]]
  active: [isActive: boolean]
}>()

const dropZoneRef = useTemplateRef<HTMLDivElement>('dropZoneRef')
const isDraggingOverWindow = shallowRef<boolean>(false)
let dragCounter = 0

const { isOverDropZone } = useDropZone(dropZoneRef, {
  onDrop(droppedFiles) {
    isDraggingOverWindow.value = false
    dragCounter = 0

    if (droppedFiles && droppedFiles.length > 0) {
      emit('filesDropped', Array.from(droppedFiles))
    }
  },
})

watch(isOverDropZone, (isActive) => {
  emit('active', isActive)
})

function resetDragState() {
  dragCounter = 0
  isDraggingOverWindow.value = false
}

function isBlockedByDialog(): boolean {
  const element = dropZoneRef.value

  return !!element && isBlockedByOpenDialog(element)
}

function onDragEnter(e: DragEvent) {
  if (isBlockedByDialog()) {
    resetDragState()

    return
  }

  if (e.dataTransfer?.types.includes('Files')) {
    dragCounter++
    isDraggingOverWindow.value = true
  }
}

function onDragLeave() {
  if (isBlockedByDialog()) {
    resetDragState()

    return
  }

  dragCounter--

  if (dragCounter === 0) {
    isDraggingOverWindow.value = false
  }
}

function onDrop() {
  resetDragState()
}

onMounted(() => {
  document.addEventListener('dragenter', onDragEnter)
  document.addEventListener('dragleave', onDragLeave)
  document.addEventListener('drop', onDrop)
})

onUnmounted(() => {
  document.removeEventListener('dragenter', onDragEnter)
  document.removeEventListener('dragleave', onDragLeave)
  document.removeEventListener('drop', onDrop)
})
</script>
