import type {
  LandingStats,
  PublicLandingStats,
} from '~~/server/utils/landing/stats'
import {
  cachedStats,
  LANDING_METRICS,
  toPublicLandingStats,
} from '~~/server/utils/landing/stats'
import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/**
 * GET /api/v1/stats
 *
 * Returns aggregate platform statistics, served from the Nitro cache (KV in
 * production) with a 24h TTL and SWR up to 24h.
 *
 * Response shape: every metric in `LANDING_METRICS` as a number (users,
 * chats, messages, files, uploadedFiles, generatedImages, sharedChats,
 * researches, projects, documents, artifacts, connectors, skills,
 * organizations), plus:
 * {
 *   changes: { [metric]: { recent: number, previous: number } }
 *     // rows created in the last 30 days and in the 30 days before
 *   updatedAt: string   // ISO8601, when the D1 counts were last fetched
 *   source: 'cache' | 'fallback'
 * }
 * `organizations` is left out until everyone can use organizations.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  logger.set({ endpoint: 'stats' })

  const STATS_FALLBACK = {
    ...Object.fromEntries(LANDING_METRICS.map((definition) => {
      return [definition.metric, 0]
    })),
    changes: {},
    updatedAt: new Date(0).toISOString(),
  } as LandingStats

  let stats: LandingStats
  let source: 'cache' | 'fallback'

  try {
    stats = await cachedStats(event)
    source = 'cache'
  } catch {
    stats = STATS_FALLBACK
    source = 'fallback'
  }

  const result: PublicLandingStats & { source: 'cache' | 'fallback' } = {
    ...await toPublicLandingStats(stats, logger),
    source,
  }

  logger.set({
    stats: {
      source: result.source,
      updatedAt: result.updatedAt,
      files: result.files,
      uploadedFiles: result.uploadedFiles,
      generatedImages: result.generatedImages,
    },
  })

  event.res.headers.set(
    'cache-control',
    'public, max-age=300, stale-while-revalidate=86400',
  )

  return result
})
