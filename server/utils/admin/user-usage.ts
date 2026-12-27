import type { KVNamespace } from '@cloudflare/workers-types'
import type {
  AdminUserUsage,
  AdminUserUsagePeriod,
} from '#shared/types/admin-users.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { getUsageStats } from '~~/server/utils/usage/usage-stats'

const TOP_MODELS = 5
const CENTS = 100

/**
 * Message stats of one account for the admin user page. Reuses the `/stats`
 * computation and its KV cache without the user's own run limit, and
 * returns only counts, the top models by replies and the rounded spend:
 * tokens, per-model cost, active days, streaks and the most active day
 * never leave the server.
 */
export async function getAdminUserUsage(input: {
  db: Parameters<typeof getUsageStats>[0]['db']
  kv: KVNamespace
  userId: number
  period: AdminUserUsagePeriod
  logger: LoggerLike
}): Promise<AdminUserUsage> {
  const { stats, isCached } = await getUsageStats({
    db: input.db,
    kv: input.kv,
    userId: input.userId,
    spaceId: 'all',
    period: input.period,
    logger: input.logger,
    skipRunLimit: true,
  })

  return {
    period: input.period,
    isCached,
    messages: stats.messages,
    replies: stats.replies,
    chatsActive: stats.chats,
    models: [...stats.models]
      .sort((left, right) => {
        return right.replies - left.replies
      })
      .slice(0, TOP_MODELS)
      .map((model) => {
        return { model: model.model, replies: model.replies }
      }),
    cost: stats.cost
      ? {
        total: Math.round(stats.cost.amount * CENTS) / CENTS,
        isEstimated: stats.cost.isEstimated,
      }
      : null,
    unpricedReplies: stats.unpricedReplies,
  }
}
