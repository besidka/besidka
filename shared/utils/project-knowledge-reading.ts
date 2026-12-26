import type { KnowledgeItem } from '#shared/types/project-knowledge.d'
import { z } from 'zod'
import { gatewayIds } from '#shared/utils/gateways'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'

/**
 * "Read with a model" (BES-219): the browser turns the pages of a scanned PDF
 * or an image into JPEG pictures, a vision model on the user's own key turns
 * each picture into text, and the text becomes the text of the item.
 */
export const KNOWLEDGE_READING = {
  pagesPerRequest: 4,
  maxImageEdge: 1568,
  jpegQuality: 0.82,
  maxImageBase64Chars: 2_000_000,
  maxOutputTokensPerPage: 12_000,
  requestTimeoutMs: 120_000,
  estimatedInputTokensPerPage: 2700,
  estimatedOutputTokensPerPage: 900,
  requestsPerHour: 300,
} as const

export const KNOWLEDGE_READING_NO_KEY_CODE = 'knowledge_reading_no_key'
export const KNOWLEDGE_READING_NO_VISION_CODE = 'knowledge_reading_no_vision'

export const KNOWLEDGE_BLANK_PAGE_MARKER = '[blank page]'
export const KNOWLEDGE_UNREAD_PAGE_NOTE = '[This page was not read.]'
export const KNOWLEDGE_CUT_PAGE_NOTE = '[The rest of this page was not read.]'

const PDF_MEDIA_TYPE = 'application/pdf'
const IMAGE_MEDIA_TYPE_PREFIX = 'image/'
const JPEG_BASE64_PATTERN = /^\/9j\/[A-Za-z0-9+/]+={0,2}$/

export const knowledgeReadingKinds = ['page', 'image'] as const

export type KnowledgeReadingKind = typeof knowledgeReadingKinds[number]

export interface KnowledgeReadingPageResult {
  page: number
  text: string | null
  isCut: boolean
}

export interface KnowledgeReadingResponse {
  pages: KnowledgeReadingPageResult[]
  costUsd: number | null
}

export const knowledgeReadingRequestSchema = z.object({
  modelId: z.string().min(1).max(200),
  gatewayId: z.enum(gatewayIds).nullish(),
  pages: z.array(z.object({
    page: z.number().int().min(1).max(KNOWLEDGE_LIMITS.maxPdfPages),
    image: z.string()
      .max(KNOWLEDGE_READING.maxImageBase64Chars)
      .regex(JPEG_BASE64_PATTERN),
  }))
    .min(1)
    .max(KNOWLEDGE_READING.pagesPerRequest)
    .refine((pages) => {
      return new Set(pages.map(entry => entry.page)).size === pages.length
    }, { message: 'Every page must be sent once' }),
})

type ReadableItem = Pick<
  KnowledgeItem,
  'kind' | 'mediaType' | 'extractStatus' | 'extractor'
> & { fileId: string | number | null }

export function getKnowledgeReadingKind(
  item: Pick<KnowledgeItem, 'mediaType'>,
): KnowledgeReadingKind {
  const mediaType = (item.mediaType ?? '').toLowerCase()

  return mediaType.startsWith(IMAGE_MEDIA_TYPE_PREFIX) ? 'image' : 'page'
}

/**
 * Whether the user can have a model read this item: an image or a PDF whose
 * original is stored, and that has no text of its own. An item a model read
 * before can be read again.
 */
export function canReadKnowledgeItemWithModel(item: ReadableItem): boolean {
  if (item.kind !== 'file' || item.fileId === null) {
    return false
  }

  const mediaType = (item.mediaType ?? '').toLowerCase()

  if (
    mediaType !== PDF_MEDIA_TYPE
    && !mediaType.startsWith(IMAGE_MEDIA_TYPE_PREFIX)
  ) {
    return false
  }

  return item.extractStatus === 'no-text' || item.extractor === 'transcribed'
}

/** The expected cost of a run, or `null` when a price is unknown. */
export function estimateKnowledgeReadingCost(input: {
  pages: number
  inputPrice: number | null
  outputPrice: number | null
}): number | null {
  if (input.inputPrice === null || input.outputPrice === null) {
    return null
  }

  const inputTokens = input.pages
    * KNOWLEDGE_READING.estimatedInputTokensPerPage
  const outputTokens = input.pages
    * KNOWLEDGE_READING.estimatedOutputTokensPerPage

  return (inputTokens * input.inputPrice + outputTokens * input.outputPrice)
    / 1_000_000
}

/**
 * The stored text of a run: one image as it is, a PDF with a heading for each
 * page, so a search result can say which page it is from. A page that was not
 * read says so. Blank pages are left out. Answers an empty string when no
 * page has any text.
 */
export function assembleKnowledgeReadingText(input: {
  kind: KnowledgeReadingKind
  totalPages: number
  pages: ReadonlyMap<number, string>
}): string {
  if (input.kind === 'image') {
    return (input.pages.get(1) ?? '').trim()
  }

  const sections: string[] = []
  let hasText = false

  for (let page = 1; page <= input.totalPages; page += 1) {
    const text = input.pages.get(page)

    if (text === undefined) {
      sections.push(`## Page ${page}\n\n${KNOWLEDGE_UNREAD_PAGE_NOTE}`)

      continue
    }

    if (text.trim().length === 0) {
      continue
    }

    hasText = true
    sections.push(`## Page ${page}\n\n${text.trim()}`)
  }

  return hasText ? sections.join('\n\n') : ''
}
