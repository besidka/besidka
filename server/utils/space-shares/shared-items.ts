import type {
  SharedSpaceItem,
  SpaceItemContent,
  SpaceItemCopy,
} from '#shared/types/space-sharing.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { OpenSpaceShare } from '~~/server/utils/space-shares/access'
import { and, eq } from 'drizzle-orm'
import { isDocumentAiGenerated } from '#shared/utils/documents'
import * as schema from '~~/server/db/schema'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import {
  encodeArtifactId,
  readArtifactVersionForShare,
} from '~~/server/utils/artifacts/store'
import { readDocumentSpec } from '~~/server/utils/documents/store'
import { parseStoredSpec } from '~~/server/utils/documents/stored-spec'
import {
  createSpaceShareNotFoundError,
  getSharedDocumentFileName,
} from '~~/server/utils/space-shares/access'
import {
  copyArtifactFor,
  copyDocumentFor,
} from '~~/server/utils/space-shares/item-copies'

/**
 * What a colleague gets from a shared artifact or document (BES-826). Every
 * function takes a share that `findOpenSpaceShare` just found open for this
 * person. The chat where the item was made is never named.
 */

type DbClient = ReturnType<typeof useDb>

async function requireSharedDocument(db: DbClient, share: OpenSpaceShare) {
  const { documents, files } = schema
  const [row] = share.documentId === null
    ? []
    : await db
      .select({ document: documents, file: files })
      .from(documents)
      .innerJoin(files, eq(files.id, documents.fileId))
      .where(and(
        eq(documents.id, share.documentId),
        eq(documents.userId, share.userId),
        eq(files.userId, share.userId),
      ))
      .limit(1)

  if (!row) {
    throw createSpaceShareNotFoundError()
  }

  return row
}

async function readArtifact(db: DbClient, share: OpenSpaceShare) {
  if (share.artifactId === null || share.version === null) {
    throw createSpaceShareNotFoundError()
  }

  return await readArtifactVersionForShare({
    db,
    storage: useArtifactBlobStore(),
    chatOwnerUserId: share.userId,
    artifactId: encodeArtifactId(share.artifactId),
    version: share.version,
    referencedTitle: share.title,
  })
}

async function readItemContent(
  db: DbClient,
  share: OpenSpaceShare,
): Promise<SpaceItemContent> {
  if (share.kind === 'artifact') {
    const artifact = await readArtifact(db, share)

    return {
      kind: 'artifact',
      artifactId: artifact.artifactId,
      artifactKind: artifact.kind,
      version: artifact.version,
    }
  }

  const { document, file } = await requireSharedDocument(db, share)
  const specJson = document.format === 'pdf' || document.specR2Key === null
    ? null
    : await readDocumentSpec(document.specR2Key)

  return {
    kind: 'document',
    format: document.format,
    version: share.version ?? 1,
    file: {
      storageKey: file.storageKey,
      name: getSharedDocumentFileName(share.title, document.format),
      size: file.size,
    },
    spec: specJson === null ? null : parseStoredSpec(specJson) ?? null,
  }
}

export async function readSharedItem(
  db: DbClient,
  userId: number,
  share: OpenSpaceShare,
): Promise<SharedSpaceItem> {
  const { users } = schema
  const [author] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, share.userId))
    .limit(1)
  const content = await readItemContent(db, share)

  return {
    kind: content.kind,
    slug: share.slug,
    title: share.title,
    organizationId: share.organizationId,
    authorName: author?.name ?? '',
    isOwn: share.userId === userId,
    audience: share.audience,
    sharedAt: share.sharedAt.toISOString(),
    content,
  }
}

/** The copy stays with the reader when the share ends. */
export async function copySharedItem(
  db: DbClient,
  userId: number,
  share: OpenSpaceShare,
  logger: LoggerLike,
): Promise<SpaceItemCopy> {
  const owner = { userId, organizationId: share.organizationId }
  const googleDerived = share.googleOptInAt !== null

  if (share.kind === 'artifact') {
    const { kind, title, content } = await readArtifact(db, share)

    return await copyArtifactFor(
      db,
      owner,
      { kind, title, content, googleDerived },
      logger,
    )
  }

  const { document, file } = await requireSharedDocument(db, share)

  return await copyDocumentFor(
    db,
    owner,
    {
      format: document.format,
      title: share.title,
      storageKey: file.storageKey,
      specJson: document.specR2Key === null
        ? null
        : await readDocumentSpec(document.specR2Key),
      aiGenerated: isDocumentAiGenerated(document),
      googleDerived,
    },
    logger,
  )
}
