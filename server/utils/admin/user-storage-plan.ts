import type { StoragePlan, StoragePlanInput } from '#shared/utils/storage-plan'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import { and, eq, isNotNull, ne, sql } from 'drizzle-orm'
import {
  getStoragePlanRetentionDays,
  isSameStoragePlan,
  isStoragePlanRetentionLonger,
  toStoragePlan,
} from '#shared/utils/storage-plan'
import * as schema from '~~/server/db/schema'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import {
  buildAuditInsert,
  logFeatureAccess,
  requireExistingUser,
  throwAdminError,
} from '~~/server/utils/features/admin'
import { readStoragePlanRow } from '~~/server/utils/admin/users-queries'
import {
  isFileNotLinkedToKnowledgeSql,
} from '~~/server/utils/knowledge/linked-files'

const SECONDS_PER_DAY = 24 * 60 * 60

type StoragePlanDatabase = ReturnType<typeof useDb>

function toSnapshot(userId: number, plan: StoragePlan) {
  return {
    userId,
    tier: plan.tier,
    storage: plan.storageBytes,
    maxFilesPerMessage: plan.maxFilesPerMessage,
    maxMessageFilesBytes: plan.maxMessageFilesBytes,
    fileRetentionDays: plan.fileRetentionDays,
    imageTransformLimitTotal: plan.imageTransformLimitTotal,
  }
}

function readChanges(result: unknown): number {
  const outcome = result as {
    meta?: { changes?: number }
    changes?: number
  } | null

  return Number(outcome?.meta?.changes ?? outcome?.changes ?? 0)
}

/**
 * Lets the account's existing files live as long as the new plan allows.
 * Called only when the retention gets longer, so it never shortens a
 * file's life: "no expiry" clears every expiry, more days moves each
 * expiry to `created_at + days` when that is later. One statement, no loop
 * per file. Avatars and files linked to project knowledge keep their own
 * rules, as in `recomputeUserFileExpiry`.
 */
export async function extendUserFileExpiry(
  db: StoragePlanDatabase,
  userId: number,
  retentionDays: number | null,
): Promise<number> {
  const baseCondition = and(
    eq(schema.files.userId, userId),
    isNotNull(schema.files.expiresAt),
    ne(schema.files.source, 'avatar'),
    isFileNotLinkedToKnowledgeSql(schema.files.id),
  )

  if (retentionDays === null) {
    const result = await db
      .update(schema.files)
      .set({ expiresAt: null })
      .where(baseCondition)
      .run()

    return readChanges(result)
  }

  const retentionSeconds = retentionDays * SECONDS_PER_DAY
  const nextExpiry = sql`${schema.files.createdAt} + ${retentionSeconds}`
  const result = await db
    .update(schema.files)
    .set({
      expiresAt: sql`max(${schema.files.expiresAt}, ${nextExpiry})`,
    })
    .where(and(
      baseCondition,
      sql`${schema.files.expiresAt} < ${nextExpiry}`,
    ))
    .run()

  return readChanges(result)
}

/**
 * Sets an account's whole storage plan from the admin user page. Writes the
 * `storages` row (insert when missing) and one `storage-plan.set` audit row
 * in one batch, logs the Axiom ledger line, clears the account's storage
 * caches and, when files may now live longer, extends their expiry. A
 * shorter retention or a smaller allowance never touches existing files.
 * `image_transform_used_total` is never changed here.
 */
export async function setUserStoragePlan(
  context: FeatureAdminContext,
  db: StoragePlanDatabase,
  userId: number,
  input: StoragePlanInput,
  hardMaxStorageBytes: number,
) {
  if (input.storageBytes > hardMaxStorageBytes) {
    throwAdminError(
      400,
      'The storage allowance is above the maximum',
      'storage_above_hard_max',
      'Choose a value up to the maximum shown on the form',
    )
  }

  await requireExistingUser(context.db, userId)

  const current = await readStoragePlanRow(db, userId)

  if (input.expectedUpdatedAt !== current.updatedAt) {
    throwAdminError(
      409,
      'This plan changed since you opened the page',
      'storage_plan_stale',
      'Reload and try again',
    )
  }

  const next = toStoragePlan(input)

  if (current.hasRow && isSameStoragePlan(current.plan, next)) {
    return { changed: false, filesUpdated: 0 }
  }

  const now = context.now ?? new Date()
  const values = {
    tier: next.tier,
    storage: next.storageBytes,
    maxFilesPerMessage: next.maxFilesPerMessage,
    maxMessageFilesBytes: next.maxMessageFilesBytes,
    fileRetentionDays: next.fileRetentionDays,
    imageTransformLimitTotal: next.imageTransformLimitTotal,
  }
  const before = current.hasRow ? toSnapshot(userId, current.plan) : null
  const after = toSnapshot(userId, next)

  await db.batch([
    db
      .insert(schema.storages)
      .values({
        userId,
        ...values,
        imageTransformUsedTotal: 0,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.storages.userId,
        set: { ...values, updatedAt: now },
      }),
    buildAuditInsert(context, {
      action: 'storage-plan.set',
      flag: null,
      targetUserId: userId,
      before,
      after,
    }),
  ])

  logFeatureAccess(context, {
    action: 'storage-plan.set',
    flag: null,
    targetUserId: userId,
    effect: null,
    expiresAt: null,
    storagePlan: { before, after },
  })

  await invalidateStorageCache(userId, context.logger)

  const filesUpdated = isStoragePlanRetentionLonger(current.plan, next)
    ? await extendUserFileExpiry(
      db,
      userId,
      getStoragePlanRetentionDays(next),
    )
    : 0

  return { changed: true, filesUpdated }
}
