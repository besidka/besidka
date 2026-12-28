<template>
  <iframe
    v-if="format === 'pdf' && viewUrl"
    :src="viewUrl"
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
</template>

<script setup lang="ts">
import type { DocumentSpec } from '@besidka/doc-renderer/spec'
import type { DocumentFormat } from '#shared/utils/documents'

/** What is inside a document: the file of a PDF, else its outline. */
defineProps<{
  format: DocumentFormat
  title: string
  viewUrl: string
  spec: DocumentSpec | null
}>()
</script>
