<template>
  <div
    class="flex gap-2 self-start"
    :style="{ width: `${widthPercent ?? 100}%` }"
  >
    <ChatDocumentImage
      v-for="(image, imageIndex) in images"
      :key="`image-${imageIndex}`"
      :file-id="image.fileId"
      :alt="image.alt"
      is-in-row
      test-id="document-row-image"
      class="min-w-0 basis-0"
      :style="{ flexGrow: ratios[imageIndex] ?? 1 }"
      @ratio="ratios[imageIndex] = $event"
    />
  </div>
</template>

<script setup lang="ts">
import type { ImageRef } from '@besidka/doc-renderer/spec'

defineProps<{
  images: readonly ImageRef[]
  widthPercent?: number
}>()

/**
 * Width divided by height of each loaded image. Used as its share of the row,
 * it gives every image the same height, like in the finished file. The row
 * must not stretch with a taller slide column (`self-start`), because that
 * would crop the images.
 */
const ratios = ref<Record<number, number>>({})
</script>
