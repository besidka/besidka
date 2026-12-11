<template>
  <div
    ref="containerRef"
    class="grid grid-cols-3 max-[22.5rem]:grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 py-1 select-none"
  >
    <div
      v-for="(file, index) in files"
      :key="file.id"
      v-tooltip="unsupportedReasons[file.id]"
      role="button"
      tabindex="0"
      :data-file-index="index"
      :aria-pressed="selectedIds.has(file.id)"
      :aria-disabled="unsupportedReasons[file.id] ? true : undefined"
      class="group relative aspect-square rounded-box overflow-hidden bg-base-200 hover:ring-2 hover:ring-text/50 transition-all focus:outline-none focus:ring-2 focus:ring-text"
      :class="{
        'ring-2 ring-text': selectedIds.has(file.id),
        'opacity-40 cursor-not-allowed': unsupportedReasons[file.id],
        'ring-2 ring-secondary-content/50':
          isTouchSelecting && touchedIndices.has(index)
      }"
      @click="$emit('file-click', $event, file, index)"
      @keydown.enter.self="onKeyboardSelect(file, index)"
      @keydown.space.self.prevent="onKeyboardSelect(file, index)"
    >
      <!-- Image Preview -->
      <img
        v-if="isImageFile(file.type)"
        :src="getFileUrl(file.storageKey)"
        :alt="file.name"
        class="size-full object-cover"
        :class="{
          'opacity-50': selectedIds.has(file.id)
        }"
        loading="lazy"
      >
      <!-- File Icon for non-images -->
      <div
        v-else
        class="size-full flex flex-col items-center justify-center p-2 max-sm:pt-9"
        :class="{
          'opacity-50': selectedIds.has(file.id)
        }"
      >
        <Icon
          :name="getFileIcon(file.type)"
          size="24"
          class="text-base-content/40 mb-1"
        />
        <p
          v-tooltip="truncateFilename(file.name, 12) === file.name
            ? undefined
            : file.name"
          class="text-[10px] text-base-content/60 truncate w-full text-center"
        >
          {{ truncateFilename(file.name, 12) }}
        </p>
      </div>

      <!-- Selection Overlay -->
      <div
        v-if="selectedIds.has(file.id)"
        class="absolute inset-0 bg-primary/20 flex items-center justify-center"
      >
        <div
          class="size-6 bg-primary rounded-full flex items-center justify-center"
        >
          <Icon
            name="lucide:check"
            size="14"
            class="text-primary-content"
          />
        </div>
      </div>

      <div class="absolute -bottom-0 right-1 z-10">
        <ChatInputFilesModalSelectExpirationBadge
          :expires-at="file.expiresAt"
          :tooltip="false"
          :compact="true"
          :show-terminal-labels="false"
          :show-only-alerts="true"
        />
      </div>

      <span
        v-if="unsupportedCaptions[file.id]"
        class="badge badge-neutral badge-xs absolute top-1 left-1 z-10 max-w-[calc(100%-0.5rem)] truncate leading-none"
        data-testid="files-unsupported-caption"
      >
        {{ unsupportedCaptions[file.id] }}
      </span>
      <span
        v-else-if="textNotes[file.id]"
        v-tooltip="textNotes[file.id]?.description"
        class="badge badge-soft badge-xs absolute top-1 left-1 z-10 max-w-[calc(100%-0.5rem)] truncate leading-none"
        data-testid="files-text-note"
      >
        {{ textNotes[file.id]?.label }}
      </span>
      <div
        v-if="
          isAiGeneratedFile(file)
            || isConnectedAppFile(file)
            || hasDocumentVersions(file.documentVersionCount)
        "
        class="absolute bottom-1 left-1 z-10 flex max-w-[calc(100%-0.5rem)] gap-0.5"
      >
        <span
          v-if="isAiGeneratedFile(file)"
          class="badge badge-secondary badge-xs text-2xs leading-none gap-0.5"
          data-testid="files-ai-badge"
        >
          <Icon name="lucide:sparkles" size="10" />
          {{ getAiBadgeLabel(file) }}
        </span>
        <span
          v-else-if="isConnectedAppFile(file)"
          v-tooltip="CONNECTED_APP_FILE_BADGE_TITLE"
          class="badge badge-soft badge-xs text-2xs leading-none gap-0.5"
          data-testid="files-app-badge"
        >
          <Icon name="lucide:plug" size="10" />
          {{ CONNECTED_APP_FILE_BADGE_LABEL }}
        </span>
        <span
          v-if="hasDocumentVersions(file.documentVersionCount)"
          class="badge badge-soft badge-xs text-2xs leading-none"
          data-testid="files-version-badge"
        >
          {{ getDocumentVersionLabel(file.documentRevision ?? 1) }}
        </span>
      </div>

      <!-- Hover/Focus Actions -->
      <div
        class="absolute top-1 right-1 flex gap-0.5"
        data-testid="files-tile-actions"
        :class="{
          [`
            md:opacity-0
            group-hover:opacity-100
            group-focus:opacity-100 focus-within:opacity-100
            transition-opacity
          `]: $device.isDesktop
        }"
        @click.stop
      >
        <button
          v-if="canPreviewFile(file)"
          v-tooltip="'Preview'"
          type="button"
          class="btn btn-circle btn-xs btn-soft"
          aria-label="Preview document"
          data-testid="files-action-preview"
          @click="$emit('preview', file)"
        >
          <Icon name="lucide:eye" size="12" />
        </button>
        <a
          v-tooltip="'Download'"
          :href="getFileDownloadUrl(file.storageKey)"
          class="btn btn-circle btn-xs btn-soft"
          :aria-label="`Download ${file.name}`"
          @click.stop="onDownloadClick($event, {
            url: getFileDownloadUrl(file.storageKey),
            fileName: file.name,
          })"
        >
          <Icon name="lucide:download" size="12" />
        </a>
        <ChatInputFilesModalSelectGridActionsMenu
          :file-name="file.name"
          :refreshable="refreshable"
          @refresh="$emit('refresh', file)"
          @rename="$emit('rename', file)"
          @delete="$emit('delete', file)"
        />
        <button
          v-if="refreshable"
          v-tooltip="'Refresh from Google Drive'"
          type="button"
          class="btn btn-circle btn-xs btn-soft max-sm:hidden"
          aria-label="Refresh from Google Drive"
          data-testid="files-action-refresh"
          @click="$emit('refresh', file)"
        >
          <Icon name="lucide:refresh-cw" size="12" />
        </button>
        <button
          v-tooltip="'Rename'"
          type="button"
          class="btn btn-circle btn-xs btn-soft max-sm:hidden"
          aria-label="Rename file"
          @click="$emit('rename', file)"
        >
          <Icon name="lucide:pencil" size="12" />
        </button>
        <button
          v-tooltip="'Delete'"
          type="button"
          class="btn btn-circle btn-xs btn-error btn-soft max-sm:hidden"
          aria-label="Delete file"
          @click="$emit('delete', file)"
        >
          <Icon name="lucide:trash-2" size="12" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { FileManagerFile } from '~/types/file-manager'
