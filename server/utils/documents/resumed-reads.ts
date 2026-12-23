import {
  DOCUMENT_READ_MAX_SPEC_BYTES,
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_READ_TOOL_PART_TYPE,
  isDataDocumentPart,
} from '#shared/utils/documents'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  getChatScopedDocument,
  getDocumentRootId,
} from '~~/server/utils/documents/revisions'
import { readDocumentSpec } from '~~/server/utils/documents/store'
import type { StashedResult } from '~~/server/utils/tool-approval/continuation'

type DbClient = ReturnType<typeof useDb>

interface StoredRead {
  partIndex: number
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

export const DOCUMENT_SPEC_REPEATED_NOTE = 'The spec is in your later call '
  + 'for the same version below.'

const UNREADABLE_SPEC_ERROR = 'The stored spec is not valid JSON'

const TEXT_ENCODER = new TextEncoder()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toStoredRead(part: unknown, partIndex: number): StoredRead | null {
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
    partIndex,
    toolCallId: part.toolCallId,
    documentId: part.output.documentId,
    output: part.output,
  }
}

interface NewerVersion {
  documentId: string
  revision: number
}

/**
 * The newest version of the document that the same reply made after this
 * read. The model does not see the document parts of a resumed reply, so
 * without this it would take the version it read for the newest one.
 */
function findNewerVersion(
  parts: readonly unknown[],
  read: StoredRead,
  rootDocumentId: string,
): NewerVersion | null {
  let newest: NewerVersion | null = null

  for (const part of parts.slice(read.partIndex + 1)) {
    if (!isDataDocumentPart(part) || part.data.documentId === null) {
      continue
    }

    const { documentId, rootDocumentId: root, revision } = part.data

    if (
      root === rootDocumentId
      && revision !== undefined
      && documentId !== read.documentId
      && revision > (newest?.revision ?? 0)
    ) {
      newest = { documentId, revision }
    }
  }

  return newest
}

/**
 * A parse error quotes a piece of the text, which must not reach the logs,
 * so a broken spec fails with a fixed message.
 */
function parseSpec(specText: string): unknown {
  try {
    return JSON.parse(specText)
  } catch {
    throw new TypeError(UNREADABLE_SPEC_ERROR)
  }
}

function newerVersionNote({ documentId, revision }: NewerVersion): string {
  return `Version ${revision} of this document was already made later in this `
    + `reply: documentId ${documentId}. Continue from that version. Do not `
    + 'make it again.'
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
 * the model to read again, and never fails the continuation. Several calls
 * for one version get the spec once, in the newest call. Reads run one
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
  const reads = input.parts.flatMap((part, index) => {
    const read = toStoredRead(part, index)

    return read ? [read] : []
  })
  const results = new Map<string, StashedResult>()
  const documentIds = [...new Set(reads.map(read => read.documentId).reverse())]
  const newestCallIds = new Map(reads.map((read) => {
    return [read.documentId, read.toolCallId]
  }))
  const specs = new Map<string, unknown>()
  const rootIds = new Map<string, string>()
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

    rootIds.set(documentId, getDocumentRootId(row))

    const specText = await readDocumentSpec(row.specR2Key)

    if (
      specText === null
      || TEXT_ENCODER.encode(specText).byteLength > DOCUMENT_READ_MAX_SPEC_BYTES
    ) {
      return undefined
    }

    return parseSpec(specText)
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
    const hasSpec = specs.has(read.documentId)
    const isNewestCall = newestCallIds.get(read.documentId) === read.toolCallId
    const rootId = rootIds.get(read.documentId)
    const newer = rootId
      ? findNewerVersion(input.parts, read, rootId)
      : null
    const notes = [
      ...(hasSpec ? [] : [DOCUMENT_SPEC_NOT_KEPT_NOTE]),
      ...(hasSpec && !isNewestCall ? [DOCUMENT_SPEC_REPEATED_NOTE] : []),
      ...(newer ? [newerVersionNote(newer)] : []),
    ]

    results.set(read.toolCallId, {
      isError: false,
      output: {
        ...read.output,
        ...(hasSpec && isNewestCall
          ? { spec: specs.get(read.documentId) }
          : {}),
        ...(notes.length > 0 ? { note: notes.join(' ') } : {}),
      },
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
