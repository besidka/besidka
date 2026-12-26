<template>
  <span
    ref="frame"
    class="relative block aspect-4/3 w-full overflow-hidden rounded-t-box bg-base-100 text-base-content"
    data-testid="artifact-card-preview"
  >
    <span
      v-if="!isImageLoaded"
      class="skeleton skeleton--default absolute inset-0"
    />
    <img
      v-if="imageUrl"
      :src="imageUrl"
      alt=""
      class="svg-preview relative size-full object-contain"
      :class="{ 'svg-preview--loaded': isImageLoaded }"
      data-testid="artifact-card-preview-image"
      @load="onImageLoad"
      @error="onImageError"
    >
    <span
      v-tooltip="aiBadge.title"
      class="badge badge-sm absolute left-2 top-2 z-10 gap-1 border-base-300 bg-base-100/90 text-base-content shadow-sm"
      data-testid="artifact-card-preview-ai-badge"
    >
      <Icon name="lucide:sparkles" size="12" aria-hidden="true" />
      {{ aiBadge.label }}
    </span>
  </span>
</template>

<script setup lang="ts">
import type {
  ArtifactLoadFailure,
  ArtifactPanelSource,
} from '~/composables/artifacts'
import { loadArtifactVersion } from '~/composables/artifacts'
import {
  buildSvgImageMarkup,
  SVG_IMAGE_MIME_TYPE,
} from '~/utils/artifact-svg-image'
import { getAiImageBadge } from '~/utils/generated-images'

const props = defineProps<{
  artifactId: string
  version: number
  source: ArtifactPanelSource
  shareSlug?: string
  streamedContent?: string
}>()

const emit = defineEmits<{
  fail: [failure?: ArtifactLoadFailure]
}>()

const PREVIEW_ROOT_MARGIN = '400px 0px'
const SCROLLER_SELECTOR = '.js-chat-scroll-container, .js-page-content'

const aiBadge = getAiImageBadge(false)
const colorMode = useColorMode()
const frame = useTemplateRef<HTMLElement>('frame')
const content = shallowRef<string>('')
const textColor = shallowRef<string>('')
const isImageLoaded = shallowRef<boolean>(false)

const imageFile = computed<Blob | null>(() => {
  if (!content.value) {
    return null
  }

  const markup = buildSvgImageMarkup(content.value, textColor.value)

  return markup ? new Blob([markup], { type: SVG_IMAGE_MIME_TYPE }) : null
})

const imageUrl = useObjectUrl(imageFile)

const { stop: stopObserving } = useIntersectionObserver(
  frame,
  ([entry]) => {
    if (!entry?.isIntersecting) {
      return
    }

    stopObserving()
    loadContent()
  },
  {
    root: () => {
      return frame.value?.closest<HTMLElement>(SCROLLER_SELECTOR) ?? null
    },
    rootMargin: PREVIEW_ROOT_MARGIN,
  },
)

async function loadContent() {
  readTextColor()

  if (props.streamedContent) {
    showContent(props.streamedContent)

    return
  }

  const result = await loadArtifactVersion({
    artifactId: props.artifactId,
    version: props.version,
    source: props.source,
    shareSlug: props.shareSlug,
  }, { notify: false })

  if (!result.ok) {
    emit('fail', result)

    return
  }

  showContent(result.value.content)
}

function showContent(value: string) {
  content.value = value

  if (!imageFile.value) {
    emit('fail')
  }
}

function readTextColor() {
  textColor.value = frame.value ? getComputedStyle(frame.value).color : ''
}

function onImageLoad() {
  isImageLoaded.value = true
}

function onImageError() {
  emit('fail')
}

watch(() => colorMode.value, async () => {
  await nextTick()
  readTextColor()
})
</script>

<style scoped>
.svg-preview {
  filter: blur(1rem);
  opacity: 0;
  transform: scale(1.02);
  transition:
    filter 400ms ease,
    opacity 300ms ease,
    transform 400ms ease;
}

.svg-preview--loaded {
  filter: blur(0);
  opacity: 1;
  transform: scale(1);
}

@media (prefers-reduced-motion: reduce) {
  .svg-preview {
    transition: none;
  }
}
</style>
