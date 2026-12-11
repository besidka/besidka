<template>
  <span class="grid size-7 shrink-0 place-items-center overflow-hidden rounded-field bg-base-200 text-base-content/70">
    <img
      v-if="thumbnailUrl"
      :src="thumbnailUrl"
      alt=""
      class="size-full object-cover"
      loading="lazy"
    >
    <Icon
      v-else
      :name="iconName"
      size="16"
    />
  </span>
  <span class="min-w-0 grow">
    <span class="block truncate text-sm leading-tight">{{ item.title }}</span>
    <span
      v-if="detail"
      class="block truncate text-xs leading-tight text-base-content/60"
    >
      {{ detail }}
    </span>
  </span>
</template>

<script setup lang="ts">
import { toSafeLocalUrl } from '~/utils/chat-context'
import { ARTIFACT_KIND_LABELS } from '~/utils/artifact-parts'
import { isEditedFileUrl } from '#shared/utils/files'
import type {
  ChatContextConnectorOutcome,
  ChatContextItem,
  ChatContextItemKind,
  ChatContextItemMeta,
} from '#shared/types/chat-context.d'
import { isArtifactKind } from '#shared/utils/artifacts'
import { GOOGLE_DRIVE_ICON } from '#shared/utils/google-brand-icons'
import {
  GOOGLE_FILE_KIND_ICONS,
  GOOGLE_FILE_KIND_LABELS,
  isGoogleCreatedFileKind,
} from '#shared/utils/google-created-file'
import {
  DOCUMENT_FORMAT_LABELS,
  isDocumentFormat,
} from '#shared/utils/documents'

const props = defineProps<{
  item: ChatContextItem
}>()

const ICONS: Record<ChatContextItemKind, string> = {
  'image': 'lucide:image',
  'research': 'lucide:telescope',
  'file': 'lucide:paperclip',
  'drive-file': GOOGLE_DRIVE_ICON,
  'knowledge': 'lucide:book-open',
  'memory': 'lucide:book-user',
  'chat-search': 'lucide:messages-square',
  'web-source': 'lucide:globe',
  'web-search': 'lucide:search',
  'artifact': 'lucide:app-window',
  'code-execution': 'lucide:square-terminal',
  'document': 'lucide:file-text',
  'google-file': GOOGLE_DRIVE_ICON,
  'skill': 'lucide:sparkles',
  'connector': 'lucide:cable',
}

const DETAILS: Record<ChatContextItemKind, string> = {
  'image': 'Generated image',
  'research': 'Deep research',
  'file': 'Attached file',
  'drive-file': 'Google Drive',
  'knowledge': 'Project knowledge',
  'memory': 'Memory',
  'chat-search': 'Chat history',
  'web-source': 'Source',
  'web-search': 'Web search',
  'artifact': 'Artifact',
  'code-execution': 'Code execution',
  'document': 'Document',
  'google-file': 'Google Drive',
  'skill': 'Skill',
  'connector': 'Connector',
}

const CONNECTOR_OUTCOME_LABELS: Record<ChatContextConnectorOutcome, string> = {
  ok: 'Done',
  error: 'Failed',
  denied: 'Needs approval',
  limited: 'Limit reached',
}

const thumbnailUrl = computed<string | null>(() => {
  return props.item.kind === 'image'
    ? toSafeLocalUrl(props.item.meta?.url)
    : null
})

function getArtifactDetail(meta: ChatContextItemMeta | undefined): string {
  const parts = [
    isArtifactKind(meta?.artifactKind)
      ? ARTIFACT_KIND_LABELS[meta.artifactKind]
      : DETAILS.artifact,
  ]

  if (meta?.version) {
    parts.push(`v${meta.version}`)
  }

  return parts.join(' · ')
}

function getDocumentDetail(meta: ChatContextItemMeta | undefined): string {
  return isDocumentFormat(meta?.documentFormat)
    ? `${DETAILS.document} · ${DOCUMENT_FORMAT_LABELS[meta.documentFormat]}`
    : DETAILS.document
}

function getConnectorDetail(meta: ChatContextItemMeta | undefined): string {
  const parts: string[] = []

  if (meta?.tool) {
    parts.push(meta.tool)
  }

  if (meta?.count) {
    parts.push(meta.count === 1 ? '1 call' : `${meta.count} calls`)
  }

  if (meta?.outcome) {
    parts.push(CONNECTOR_OUTCOME_LABELS[meta.outcome])
  }

  return parts.length > 0 ? parts.join(' · ') : DETAILS.connector
}

function getGoogleFileDetail(meta: ChatContextItemMeta | undefined): string {
  return isGoogleCreatedFileKind(meta?.fileKind)
    ? GOOGLE_FILE_KIND_LABELS[meta.fileKind]
    : DETAILS['google-file']
}

const iconName = computed<string>(() => {
  const { kind, meta } = props.item

  if (kind === 'google-file' && isGoogleCreatedFileKind(meta?.fileKind)) {
    return GOOGLE_FILE_KIND_ICONS[meta.fileKind]
  }

  return ICONS[kind]
})

const detail = computed<string>(() => {
  const { kind, meta } = props.item

  if (kind === 'web-search' && meta?.count) {
    return meta.count === 1 ? 'Used in 1 answer' : `Used in ${meta.count} answers`
  }

  if (kind === 'code-execution' && meta?.count) {
    return meta.count === 1 ? '1 run' : `${meta.count} runs`
  }

  if (kind === 'connector') {
    return getConnectorDetail(meta)
  }

  if (kind === 'image' && isEditedFileUrl(meta?.url)) {
    return 'Edited image'
  }

  if (kind === 'web-source' && meta?.domain) {
    return meta.domain
  }

  if (kind === 'artifact') {
    return getArtifactDetail(meta)
  }

  if (kind === 'document') {
    return getDocumentDetail(meta)
  }

  if (kind === 'google-file') {
    return getGoogleFileDetail(meta)
  }

  if (
    (kind === 'memory' || kind === 'chat-search' || kind === 'skill')
    && meta?.action
  ) {
    return meta.action
  }

  return DETAILS[kind]
})
</script>
