import type { ChatContextItem } from '#shared/types/chat-context.d'
import type {
  ResearchExportResponse,
  ResearchExportTarget,
} from '#shared/types/research-export.d'
import type { DataArtifactPart } from '#shared/utils/artifacts'
import { ARTIFACT_DATA_PART_TYPE } from '#shared/utils/artifacts'
import type { DataDocumentPart } from '#shared/utils/documents'
import { DOCUMENT_DATA_PART_TYPE } from '#shared/utils/documents'

/** A copy of a report, in the shape that the cards of a chat read. */
export type ResearchExportCopy = DataArtifactPart | DataDocumentPart

export function toResearchExportCopy(
  copy: ResearchExportResponse,
): ResearchExportCopy {
  if (copy.target === 'artifact') {
    const { artifactId, kind, title, version } = copy

    return {
      type: ARTIFACT_DATA_PART_TYPE,
      data: { artifactId, kind, title, version },
    }
  }

  return {
    type: DOCUMENT_DATA_PART_TYPE,
    data: {
      documentId: copy.documentId,
      format: copy.target,
      title: copy.title,
      specVersion: 1,
      status: 'spec_ready',
    },
  }
}

function readExport(item: ChatContextItem): ResearchExportResponse | null {
  const { artifactId, artifactKind, documentFormat, documentId, version }
    = item.meta ?? {}

  if (artifactId && artifactKind && version) {
    return {
      target: 'artifact',
      artifactId,
      kind: artifactKind,
      title: item.title,
      version,
    }
  }

  if (documentId && (documentFormat === 'pdf' || documentFormat === 'docx')) {
    return { target: documentFormat, documentId, title: item.title }
  }

  return null
}

/**
 * The newest copy of a report for each target, from the outputs of the chat
 * context. A report message has no artifact or document of its own, so every
 * one that points at it is a copy.
 */
export function listResearchExports(
  outputs: readonly ChatContextItem[],
  messageId: string,
): Partial<Record<ResearchExportTarget, ResearchExportCopy>> {
  const copies: Partial<Record<ResearchExportTarget, ResearchExportCopy>> = {}

  for (const item of outputs) {
    const copy = item.messageId === messageId ? readExport(item) : null

    if (copy) {
      copies[copy.target] = toResearchExportCopy(copy)
    }
  }

  return copies
}
