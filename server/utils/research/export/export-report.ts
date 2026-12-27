import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import { createError } from 'evlog'
import { parseDocumentSpec } from '@besidka/doc-renderer/spec'
import type {
  ResearchExportResponse,
} from '#shared/types/research-export.d'
import * as schema from '~~/server/db/schema'
import { createArtifact } from '~~/server/utils/artifacts/store'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import {
  toDocumentStats,
} from '~~/server/utils/documents/create-document-tool'
import { resolveDocumentStatus } from '~~/server/utils/documents/status'
import { createDocument } from '~~/server/utils/documents/store'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { assertStorageAvailable } from '~~/server/utils/storage/guard'
import { researchReportToArtifact } from './report-artifact'
import type { ResearchReportContent } from './report-content'
import type { ResearchDocumentFormat } from './report-document'
import { researchReportToDocumentSpec } from './report-document'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export interface ResearchExportInput {
  db: DbClient
  userId: number
  organizationId: SpaceId
  chatId: string
  message: { publicId: string, createdAt: Date }
  report: ResearchReportContent
  /** The chat holds Google data, so the copy is marked the same way. */
  isGoogleDerived: boolean
}

/** The copy that an earlier export of the same report made, if it is there. */
async function findExportedDocument(
  input: ResearchExportInput,
  format: ResearchDocumentFormat,
) {
  const [row] = await input.db.select()
    .from(schema.documents)
    .where(and(
      eq(schema.documents.userId, input.userId),
      isInReachableSpace(schema.documents),
      eq(schema.documents.originChatId, input.chatId),
      eq(schema.documents.originMessagePublicId, input.message.publicId),
      eq(schema.documents.createdVia, 'research'),
      eq(schema.documents.format, format),
    ))
    .orderBy(desc(schema.documents.id))
    .limit(1)

  if (!row) {
    return null
  }

  const status = await resolveDocumentStatus(input.db, input.userId, row)

  return status.status === 'failed' ? null : status
}

/**
 * Saves the report as the spec of a document. The render route makes the file
 * from it, as for a document that a chat model writes.
 */
export async function exportReportToDocument(
  input: ResearchExportInput,
  format: ResearchDocumentFormat,
): Promise<ResearchExportResponse> {
  const existing = await findExportedDocument(input, format)

  if (existing) {
    return {
      target: format,
      documentId: existing.id,
      title: existing.title ?? '',
    }
  }

  const parsed = parseDocumentSpec(
    researchReportToDocumentSpec(input.report, format, input.message.createdAt),
  )

  if (!parsed.ok) {
    throw createError({
      message: 'This report could not be turned into a document',
      status: 422,
      why: parsed.issues
        .map(issue => `${issue.path}: ${issue.message}`)
        .join('; '),
      fix: 'Open it as an artifact instead',
    })
  }

  const specJson = JSON.stringify(parsed.spec)

  await assertStorageAvailable({
    userId: input.userId,
    additionalBytes: specJson.length,
    db: input.db,
  })

  const row = await createDocument(input.db, {
    userId: input.userId,
    organizationId: input.organizationId,
    originChatId: input.chatId,
    originMessagePublicId: input.message.publicId,
    format,
    title: parsed.spec.title,
    createdVia: 'research',
    aiGenerated: true,
    originProvider: input.report.metadata.provider,
    originModel: input.report.metadata.modelId,
    googleDerivedAt: input.isGoogleDerived ? new Date() : null,
    specVersion: parsed.spec.specVersion,
    stats: toDocumentStats(parsed.spec),
    specJson,
  })

  return {
    target: format,
    documentId: row.id,
    title: parsed.spec.title,
  }
}

export async function exportReportToArtifact(
  input: ResearchExportInput & {
    storage: Parameters<typeof createArtifact>[0]['storage']
    logger: LoggerLike
  },
): Promise<ResearchExportResponse> {
  const [existing] = await input.db.select({
    id: schema.artifacts.id,
    kind: schema.artifacts.kind,
    title: schema.artifacts.title,
    version: schema.artifacts.currentVersion,
  })
    .from(schema.artifacts)
    .where(and(
      eq(schema.artifacts.userId, input.userId),
      isInReachableSpace(schema.artifacts),
      eq(schema.artifacts.originChatId, input.chatId),
      eq(schema.artifacts.originMessageId, input.message.publicId),
      eq(schema.artifacts.createdVia, 'research'),
      gt(schema.artifacts.currentVersion, 0),
      isNull(schema.artifacts.takedownAt),
    ))
    .orderBy(desc(schema.artifacts.id))
    .limit(1)

  if (existing) {
    return {
      target: 'artifact',
      artifactId: encodePublicId(existing.id),
      kind: existing.kind,
      title: existing.title,
      version: existing.version,
    }
  }

  const artifact = researchReportToArtifact(
    input.report,
    input.message.createdAt,
  )
  const created = await createArtifact({
    db: input.db,
    storage: input.storage,
    userId: input.userId,
    organizationId: input.organizationId,
    kind: 'markdown',
    ...artifact,
    originChatId: input.chatId,
    originMessageId: input.message.publicId,
    createdVia: 'research',
    createdBy: 'model',
    modelId: input.report.metadata.modelId,
    googleDerived: input.isGoogleDerived,
    logger: input.logger,
  })

  return {
    target: 'artifact',
    artifactId: created.artifactId,
    kind: created.kind,
    title: created.title,
    version: created.version,
  }
}
