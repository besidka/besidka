<template>
  <div
    class="relative w-full"
    aria-roledescription="carousel"
    :aria-label="ariaLabel"
  >
    <span
      aria-live="polite"
      aria-atomic="true"
      class="sr-only"
    >
      {{ liveAnnouncement }}
    </span>

    <div
      ref="slidesRegion"
      class="overflow-hidden w-full touch-pan-y"
      data-testid="carousel-slides"
      @touchstart.passive="onSlidesTouchStart"
      @touchend.passive="onSlidesTouchEnd"
      @touchcancel.passive="resetSwipe"
    >
      <div
        class="flex transition-transform duration-300 motion-reduce:transition-none"
        :style="{ transform: `translateX(-${activeIndex * 100}%)` }"
      >
        <div
          v-for="(item, index) in items"
          :key="index"
          class="shrink-0 w-full p-1"
          role="group"
          aria-roledescription="slide"
          :aria-label="`Slide ${index + 1} of ${items.length}`"
          :inert="index !== activeIndex"
        >
          <button
            type="button"
            class="w-full block cursor-zoom-in rounded-2xl
              overflow-hidden bg-base-200
              focus-visible:outline-2 focus-visible:outline-primary
              focus-visible:outline-offset-2 relative"
            :aria-label="`Enlarge image: ${item.alt}`"
            @click="openLightbox(index)"
          >
            <span
              v-if="index === activeIndex"
              class="
                absolute z-10 bottom-2 right-2
                flex items-center justify-center size-8 p-1
                bg-base-100/70 rounded-full pointer-events-none
              "
              aria-hidden="true"
            >
              <Icon name="lucide:zoom-in" class="size-4" aria-hidden="true" />
            </span>
            <div
              class="aspect-video w-full flex items-center justify-center"
            >
              <img
                :src="item.src"
                :alt="item.alt"
                class="w-full h-full object-contain"
                loading="lazy"
                decoding="async"
              >
            </div>
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="hasCaptions"
      class="grid mt-2"
    >
      <p
        v-for="(item, index) in items"
        :key="index"
        class="col-start-1 row-start-1 text-sm text-center
          text-base-content/60"
        :class="{ invisible: index !== activeIndex }"
        :aria-hidden="index !== activeIndex"
        :data-testid="index === activeIndex
          ? 'carousel-caption'
          : 'carousel-caption-hidden'"
      >
        {{ item.caption }}
      </p>
    </div>

    <div
      class="flex items-center justify-center gap-4 mt-4"
      role="group"
      :aria-label="`${ariaLabel} controls`"
    >
      <button
        type="button"
        class="btn btn-sm btn-ghost btn-circle"
        aria-label="Previous slide"
        :aria-disabled="items.length <= 1"
        @click="previous"
        @keydown.left="previous"
        @keydown.right="next"
      >
        <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />
      </button>

      <span
        class="min-w-14 text-center text-sm tabular-nums text-base-content/60"
        data-testid="carousel-counter"
        aria-hidden="true"
      >
        {{ activeIndex + 1 }} / {{ items.length }}
      </span>

      <button
        type="button"
        class="btn btn-sm btn-ghost btn-circle"
        aria-label="Next slide"
        :aria-disabled="items.length <= 1"
        @click="next"
        @keydown.left="previous"
        @keydown.right="next"
      >
        <Icon name="lucide:chevron-right" class="size-4" aria-hidden="true" />
      </button>

      <button
        v-if="autoplay"
        type="button"
        class="btn btn-sm btn-ghost btn-circle"
        :aria-label="isPlaying ? 'Pause carousel' : 'Play carousel'"
        @click="togglePlayback"
      >
        <Icon
          :name="isPlaying ? 'lucide:pause' : 'lucide:play'"
          class="size-4"
          aria-hidden="true"
        />
      </button>
    </div>

    <ClientOnly>
      <Teleport to="body">
        <dialog
          ref="lightboxDialog"
          class="modal"
          @close="onLightboxClose"
        >
          <div class="modal-box max-w-5xl w-full p-2 sm:p-4">
            <form method="dialog">
              <button
                class="btn btn-sm btn-circle btn-ghost absolute right-2
                  top-2 z-10"
                aria-label="Close lightbox"
              >
                <Icon name="lucide:x" size="16" aria-hidden="true" />
              </button>
            </form>

            <div
              v-if="lightboxIndex !== null"
              class="flex flex-col items-center"
            >
              <div
                class="aspect-video w-full max-h-[70vh] overflow-hidden
                  rounded-xl touch-pan-y"
                data-testid="carousel-lightbox-image"
                @touchstart.passive="onLightboxTouchStart"
                @touchend.passive="onLightboxTouchEnd"
                @touchcancel.passive="resetSwipe"
              >
                <div
                  class="flex h-full motion-reduce:transition-none"
                  :class="{
                    'transition-transform duration-300': !isLightboxJumping,
                  }"
                  data-testid="carousel-lightbox-track"
                  :style="{
                    transform: `translateX(-${lightboxIndex * 100}%)`,
                  }"
                >
                  <div
                    v-for="(item, index) in items"
                    :key="index"
                    class="shrink-0 w-full h-full flex items-center
                      justify-center bg-base-200"
                    :inert="index !== lightboxIndex"
                  >
                    <img
                      :src="item.src"
                      :alt="item.alt"
                      class="w-full h-full object-contain"
                      loading="lazy"
                      decoding="async"
                    >
                  </div>
                </div>
              </div>
              <div
                v-if="hasCaptions"
                class="grid w-full mt-3"
              >
                <p
                  v-for="(item, index) in items"
                  :key="index"
                  class="col-start-1 row-start-1 text-sm text-center
                    text-base-content/60"
                  :class="{ invisible: index !== lightboxIndex }"
                  :aria-hidden="index !== lightboxIndex"
                  :data-testid="index === lightboxIndex
                    ? 'carousel-lightbox-caption'
                    : 'carousel-lightbox-caption-hidden'"
                >
                  {{ item.caption }}
                </p>
              </div>
            </div>

            <div
              v-if="items.length > 1"
              class="flex items-center justify-center gap-4 mt-4"
            >
              <button
                type="button"
                class="btn btn-sm btn-ghost btn-circle"
                aria-label="Previous image"
                @click="lightboxPrev"
              >
                <Icon
                  name="lucide:chevron-left"
                  size="16"
                  aria-hidden="true"
                />
              </button>
              <span
                class="min-w-14 text-center text-sm tabular-nums
                  text-base-content/60"
              >
                {{ (lightboxIndex ?? 0) + 1 }} / {{ items.length }}
              </span>
              <button
                type="button"
                class="btn btn-sm btn-ghost btn-circle"
                aria-label="Next image"
                @click="lightboxNext"
              >
                <Icon
                  name="lucide:chevron-right"
                  size="16"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
          <form method="dialog" class="modal-backdrop">
            <button>close</button>
          </form>
        </dialog>
      </Teleport>
    </ClientOnly>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  items: { src: string, alt: string, caption?: string }[]
  aspectRatio?: 'video' | 'square' | 'portrait'
  autoplay?: boolean
  intervalMs?: number
  ariaLabel?: string
}>(), {
  aspectRatio: 'video',
  autoplay: false,
  intervalMs: 5000,
  ariaLabel: 'Image carousel',
})

