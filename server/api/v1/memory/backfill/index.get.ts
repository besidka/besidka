import { defineEventHandler, getQuery } from 'nuxt/server'
import type {
  MemoryBackfillOverview,
  MemoryBackfillUnavailableReason,
} from '#shared/types/memory-backfill.d'
import { lookupBackfillEstimate } from '~~/server/utils/memory/backfill-estimate'
import {
  getBackfillProgress,
  readBackfillGate,
} from '~~/server/utils/memory/backfill'
import { resolveBackfillWindow } from '~~/server/utils/memory/backfill-queue'
import { memoryExtractionErrorSummary } from '~~/server/utils/memory/extract-error'
import { resolveMemoryModel } from '~~/server/utils/memory/resolve-model'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

/**
 * GET /memory/backfill
 *
 * The caller's latest backfill job in the space on the screen (running, or the
 * last finished one). While no job is running it also carries an approximate
 * estimate of what the next run would cost (a fresh run, or the continuation of
 * a run that stopped at its chat cap, see `resolveBackfillWindow`), computed
 * with a dry-run model resolution, or the reason none can be given:
 * `all-chats-read` once the last run read every past chat, `estimate-failed`
 * when the estimate throws (never an error; the failure is cached for a minute,
 * so a repeated GET does not recompute), `estimate-cooldown` when a fresh
 * estimate was computed less than 30 seconds ago (see
 * `lookupBackfillEstimate`). The estimate is cached per user for ten minutes.
 * With `?restart=true` the estimate is for a fresh window from the newest chat
 * (the "read all past chats again" offer), so `all-chats-read` never applies.
 * Counts only; never any chat text.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const db = useDb()
  const userId = parseInt(session.user.id)
  const spaceId = await resolveRequestSpace(event, userId)
  const restart = getQuery(event).restart === 'true'
  const job = await getBackfillProgress({ userId, spaceId, db })
  const response: MemoryBackfillOverview = {
    job,
    estimate: null,
    reason: null,
  }

  applyResponseHeaders(event, { 'Cache-Control': 'no-store' })

  if (job?.status === 'running') {
    return response
  }

  const gateReason: MemoryBackfillUnavailableReason | null
    = await readBackfillGate(userId, spaceId, db)

  if (gateReason) {
    response.reason = gateReason

    return response
  }

  const window = await resolveBackfillWindow(
    db,
    userId,
    spaceId,
    new Date(),
    { restart },
  )

  if (!window) {
    response.reason = 'all-chats-read'

    return response
  }

  const selection = await resolveMemoryModel({
    userId,
    organizationId: spaceId,
    scope: 'profile',
    db,
    logger,
  })

  if (!selection) {
    response.reason = 'no-model'

    return response
  }

  const lookup = await lookupBackfillEstimate({
    userId,
    spaceId,
    selection,
    window,
    db,
  })

  if (lookup.status === 'cooldown') {
    response.reason = 'estimate-cooldown'

    return response
  }

  if (lookup.status === 'failed') {
    response.reason = 'estimate-failed'
    logger.set({
      userId,
      attributes: {
        memoryBackfill: {
          phase: 'estimate',
          error: lookup.exception
            ? memoryExtractionErrorSummary(lookup.exception)
            : { errorName: 'cached-failure' },
        },
      },
    })

    return response
  }

  response.estimate = lookup.estimate

  logger.set({
    userId,
    attributes: {
      memoryBackfill: {
        phase: 'estimate',
        chats: response.estimate.chats,
        inputTokens: response.estimate.inputTokens,
        outputTokens: response.estimate.outputTokens,
      },
    },
  })

  return response
})
