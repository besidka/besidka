import type { RequestEvent } from 'nuxt/server'
import { VOICE_CHAT_FEATURE_KEY } from '#shared/utils/voice-chat'
import { createError } from 'evlog'
import { consumeMemoryRateLimit } from '~~/server/utils/auth-rate-limit'
import { requireFeature } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  findVoiceCall,
} from '~~/server/utils/voice-chat/calls'

const RATE_LIMIT_WINDOW_SECONDS = 60

/**
 * The checks every voice chat route starts with: same site, session, flag
 * and rate limit, in this order. The start of a call and each request that
 * spends money also ask for the feature in the space of the call. The end of
 * a call and what it cost must always reach the server.
 */
export async function openVoiceChatRequest(
  event: RequestEvent,
  action: string,
  maxPerMinute: number,
) {
  assertNotCrossSiteRequest(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, VOICE_CHAT_FEATURE_KEY, null, { active: false })

  const logger = useRequestLogger(event)
  const userId = parseInt(session.user.id)
  const voiceLog: Record<string, unknown> = { action, outcome: 'started' }

  logger.set({ userId, attributes: { voiceChat: voiceLog } })
  event.res.headers.set('Cache-Control', 'private, no-store')

  const rateLimit = consumeMemoryRateLimit(
    `voice-chat:${action}:${userId}`,
    { window: RATE_LIMIT_WINDOW_SECONDS, max: maxPerMinute },
  )

  if (!rateLimit.allowed) {
    if (rateLimit.retryAfter !== null) {
      event.res.headers.set('Retry-After', String(rateLimit.retryAfter))
    }

    voiceLog.outcome = 'rate-limited'

    throw createError({
      message: 'Too many requests in a short time',
      status: 429,
      code: 'voice-chat-rate-limited',
      fix: 'Wait a moment, then try again.',
    })
  }

  return { db: useDb(), userId, logger, voiceLog }
}

/** The call named in the path, if it belongs to the user. */
export async function readVoiceCallParam(
  event: RequestEvent,
  db: ReturnType<typeof useDb>,
  userId: number,
) {
  return await findVoiceCall(
    db,
    userId,
    getDecodedRouterParams(event).id ?? '',
  )
}