const reducedMotion = usePreferredReducedMotion()
const activeIndex = shallowRef<number>(0)
const isPlaying = shallowRef<boolean>(false)
const isPausedByUser = shallowRef<boolean>(false)
const isLightboxOpen = shallowRef<boolean>(false)
const lightboxIndex = shallowRef<number | null>(null)
const isLightboxJumping = shallowRef<boolean>(false)
const liveAnnouncement = shallowRef<string>('')

const slidesRegion = useTemplateRef<HTMLDivElement>('slidesRegion')
const lightboxDialog = useTemplateRef<HTMLDialogElement>('lightboxDialog')

const SWIPE_MIN_DISTANCE_PX = 40

const hasCaptions = computed<boolean>(() => {
  return props.items.some((item) => {
    return !!item.caption
  })
})

let intervalHandle: ReturnType<typeof setInterval> | undefined
let swipeStart: { x: number, y: number } | null = null

function announce(index: number) {
  const item = props.items[index]

  if (!item) {
    return
  }

  const caption = item.caption ? `: ${item.caption}` : ''

  liveAnnouncement.value = `Slide ${index + 1} of ${props.items.length}${caption}`
}

function goTo(index: number) {
  activeIndex.value = (index + props.items.length) % props.items.length
  announce(activeIndex.value)
}

function previous() {
  goTo(activeIndex.value - 1)
}

