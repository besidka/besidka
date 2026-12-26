import type { BlobStore } from '~~/server/utils/platform/types'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  ARTIFACT_LAST_VERSION_CODE,
  ARTIFACT_LEGAL_HOLD_CODE,
} from '#shared/utils/artifacts'
import type { DeleteArtifactVersionResult } from '#shared/utils/artifacts'
import * as schema from '~~/server/db/schema'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import {
  assertNotTakenDown,
  createArtifactNotFoundError,
  createArtifactVersionDeletedError,
  decodeArtifactId,
  findOwnedArtifact,
  getArtifactLastVersion,
} from '~~/server/utils/artifacts/store'

type DbClient = ReturnType<typeof useDb>

export interface DeleteArtifactVersionInput {
  db: DbClient
  storage: BlobStore
  userId: number
  artifactId: string
  version: number
  now?: Date
  logger?: LoggerLike
}

function createOnlyVersionError() {
  return createError({
    message: 'This is the only version of the artifact',
    status: 409,
    code: ARTIFACT_LAST_VERSION_CODE,
    why: 'An artifact keeps at least one version',
    fix: 'Delete the whole artifact instead',
  })
}

function createLegalHoldError() {
  return createError({
    message: 'This version could not be deleted',
    status: 409,
    code: ARTIFACT_LEGAL_HOLD_CODE,
    why: 'The artifact is on hold after a report and stays until the hold ends',
  })
}

function createStorageError() {
  return createError({
    message: 'This version could not be deleted',
    status: 503,
    why: 'The storage did not answer',
    fix: 'Try again in a moment',
  })
}

/**
 * What the artifact row holds once a version came or went: the newest
 * version left, the size of all of them, and the highest number ever used.
 */
function buildArtifactTotals(artifactId: number) {
  const kept = sql`from artifact_versions where artifact_id = ${artifactId}`

  return {
    currentVersion: sql`(select max(version) ${kept})`,
    lastVersion: sql`max(
      ${schema.artifacts.currentVersion},
      coalesce(${schema.artifacts.lastVersion}, 0)
    )`,
    totalBytes: sql`(select sum(size_bytes) ${kept})`,
  }
}

async function restoreVersionRow(
  db: DbClient,
  row: typeof schema.artifactVersions.$inferSelect,
): Promise<void> {
  await db.batch([
    db.insert(schema.artifactVersions).values(row),
    db.update(schema.artifacts)
      .set(buildArtifactTotals(row.artifactId))
      .where(eq(schema.artifacts.id, row.artifactId)),
  ])
}

/**
 * Deletes the version's file. When the storage fails twice, the row comes
 * back, so the version stays whole and the user can try again: without the
 * row nothing would ever delete the file.
 */
async function deleteVersionObject(
  input: DeleteArtifactVersionInput,
  row: typeof schema.artifactVersions.$inferSelect,
): Promise<void> {
  try {
    await input.storage.delete([row.r2Key])

    return
  } catch (exception) {
    input.logger?.set({
      attributes: {
        artifacts: { objectDeleteError: exceptionMessage(exception) },
      },
    })
  }

  try {
    await input.storage.delete([row.r2Key])
  } catch {
    await restoreVersionRow(input.db, row)

    throw createStorageError()
  }
}

/**
 * Deletes one version of an owned artifact for good and keeps the others
 * with their numbers. The row goes first, in one D1 batch that refuses to
 * take the last version, so two deletes at the same time never leave an
 * artifact without a readable version. The batch also moves `currentVersion`
 * back to the newest version left, remembers the highest number ever used in
 * `lastVersion` (the next version never reuses it) and recounts
 * `totalBytes`. Then the file goes, then the public links pinned to this
 * version are revoked. Links that follow the latest version stay and show
 * the version that is current now.
 *
 * Refuses an unknown or foreign artifact or version (404), a version deleted
 * before (410), a taken-down artifact (451), an artifact under a legal hold
 * and the only version left (409).
 */
export async function deleteArtifactVersion(
  input: DeleteArtifactVersionInput,
): Promise<DeleteArtifactVersionResult> {
  const now = input.now ?? new Date()
  const internalId = decodeArtifactId(input.artifactId)

  if (internalId === null) {
    throw createArtifactNotFoundError()
  }

  const artifact = await findOwnedArtifact(input.db, input.userId, internalId)

  if (!artifact) {
    throw createArtifactNotFoundError()
  }

  assertNotTakenDown(artifact)

  if (artifact.legalHoldUntil && artifact.legalHoldUntil > now) {
    throw createLegalHoldError()
  }

  const [target] = await input.db
    .select()
    .from(schema.artifactVersions)
    .where(and(
      eq(schema.artifactVersions.artifactId, internalId),
      eq(schema.artifactVersions.version, input.version),
    ))
    .limit(1)

  if (!target) {
    throw input.version >= 1
      && input.version <= getArtifactLastVersion(artifact)
      ? createArtifactVersionDeletedError()
      : createArtifactNotFoundError()
  }

  const [deleted, updated] = await input.db.batch([
    input.db.delete(schema.artifactVersions)
      .where(and(
        eq(schema.artifactVersions.id, target.id),
        sql`exists (
          select 1 from artifact_versions as other
          where other.artifact_id = ${internalId}
            and other.version <> ${input.version}
        )`,
      ))
      .returning({ version: schema.artifactVersions.version }),
    input.db.update(schema.artifacts)
      .set(buildArtifactTotals(internalId))
      .where(eq(schema.artifacts.id, internalId))
      .returning({ currentVersion: schema.artifacts.currentVersion }),
  ])
  const currentVersion = updated[0]?.currentVersion

  if (deleted.length === 0 || currentVersion === undefined) {
    throw createOnlyVersionError()
  }

  await deleteVersionObject(input, target)

  const revoked = await input.db.update(schema.artifactShares)
    .set({ revokedAt: now, updatedAt: now })
    .where(and(
      eq(schema.artifactShares.artifactId, internalId),
      eq(schema.artifactShares.userId, input.userId),
      eq(schema.artifactShares.pinnedVersion, input.version),
      isNull(schema.artifactShares.revokedAt),
      or(
        isNull(schema.artifactShares.expiresAt),
        gt(schema.artifactShares.expiresAt, now),
      ),
    ))
    .returning({ id: schema.artifactShares.id })

  await invalidateStorageCache(input.userId, input.logger)

  return {
    artifactId: input.artifactId,
    deletedVersion: input.version,
    currentVersion,
    revokedShares: revoked.length,
  }
}
