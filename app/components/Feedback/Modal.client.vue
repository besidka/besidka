<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="js-feedback-modal modal modal-bottom sm:modal-middle"
      :class="{ 'bg-transparent!': isDropping }"
      :aria-labelledby="headingId"
      aria-modal="true"
      data-testid="feedback-modal"
      @cancel="onCancel"
      @close="onClosed"
    >
      <div
        class="modal-box sheet-safe-padding flex max-h-[85dvh] w-full max-w-lg flex-col gap-3"
        :class="{ 'opacity-0': isDropping }"
        data-testid="feedback-box"
      >
        <header class="flex shrink-0 items-start gap-3 px-1">
          <div class="min-w-0 grow">
            <h2
              :id="headingId"
              class="text-lg font-bold"
            >
              Send feedback
            </h2>
            <p class="text-sm break-words text-base-content/70">
              Rate Besidka, tell me what is wrong or what you miss.
            </p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-circle hitslop shrink-0"
            aria-label="Close"
            data-testid="feedback-close"
            :disabled="isSending"
            @click="close"
          >
            <Icon
              name="lucide:x"
              size="18"
              aria-hidden="true"
            />
          </button>
        </header>

        <FeedbackForm
          ref="feedbackForm"
          variant="dialog"
          :channel="channel"
          @cancel="close"
          @done="close"
        />
      </div>
      <LazyChatInputFilesDropZone
        v-if="isOpen && $device.isDesktop && !isSending && !result"
        :teleport="false"
        title="Drop images to attach"
        :description="`PNG, JPEG or WebP, up to ${FEEDBACK_IMAGES_MAX} images`"
        @active="onDropActive"
        @files-dropped="onFilesDropped"
      />
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button
          type="submit"
          aria-label="Close"
          tabindex="-1"
          :disabled="isSending"
        >
          Close
        </button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { FEEDBACK_IMAGES_MAX } from '#shared/utils/feedback'

const { isOpen, channel, close: closeModal } = useFeedbackModal()
const { isSending, result, startOver } = useFeedbackForm()
const headingId = useId()
const modal = useTemplateRef<HTMLDialogElement>('modal')
const feedbackForm = useTemplateRef<{
  addFiles: (files: File[]) => Promise<void>
  focusFirstStar: () => void
}>('feedbackForm')
const isDropping = shallowRef<boolean>(false)

let returnFocusTarget: HTMLElement | null = null

function close() {
  if (isSending.value) {
    return
  }

  if (modal.value?.open) {
    modal.value.close()

    return
  }

  closeModal()
}

function onCancel(event: Event) {
  if (isSending.value) {
    event.preventDefault()
  }
}

function onClosed() {
  isDropping.value = false

  if (result.value) {
    startOver()
  }

  closeModal()

  const target = resolveReturnFocusTarget(returnFocusTarget)

  returnFocusTarget = null
  target?.focus()
}

function isFocusable(element: HTMLElement): boolean {
  if (!element.isConnected) {
    return false
  }

  if (typeof element.checkVisibility !== 'function') {
    return true
  }

  return element.checkVisibility()
}

/**
 * The opener may live in a menu that closed when the dialog opened (the
 * sidebar "⋯" submenu): focus then returns to the menu's own trigger.
 */
function resolveReturnFocusTarget(
  target: HTMLElement | null,
): HTMLElement | null {
  if (!target) {
    return null
  }

  if (isFocusable(target)) {
    return target
  }

  const trigger = target.closest('details')
    ?.querySelector<HTMLElement>(':scope > summary')

  if (trigger && isFocusable(trigger)) {
    return trigger
  }

  return null
}

function onDropActive(active: boolean) {
  isDropping.value = active
}

async function onFilesDropped(files: File[]) {
  isDropping.value = false
  await feedbackForm.value?.addFiles(files)
}

onMounted(async () => {
  const activeElement = document.activeElement instanceof HTMLElement
    && document.activeElement !== document.body
    ? document.activeElement
    : null

  returnFocusTarget = takeFeedbackModalReturnFocus() ?? activeElement

  await nextTick()
  modal.value?.showModal()
  feedbackForm.value?.focusFirstStar()
})
</script>
