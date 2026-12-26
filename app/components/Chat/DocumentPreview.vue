<template>
  <article
    class="grid grid-cols-[minmax(0,1fr)] gap-4 py-4 text-sm"
    :data-format="format"
    data-testid="document-preview"
  >
    <header class="grid gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="badge badge-soft badge-sm"
          data-testid="document-preview-format"
        >
          {{ formatLabel }}
        </span>
        <h3
          class="min-w-0 grow text-base font-semibold leading-snug break-words"
          data-testid="document-preview-title"
        >
          {{ title }}
        </h3>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <a
          v-if="downloadHref"
          :href="downloadHref"
          download
          class="btn btn-sm btn-accent"
          :aria-label="`Download ${title}`"
          data-testid="document-preview-download"
          @click="onDownloadClick($event, {
            url: downloadHref,
            fileName: title,
          })"
        >
          <Icon
            name="lucide:download"
            size="16"
            aria-hidden="true"
          />
          Download
        </a>
        <a
          v-if="format === 'pdf' && viewHref"
          :href="viewHref"
          target="_blank"
          rel="noopener"
          class="btn btn-sm btn-soft"
          data-testid="document-preview-new-tab"
        >
          <Icon
            name="lucide:external-link"
            size="16"
            aria-hidden="true"
          />
          Open in a new tab
          <span class="sr-only">(opens in a new tab)</span>
        </a>
        <ChatSaveToGoogleDrive
          v-if="driveStorageKey"
          variant="button"
          :storage-key="driveStorageKey"
          :file-name="title"
          :convert-format="getDriveConvertFormat(format)"
        />
        <slot name="header-actions" />
        <div
          v-if="versionOptions.length"
          class="ml-auto flex items-center justify-end gap-2"
          :class="{ 'min-w-48': deletableVersion }"
          data-testid="document-preview-versions"
        >
          <select
            class="select select-sm w-auto"
            aria-label="Version"
            data-testid="document-preview-version-select"
            :value="documentId"
            :disabled="versionOptions.length < 2"
            @change="onVersionChange"
          >
            <option
              v-for="version in versionOptions"
              :key="version.id"
              :value="version.id"
            >
              v{{ version.revision }}
            </option>
          </select>
          <UiCountdownButton
            v-if="deletableVersion"
            :text="`Delete v${deletableVersion.revision}`"
            :action-text="`Deleting version ${deletableVersion.revision}`"
            mode="error"
            size="sm"
            ghost
            icon-name="lucide:trash-2"
            :icon-size="16"
            class="hitslop"
            :disabled="isDeletingVersion"
            data-testid="document-preview-delete-version"
            @confirm="onDeleteVersion"
          />
        </div>
      </div>
    </header>
    <p
      v-if="format !== 'pdf' && !isSpecUnavailable"
      class="text-xs text-base-content/60"
      data-testid="document-preview-note"
    >
      Preview from the document outline; download for exact layout
    </p>
    <div
      v-if="isLoading"
      class="grid gap-2"
      role="status"
      aria-live="polite"
      data-testid="document-preview-loading"
    >
      <span class="sr-only">Loading preview</span>
      <div class="skeleton skeleton--default h-6 w-2/3" />
      <div class="skeleton skeleton--default h-40 w-full" />
      <div class="skeleton skeleton--default h-4 w-1/2" />
    </div>
    <div
      v-else-if="isSpecUnavailable"
      class="alert alert-soft items-start"
      role="status"
      data-testid="document-preview-unavailable"
    >
      <Icon
        name="lucide:file-x"
        size="18"
        class="shrink-0"
        aria-hidden="true"
      />
      <div class="grow">
        <p class="font-medium">Preview unavailable</p>
        <p class="text-sm">Download the file to open it.</p>
      </div>
    </div>
    <div
      v-else-if="errorText"
      class="alert alert-error alert-soft items-start"
      role="alert"
      data-testid="document-preview-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="18"
        class="shrink-0"
        aria-hidden="true"
      />
      <div class="grow">
        <p class="font-medium">Couldn't load this preview</p>
        <p class="text-sm">{{ errorText }}</p>
      </div>
      <button
        type="button"
        class="btn btn-sm"
        data-testid="document-preview-retry"
        @click="onRetry"
      >
        Try again
      </button>
    </div>
    <iframe
      v-else-if="format === 'pdf' && viewHref"
      :src="viewHref"
      :title="`${title} PDF preview`"
      class="h-[70vh] w-full rounded-box border border-base-300 bg-base-100"
      loading="lazy"
      data-testid="document-preview-pdf"
    />
    <ChatDocumentBlocks
      v-else-if="spec?.format === 'docx'"
      :blocks="spec.blocks"
      data-testid="document-preview-outline"
    />
    <div
      v-else-if="spec?.format === 'pptx'"
      class="grid gap-4"
      data-testid="document-preview-slides"
    >
      <ChatDocumentSlide
        v-for="(slide, slideIndex) in spec.slides"
        :key="`slide-${slideIndex}`"
        :slide="slide"
        :position="slideIndex + 1"
        :total="spec.slides.length"
      />
    </div>
    <ChatDocumentSheets
      v-else-if="spec?.format === 'xlsx'"
      :sheets="spec.sheets"
      data-testid="document-preview-sheets"
    />
  </article>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import { collectImageIds } from '@besidka/doc-renderer/spec'
