import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import type { MemoryBackfillJobResponse } from '#shared/types/memory-backfill.d'
import {
  claimBackfillCooldown,
  findRunningBackfill,
  startBackfill,
} from '~~/server/utils/memory/backfill'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { enforceMemoryRateLimit } from '~~/server/utils/memory/rate-limit'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'
import { assertMemoryAllowed } from '~~/server/utils/spaces/memory'

const startBodySchema = z.object({
  restart: z.boolean().optional(),
}).strict().optional()

/**
 * POST /memory/backfill
 *
 * Starts a backfill of the caller's past chats in the space on
 * the screen and answers with its
 * progress and estimate. It only ever starts: with a job already running it
 * answers 409 (progress is made by `POST /memory/backfill/step`, which never
 * starts one). A short per-user cooldown bounds repeated start attempts.
 * Needs memory and automatic memory updates on, and a usable memory model
 * (409 otherwise). `{ restart: true }` is the explicit "read all past chats
 * again": it ignores where earlier runs stopped and starts from the newest
 * chat, under the same caps. Counts only.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await enforceMemoryRateLimit(
    'write',
    parseInt(session.user.id),
    event,
  )

  const body = await readValidatedBody(event, startBodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const db = useDb()
  const userId = parseInt(session.user.id)
  const restart = body.data?.restart === true

  await requireLegalConsent(userId)

  const spaceId = await resolveRequestSpace(event, userId)

  await assertMemoryAllowed(db, spaceId)

  if (await findRunningBackfill(userId, undefined, db)) {
    throw createError({
      message: 'A backfill is already running',
      status: 409,
      why: 'Only one backfill can run at a time, in any of your spaces.',
      fix: 'Wait for it to finish or cancel it first.',
    })
  }

  await claimBackfillCooldown({ userId, action: 'start' })

  const response: MemoryBackfillJobResponse = {
    job: await startBackfill({ userId, spaceId, db, logger, restart }),
  }

  return response
})
