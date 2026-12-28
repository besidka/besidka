<template>
  <UiBubble class="!block shadow-none">
    <div
      class="
        flex flex-col gap-3
        md:flex-row md:items-center md:justify-between
      "
    >
      <div class="min-w-0">
        <h1
          class="text-sm sm:text-base font-semibold wrap-anywhere"
          data-testid="space-item-title"
        >
          {{ title }}
        </h1>
        <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/70">
          <span class="badge badge-soft badge-sm gap-1">
            <Icon
              :name="getSpaceItemIcon(content.kind, format)"
              size="10"
              aria-hidden="true"
            />
            {{ getSpaceItemLabel(content.kind, format) }}
          </span>
          <span data-testid="space-item-about">
            <slot name="about" />
          </span>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-3 max-md:w-full max-md:flex-col max-md:items-stretch">
        <UiButton
          v-if="content.kind === 'artifact'"
          text="Open artifact"
          icon-name="lucide:panel-right-open"
          :icon-size="16"
          size="sm"
          normal-case
          class="
            hitslop max-md:btn-block max-md:w-full pointer-coarse:min-h-12
          "
          data-testid="space-item-open"
          @click="openArtifact"
        />
        <a
          v-else
          :href="downloadUrl"
          download
          class="btn btn-sm btn-primary hitslop max-md:w-full pointer-coarse:min-h-12"
          data-testid="space-item-download"
          @click="onDownloadClick($event, {
            url: downloadUrl,
            fileName: content.file.name,
          })"
        >
          <Icon
            name="lucide:download"
            size="16"
            aria-hidden="true"
          />
          Download
        </a>
        <button
          v-if="canCopy"
          type="button"
          class="btn btn-sm btn-soft hitslop max-md:w-full pointer-coarse:min-h-12"
          :disabled="isCopying"
          data-testid="space-item-copy"
          @click="emit('copy')"
        >
          <Icon
            name="lucide:copy-plus"
            size="16"
            aria-hidden="true"
          />
          Copy to my library
        </button>
      </div>
    </div>
  </UiBubble>

  <UiBubble
    v-if="content.kind === 'document'"
    class="mt-4 !block shadow-none"
    data-testid="space-item-document"
  >
    <p
      v-if="format !== 'pdf' && spec"
      class="mb-4 text-xs text-base-content/60"
    >
      Preview from the document outline; download for exact layout
    </p>
    <ChatDocumentContent
      v-if="format === 'pdf' || spec"
      :format="content.format"
      :title="title"
      :view-url="viewUrl"
      :spec="spec"
    />
    <p
      v-else
      class="text-sm text-base-content/70"
      role="status"
      data-testid="space-item-no-preview"
    >
      There is no preview of this document. Download the file to open it.
    </p>
  </UiBubble>
</template>

<script setup lang="ts">
import type { DocumentSpec } from '@besidka/doc-renderer/spec'
import type { SpaceItemContent } from '#shared/types/space-sharing.d'
import type { ArtifactPanelSource } from '~/composables/artifacts'
import { ARTIFACT_AUTO_OPEN_MEDIA_QUERY } from '~/composables/artifacts'

/**
 * An artifact or a document that is not the reader's own: shared by a
 * colleague, or part of a project (BES-826). An artifact runs in the side
 * panel, which opens by itself where it fits next to the page.
 */
const props = defineProps<{
  title: string
  content: SpaceItemContent
  artifactSource: ArtifactPanelSource
  shareSlug?: string
  canCopy: boolean
  isCopying: boolean
}>()

const emit = defineEmits<{
  copy: []
}>()

const panel = useArtifactPanel()
const { onDownloadClick } = useFileDownload()

const format = computed(() => {
  return props.content.kind === 'artifact'
    ? props.content.artifactKind
    : props.content.format
})

const spec = computed<DocumentSpec | null>(() => {
  return props.content.kind === 'document'
    ? props.content.spec as DocumentSpec | null
    : null
})

const viewUrl = computed<string>(() => {
  return props.content.kind === 'document'
    ? getFileUrl(props.content.file.storageKey)
    : ''
})

const downloadUrl = computed<string>(() => {
  return props.content.kind === 'document'
    ? getFileDownloadUrl(props.content.file.storageKey)
    : ''
})

function openArtifact() {
  if (props.content.kind !== 'artifact') {
    return
  }

  panel.open({
    artifactId: props.content.artifactId,
    version: props.content.version,
    kind: props.content.artifactKind,
    title: props.title,
    source: props.artifactSource,
    shareSlug: props.shareSlug,
  })
}

onMounted(() => {
  if (window.matchMedia(ARTIFACT_AUTO_OPEN_MEDIA_QUERY).matches) {
    openArtifact()
  }
})

onBeforeUnmount(() => {
  if (
    props.content.kind === 'artifact'
    && panel.state.value?.artifactId === props.content.artifactId
  ) {
    panel.close()
  }
})
</script>
