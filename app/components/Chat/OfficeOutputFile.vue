<template>
  <article
    :id="file.anchorId"
    tabindex="-1"
    class="w-full max-w-md scroll-mt-24 rounded-box border border-base-300 bg-base-200 focus-visible:outline-2 focus-visible:outline-accent data-[focused=true]:outline-2 data-[focused=true]:outline-accent"
    :data-format="file.format"
    :aria-label="`${formatLabel} ${file.filename}`"
    data-testid="office-output-card"
  >
    <div class="flex items-center gap-3 p-3">
      <span class="grid size-10 shrink-0 place-items-center rounded-field bg-base-100 text-base-content/70">
        <Icon
          :name="DOCUMENT_FORMAT_ICONS[file.format]"
          size="22"
          aria-hidden="true"
        />
      </span>
      <div class="min-w-0 grow">
        <p
          v-tooltip="file.filename"
          class="truncate text-sm font-medium"
          data-testid="office-output-card-title"
        >
          {{ file.filename }}
        </p>
        <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/60">
          <span
            class="badge badge-soft badge-sm"
            data-testid="office-output-card-format"
          >
            {{ formatLabel }}
          </span>
          <span
            v-if="sizeLabel"
            data-testid="office-output-card-meta"
          >
            {{ sizeLabel }}
          </span>
        </div>
      </div>
    </div>
    <div
      class="flex flex-wrap items-center gap-2 border-t border-base-300 p-2"
      data-testid="office-output-card-actions"
    >
      <button
        v-if="canPreview"
        type="button"
        class="btn btn-sm btn-soft"
        :aria-expanded="isPanelOpen"
        :aria-label="`Preview ${file.filename}`"
        data-testid="office-output-card-preview"
        @click="onPreview"
      >
        <Icon
          name="lucide:eye"
          size="16"
          aria-hidden="true"
        />
        Preview
      </button>
      <a
        :href="file.links.downloadUrl"
        download
        class="btn btn-sm btn-accent"
        :aria-label="`Download ${file.filename}`"
        data-testid="office-output-card-download"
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
  </article>
</template>

<script setup lang="ts">
import { LazyChatOfficeOutputFilePreview } from '#components'
import { DOCUMENT_FORMAT_LABELS } from '#shared/utils/documents'
import { formatFileSize } from '#shared/utils/files'
import type { OfficeOutputFileMeta } from '#shared/utils/office-output-files'
import {
  getDriveConvertFormat,
  getOfficeOutputAppName,
} from '~/utils/office-output-files'
import type { OfficeOutputFile } from '~/utils/office-output-files'

const props = withDefaults(defineProps<{
  file: OfficeOutputFile
  meta?: OfficeOutputFileMeta | null
}>(), {
  meta: null,
})

const sidePanel = useSidePanel()
const { onDownloadClick } = useFileDownload()

const formatLabel = computed<string>(() => {
  return DOCUMENT_FORMAT_LABELS[props.file.format]
})

const sizeLabel = computed<string>(() => {
  return props.meta ? formatFileSize(props.meta.size) : ''
})

const canPreview = computed<boolean>(() => {
  if (props.file.format === 'pdf') {
    return true
  }

  return !!props.meta && props.meta.textState === 'ready'
})

const panelViewKey = computed<string>(() => {
  return `office-output:${props.file.links.storageKey}`
})

const isPanelOpen = computed<boolean>(() => {
  return sidePanel.isOpen.value
    && sidePanel.viewKey.value === panelViewKey.value
})

function onPreview() {
  sidePanel.open({
    viewKey: panelViewKey.value,
    title: props.file.filename,
    mode: 'detail',
    component: LazyChatOfficeOutputFilePreview,
    props: { file: props.file },
  })
}
</script>
