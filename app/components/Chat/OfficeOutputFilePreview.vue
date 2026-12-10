<template>
  <article
    class="grid grid-cols-[minmax(0,1fr)] gap-4 py-4 text-sm"
    :data-format="file.format"
    data-testid="office-output-preview"
  >
    <header class="grid gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="badge badge-soft badge-sm">
          {{ DOCUMENT_FORMAT_LABELS[file.format] }}
        </span>
        <h3
          class="min-w-0 grow text-base font-semibold leading-snug break-words"
          data-testid="office-output-preview-title"
        >
          {{ file.filename }}
        </h3>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <a
          :href="file.links.downloadUrl"
          download
          class="btn btn-sm btn-accent"
          :aria-label="`Download ${file.filename}`"
          data-testid="office-output-preview-download"
          @click="onDownloadClick($event, {
            url: file.links.downloadUrl,
            fileName: file.filename,
          })"
        >
          <Icon
            name="lucide:download"
            size="16"
            aria-hidden="true"
          />
          Download
        </a>
        <ChatSaveToGoogleDrive
          variant="button"
          :storage-key="file.links.storageKey"
          :file-name="file.filename"
          :open-app-name="getOfficeOutputAppName(file.format)"
          :convert-format="getDriveConvertFormat(file.format)"
        />
      </div>
    </header>
    <iframe
      v-if="isPdf"
      :src="file.links.openUrl"
      :title="`${file.filename} PDF preview`"
      class="h-[70vh] w-full rounded-box border border-base-300 bg-base-100"
      loading="lazy"
      data-testid="office-output-preview-pdf"
    />
    <template v-else>
      <p class="text-xs text-base-content/60">
        Text read from the file; download it for the exact layout
      </p>
      <div
        v-if="status === 'pending' || status === 'idle'"
        class="grid gap-2"
        role="status"
        aria-live="polite"
        data-testid="office-output-preview-loading"
      >
        <span class="sr-only">Loading preview</span>
        <div class="skeleton skeleton--default h-6 w-2/3" />
        <div class="skeleton skeleton--default h-40 w-full" />
      </div>
      <p
        v-else-if="!data?.text"
        class="text-base-content/70"
        data-testid="office-output-preview-unavailable"
      >
        No preview is available for this file.
      </p>
      <template v-else>
        <ChatOfficeOutputWorkbook
          v-if="workbook"
          :workbook="workbook"
        />
        <div
          v-else-if="isMarkdownFormat"
          class="max-w-full overflow-auto rounded-box border border-base-300 p-3"
          tabindex="0"
          role="region"
          aria-label="File content"
          data-testid="office-output-preview-markdown"
        >
          <MDCCached
            :value="data.text"
            :cache-key="`office-output:${file.links.storageKey}`"
            :components="messageComponents"
            :parser-options="getParserOptions('user')"
            class="chat-markdown"
          />
        </div>
        <pre
          v-else
          tabindex="0"
          role="region"
          aria-label="File content"
          class="m-0 overflow-x-auto rounded-box border border-base-300 bg-base-100 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words"
          data-testid="office-output-preview-text"
        >{{ data.text }}</pre>
        <p
          v-if="data.isTruncated"
          class="text-xs text-warning"
          data-testid="office-output-preview-truncated"
        >
          The preview shows the start of the file only.
        </p>
      </template>
    </template>
  </article>
</template>

<script setup lang="ts">
import { DOCUMENT_FORMAT_LABELS } from '#shared/utils/documents'
import {
  getDriveConvertFormat,
  getOfficeOutputAppName,
} from '~/utils/office-output-files'
import type { OfficeOutputFile } from '~/utils/office-output-files'
import { parseWorkbookMap } from '~/utils/workbook-map-view'
import type { WorkbookView } from '~/utils/workbook-map-view'

const props = defineProps<{
  file: OfficeOutputFile
}>()

const { onDownloadClick } = useFileDownload()
const { messageComponents, getParserOptions } = useChatFormat()

const isPdf = computed<boolean>(() => {
  return props.file.format === 'pdf'
})

const { data, status } = await useLazyFetch('/api/v1/files/output-text', {
  key: `office-output-text:${props.file.links.storageKey}`,
  query: { storageKey: props.file.links.storageKey },
  server: false,
  immediate: props.file.format !== 'pdf',
})

const workbook = computed<WorkbookView | null>(() => {
  if (props.file.format !== 'xlsx' || !data.value?.text) {
    return null
  }

  return parseWorkbookMap(data.value.text)
})

const isMarkdownFormat = computed<boolean>(() => {
  return props.file.format === 'docx' || props.file.format === 'pptx'
})
</script>