import type { DocumentSpec } from '@besidka/doc-renderer/spec'
import {
  DOCUMENT_FORMAT_LIBRARY_LABELS,
  isDocumentFormat,
} from '#shared/utils/documents'
import type {
  DocumentFormat,
  DocumentStatus,
  DocumentStatusResponse,
} from '#shared/utils/documents'

interface DocumentVersionOption {
  id: string
  revision: number
  format: DocumentFormat
  title: string | null
  status: DocumentStatus
  fileId: string | null
}

const props = defineProps<{
  documentId: string
  format: DocumentFormat
  title: string
  viewUrl?: string
  downloadUrl?: string
  driveStorageKey?: string
}>()

const { onDownloadClick } = useFileDownload()

const needsFileUrls = computed<boolean>(() => {
  return !props.viewUrl || !props.downloadUrl
})

const needsSpec = computed<boolean>(() => {
  return props.format !== 'pdf'
})

const {
  data: statusData,
  status: statusRequest,
  error: statusError,
  refresh: refreshStatus,
} = await useLazyFetch(
  () => `/api/v1/documents/${encodeURIComponent(props.documentId)}`,
  {
    key: `document-preview-status:${props.documentId}`,
    server: false,
    immediate: needsFileUrls.value,
  },
)

const {
  data: specData,
  status: specRequest,
  error: specError,
  refresh: refreshSpec,
} = await useLazyFetch(
  () => `/api/v1/documents/${encodeURIComponent(props.documentId)}/spec`,
  {
    key: `document-preview-spec:${props.documentId}`,
    server: false,
    immediate: needsSpec.value,
  },
)

const { data: versionsData } = await useLazyFetch(
  () => `/api/v1/documents/${encodeURIComponent(props.documentId)}/versions`,
  {
    key: `document-preview-versions:${props.documentId}`,
    server: false,
  },
)

const preview = useDocumentPreview()

const versionOptions = computed<DocumentVersionOption[]>(() => {
  const versions = (versionsData.value as {
    versions?: DocumentVersionOption[]
  } | null)?.versions

  if (!Array.isArray(versions)) {
    return []
  }

  return versions.filter((version) => {
    return version.id === props.documentId || version.status === 'ready'
  }).sort((left, right) => right.revision - left.revision)
})

function onVersionChange(event: Event) {
  const versionId = (event.target as HTMLSelectElement).value
  const version = versionOptions.value.find((option) => {
    return option.id === versionId
  })

  if (!version || version.id === props.documentId) {
    return
  }

  preview.open({
    documentId: version.id,
    format: version.format,
    title: version.title || props.title,
  })
}

const { isDeletingVersion, deleteDocumentVersion } = useDocumentVersionDelete()

