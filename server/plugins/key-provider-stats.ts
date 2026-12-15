import { createRequestLogger } from 'evlog'
import { count, countDistinct } from 'drizzle-orm'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import * as schema from '~~/server/db/schema'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

const KEY_PROVIDER_STATS_CRON = '0 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface RunKeyProviderStatsJobInput {
  controller: ScheduledControllerLike
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
}

export interface KeyProviderCount {
  provider: string
  keys: number
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== KEY_PROVIDER_STATS_CRON) {
      return
    }

    await runKeyProviderStatsJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

export async function countSavedKeysByProvider(
  db: ReturnType<typeof useDb>,
): Promise<{ providers: KeyProviderCount[], users: number }> {
  const rows = await db
    .select({ provider: schema.keys.provider, keys: count() })
    .from(schema.keys)
    .groupBy(schema.keys.provider)
  const [usersRow] = await db
    .select({ users: countDistinct(schema.keys.userId) })
    .from(schema.keys)
  const totals = new Map<string, number>()

  for (const row of rows) {
    const provider = resolveProviderMetaByKeyProviderId(row.provider)?.id
      ?? row.provider

    totals.set(provider, (totals.get(provider) ?? 0) + Number(row.keys))
  }

  const providers = [...totals]
    .map(([provider, keys]) => {
      return { provider, keys }
    })
    .filter(row => row.keys > 0)
    .sort((left, right) => {
      return right.keys - left.keys
        || left.provider.localeCompare(right.provider)
    })

  return { providers, users: Number(usersRow?.users ?? 0) }
}

/**
 * Ships an hourly snapshot of how many saved keys each provider has to
 * Axiom, for the "Saved keys by provider" chart (BES-634). Axiom keeps 30
 * days, so the per-save `attributes.keys` events cannot show the totals
 * users have now. Provider ids match `attributes.keys.provider` (the
 * `providerMeta` id, so `vercel-gateway` is `vercel`). Aggregate counts
 * only: no user ids and no key data.
 * `providers` is a JSON string so the `attributes` map field stays flat.
 */
export async function runKeyProviderStatsJob(
  input: RunKeyProviderStatsJobInput,
): Promise<void> {
  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/key-provider-stats',
    requestId: `key-provider-stats-${input.controller.scheduledTime}`,
  })
  let status = 200

  try {
    const result = await countSavedKeysByProvider(input.db || useDb())
    const total = result.providers.reduce((sum, row) => {
      return sum + row.keys
    }, 0)

    logger.set({
      attributes: {
        keyProviderStats: {
          cron: input.controller.cron,
          providers: JSON.stringify(result.providers),
          total,
          users: result.users,
        },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        keyProviderStats: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
