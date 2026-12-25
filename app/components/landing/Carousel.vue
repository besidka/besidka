<template>
  <div
    class="relative w-full [--block-trim-top:0.25rem]"
    :class="{ '[--block-trim-bottom:0.75rem]': items.length > 1 }"
    aria-roledescription="carousel"
    :aria-label="ariaLabel"
    @keydown.left="previous"
    @keydown.right="next"
  >
    <span
      aria-live="polite"
      aria-atomic="true"
      class="sr-only"
    >
      {{ liveAnnouncement }}
    </span>

    <div
      class="overflow-hidden w-full touch-pan-y"
      data-testid="carousel-slides"
      @touchstart.passive="startSwipe"
      @touchend.passive="onSlidesTouchEnd"
      @touchcancel.passive="resetSwipe"
    >
      <div
        ref="inlineTrackElement"
        class="flex motion-reduce:transition-none"
        :class="{ 'transition-transform duration-300': inlineTrack.animate }"
        data-testid="carousel-track"
        :style="{ transform: `translateX(-${inlineTrack.position * 100}%)` }"
        @transitionend.self="inline.settle"
      >
        <div
          v-for="slide in trackSlides"
          :key="slide.key"
          class="shrink-0 w-full p-1"
          role="group"
          aria-roledescription="slide"
          :aria-label="`Slide ${slide.index + 1} of ${items.length}`"
          :aria-hidden="slide.isClone || undefined"
          :inert="slide.isClone || slide.index !== activeIndex"
        >
          <button
            type="button"
            class="w-full block cursor-zoom-in rounded-2xl
              overflow-hidden bg-base-200
              focus-visible:outline-2 focus-visible:outline-primary
              focus-visible:outline-offset-2 relative"
            :aria-label="`Enlarge image: ${slide.item.alt}`"
            @click="openLightbox(slide.index)"
          >
            <span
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
                :src="slide.item.src"
                :alt="slide.item.alt"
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
      v-if="items.length > 1"
      class="flex items-center justify-center gap-4 mt-4"
      role="group"
      :aria-label="`${ariaLabel} controls`"
    >
      <button
        type="button"
        class="btn btn-sm btn-ghost btn-circle hitslop"
        aria-label="Previous slide"
        @click="previous"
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
        class="btn btn-sm btn-ghost btn-circle hitslop"
        aria-label="Next slide"
        @click="next"
      >
        <Icon name="lucide:chevron-right" class="size-4" aria-hidden="true" />
      </button>

      <button
        v-if="autoplay"
        type="button"
        class="btn btn-sm btn-ghost btn-circle hitslop"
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
          :aria-label="ariaLabel"
          @close="onLightboxClose"
        >
          <div class="modal-box max-w-5xl w-full p-2 sm:p-4">
            <span
              aria-live="polite"
              aria-atomic="true"
              class="sr-only"
            >
              {{ lightboxAnnouncement }}
            </span>

            <form
              method="dialog"
              class="flex justify-end mb-1"
            >
              <button
                class="btn btn-sm btn-circle btn-ghost hitslop"
                aria-label="Close lightbox"
              >
                <Icon name="lucide:x" class="size-4" aria-hidden="true" />
              </button>
            </form>

            <div
              class="overflow-hidden w-full touch-pan-y"
              data-testid="carousel-lightbox-image"
              @touchstart.passive="startSwipe"
              @touchend.passive="onLightboxTouchEnd"
              @touchcancel.passive="resetSwipe"
            >
              <div
                ref="lightboxTrackElement"
                class="flex motion-reduce:transition-none"
                :class="{
                  'transition-transform duration-300': lightboxTrack.animate,
                }"
                data-testid="carousel-lightbox-track"
                :style="{
                  transform: `translateX(-${lightboxTrack.position * 100}%)`,
                }"
                @transitionend.self="lightbox.settle"
              >
                <div
                  v-for="slide in trackSlides"
                  :key="slide.key"
                  class="shrink-0 w-full p-1"
                  role="group"
                  aria-roledescription="slide"
                  :aria-label="`Image ${slide.index + 1} of ${items.length}`"
                  :aria-hidden="slide.isClone || undefined"
                  :inert="slide.isClone || slide.index !== lightboxIndex"
                >
                  <div
                    class="aspect-video w-full max-h-[70vh] flex items-center
                      justify-center rounded-2xl overflow-hidden bg-base-200"
                  >
                    <img
                      :src="slide.item.src"
                      :alt="slide.item.alt"
                      class="w-full h-full object-contain"
                      loading="lazy"
                      decoding="async"
                    >
                  </div>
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
                :class="{ invisible: index !== lightboxIndex }"
                :aria-hidden="index !== lightboxIndex"
                :data-testid="index === lightboxIndex
                  ? 'carousel-lightbox-caption'
                  : 'carousel-lightbox-caption-hidden'"
              >
                {{ item.caption }}
              </p>
            </div>

            <div
              v-if="items.length > 1"
              class="flex items-center justify-center gap-4 mt-4"
            >
              <button
                type="button"
                class="btn btn-sm btn-ghost btn-circle hitslop"
                aria-label="Previous image"
                @click="lightboxPrev"
              >
                <Icon
                  name="lucide:chevron-left"
                  class="size-4"
                  aria-hidden="true"
                />
              </button>
              <span
                class="min-w-14 text-center text-sm tabular-nums
                  text-base-content/60"
                data-testid="carousel-lightbox-counter"
                aria-hidden="true"
              >
                {{ lightboxIndex + 1 }} / {{ items.length }}
              </span>
              <button
                type="button"
                class="btn btn-sm btn-ghost btn-circle hitslop"
                aria-label="Next image"
                @click="lightboxNext"
              >
                <Icon
                  name="lucide:chevron-right"
                  class="size-4"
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
import type { Ref } from 'vue'

