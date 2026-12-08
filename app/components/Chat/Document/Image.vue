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
      class="max-h-96 w-auto max-w-full rounded-box border border-base-300 object-contain"
      data-testid="document-image"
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
}>()

const hasFailed = shallowRef<boolean>(false)
const url = useDocumentImageUrl(() => props.fileId)

watch(url, () => {
  hasFailed.value = false
})
</script>