import {
  getDocumentVersionLabel,
  hasDocumentVersions,
} from '~/utils/document-ui'
import type { FileDeliveryHint } from '~/utils/file-delivery-hints'
import { formatMessageCost } from '#shared/utils/message-format'

withDefaults(defineProps<{
  files: FileManagerFile[]
  selectedIds: Set<string>
  isTouchSelecting: boolean
  touchedIndices: Set<number>
  refreshable?: boolean
  unsupportedReasons?: Record<string, string>
  unsupportedCaptions?: Record<string, string>
  textNotes?: Record<string, FileDeliveryHint>
}>(), {
  refreshable: false,
  unsupportedReasons: () => ({}),
  unsupportedCaptions: () => ({}),
  textNotes: () => ({}),
})

const emit = defineEmits<{
  'file-click': [event: MouseEvent, file: FileManagerFile, index: number]
  'preview': [file: FileManagerFile]
  'rename': [file: FileManagerFile]
  'delete': [file: FileManagerFile]
  'refresh': [file: FileManagerFile]
}>()

const { canPreviewFile } = useDocumentPreview()
const { onDownloadClick } = useFileDownload()

const containerRef = useTemplateRef<HTMLDivElement>('containerRef')

function onKeyboardSelect(file: FileManagerFile, index: number) {
  emit('file-click', new MouseEvent('click'), file, index)
}

function getAiBadgeLabel(file: FileManagerFile): string {
  if (!file.generationCost) {
    return 'AI'
  }

  return `AI · ${formatMessageCost(file.generationCost)}`
}

defineExpose({
  containerRef,
})
</script>
