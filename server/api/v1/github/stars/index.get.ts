import type { GithubStars } from '~~/server/utils/landing/github-stars'
import {
  cachedGithubStars,
  readGithubRefusal,
} from '~~/server/utils/landing/github-stars'
import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/**
 * GET /api/v1/github/stars
 *
 * Returns GitHub repository stats for besidka/besidka, served from the Nitro
 * cache (KV in production) with a 1h TTL and SWR up to 24h.
 * Unauthenticated. When GitHub refuses, the numbers are the last good ones
 * and `updatedAt` tells their age; zeroed values only when there are none yet.
 *
 * Response shape:
 * {
 *   repo: string        // 'besidka/besidka'
 *   stars: number
 *   forks: number
 *   watchers: number
 *   htmlUrl: string
 *   updatedAt: string   // ISO8601 — when GitHub was last queried
 *   source: 'cache' | 'fresh' | 'fallback'
 * }
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  logger.set({ endpoint: 'github-stars' })

  const GITHUB_STARS_FALLBACK = {
    repo: 'besidka/besidka',
    stars: 0,
    forks: 0,
    watchers: 0,
    htmlUrl: 'https://github.com/besidka/besidka',
    updatedAt: new Date(0).toISOString(),
    source: 'fallback' as const,
  }

  let result: GithubStars & { source: string }

  try {
    const { refusal, ...data } = await cachedGithubStars(
      event,
      'besidka/besidka',
    )

    result = { ...data, source: 'cache' }

    if (refusal) {
      logger.set({ attributes: { githubStars: { refusal } } })
    }
  } catch (exception) {
    result = GITHUB_STARS_FALLBACK
    logger.set({
      attributes: {
        githubStars: { refusal: readGithubRefusal(exception) },
      },
    })
  }

  logger.set({
    githubStars: {
      source: result.source,
      updatedAt: result.updatedAt,
    },
  })

  event.res.headers.set(
    'cache-control',
    'public, max-age=300, stale-while-revalidate=86400',
  )

  return result
})