const otherVersions = computed<DocumentVersionOption[]>(() => {
  return versionOptions.value.filter((version) => {
    return version.id !== props.documentId
  })
})

const deletableVersion = computed<DocumentVersionOption | null>(() => {
  const version = versionOptions.value.find((option) => {
    return option.id === props.documentId
  })

  return version?.status === 'ready'
    && version.fileId
    && otherVersions.value.length > 0
    ? version
    : null
})

async function onDeleteVersion() {
  const version = deletableVersion.value
  const [newest] = otherVersions.value

  if (!version?.fileId || !newest) {
    return
  }

  await deleteDocumentVersion({
    documentId: version.id,
    fileId: version.fileId,
    revision: version.revision,
    next: {
      documentId: newest.id,
      format: newest.format,
      title: newest.title || props.title,
    },
  })
}

const formatLabel = computed<string>(() => {
  return DOCUMENT_FORMAT_LIBRARY_LABELS[props.format]
})

const fileUrls = computed(() => {
  const file = (statusData.value as DocumentStatusResponse | null)?.file

  return file ? getDocumentFileUrls(file) : null
})

const viewHref = computed<string>(() => {
  return props.viewUrl || fileUrls.value?.viewUrl || ''
})

const downloadHref = computed<string>(() => {
  return props.downloadUrl || fileUrls.value?.downloadUrl || ''
})

const spec = computed<DocumentSpec | null>(() => {
  const candidate = specData.value as { format?: unknown } | null

  if (!candidate || !isDocumentFormat(candidate.format)) {
    return null
  }

  return candidate.format === props.format
    ? candidate as DocumentSpec
    : null
})

const hasImages = computed<boolean>(() => {
  return spec.value ? collectImageIds(spec.value).length > 0 : false
})

const { data: imagesData, execute: loadImages } = await useLazyFetch(
  () => `/api/v1/documents/${encodeURIComponent(props.documentId)}/images`,
  {
    key: `document-preview-images:${props.documentId}`,
    server: false,
    immediate: false,
    watch: false,
  },
)

watch(hasImages, async (current) => {
  if (current && !imagesData.value) {
    await loadImages()
  }
}, { immediate: true })

const imageUrls = computed<Record<string, string>>(() => {
  const images = (imagesData.value as { images?: unknown } | null)?.images

  return typeof images === 'object' && images !== null
    ? images as Record<string, string>
    : {}
})

provideDocumentImageUrls(imageUrls)

const driveStorageKey = computed<string>(() => {
  const file = (statusData.value as DocumentStatusResponse | null)?.file

  return props.driveStorageKey || file?.storageKey || ''
})

const isLoading = computed<boolean>(() => {
  if (props.format === 'pdf') {
    return needsFileUrls.value
      && !viewHref.value
      && statusRequest.value === 'pending'
  }

  if (spec.value || specError.value) {
    return false
  }

  return specRequest.value === 'idle' || specRequest.value === 'pending'
})

const UNAVAILABLE_SPEC_STATUS_CODES = [404, 410]

const isSpecUnavailable = computed<boolean>(() => {
  if (props.format === 'pdf') {
    return false
  }

  const failure = specError.value as {
    status?: number
    statusCode?: number
  } | null
  const statusCode = failure?.statusCode ?? failure?.status

  return typeof statusCode === 'number'
    && UNAVAILABLE_SPEC_STATUS_CODES.includes(statusCode)
})

const errorText = computed<string>(() => {
  const failure = props.format === 'pdf'
    ? statusError.value
    : specError.value

  if (failure) {
    return parseError(failure).message || 'Please try again.'
  }

  if (props.format === 'pdf') {
    return !viewHref.value && !isLoading.value
      ? 'The file is no longer available.'
      : ''
  }

  return !spec.value && !isLoading.value
    ? 'The document outline is not available.'
    : ''
})

async function onRetry() {
  if (props.format === 'pdf') {
    await refreshStatus()

    return
  }

  await refreshSpec()
}
</script>
