<template>
  <figure
    v-if="url && !hasFailed"
    class="grid gap-1"
    :data-testid="testId"
  >
    <img
      :src="url"
      :alt="alt"
      loading="lazy"
      class="max-w-full rounded-box border border-base-300"
      :class="isInRow ? 'size-full object-cover' : 'max-h-96 w-auto object-contain'"
      data-testid="document-image"
      @load="onLoad"
      @error="hasFailed = true"
    >
  </figure>
  <p
    v-else
    class="flex items-center gap-2 rounded-box border border-dashed border-base-300 bg-base-100 p-3 text-xs text-base-content/70"
    :data-testid="testId"
  >
    <Icon
      name="lucide:image"
      size="16"
      class="shrink-0"
      aria-hidden="true"
    />
    <span class="break-words">Image: {{ alt }}</span>
  </p>
</template>

<script setup lang="ts">
const props = defineProps<{
  fileId: string
  alt: string
  testId: string
  isInRow?: boolean
}>()
const emit = defineEmits<{ ratio: [ratio: number] }>()

const hasFailed = shallowRef<boolean>(false)
const url = useDocumentImageUrl(() => props.fileId)

function onLoad(event: Event) {
  const { naturalWidth, naturalHeight } = event.target as HTMLImageElement

  if (naturalWidth > 0 && naturalHeight > 0) {
    emit('ratio', naturalWidth / naturalHeight)
  }
}

watch(url, () => {
  hasFailed.value = false
})
</script>
