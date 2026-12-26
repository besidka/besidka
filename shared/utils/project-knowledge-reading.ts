import type { KnowledgeItem } from '#shared/types/project-knowledge.d'
import { z } from 'zod'
import { gatewayIds } from '#shared/utils/gateways'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
import { knowledgeTextByteLength } from '#shared/utils/project-knowledge-schemas'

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
  estimatedOutputTokensPerPage: { low: 900, high: 3500 },
  estimatedTextBytesPerPage: 3000,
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

export interface KnowledgeReadingCost {
  low: number
  high: number
}

/**
 * The expected cost of a run, or `null` when a price is unknown. A range,
 * because a dense page has several times the text of a short one.
 */
export function estimateKnowledgeReadingCost(input: {
  pages: number
  inputPrice: number | null
  outputPrice: number | null
}): KnowledgeReadingCost | null {
  const { pages, inputPrice, outputPrice } = input

  if (inputPrice === null || outputPrice === null) {
    return null
  }

  const {
    estimatedInputTokensPerPage: inputTokens,
    estimatedOutputTokensPerPage: outputTokens,
  } = KNOWLEDGE_READING

  function toCost(outputTokensPerPage: number): number {
    return pages
      * (inputTokens * inputPrice! + outputTokensPerPage * outputPrice!)
      / 1_000_000
  }

  return { low: toCost(outputTokens.low), high: toCost(outputTokens.high) }
}

interface KnowledgeReadingPages {
  kind: KnowledgeReadingKind
  totalPages: number
  pages: ReadonlyMap<number, string>
}

const SECTION_SEPARATOR = '\n\n'

/** The part of one page, or `null` for a blank page, which is left out. */
function toPageSection(page: number, text: string | undefined): string | null {
  if (text === undefined) {
    return `## Page ${page}\n\n${KNOWLEDGE_UNREAD_PAGE_NOTE}`
  }

  const trimmed = text.trim()

  return trimmed.length === 0 ? null : `## Page ${page}\n\n${trimmed}`
}

/**
 * The stored text of a run: one image as it is, a PDF with a heading for each
 * page, so a search result can say which page it is from. A page that was not
 * read says so. Blank pages are left out. Answers an empty string when no
 * page has any text.
 */
export function assembleKnowledgeReadingText(
  input: KnowledgeReadingPages,
): string {
  if (input.kind === 'image') {
    return (input.pages.get(1) ?? '').trim()
  }

  const hasText = [...input.pages.values()].some((text) => {
    return text.trim().length > 0
  })

  if (!hasText) {
    return ''
  }

  const sections: string[] = []

  for (let page = 1; page <= input.totalPages; page += 1) {
    const section = toPageSection(page, input.pages.get(page))

    if (section !== null) {
      sections.push(section)
    }
  }

  return sections.join(SECTION_SEPARATOR)
}

export interface KnowledgeReadingFit {
  /** The pages whose text fits. The last ones are left out first. */
  pages: ReadonlyMap<number, string>
  /** Pages the next request can hold, 0 when there is no room for more. */
  nextPages: number
}

/**
 * What a run can still store in `maxBytes`. The user pays for every page, so
 * a run asks this before each request: it expects the pages to come to be as
 * long as the ones that were read.
 */
export function fitKnowledgeReading(
  input: KnowledgeReadingPages & { maxBytes: number },
): KnowledgeReadingFit {
  const { kind, totalPages, maxBytes } = input
  const pages = new Map(input.pages)
  const pageBytes = new Map<number, number>()
  let textBytes = 0
  let totalBytes = 0

  function getNoteBytes(page: number): number {
    return kind === 'image'
      ? 0
      : knowledgeTextByteLength(toPageSection(page, undefined)!)
        + SECTION_SEPARATOR.length
  }

  for (let page = 1; page <= totalPages; page += 1) {
    const text = input.pages.get(page)

    if (text === undefined) {
      totalBytes += getNoteBytes(page)

      continue
    }

    const section = kind === 'image' ? text.trim() : toPageSection(page, text)

    if (!section) {
      continue
    }

    const bytes = knowledgeTextByteLength(section) + SECTION_SEPARATOR.length

    pageBytes.set(page, bytes)
    textBytes += bytes
    totalBytes += bytes
  }

  const expectedPageBytes = input.pages.size === 0
    ? KNOWLEDGE_READING.estimatedTextBytesPerPage
    : Math.max(1, textBytes / input.pages.size)
  const nextPages = Math.min(
    KNOWLEDGE_READING.pagesPerRequest,
    Math.max(0, Math.floor((maxBytes - totalBytes) / expectedPageBytes)),
  )
  const pagesWithText = [...pageBytes.keys()].reverse()

  for (const page of pagesWithText) {
    if (totalBytes <= maxBytes) {
      break
    }

    totalBytes += getNoteBytes(page) - pageBytes.get(page)!
    pages.delete(page)
  }

  return { pages, nextPages }
}
