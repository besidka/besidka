import type { SQL } from 'drizzle-orm'
import type { SpaceItemKind } from '#shared/utils/space-sharing'
import { and, desc, eq, or, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  getDocumentDisplayTitle,
  isDocumentAiGenerated,
} from '#shared/utils/documents'
import * as schema from '~~/server/db/schema'
import {
  assertNotTakenDown,
  createArtifactNotFoundError,
  decodeArtifactId,
  findOwnedArtifact,
} from '~~/server/utils/artifacts/store'
import { getDocumentRootId } from '~~/server/utils/documents/revisions'
import { createDocumentNotFoundError } from '~~/server/utils/documents/route'
import { getOwnedDocument } from '~~/server/utils/documents/store'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * The newest version of an artifact or a document, as it is when its author
 * shares it or adds it to a project (BES-826). Nobody else gets one here.
 */

type DbClient = ReturnType<typeof useDb>

const DOCUMENT_SOURCE_PREFIX = 'document:'

interface SourceItemBase {
  organizationId: number
  title: string
  version: number
  originChatId: string | null
  googleDerivedAt: Date | null
  aiGenerated: boolean
  /**
   * Names the original in `project_items`. For a document it is the address
   * of its file, because the number of a deleted document is given again.
   */
  sourceKey: string
}

export interface SourceArtifact extends SourceItemBase {
  kind: 'artifact'
  format: typeof schema.artifacts.$inferSelect['kind']
  artifactId: number
}

export interface SourceDocument extends SourceItemBase {
  kind: 'document'
  format: typeof schema.documents.$inferSelect['format']
  documentId: string
  rootId: string
  specR2Key: string | null
  file: { storageKey: string, name: string, size: number, type: string }
}

export type SourceItem = SourceArtifact | SourceDocument

function requireOrganization(
  organizationId: number | null,
  kind: SpaceItemKind,
): number {
  if (organizationId !== null) {
    return organizationId
  }

  throw createError({
    message: `A personal ${kind} cannot be shared inside an organization`,
    status: 400,
    why: 'It belongs to your personal space, where nobody else is.',
    fix: 'Make it in a chat in the space of your organization.',
  })
}

async function loadSourceArtifact(
  db: DbClient,
  userId: number,
  publicId: string,
): Promise<SourceArtifact> {
  const artifactId = decodeArtifactId(publicId)
  const artifact = artifactId === null
    ? null
    : await findOwnedArtifact(db, userId, artifactId)

  if (!artifact) {
    throw createArtifactNotFoundError()
  }

  assertNotTakenDown(artifact)

  return {
    kind: 'artifact',
    organizationId: requireOrganization(artifact.organizationId, 'artifact'),
    title: artifact.title,
    version: artifact.currentVersion,
    format: artifact.kind,
    originChatId: artifact.originChatId,
    googleDerivedAt: artifact.googleDerivedAt,
    aiGenerated: true,
    sourceKey: `artifact:${artifact.id}`,
    artifactId: artifact.id,
  }
}

async function loadSourceDocument(
  db: DbClient,
  userId: number,
  publicId: string,
): Promise<SourceDocument> {
  const { documents, files } = schema
  const known = await getOwnedDocument(db, userId, publicId)

  if (!known) {
    throw createDocumentNotFoundError()
  }

  const rootId = getDocumentRootId(known)
  const [newest] = await db
    .select({ document: documents, file: files })
    .from(documents)
    .innerJoin(files, and(
      eq(files.id, documents.fileId),
      eq(files.userId, userId),
      isInReachableSpace(files),
    ))
    .where(and(
      eq(documents.userId, userId),
      isInReachableSpace(documents),
      eq(documents.status, 'ready'),
      or(eq(documents.id, rootId), eq(documents.rootDocumentId, rootId)),
    ))
    .orderBy(
      desc(sql`coalesce(${documents.revision}, 1)`),
      desc(documents.id),
    )
    .limit(1)

  if (!newest) {
    throw createError({
      message: 'This document has no finished file',
      status: 409,
      fix: 'Open the chat and finish the document first.',
    })
  }

  const { document, file } = newest

  return {
    kind: 'document',
    organizationId: requireOrganization(document.organizationId, 'document'),
    title: getDocumentDisplayTitle(
      file.name || document.title || 'Document',
      document.format,
    ),
    version: document.revision ?? 1,
    format: document.format,
    originChatId: document.originChatId,
    googleDerivedAt: document.googleDerivedAt ?? file.googleDerivedAt,
    aiGenerated: isDocumentAiGenerated(document),
    sourceKey: `${DOCUMENT_SOURCE_PREFIX}${file.storageKey}`,
    documentId: document.id,
    rootId,
    specR2Key: document.specR2Key,
    file: {
      storageKey: file.storageKey,
      name: file.name,
      size: file.size,
      type: file.type,
    },
  }
}

/**
 * The `project_items` that were made from any version of this original. An
 * item of a deleted original matches nothing.
 */
export function isMadeFrom(source: SourceItem, userId: number): SQL {
  const { documents, files, projectItems } = schema

  if (source.kind === 'artifact') {
    return eq(projectItems.sourceKey, source.sourceKey)
  }

  return sql`${projectItems.sourceKey} in (
    select ${DOCUMENT_SOURCE_PREFIX} || ${files.storageKey}
    from ${documents}
    inner join ${files} on ${files.id} = ${documents.fileId}
      and ${files.userId} = ${documents.userId}
    where ${documents.userId} = ${userId}
      and ${documents.organizationId} = ${source.organizationId}
      and (${eq(documents.id, source.rootId)}
        or ${eq(documents.rootDocumentId, source.rootId)})
  )`
}

export async function loadSourceItem(
  db: DbClient,
  userId: number,
  kind: SpaceItemKind,
  publicId: string,
): Promise<SourceItem> {
  return kind === 'artifact'
    ? await loadSourceArtifact(db, userId, publicId)
    : await loadSourceDocument(db, userId, publicId)
}
