import type { DefaultModelTask } from '#shared/utils/default-models'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import { eq } from 'drizzle-orm'
import { isUsableDefaultModel } from '#shared/utils/default-models'
import { providers } from '~~/providers'
import * as schema from '~~/server/db/schema'
import {
  buildAuditInsert,
  logFeatureAccess,
  throwAdminError,
} from '~~/server/utils/features/admin'
import {
  selectDefaultModels,
  toDefaultModelKey,
  writeDefaultModelsSnapshot,
} from '~~/server/utils/site/default-models'

/**
 * Sets the default model of a task for the whole site, or with null goes back
 * to the one in the code. The audit row is written in the same batch. The KV
 * snapshot is written from D1 again, so the change is there on the next page
 * load. If KV fails, the change is there in five minutes.
 */
export async function setDefaultModel(
  context: FeatureAdminContext,
  task: DefaultModelTask,
  modelId: string | null,
) {
  if (modelId && !isUsableDefaultModel(providers, task, modelId)) {
    throwAdminError(
      400,
      'This model cannot be a default',
      'default_model_unusable',
      'Pick a model of a provider that fits the task and is not retired. A '
      + 'gateway is always the choice of the person',
    )
  }

  const { db, kv, logger } = context
  const { siteSettings } = schema
  const key = toDefaultModelKey(task)
  const { [task]: savedModelId = null } = await selectDefaultModels(db)

  if (savedModelId === modelId) {
    return { isChanged: false }
  }

  const now = context.now ?? new Date()
  const change = {
    before: { task, modelId: savedModelId },
    after: { task, modelId },
  }

  await db.batch([
    modelId
      ? db
        .insert(siteSettings)
        .values({ key, value: modelId, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: siteSettings.key,
          set: { value: modelId, updatedAt: now },
        })
      : db.delete(siteSettings).where(eq(siteSettings.key, key)),
    buildAuditInsert(context, {
      action: 'default-model.set',
      flag: null,
      targetUserId: null,
      ...change,
    }),
  ])

  await writeDefaultModelsSnapshot(kv, await selectDefaultModels(db), logger)

  logFeatureAccess(context, {
    action: 'default-model.set',
    flag: null,
    targetUserId: null,
    effect: null,
    expiresAt: null,
    defaultModel: { task, before: savedModelId, after: modelId },
  })

  return { isChanged: true }
}
