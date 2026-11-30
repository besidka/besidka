<template>
  <div
    v-if="files.length"
    class="mt-4 grid gap-2"
    data-testid="office-output-files"
  >
    <ChatOfficeOutputFile
      v-for="file in files"
      :key="file.anchorId"
      :file="file"
      :meta="getMeta(file.links.storageKey)"
    />
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import { getOfficeOutputFiles } from '~/utils/office-output-files'
import type { OfficeOutputFile } from '~/utils/office-output-files'

const props = withDefaults(defineProps<{
  message: UIMessage
  isStreaming?: boolean
}>(), {
  isStreaming: false,
})

const files = computed<OfficeOutputFile[]>(() => {
  return getOfficeOutputFiles(props.message)
})

const { getMeta } = useOfficeOutputFileMeta(
  () => files.value.map(file => file.links.storageKey),
  () => props.isStreaming,
)
</script>
