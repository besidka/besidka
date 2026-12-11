<template>
  <table
    ref="containerRef"
    class="table table-xs table-pin-rows select-none"
    data-testid="files-list-table"
  >
    <thead :class="{ 'top-11': stickyOffset }">
      <tr>
        <th class="w-8 pb-2">
          <label class="cursor-pointer flex items-center justify-center">
            <input
              type="checkbox"
              class="checkbox checkbox-xs"
              :checked="allSelected"
              :indeterminate="hasSelection && !allSelected"
              @change="$emit('toggle-select-all')"
            >
          </label>
        </th>
        <th class="w-10 pb-2" />
        <th class="pb-2">
          <span class="max-sm:sr-only">Name</span>
        </th>
        <th class="w-20 pb-2 sm:table-cell">
          <span class="max-sm:sr-only">Type</span>
        </th>
        <th class="max-sm:sr-only w-20 pb-2">Size</th>
        <th class="hidden lg:table-cell w-24 pb-2">Added</th>
        <th class="max-sm:sr-only w-28 pb-2">Expires</th>
        <th class="max-sm:sr-only w-20 pb-2">Actions</th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="(file, index) in files"
        :key="file.id"
        v-tooltip="unsupportedReasons[file.id]"
        :data-file-index="index"
        :aria-disabled="unsupportedReasons[file.id] ? true : undefined"
        class="hover cursor-pointer"
        :class="{
          'bg-primary/10 dark:bg-primary-content/10':
            selectedIds.has(file.id),
          'opacity-40 cursor-not-allowed': unsupportedReasons[file.id]
        }"
        @click="$emit('file-click', $event, file, index)"
      >
        <td @click.stop>
          <label class="cursor-pointer flex items-center justify-center">
            <input
              type="checkbox"
              class="checkbox checkbox-xs"
              :checked="selectedIds.has(file.id)"
              @click="
                (event: MouseEvent) => $emit('file-click', event, file, index)
              "
            >
          </label>
        </td>
        <td>
          <div
            class="size-8 rounded-sm overflow-hidden bg-base-200 flex items-center justify-center"
          >
            <img
              v-if="isImageFile(file.type)"
              :src="getFileUrl(file.storageKey)"
              :alt="file.name"
              class="size-full object-cover"
              loading="lazy"
            >
            <Icon
              v-else
              :name="getFileIcon(file.type)"
              size="16"
              class="text-base-content/40"
            />
          </div>
        </td>
        <td>
          <div class="max-w-[110px] xs:max-w-[150px] lg:max-w-sm">
            <span
              v-tooltip.start="
                truncateFilenameMiddle(file.name, 24) === file.name
                  ? undefined
                  : file.name
              "
              class="block w-fit max-w-full lg:hidden"
            >
              {{ truncateFilenameMiddle(file.name, 24) }}
            </span>
            <span
              v-tooltip="file.name"
              class="hidden w-fit max-w-full truncate lg:block"
            >
              {{ file.name }}
            </span>
            <span
              v-if="unsupportedCaptions[file.id]"
              class="badge badge-soft badge-xs mt-1 leading-none"
              data-testid="files-unsupported-caption"
            >
              {{ unsupportedCaptions[file.id] }}
            </span>
            <span
              v-else-if="textNotes[file.id]"
              v-tooltip="textNotes[file.id]?.description"
              class="badge badge-soft badge-xs mt-1 leading-none"
              data-testid="files-text-note"
            >
              {{ textNotes[file.id]?.label }}
            </span>
            <span
              v-if="isAiGeneratedFile(file)"
              class="badge badge-secondary badge-xs mt-1 text-2xs leading-none gap-0.5"
              data-testid="files-ai-badge"
            >
              <Icon name="lucide:sparkles" size="10" />
              {{ getAiBadgeLabel(file) }}
            </span>
            <span
              v-else-if="isConnectedAppFile(file)"
              v-tooltip="CONNECTED_APP_FILE_BADGE_TITLE"
              class="badge badge-soft badge-xs mt-1 text-2xs leading-none gap-0.5"
              data-testid="files-app-badge"
            >
              <Icon name="lucide:plug" size="10" />
              {{ CONNECTED_APP_FILE_BADGE_LABEL }}
            </span>
            <span
              v-if="hasDocumentVersions(file.documentVersionCount)"
              class="tooltip tooltip-right mt-1"
              :data-tip="getDocumentVersionsTitle(file.documentVersionCount)"
            >
              <span
                class="badge badge-soft badge-xs text-2xs leading-none"
                data-testid="files-version-badge"
              >
                {{ getDocumentVersionLabel(file.documentRevision ?? 1) }}
              </span>
            </span>
            <span class="text-base-content/60 text-2xs sm:hidden">
              Size: {{ formatFileSize(getFileDisplaySize(file)) }}, Type:
              {{ getFileTypeLabel(file.type) }}
            </span>
            <div class="sm:hidden">
              <ChatInputFilesModalSelectExpirationBadge
                :expires-at="file.expiresAt"
                :show-only-alerts="true"
              />
            </div>
          </div>
        </td>
        <td class="hidden sm:table-cell">
          <span class="text-base-content/60 text-xs">
            {{ getFileTypeLabel(file.type) }}
          </span>
        </td>
        <td class="hidden sm:table-cell">
          <span class="text-base-content/60 text-xs">
            {{ formatFileSize(getFileDisplaySize(file)) }}
          </span>
        </td>
        <td class="hidden lg:table-cell">
          <UiLocalDate
            :value="file.createdAt"
            class="text-base-content/60 text-xs"
          />
        </td>
        <td class="hidden sm:table-cell">
          <ChatInputFilesModalSelectExpirationBadge
            :expires-at="file.expiresAt"
            :tooltip="true"
          />
        </td>
        <td @click.stop>
          <div class="flex justify-end gap-0.5">
            <button
              v-if="canPreviewFile(file)"
              v-tooltip="'Preview'"
              type="button"
              class="btn btn-circle btn-xs btn-ghost"
              aria-label="Preview document"
              data-testid="files-action-preview"
              @click="$emit('preview', file)"
            >
              <Icon name="lucide:eye" size="12" />
            </button>
            <a
              v-tooltip="'Download'"
              :href="getFileDownloadUrl(file.storageKey)"
              class="btn btn-circle btn-xs btn-ghost"
              :aria-label="`Download ${file.name}`"
              @click.stop="onDownloadClick($event, {
                url: getFileDownloadUrl(file.storageKey),
                fileName: file.name,
              })"
            >
              <Icon name="lucide:download" size="12" />
            </a>
            <button
              v-if="refreshable"
              v-tooltip="'Refresh from Google Drive'"
              type="button"
              class="btn btn-circle btn-xs btn-ghost"
              aria-label="Refresh from Google Drive"
              data-testid="files-action-refresh"
              @click="$emit('refresh', file)"
            >
              <Icon name="lucide:refresh-cw" size="12" />
            </button>
            <button
              v-tooltip="'Rename'"
              type="button"
              class="btn btn-circle btn-xs btn-ghost"
              aria-label="Rename file"
              @click="$emit('rename', file)"
            >
              <Icon name="lucide:pencil" size="12" />
            </button>
            <button
              v-tooltip="'Delete'"
              type="button"
              class="btn btn-circle btn-xs btn-soft btn-error"
              aria-label="Delete file"
              @click="$emit('delete', file)"
            >
              <Icon name="lucide:trash-2" size="12" />
            </button>
          </div>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script setup lang="ts">
