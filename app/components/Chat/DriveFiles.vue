<template>
  <ul
    v-if="references.length"
    class="mb-2 flex flex-wrap gap-1.5"
    aria-label="Google Drive files"
    data-testid="message-drive-files"
  >
    <li
      v-for="reference in references"
      :key="reference.key"
      class="flex max-w-full items-center gap-2 rounded-box border border-base-300 bg-base-200 py-1.5 pr-3 pl-2 text-sm"
      :class="reference.link ? 'pointer-coarse:py-0' : undefined"
      data-testid="message-drive-file"
    >
      <span
        class="grid size-6 shrink-0 place-items-center rounded-field bg-base-100"
        role="img"
        :aria-label="GOOGLE_DRIVE_BRAND_NAME"
      >
        <Icon
          :name="GOOGLE_DRIVE_ICON"
          size="14"
        />
      </span>
      <span
        v-tooltip="reference.name"
        class="min-w-0 truncate font-medium"
      >
        {{ reference.name }}
      </span>
      <a
        v-if="reference.link"
        :href="reference.link"
        target="_blank"
        rel="noopener noreferrer"
        class="
          link link-accent shrink-0 text-xs
          pointer-coarse:min-h-12 pointer-coarse:content-center
        "
        :aria-label="`Open ${reference.name} in ${GOOGLE_DRIVE_BRAND_NAME}`"
        data-testid="message-drive-file-link"
      >
        Open in {{ GOOGLE_DRIVE_BRAND_NAME }}
      </a>
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import { GOOGLE_DRIVE_ICON } from '#shared/utils/google-brand-icons'
import {
  GOOGLE_DRIVE_BRAND_NAME,
  isDriveFileReference,
} from '#shared/utils/google-drive'
import {
  getDriveReferenceLink,
  matchDriveFileTiles,
} from '~/utils/drive-file-tiles'

interface DriveFileReference {
  key: string
  name: string
  link: string | null
}

const props = defineProps<{
  message: Pick<UIMessage, 'role' | 'parts'>
}>()

const references = computed<DriveFileReference[]>(() => {
  if (props.message.role !== 'user') {
    return []
  }

  const { matchedReferenceIndexes } = matchDriveFileTiles(props.message)

  return props.message.parts.flatMap((part, index) => {
    if (
      !isDriveFileReference(part)
      || !part.data.name
      || matchedReferenceIndexes.has(index)
    ) {
      return []
    }

    return [{
      key: `${part.data.driveFileId}:${index}`,
      name: part.data.name,
      link: getDriveReferenceLink(part.data.link),
    }]
  })
})
</script>
