<template>
  <div
    ref="videoBoxRef"
    class="relative w-full aspect-video rounded-2xl bg-base-300"
    :data-testid="`key-guide-video-${provider}`"
  >
    <img
      v-if="!shouldMountPlayer && !isPosterMissing"
      :src="video.poster"
      :alt="label"
      width="1280"
      height="720"
      loading="lazy"
      class="size-full rounded-2xl object-contain"
      @error="isPosterMissing = true"
    >
    <LazyProfileKeysGuideVideo
      v-if="shouldMountPlayer"
      :provider="provider"
      :src="video.src"
      :poster="video.poster"
      :markers="video.markers"
      :qualities="video.qualities"
      :label="label"
      @failed="isVideoFailed = true"
    />
  </div>
  <p
    v-if="isVideoFailed"
    class="text-sm text-base-content/60"
    role="status"
    :data-testid="`key-guide-video-failed-${provider}`"
  >
    Video unavailable. Follow the steps below.
  </p>
</template>

<script setup lang="ts">
import type { KeyGuidesCollectionItem } from '@nuxt/content'

const props = defineProps<{
  provider: string
  video: NonNullable<KeyGuidesCollectionItem['video']>
  label: string
  open: boolean
}>()

const VIDEO_ROOT_MARGIN = '300px'

const videoBoxRef = shallowRef<HTMLElement | null>(null)
const isNearViewport = shallowRef<boolean>(false)
const isPosterMissing = shallowRef<boolean>(false)
const isVideoFailed = shallowRef<boolean>(false)

const shouldMountPlayer = computed<boolean>(() => {
  return props.open && isNearViewport.value && !isVideoFailed.value
})

const { stop: stopObservingVideo } = useIntersectionObserver(
  videoBoxRef,
  ([entry]) => {
    if (!entry?.isIntersecting) {
      return
    }

    isNearViewport.value = true
    stopObservingVideo()
  },
  {
    root: () => {
      return videoBoxRef.value?.closest('.js-page-content') ?? null
    },
    rootMargin: VIDEO_ROOT_MARGIN,
  },
)
</script>