import type { FileManagerFile } from '~/types/file-manager'
import {
  getDocumentVersionLabel,
  getDocumentVersionsTitle,
  getFileDisplaySize,
  hasDocumentVersions,
} from '~/utils/document-ui'
import type { FileDeliveryHint } from '~/utils/file-delivery-hints'
import { formatMessageCost } from '#shared/utils/message-format'

withDefaults(defineProps<{
  files: FileManagerFile[]
  selectedIds: Set<string>
  isTouchSelecting: boolean
  touchedIndices: Set<number>
  allSelected: boolean
  hasSelection: boolean
  stickyOffset?: boolean
  refreshable?: boolean
  unsupportedReasons?: Record<string, string>
  unsupportedCaptions?: Record<string, string>
  textNotes?: Record<string, FileDeliveryHint>
}>(), {
  stickyOffset: false,
  refreshable: false,
  unsupportedReasons: () => ({}),
  unsupportedCaptions: () => ({}),
  textNotes: () => ({}),
})

defineEmits<{
  'file-click': [event: MouseEvent, file: FileManagerFile, index: number]
  'preview': [file: FileManagerFile]
  'rename': [file: FileManagerFile]
  'delete': [file: FileManagerFile]
  'refresh': [file: FileManagerFile]
  'toggle-select-all': []
}>()

const { canPreviewFile } = useDocumentPreview()
const { onDownloadClick } = useFileDownload()

const containerRef = useTemplateRef<HTMLTableElement>('containerRef')

function getFileTypeLabel(type: string): string {
  if (isOfficeMediaType(type)) {
    return getUploadFormatLabel(type)
  }

  const parts = type.split('/')

  return parts[1]?.toUpperCase() || type
}

function getAiBadgeLabel(file: FileManagerFile): string {
  if (!file.generationCost) {
    return 'Generated by AI'
  }

  return `Generated by AI · ${formatMessageCost(file.generationCost)}`
}

defineExpose({
  containerRef,
})
</script>
