import type {
  DefaultModels,
  DefaultModelTask,
} from '#shared/utils/default-models'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { FeatureKv } from '~~/server/utils/features/evaluate'
import { inArray } from 'drizzle-orm'
import {
  DEFAULT_MODEL_TASKS,
  toUsableDefaultModels,
} from '#shared/utils/default-models'
import { providers } from '~~/providers'
import * as schema from '~~/server/db/schema'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

export const DEFAULT_MODELS_CACHE_KEY = 'site:default-models:v1'
export const DEFAULT_MODELS_CACHE_TTL_SECONDS = 300

type SiteSettingsDatabase = Pick<ReturnType<typeof useDb>, 'select'>

export function toDefaultModelKey(task: DefaultModelTask): string {
  return `default-model.${task}`
}

function logCacheError(
  operation: 'load' | 'read' | 'write',
  exception: unknown,
  logger?: LoggerLike,
) {
  logger?.set({
    attributes: {
      defaultModels: { operation, error: exceptionMessage(exception) },
    },
  })
}

/** The rows as the admin saved them, also for a model that has retired. */
export async function selectDefaultModels(
  db: SiteSettingsDatabase,
): Promise<DefaultModels> {
  const rows = await db
    .select({
      key: schema.siteSettings.key,
      value: schema.siteSettings.value,
    })
    .from(schema.siteSettings)
    .where(inArray(
      schema.siteSettings.key,
      DEFAULT_MODEL_TASKS.map(toDefaultModelKey),
    ))
  const saved: DefaultModels = {}

  for (const task of DEFAULT_MODEL_TASKS) {
    const row = rows.find(({ key }) => key === toDefaultModelKey(task))

    if (typeof row?.value === 'string') {
      saved[task] = row.value
    }
  }

  return saved
}

/**
 * Puts the saved models into KV, where every reader takes them from. An admin
 * change calls it, so the change reaches people on their next page load.
 */
export async function writeDefaultModelsSnapshot(
  kv: FeatureKv,
  saved: DefaultModels,
  logger?: LoggerLike,
): Promise<void> {
  try {
    await kv.put(
      DEFAULT_MODELS_CACHE_KEY,
      JSON.stringify(saved),
      { expirationTtl: DEFAULT_MODELS_CACHE_TTL_SECONDS },
    )
  } catch (exception) {
    logCacheError('write', exception, logger)
  }
}

async function readSnapshot(
  kv: FeatureKv,
  logger?: LoggerLike,
): Promise<unknown> {
  try {
    const cached = await kv.get(DEFAULT_MODELS_CACHE_KEY)

    return cached ? JSON.parse(cached) : null
  } catch (exception) {
    logCacheError('read', exception, logger)

    return null
  }
}

/**
 * The default models that a site admin set and that can be used today. It
 * reads one KV value, and D1 once in five minutes. It never throws: without
 * an answer every task keeps the default in the code.
 */
export async function loadDefaultModels(
  logger?: LoggerLike,
): Promise<DefaultModels> {
  try {
    const kv = useKV()
    const cached = await readSnapshot(kv, logger)

    if (cached) {
      return toUsableDefaultModels(providers, cached)
    }

    const saved = await selectDefaultModels(useDb())

    await writeDefaultModelsSnapshot(kv, saved, logger)

    return toUsableDefaultModels(providers, saved)
  } catch (exception) {
    logCacheError('load', exception, logger)

    return {}
  }
}
