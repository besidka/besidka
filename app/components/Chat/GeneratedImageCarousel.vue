<template>
  <section
    class="mt-2 max-w-full"
    role="region"
    aria-roledescription="carousel"
    :aria-label="regionLabel"
    data-testid="generated-image-carousel"
  >
    <div class="mb-1 flex min-h-8 items-center justify-between gap-2">
      <p
        class="flex items-center gap-1.5 text-sm text-base-content/70"
        data-testid="generated-image-carousel-count"
      >
        <Icon name="lucide:images" size="16" aria-hidden="true" />
        {{ regionLabel }}
      </p>
      <div
        v-if="hasOverflow"
        class="flex items-center gap-1"
      >
        <button
          v-tooltip="'Previous images'"
          type="button"
          class="btn btn-sm btn-ghost btn-circle"
          aria-label="Previous images"
          :disabled="!canScrollBack"
          data-testid="generated-image-carousel-previous"
          @click="scrollByPage(-1)"
        >
          <Icon name="lucide:chevron-left" size="16" aria-hidden="true" />
        </button>
        <button
          v-tooltip="'Next images'"
          type="button"
          class="btn btn-sm btn-ghost btn-circle"
          aria-label="Next images"
          :disabled="!canScrollForward"
          data-testid="generated-image-carousel-next"
          @click="scrollByPage(1)"
        >
          <Icon name="lucide:chevron-right" size="16" aria-hidden="true" />
        </button>
      </div>
    </div>
    <div
      ref="scrollerRef"
      class="carousel w-full items-start gap-2 rounded-box pb-1"
      :style="fadeStyle"
      data-testid="generated-image-carousel-track"
    >
      <div
        v-for="(part, index) in parts"
        :key="`${part.url}-${index}`"
        class="carousel-item w-60 max-w-[80%] sm:w-64 [&>section]:mt-0"
        role="group"
        aria-roledescription="slide"
        :aria-label="`${index + 1} of ${parts.length}`"
        data-testid="generated-image-carousel-item"
      >
        <ChatGeneratedImage
          :message-role="messageRole"
          :part="part"
          :can-save-to-drive="canSaveToDrive"
          :frame-aspect-ratio="CAROUSEL_FRAME_ASPECT_RATIO"
          :gallery="gallery"
        />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { FileUIPart, UIMessage } from 'ai'

const {
  parts,
  messageRole,
  canSaveToDrive = false,
  gallery = [],
} = defineProps<{
  parts: FileUIPart[]
  messageRole: UIMessage['role']
  canSaveToDrive?: boolean
  gallery?: readonly UIMessage['parts'][number][]
}>()

const CAROUSEL_FRAME_ASPECT_RATIO = '4 / 3'

const scrollerRef = useTemplateRef<HTMLDivElement>('scrollerRef')
const {
  fadeStyle,
  hasHiddenAbove: canScrollBack,
  hasHiddenBelow: canScrollForward,
  update: updateScrollEdges,
} = useScrollEdgeFade(scrollerRef, 'x')

const hasOverflow = computed<boolean>(() => {
  return canScrollBack.value || canScrollForward.value
})

const regionLabel = computed<string>(() => {
  return `${parts.length} images`
})

/**
 * Moves the row by about one view, so the arrows give a one-tap way through
 * the images where a touch screen offers a swipe (WCAG 2.5.7). A mouse wheel
 * is left to the page: the carousel sits in the message list, where turning
 * the wheel sideways would trap the scroll (trackpads and Shift+wheel still
 * scroll the row).
 */
function scrollByPage(direction: 1 | -1) {
  const scroller = scrollerRef.value

  if (!scroller) {
    return
  }

  const prefersReducedMotion = window.matchMedia?.(
    '(prefers-reduced-motion: reduce)',
  )?.matches === true

  scroller.scrollBy({
    left: direction * Math.max(scroller.clientWidth * 0.8, 1),
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
  })
}

watch(
  [() => parts.length, scrollerRef],
  async () => {
    await nextTick()
    updateScrollEdges()
  },
  { flush: 'post' },
)
</script>
