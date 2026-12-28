import type { SpaceItemCopy } from '#shared/types/space-sharing.d'
import type { ArtifactKind } from '#shared/utils/artifacts'
import type { DocumentFormat } from '#shared/utils/documents'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, eq } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  DOCUMENT_MEDIA_TYPES,
  getDocumentFileName,
} from '#shared/utils/documents'
import * as schema from '~~/server/db/schema'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import { createArtifact } from '~~/server/utils/artifacts/store'
import { insertDocumentRow, putDocumentSpec } from '~~/server/utils/documents/store'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { deleteOwnedFile } from '~~/server/utils/files/delete-files'
import { persistFile } from '~~/server/utils/files/persist-file'

/**
 * Private copies of what somebody else made (BES-826). A copy is an ordinary
 * artifact or document of the person, counts toward their storage, and stays
 * when the original closes.
 */

type DbClient = ReturnType<typeof useDb>

interface CopyOwner {
  userId: number
  organizationId: number
}

const SPEC_VERSION = 1

export async function readStoredFile(
  storageKey: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const object = await useFileStorage().get(storageKey)

  if (!object) {
    throw createError({
      message: 'The file is missing',
      status: 410,
      why: 'The stored file does not exist any more.',
    })
  }

  return new Uint8Array(await object.arrayBuffer())
}

export async function copyArtifactFor(
  db: DbClient,
  owner: CopyOwner,
  source: {
    kind: ArtifactKind
    title: string
    content: string
    googleDerived: boolean
  },
  logger: LoggerLike,
): Promise<SpaceItemCopy> {
  const copy = await createArtifact({
    db,
    storage: useArtifactBlobStore(),
    ...owner,
    ...source,
    createdVia: 'copy',
    createdBy: 'user',
    logger,
  })

  return { kind: 'artifact', id: copy.artifactId }
}

async function saveCopiedSpec(
  db: DbClient,
  input: { userId: number, documentId: string, specJson: string },
  logger: LoggerLike,
): Promise<void> {
  const { userId, documentId, specJson } = input

  try {
    const spec = await putDocumentSpec(
      userId,
      documentId,
      SPEC_VERSION,
      specJson,
    )

    await db.update(schema.documents)
      .set({ ...spec, specVersion: SPEC_VERSION })
      .where(and(
        eq(schema.documents.id, documentId),
        eq(schema.documents.userId, userId),
      ))
  } catch (exception) {
    logger.set({
      attributes: {
        spaceShare: { copiedSpecError: exceptionMessage(exception) },
      },
    })
  }
}

/** Without its source the copy has no preview, and still opens as a file. */
export async function copyDocumentFor(
  db: DbClient,
  owner: CopyOwner,
  source: {
    format: DocumentFormat
    title: string
    storageKey: string
    specJson: string | null
    aiGenerated: boolean
    googleDerived: boolean
  },
  logger: LoggerLike,
): Promise<SpaceItemCopy> {
  const { userId, organizationId } = owner
  const googleDerivedAt = source.googleDerived ? new Date() : null
  const file = await persistFile({
    userId,
    organizationId,
    fileName: getDocumentFileName(source.title, source.format),
    mediaType: DOCUMENT_MEDIA_TYPES[source.format],
    fileData: await readStoredFile(source.storageKey),
    source: 'assistant',
    googleDerivedAt,
    logger,
  })
  let documentId: string

  try {
    const document = await insertDocumentRow(db, {
      userId,
      organizationId,
      format: source.format,
      title: source.title,
      status: 'ready',
      fileId: file.id,
      createdVia: 'copy',
      aiGenerated: source.aiGenerated,
      googleDerivedAt,
    })

    documentId = document.id
  } catch (exception) {
    await deleteOwnedFile({ userId, fileId: file.id, logger })

    throw exception
  }

  if (source.specJson !== null) {
    await saveCopiedSpec(
      db,
      { userId, documentId, specJson: source.specJson },
      logger,
    )
  }

  return { kind: 'document', id: documentId }
}