function next() {
  goTo(activeIndex.value + 1)
}

function shouldAutoplay() {
  return reducedMotion.value !== 'reduce'
    && !document.hidden
}

function startAutoplay() {
  if (intervalHandle !== undefined || !shouldAutoplay()) {
    return
  }

  intervalHandle = setInterval(() => {
    next()
  }, props.intervalMs)

  isPlaying.value = true
}

function stopAutoplay() {
  clearInterval(intervalHandle)
  intervalHandle = undefined
  isPlaying.value = false
}

function togglePlayback() {
  if (isPlaying.value) {
    isPausedByUser.value = true
    stopAutoplay()
  } else {
    isPausedByUser.value = false
    startAutoplay()
  }
}

async function openLightbox(index: number) {
  isLightboxJumping.value = true
  lightboxIndex.value = index
  isLightboxOpen.value = true
  stopAutoplay()

  await nextTick()
  lightboxDialog.value?.showModal()
  requestAnimationFrame(() => {
    isLightboxJumping.value = false
  })
}

function onLightboxClose() {
  isLightboxOpen.value = false

  if (
    lightboxIndex.value !== null
    && lightboxIndex.value !== activeIndex.value
  ) {
    goTo(lightboxIndex.value)
  }

  if (props.autoplay && !isPausedByUser.value) {
    startAutoplay()
  }
}

function lightboxPrev() {
  if (lightboxIndex.value === null) {
    return
  }

  lightboxIndex.value = (lightboxIndex.value - 1 + props.items.length)
    % props.items.length
}

function lightboxNext() {
  if (lightboxIndex.value === null) {
    return
  }

  lightboxIndex.value = (lightboxIndex.value + 1) % props.items.length
}

function resetSwipe() {
  swipeStart = null
}

function startSwipe(event: TouchEvent) {
  const touch = event.touches[0]

  if (event.touches.length !== 1 || !touch) {
    resetSwipe()

    return
  }

  swipeStart = { x: touch.clientX, y: touch.clientY }
}

function getSwipeDirection(event: TouchEvent): -1 | 0 | 1 {
  const touch = event.changedTouches[0]
  const start = swipeStart

  resetSwipe()

  if (!start || !touch || props.items.length <= 1) {
    return 0
  }

  const deltaX = touch.clientX - start.x
  const deltaY = touch.clientY - start.y

  if (
    Math.abs(deltaX) < SWIPE_MIN_DISTANCE_PX
    || Math.abs(deltaX) <= Math.abs(deltaY)
  ) {
    return 0
  }

  return deltaX < 0 ? 1 : -1
}

function restartAutoplay() {
  if (!isPlaying.value) {
    return
  }

  stopAutoplay()
  startAutoplay()
}

function onSlidesTouchStart(event: TouchEvent) {
  startSwipe(event)
}

function onSlidesTouchEnd(event: TouchEvent) {
  const direction = getSwipeDirection(event)

  if (!direction) {
    return
  }

  goTo(activeIndex.value + direction)
  restartAutoplay()
}

function onLightboxTouchStart(event: TouchEvent) {
  startSwipe(event)
}

function onLightboxTouchEnd(event: TouchEvent) {
  const direction = getSwipeDirection(event)

  if (direction === 1) {
    lightboxNext()
  } else if (direction === -1) {
    lightboxPrev()
  }
}

function handleLightboxKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') {
    lightboxPrev()
  } else if (event.key === 'ArrowRight') {
    lightboxNext()
  }
}

function handleVisibilityChange() {
  if (!props.autoplay) {
    return
  }

  if (document.hidden) {
    stopAutoplay()
  } else if (!isLightboxOpen.value && !isPausedByUser.value) {
    startAutoplay()
  }
}

watch(isLightboxOpen, (isOpen) => {
  if (isOpen) {
    window.addEventListener('keydown', handleLightboxKeydown)
  } else {
    window.removeEventListener('keydown', handleLightboxKeydown)
  }
})

onMounted(() => {
  if (props.autoplay && shouldAutoplay()) {
    startAutoplay()
  }

  document.addEventListener('visibilitychange', handleVisibilityChange)
})

onUnmounted(() => {
  stopAutoplay()
  window.removeEventListener('keydown', handleLightboxKeydown)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})

onBeforeUnmount(() => {
  if (lightboxDialog.value?.open) {
    lightboxDialog.value.close()
  }
})
</script>
