import type { UIMessage } from 'ai'
import type { DataDocumentPart } from '#shared/utils/documents'
import {
  isAwaitingApprovalToolPart,
  isDeniedApprovalToolPart,
  toStoredApprovalToolPart,
} from '#shared/utils/tool-approval-parts'
import {
  DOCUMENT_DATA_PART_TYPE,
  DOCUMENT_INVALID_INPUT_ERROR_TEXT,
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_READ_TOOL_PART_TYPE,
  DOCUMENT_TOOL_NAME,
  DOCUMENT_TOOL_PART_TYPE,
  isDataDocumentPart,
  isDocumentFormat,
  isDocumentToolPartType,
  isInvalidDocumentInputErrorText,
} from '#shared/utils/documents'

type MessagePart = UIMessage['parts'][number]

const FAILED_DOCUMENT_TEXT = 'The document could not be created.'
const FAILED_DOCUMENT_READ_TEXT = 'The document could not be read.'

export function isDocumentToolName(toolName: string): boolean {
  return toolName === DOCUMENT_TOOL_NAME
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function isDynamicDocumentToolPart(record: Record<string, unknown>): boolean {
  return record.type === 'dynamic-tool'
    && typeof record.toolName === 'string'
    && isDocumentToolName(record.toolName)
}

function isReadDocumentToolPart(record: Record<string, unknown>): boolean {
  return record.type === DOCUMENT_READ_TOOL_PART_TYPE
    || (record.type === 'dynamic-tool'
      && record.toolName === DOCUMENT_READ_TOOL_NAME)
}

/**
 * A `read_document` call is stored without the spec it returned: the spec
 * stays in R2, so `messages.parts` never holds document text. A finished call
 * keeps the document id, format, title and version; a failed one a fixed
 * error text; one that waits for approval or was denied its document id and
 * approval; an unfinished one is dropped.
 */
function toStoredReadDocumentPart(
  record: Record<string, unknown>,
): MessagePart | null {
  const input = readRecord(record.input)
  const documentId = typeof input?.documentId === 'string'
    ? input.documentId
    : undefined
  const storedInput = documentId ? { documentId } : {}

  if (isAwaitingApprovalToolPart(record) || isDeniedApprovalToolPart(record)) {
    return toStoredApprovalToolPart(
      { ...record, type: DOCUMENT_READ_TOOL_PART_TYPE },
      storedInput,
    ) as unknown as MessagePart
  }

  const base = {
    type: DOCUMENT_READ_TOOL_PART_TYPE,
    toolCallId: record.toolCallId,
    input: storedInput,
  }

  if (record.state === 'output-error') {
    return {
      ...base,
      state: 'output-error',
      errorText: FAILED_DOCUMENT_READ_TEXT,
    } as unknown as MessagePart
  }

  if (record.state !== 'output-available') {
    return null
  }

  const output = readRecord(record.output)

  return {
    ...base,
    state: 'output-available',
    output: {
      documentId: typeof output?.documentId === 'string'
        ? output.documentId
        : documentId,
      format: isDocumentFormat(output?.format) ? output.format : undefined,
      title: typeof output?.title === 'string' ? output.title : undefined,
      revision: Number.isSafeInteger(output?.revision)
        ? output?.revision
        : undefined,
    },
  } as unknown as MessagePart
}

function toDataDocumentPart(output: unknown): DataDocumentPart | null {
  const record = readRecord(output)

  if (!record) {
    return null
  }

  const candidate = {
    type: DOCUMENT_DATA_PART_TYPE,
    data: {
      documentId: record.documentId,
      format: record.format,
      title: record.title,
      specVersion: record.specVersion,
      status: 'spec_ready',
      ...(typeof record.rootDocumentId === 'string'
        && Number.isSafeInteger(record.revision)
        ? {
          rootDocumentId: record.rootDocumentId,
          revision: record.revision,
        }
        : {}),
    },
  }

  return isDataDocumentPart(candidate) && candidate.data.documentId !== null
    ? candidate as DataDocumentPart
    : null
}

function toFailedToolPart(part: Record<string, unknown>): MessagePart {
  const input = readRecord(part.input)
  const format = isDocumentFormat(input?.format) ? input.format : undefined

  return {
    type: part.type,
    toolCallId: part.toolCallId,
    state: 'output-error',
    input: format ? { format } : {},
    errorText: isInvalidDocumentInputErrorText(part.errorText)
      ? DOCUMENT_INVALID_INPUT_ERROR_TEXT
      : FAILED_DOCUMENT_TEXT,
  } as MessagePart
}

/**
 * Rewrites the `create_document` tool parts of an assistant message for
 * persistence so `messages.parts` never holds a document spec: a finished
 * call becomes a small `data-document` reference, a failed call keeps only
 * its format and a fixed error text, a call that waits for approval or was
 * denied keeps only its format, title and approval, and an unfinished call
 * (an interrupted stream) is dropped. A `read_document` call loses the spec it
 * returned. Every other part is returned unchanged.
 */
export function rewriteDocumentToolParts(
  parts: UIMessage['parts'],
): UIMessage['parts'] {
  const rewritten: UIMessage['parts'] = []
  const savedDocumentIds = new Set<string>()

  for (const part of parts) {
    const record = part as unknown as Record<string, unknown>

    if (isReadDocumentToolPart(record)) {
      const stored = toStoredReadDocumentPart(record)

      if (stored) {
        rewritten.push(stored)
      }

      continue
    }

    if (isDynamicDocumentToolPart(record)) {
      if (record.state === 'output-error') {
        rewritten.push(toFailedToolPart({
          ...record,
          type: DOCUMENT_TOOL_PART_TYPE,
        }))
      }

      continue
    }

    if (!isDocumentToolPartType(part.type)) {
      rewritten.push(part)

      continue
    }

    if (record.state === 'output-available') {
      const dataPart = toDataDocumentPart(record.output)

      if (dataPart && !savedDocumentIds.has(dataPart.data.documentId!)) {
        savedDocumentIds.add(dataPart.data.documentId!)
        rewritten.push(dataPart as unknown as MessagePart)
      }

      continue
    }

    if (record.state === 'output-error') {
      rewritten.push(toFailedToolPart(record))

      continue
    }

    if (
      isAwaitingApprovalToolPart(record)
      || isDeniedApprovalToolPart(record)
    ) {
      const input = readRecord(record.input)
      const format = isDocumentFormat(input?.format) ? input.format : undefined
      const title = typeof input?.title === 'string' ? input.title : undefined

      rewritten.push(toStoredApprovalToolPart(record, {
        ...(format ? { format } : {}),
        ...(title ? { title } : {}),
      }) as unknown as MessagePart)
    }
  }

  return rewritten
}
