import {
  DOCUMENT_READ_MAX_SPEC_BYTES,
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_READ_TOOL_PART_TYPE,
} from '#shared/utils/documents'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { getChatScopedDocument } from '~~/server/utils/documents/revisions'
import { readDocumentSpec } from '~~/server/utils/documents/store'
import type { StashedResult } from '~~/server/utils/tool-approval/continuation'

type DbClient = ReturnType<typeof useDb>

interface StoredRead {
  toolCallId: string
  documentId: string
  output: Record<string, unknown>
}

/**
 * The most different documents whose spec one continuation reads again, the
 * newest calls first, so a long reply never costs more than a few reads.
 */
export const RESUMED_DOCUMENT_READS_MAX = 4

export const DOCUMENT_SPEC_NOT_KEPT_NOTE = 'The spec this call returned is '
  + `not repeated here. Call ${DOCUMENT_READ_TOOL_NAME} again before you `
  + 'change this document or say what is in it.'

const TEXT_ENCODER = new TextEncoder()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toStoredRead(part: unknown): StoredRead | null {
  if (
    !isRecord(part)
    || part.type !== DOCUMENT_READ_TOOL_PART_TYPE
    || part.state !== 'output-available'
    || typeof part.toolCallId !== 'string'
    || !isRecord(part.output)
    || typeof part.output.documentId !== 'string'
  ) {
    return null
  }

  return {
    toolCallId: part.toolCallId,
    documentId: part.output.documentId,
    output: part.output,
  }
}

/**
 * The `read_document` results of a paused or rounded reply with their spec
 * put back, keyed by tool call id, for the model only. D1 keeps such a call
 * without the spec (`toStoredReadDocumentPart`), so without this the model
 * sees an empty read after an approval, and makes the document again instead
 * of finishing (BES-650). The spec is read from R2 for the exact version the
 * call returned, under the rules of the tool itself: a document this chat may
 * work with, Google content only in a send that holds Google data, and the
 * same size cap. A spec that cannot be given back leaves a note that tells
 * the model to read again, and never fails the continuation. Reads run one
 * after another, so a send holds one R2 connection at a time.
 */
export async function loadResumedDocumentReads(input: {
  db: DbClient
  userId: number
  chatId: string
  parts: readonly unknown[]
  isGoogleDerived: () => boolean
  logger: LoggerLike
}): Promise<Map<string, StashedResult>> {
  const reads = input.parts.flatMap((part) => {
    const read = toStoredRead(part)

    return read ? [read] : []
  })
  const results = new Map<string, StashedResult>()
  const documentIds = [...new Set(reads.map(read => read.documentId).reverse())]
  const specs = new Map<string, unknown>()
  let failed = 0
  let lastError: string | null = null

  async function readSpec(documentId: string): Promise<unknown> {
    const row = await getChatScopedDocument(input.db, {
      userId: input.userId,
      chatId: input.chatId,
      documentId,
    })

    if (!row?.specR2Key || (row.googleDerivedAt && !input.isGoogleDerived())) {
      return undefined
    }

    const specText = await readDocumentSpec(row.specR2Key)

    if (
      specText === null
      || TEXT_ENCODER.encode(specText).byteLength > DOCUMENT_READ_MAX_SPEC_BYTES
    ) {
      return undefined
    }

    return JSON.parse(specText)
  }

  for (const documentId of documentIds.slice(0, RESUMED_DOCUMENT_READS_MAX)) {
    try {
      const spec = await readSpec(documentId)

      if (spec !== undefined) {
        specs.set(documentId, spec)
      }
    } catch (exception) {
      failed += 1
      lastError = exceptionMessage(exception)
    }
  }

  for (const read of reads) {
    results.set(read.toolCallId, {
      isError: false,
      output: specs.has(read.documentId)
        ? { ...read.output, spec: specs.get(read.documentId) }
        : { ...read.output, note: DOCUMENT_SPEC_NOT_KEPT_NOTE },
    })
  }

  if (reads.length > 0) {
    input.logger.set({
      attributes: {
        documents: {
          resumedReads: {
            calls: reads.length,
            documents: documentIds.length,
            restored: specs.size,
            failed,
            ...(lastError ? { error: lastError } : {}),
          },
        },
      },
    })
  }

  return results
}