type CarouselItem = { src: string, alt: string, caption?: string }

const props = withDefaults(defineProps<{
  items: CarouselItem[]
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

const SWIPE_MIN_DISTANCE_PX = 40
const SLIDE_DURATION_MS = 300

const reducedMotion = usePreferredReducedMotion()
const isPlaying = shallowRef<boolean>(false)
const isPausedByUser = shallowRef<boolean>(false)
const isLightboxOpen = shallowRef<boolean>(false)
const liveAnnouncement = shallowRef<string>('')
const lightboxAnnouncement = shallowRef<string>('')

const lightboxDialog = useTemplateRef<HTMLDialogElement>('lightboxDialog')
const inlineTrackElement = useTemplateRef<HTMLDivElement>(
  'inlineTrackElement',
)
const lightboxTrackElement = useTemplateRef<HTMLDivElement>(
  'lightboxTrackElement',
)

const hasClones = computed<boolean>(() => {
  return props.items.length > 1
})

const trackSlides = computed(() => {
  const slides = props.items.map((item, index) => {
    return { key: `slide-${index}`, item, index, isClone: false }
  })
  const lastIndex = props.items.length - 1
  const firstItem = props.items[0]
  const lastItem = props.items[lastIndex]

  if (!hasClones.value || !firstItem || !lastItem) {
    return slides
  }

  return [
    { key: 'clone-last', item: lastItem, index: lastIndex, isClone: true },
    ...slides,
    { key: 'clone-first', item: firstItem, index: 0, isClone: true },
  ]
})

const hasCaptions = computed<boolean>(() => {
  return props.items.some((item) => {
    return !!item.caption
  })
})

/**
 * One slide track with a clone of the last slide before the first and a
 * clone of the first after the last, so moving past either end slides one
 * step like any other move. After the move settles on a clone, the track
 * jumps without animation to the real slide it shows. The jump runs on
 * transitionend, with a timer as the fallback for reduced motion, where
 * no transition runs.
 */
function createTrack(trackElement: Readonly<Ref<HTMLDivElement | null>>) {
  const state = reactive({
    position: hasClones.value ? 1 : 0,
    animate: true,
  })
  let settleHandle: ReturnType<typeof setTimeout> | undefined

  const index = computed<number>(() => {
    const count = props.items.length

    if (!hasClones.value) {
      return 0
    }

    return (state.position - 1 + count) % count
  })

  async function placeWithoutAnimation(position: number) {
    state.animate = false
    state.position = position

    await nextTick()
    trackElement.value?.getBoundingClientRect()
    state.animate = true
  }

  async function settle() {
    clearTimeout(settleHandle)
    settleHandle = undefined

    const count = props.items.length

    if (state.position === 0) {
      await placeWithoutAnimation(count)
    } else if (state.position === count + 1) {
      await placeWithoutAnimation(1)
    }
  }

  async function step(direction: -1 | 1) {
    if (!hasClones.value) {
      return
    }

    if (settleHandle !== undefined) {
      await settle()
    }

    state.position += direction

    const isOnClone = state.position === 0
      || state.position === props.items.length + 1

    if (isOnClone) {
      settleHandle = setTimeout(() => {
        settle()
      }, SLIDE_DURATION_MS + 100)
    }
  }

  async function jumpTo(targetIndex: number) {
    clearTimeout(settleHandle)
    settleHandle = undefined

    await placeWithoutAnimation(hasClones.value ? targetIndex + 1 : 0)
  }

  function dispose() {
    clearTimeout(settleHandle)
  }

  return { state, index, step, jumpTo, settle, dispose }
}

const inline = createTrack(inlineTrackElement)
const lightbox = createTrack(lightboxTrackElement)
const inlineTrack = inline.state
const lightboxTrack = lightbox.state
const activeIndex = inline.index
const lightboxIndex = lightbox.index

let intervalHandle: ReturnType<typeof setInterval> | undefined
let swipeStart: { x: number, y: number } | null = null

function describeSlide(index: number, noun: 'Slide' | 'Image') {
  const item = props.items[index]

  if (!item) {
    return ''
  }

  const caption = item.caption ? `: ${item.caption}` : ''

  return `${noun} ${index + 1} of ${props.items.length}${caption}`
}

async function previous() {
  await inline.step(-1)
  liveAnnouncement.value = describeSlide(activeIndex.value, 'Slide')
}

async function next() {
  await inline.step(1)
  liveAnnouncement.value = describeSlide(activeIndex.value, 'Slide')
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

function restartAutoplay() {
  if (!isPlaying.value) {
    return
  }

  stopAutoplay()
  startAutoplay()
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
  isLightboxOpen.value = true
  stopAutoplay()
  lightboxAnnouncement.value = describeSlide(index, 'Image')

  await lightbox.jumpTo(index)
  lightboxDialog.value?.showModal()
}

async function onLightboxClose() {
  isLightboxOpen.value = false

  if (lightboxIndex.value !== activeIndex.value) {
    await inline.jumpTo(lightboxIndex.value)
    liveAnnouncement.value = describeSlide(activeIndex.value, 'Slide')
  }

  if (props.autoplay && !isPausedByUser.value) {
    startAutoplay()
  }
}

async function lightboxPrev() {
  await lightbox.step(-1)
  lightboxAnnouncement.value = describeSlide(lightboxIndex.value, 'Image')
}

async function lightboxNext() {
  await lightbox.step(1)
  lightboxAnnouncement.value = describeSlide(lightboxIndex.value, 'Image')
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

async function onSlidesTouchEnd(event: TouchEvent) {
  const direction = getSwipeDirection(event)

  if (direction === 1) {
    await next()
  } else if (direction === -1) {
    await previous()
  } else {
    return
  }

  restartAutoplay()
}

async function onLightboxTouchEnd(event: TouchEvent) {
  const direction = getSwipeDirection(event)

  if (direction === 1) {
    await lightboxNext()
  } else if (direction === -1) {
    await lightboxPrev()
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

watch(() => props.items.length, () => {
  inline.jumpTo(0)
  lightbox.jumpTo(0)
})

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
  inline.dispose()
  lightbox.dispose()
  window.removeEventListener('keydown', handleLightboxKeydown)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})

onBeforeUnmount(() => {
  if (lightboxDialog.value?.open) {
    lightboxDialog.value.close()
  }
})
</script>
