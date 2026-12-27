import { and, eq } from 'drizzle-orm'
import { collectImageIds, parseDocumentSpec } from '@besidka/doc-renderer/spec'
import {
  DOCUMENT_VIEW_MAX_BYTES,
  DOCUMENT_VIEW_MAX_PAGES,
} from '#shared/utils/documents'
import * as schema from '~~/server/db/schema'
import { loadDocumentImageAssets } from '~~/server/utils/documents/images'
import { renderDocument } from '~~/server/utils/documents/renderer'
import type { DocumentRow } from '~~/server/utils/documents/store'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>
type FileStorage = Pick<ReturnType<typeof useFileStorage>, 'get'>

export const RENDERED_VIEW_SKIP_REASONS = {
  notPdf: 'only PDF documents can be shown as rendered pages; the spec '
    + 'is what this document holds',
  perSend: 'the rendered document was already shown as often as one '
    + 'message allows; check it again in a later message',
  failed: 'this version could not be rendered, so there is nothing to show',
  unavailable: 'the rendered file could not be loaded right now; use '
    + 'view_images to check the images it places',
  tooLarge: `the rendered file is larger than ${
    DOCUMENT_VIEW_MAX_BYTES / 1024 / 1024
  } MB`,
  tooManyPages: `the rendered file has more than ${
    DOCUMENT_VIEW_MAX_PAGES
  } pages`,
} as const

export type RenderedViewSkipReason
  = typeof RENDERED_VIEW_SKIP_REASONS[keyof typeof RENDERED_VIEW_SKIP_REASONS]

export type RenderedViewResult
  = | { ok: true, bytes: Uint8Array, pages: number | null }
    | { ok: false, reason: RenderedViewSkipReason }

export interface RenderedViewInput {
  db: DbClient
  userId: number
  row: DocumentRow
  specText: string
  logger: LoggerLike
  storage?: FileStorage
  render?: typeof renderDocument
  loadImages?: typeof loadDocumentImageAssets
}

const PDF_HEADER = '%PDF-'

/**
 * Counts the pages of a PDF with the structural scan of
 * `@besidka/doc-renderer/validate`, which also reads the page objects that
 * sit inside compressed object streams (the renderer's PDFs keep them
 * there, so a byte search finds none). A PDF the scan rejects gives `null`
 * and is not shown: an unchecked file could pass a provider's page limit.
 */
export async function countPdfPages(
  bytes: Uint8Array,
): Promise<number | null> {
  const { validate } = await import('@besidka/doc-renderer/validate')
  const validation = validate('pdf', bytes)

  if (!validation.ok) {
    return null
  }

  return validation.stats.pages ?? null
}

function isPdf(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_HEADER.length) {
    return false
  }

  return new TextDecoder('latin1')
    .decode(bytes.subarray(0, PDF_HEADER.length)) === PDF_HEADER
}

async function checkLimits(
  bytes: Uint8Array,
  pages: number | null,
): Promise<RenderedViewResult> {
  if (!isPdf(bytes)) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.unavailable }
  }

  if (bytes.length > DOCUMENT_VIEW_MAX_BYTES) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.tooLarge }
  }

  const counted = pages ?? await countPdfPages(bytes)

  if (!counted) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.unavailable }
  }

  if (counted > DOCUMENT_VIEW_MAX_PAGES) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.tooManyPages }
  }

  return { ok: true, bytes, pages: counted }
}

async function readStoredFile(
  input: RenderedViewInput,
  fileId: string,
): Promise<RenderedViewResult> {
  const [file] = await input.db.select({
    storageKey: schema.files.storageKey,
    size: schema.files.size,
  })
    .from(schema.files)
    .where(and(
      eq(schema.files.userId, input.userId),
      isInReachableSpace(schema.files),
      eq(schema.files.id, fileId),
    ))
    .limit(1)

  if (!file) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.unavailable }
  }

  if (file.size > DOCUMENT_VIEW_MAX_BYTES) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.tooLarge }
  }

  const object = await (input.storage ?? useFileStorage())
    .get(file.storageKey)

  if (!object) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.unavailable }
  }

  return await checkLimits(new Uint8Array(await object.arrayBuffer()), null)
}

/**
 * Renders a version that has no file yet (one made earlier in this reply:
 * the browser renders it only after the reply ends) through the renderer
 * Worker, for the model's eyes only: nothing is stored and the row is not
 * claimed, so the browser still renders and stores it as usual. Its images
 * go through the same loader as a server render, with the same per-user
 * transform caps.
 */
async function renderForView(
  input: RenderedViewInput,
): Promise<RenderedViewResult> {
  const parsed = parseDocumentSpec(JSON.parse(input.specText))

  if (!parsed.ok || parsed.spec.format !== 'pdf') {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.failed }
  }

  const images = await (input.loadImages ?? loadDocumentImageAssets)(
    input.db,
    input.userId,
    collectImageIds(parsed.spec),
    {
      spaceId: input.row.organizationId,
      allowGoogleContent: !!input.row.googleDerivedAt,
    },
  )

  if (!images.ok) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.unavailable }
  }

  const result = await (input.render ?? renderDocument)({
    specVersion: parsed.spec.specVersion,
    spec: parsed.spec,
    assets: images.assets,
    provenance: {
      model: input.row.originModel ?? null,
      createdVia: 'chat',
      aiGenerated: true,
    },
  }, input.logger)

  if (!result.ok) {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.failed }
  }

  return await checkLimits(result.bytes, result.stats.pages ?? null)
}

/**
 * The rendered PDF of one document version for `read_document` with
 * `view`: the stored file of a ready version, or a render made only for
 * this view when the version has no file yet. Never throws: every failure
 * is a reason the model can read. Over `DOCUMENT_VIEW_MAX_BYTES` or
 * `DOCUMENT_VIEW_MAX_PAGES` nothing is shown.
 */
export async function loadRenderedDocumentView(
  input: RenderedViewInput,
): Promise<RenderedViewResult> {
  const { row } = input

  if (row.format !== 'pdf') {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.notPdf }
  }

  if (row.status === 'failed') {
    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.failed }
  }

  try {
    if (row.status === 'ready' && row.fileId) {
      return await readStoredFile(input, row.fileId)
    }

    return await renderForView(input)
  } catch (exception) {
    input.logger.set({
      attributes: {
        documents: { renderedViewError: exceptionMessage(exception) },
      },
    })

    return { ok: false, reason: RENDERED_VIEW_SKIP_REASONS.unavailable }
  }
}
