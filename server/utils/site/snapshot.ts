import type {
  DefaultModels,
  DefaultModelTask,
} from '#shared/utils/default-models'
import type { SiteOfferEntry } from '#shared/types/site-offers.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { FeatureKv } from '~~/server/utils/features/evaluate'
import { inArray } from 'drizzle-orm'
import { DEFAULT_MODEL_TASKS } from '#shared/utils/default-models'
import * as schema from '~~/server/db/schema'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { listOpenOfferEntries } from '~~/server/utils/keys/resolver'

/**
 * What the site admin set and every page load needs: the default models
 * (BES-797) and the open offers (BES-801). Both live in one KV value, so a
 * page load reads KV once. It decides only what people see: whether a key of
 * the site pays for a request is read from D1 each time.
 */

export const SITE_SNAPSHOT_CACHE_KEY = 'site:snapshot:v2'
export const SITE_SNAPSHOT_CACHE_TTL_SECONDS = 300

export interface SiteSnapshot {
  /** As the admin saved them, also a model that has retired. */
  defaultModels: DefaultModels
  /** Also the ones that start later, so none waits for the next snapshot. */
  offers: SiteOfferEntry[]
}

type SiteSettingsDatabase = Pick<ReturnType<typeof useDb>, 'select'>

const EMPTY_SNAPSHOT: SiteSnapshot = { defaultModels: {}, offers: [] }

export function toDefaultModelKey(task: DefaultModelTask): string {
  return `default-model.${task}`
}

function logSnapshotError(
  operation: 'load' | 'read' | 'write',
  exception: unknown,
  logger?: LoggerLike,
) {
  logger?.set({
    attributes: {
      siteSnapshot: { operation, error: exceptionMessage(exception) },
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

async function writeSnapshot(
  kv: FeatureKv,
  db: SiteSettingsDatabase,
  logger?: LoggerLike,
): Promise<SiteSnapshot> {
  const [defaultModels, offers] = await Promise.all([
    selectDefaultModels(db),
    listOpenOfferEntries(db),
  ])
  const snapshot: SiteSnapshot = { defaultModels, offers }

  try {
    await kv.put(
      SITE_SNAPSHOT_CACHE_KEY,
      JSON.stringify(snapshot),
      { expirationTtl: SITE_SNAPSHOT_CACHE_TTL_SECONDS },
    )
  } catch (exception) {
    logSnapshotError('write', exception, logger)
  }

  return snapshot
}

/**
 * Writes the snapshot from D1 again after an admin change, so the change
 * reaches people on their next page load. The change itself is already saved:
 * when this fails, people see it in five minutes.
 */
export async function refreshSiteSnapshot(
  { db, kv, logger }: {
    db: SiteSettingsDatabase
    kv: FeatureKv
    logger?: LoggerLike
  },
): Promise<void> {
  try {
    await writeSnapshot(kv, db, logger)
  } catch (exception) {
    logSnapshotError('write', exception, logger)
  }
}

async function readSnapshot(
  kv: FeatureKv,
  logger?: LoggerLike,
): Promise<SiteSnapshot | null> {
  try {
    const cached = await kv.get(SITE_SNAPSHOT_CACHE_KEY)

    return cached ? JSON.parse(cached) : null
  } catch (exception) {
    logSnapshotError('read', exception, logger)

    return null
  }
}

/**
 * Reads one KV value, and D1 once in five minutes. It never throws: without an
 * answer every task keeps the default in the code, and nothing is free.
 */
export async function loadSiteSnapshot(
  logger?: LoggerLike,
): Promise<SiteSnapshot> {
  try {
    const kv = useKV()

    return await readSnapshot(kv, logger)
      ?? await writeSnapshot(kv, useDb(), logger)
  } catch (exception) {
    logSnapshotError('load', exception, logger)

    return EMPTY_SNAPSHOT
  }
}
