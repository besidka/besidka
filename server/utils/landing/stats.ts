import type { RequestEvent } from 'nuxt/server'
import type {
  StatChange,
  StatMetric,
} from '#shared/types/landing.d'
import { sql } from 'drizzle-orm'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  getFeatureEvaluationConfig,
  loadFeatureRules,
} from '~~/server/utils/features/evaluate'
import { isOpenToNewPeople } from '~~/server/utils/organizations/new-person'

export interface LandingStats extends Record<StatMetric, number> {
  changes: Partial<Record<StatMetric, StatChange>>
  updatedAt: string
}

export type PublicLandingStats = Omit<LandingStats, 'organizations'>
  & Partial<Pick<LandingStats, 'organizations'>>

interface MetricDefinition {
  metric: StatMetric
  table: string
  where?: string
  trackChange: boolean
}

/**
 * Every public home page count. Table names and filters are constants, never
 * user input, so they are inlined with `sql.raw`. A metric with
 * `trackChange` also counts the rows created in the last 30 days and in the
 * 30 days before, which the home page shows as the monthly change.
 */
export const LANDING_METRICS: readonly MetricDefinition[] = [
  { metric: 'users', table: 'users', trackChange: true },
  { metric: 'chats', table: 'chats', trackChange: true },
  { metric: 'messages', table: 'messages', trackChange: true },
  { metric: 'files', table: 'files', trackChange: false },
  {
    metric: 'uploadedFiles',
    table: 'files',
    where: `source = 'upload'`,
    trackChange: true,
  },
  {
    metric: 'generatedImages',
    table: 'files',
    where: `source = 'assistant' AND type LIKE 'image/%'`,
    trackChange: true,
  },
  { metric: 'sharedChats', table: 'chat_shares', trackChange: true },
  {
    metric: 'researches',
    table: 'research_jobs',
    where: `status = 'completed'`,
    trackChange: true,
  },
  { metric: 'projects', table: 'projects', trackChange: true },
  {
    metric: 'documents',
    table: 'documents',
    where: `status = 'ready'`,
    trackChange: true,
  },
  {
    metric: 'artifacts',
    table: 'artifacts',
    where: 'takedown_at IS NULL',
    trackChange: true,
  },
  {
    metric: 'connectors',
    table: 'connectors',
    where: `status = 'ready' AND enabled = 1`,
    trackChange: true,
  },
  { metric: 'skills', table: 'skills', trackChange: true },
  { metric: 'organizations', table: 'organizations', trackChange: true },
]

export const STAT_CHANGE_WINDOW_SECONDS = 30 * 24 * 60 * 60

export const LANDING_STATS_CACHE_NAME = 'landing-stats-v7'

function countExpression(
  definition: MetricDefinition,
  extraCondition?: string,
): string {
  const conditions = [definition.where, extraCondition].filter(Boolean)
  const whereClause = conditions.length
    ? ` WHERE ${conditions.join(' AND ')}`
    : ''

  return `(SELECT count(*) FROM ${definition.table}${whereClause})`
}

export function buildLandingStatsSql(nowSeconds: number): string {
  const recentStart = nowSeconds - STAT_CHANGE_WINDOW_SECONDS
  const previousStart = recentStart - STAT_CHANGE_WINDOW_SECONDS
  const columns: string[] = []

  for (const definition of LANDING_METRICS) {
    columns.push(`${countExpression(definition)} AS ${definition.metric}`)

    if (!definition.trackChange) {
      continue
    }

    columns.push(
      `${countExpression(definition, `created_at >= ${recentStart}`)}`
      + ` AS ${definition.metric}_recent`,
    )
    columns.push(
      `${countExpression(
        definition,
        `created_at >= ${previousStart} AND created_at < ${recentStart}`,
      )} AS ${definition.metric}_previous`,
    )
  }

  return `SELECT ${columns.join(', ')}`
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export async function readStatsFromDb(): Promise<LandingStats> {
  const db = useDb()
  const now = new Date()
  const nowSeconds = Math.floor(now.getTime() / 1000)
  const row = await db.get<Record<string, number>>(
    sql.raw(buildLandingStatsSql(nowSeconds)),
  )
  const stats = {
    changes: {},
    updatedAt: now.toISOString(),
  } as LandingStats

  for (const definition of LANDING_METRICS) {
    stats[definition.metric] = toCount(row?.[definition.metric])

    if (!definition.trackChange) {
      continue
    }

    stats.changes[definition.metric] = {
      recent: toCount(row?.[`${definition.metric}_recent`]),
      previous: toCount(row?.[`${definition.metric}_previous`]),
    }
  }

  return stats
}

export const cachedStats = defineCachedFunction(
  async (_event: RequestEvent | undefined) => {
    return readStatsFromDb()
  },
  {
    name: LANDING_STATS_CACHE_NAME,
    maxAge: 24 * 60 * 60,
    swr: true,
    staleMaxAge: 24 * 60 * 60,
    getKey: (_event: RequestEvent | undefined) => 'global',
    group: 'landing',
  },
)

function withoutOrganizations(stats: LandingStats): PublicLandingStats {
  const { organizations: _count, changes, ...rest } = stats
  const { organizations: _change, ...publicChanges } = changes

  return { ...rest, changes: publicChanges }
}

/**
 * Leaves the number of organizations out until everyone can use them
 * (BES-853). The check runs outside the daily cache, so the number appears
 * soon after the opening. It reads only the feature rules in KV, never the
 * session, because the answer is the same for everyone.
 */
export async function toPublicLandingStats(
  stats: LandingStats,
  logger?: LoggerLike,
): Promise<PublicLandingStats> {
  try {
    const rules = await loadFeatureRules(useKV(), useDb(), logger)
    const isOpen = await isOpenToNewPeople(rules, getFeatureEvaluationConfig())

    return isOpen ? stats : withoutOrganizations(stats)
  } catch {
    return withoutOrganizations(stats)
  }
}
