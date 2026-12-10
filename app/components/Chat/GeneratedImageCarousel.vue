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
          type="button"
          class="btn btn-sm btn-ghost btn-circle"
          aria-label="Previous images"
          title="Previous images"
          :disabled="!canScrollBack"
          data-testid="generated-image-carousel-previous"
          @click="scrollByPage(-1)"
        >
          <Icon name="lucide:chevron-left" size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="btn btn-sm btn-ghost btn-circle"
          aria-label="Next images"
          title="Next images"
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
      class="carousel w-full items-start gap-3 rounded-box pb-1"
      :class="fadeClass"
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
        />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { FileUIPart, UIMessage } from 'ai'

const { parts, messageRole, canSaveToDrive = false } = defineProps<{
  parts: FileUIPart[]
  messageRole: UIMessage['role']
  canSaveToDrive?: boolean
}>()

const SCROLL_EDGE_THRESHOLD_PX = 2
const CAROUSEL_FRAME_ASPECT_RATIO = '4 / 3'
const FADE_START_CLASS
  = '[mask-image:linear-gradient(to_right,transparent,#000_1.75rem)]'
const FADE_END_CLASS
  = '[mask-image:linear-gradient(to_right,#000_calc(100%-1.75rem),transparent)]'
const FADE_BOTH_CLASS = '[mask-image:linear-gradient(to_right,transparent,'
  + '#000_1.75rem,#000_calc(100%-1.75rem),transparent)]'

const scrollerRef = useTemplateRef<HTMLDivElement>('scrollerRef')
const canScrollBack = shallowRef<boolean>(false)
const canScrollForward = shallowRef<boolean>(false)

const hasOverflow = computed<boolean>(() => {
  return canScrollBack.value || canScrollForward.value
})

const regionLabel = computed<string>(() => {
  return `${parts.length} images`
})

const fadeClass = computed<string>(() => {
  if (canScrollBack.value && canScrollForward.value) {
    return FADE_BOTH_CLASS
  }

  if (canScrollForward.value) {
    return FADE_END_CLASS
  }

  return canScrollBack.value ? FADE_START_CLASS : ''
})

function updateScrollEdges() {
  const scroller = scrollerRef.value

  if (!scroller) {
    canScrollBack.value = false
    canScrollForward.value = false

    return
  }

  const hiddenWidth = scroller.scrollWidth
    - scroller.scrollLeft
    - scroller.clientWidth

  canScrollBack.value = scroller.scrollLeft > SCROLL_EDGE_THRESHOLD_PX
  canScrollForward.value = hiddenWidth > SCROLL_EDGE_THRESHOLD_PX
}

/**
 * Moves the row by about one view, so the arrows give a one-tap way through
 * the images where a touch screen offers a swipe (WCAG 2.5.7).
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

/**
 * Lets a mouse wheel scroll the row sideways, like the attachments row of
 * the composer. Only a mostly vertical wheel on a row that can still move
 * is captured, so the page keeps scrolling once the row reaches either end.
 */
function scrollWithWheel(event: WheelEvent) {
  const scroller = scrollerRef.value

  if (!scroller || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
    return
  }

  const maxScrollLeft = scroller.scrollWidth - scroller.clientWidth
  const nextScrollLeft = Math.min(
    maxScrollLeft,
    Math.max(0, scroller.scrollLeft + event.deltaY),
  )

  if (maxScrollLeft <= 0 || nextScrollLeft === scroller.scrollLeft) {
    return
  }

  event.preventDefault()
  scroller.scrollLeft = nextScrollLeft
}

useEventListener(scrollerRef, 'scroll', updateScrollEdges, { passive: true })
useEventListener(scrollerRef, 'wheel', scrollWithWheel, { passive: false })
useResizeObserver(scrollerRef, updateScrollEdges)

watch(
  [() => parts.length, scrollerRef],
  async () => {
    await nextTick()
    updateScrollEdges()
  },
  { flush: 'post' },
)
</script>
