import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  getReadAloudPieces,
  READ_ALOUD_FEATURE_KEY,
  READ_ALOUD_PIECES_HEADER,
  readAloudSpeechSchema,
} from '#shared/utils/read-aloud'
import { consumeMemoryRateLimit } from '~~/server/utils/auth-rate-limit'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { requireFeature } from '~~/server/utils/features/guards'
import { assertGoogleDataRecipient } from '~~/server/utils/google/data-guard'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  createSpeech,
  createSpeechResponse,
  getReadAloudRecipient,
  openSpeechAccess,
} from '~~/server/utils/read-aloud/speech'
import { recordReadAloudUsage } from '~~/server/utils/read-aloud/usage'
import {
  chatHoldsGoogleData,
  chatMarkedOriginExtras,
} from '~~/server/utils/tool-approval/google'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'

type DbClient = ReturnType<typeof useDb>

const RATE_LIMIT = { window: 60, max: 60 }

async function readMessage(
  db: DbClient,
  userId: number,
  chatSlug: string,
  messageId: string,
) {
  const chat = await db.query.chats.findFirst({
    where: { slug: chatSlug, userId, RAW: isInReachableSpace },
    columns: { organizationId: true, googleDataAt: true },
    extras: chatMarkedOriginExtras(),
    with: {
      messages: {
        columns: { id: true, publicId: true, role: true, parts: true },
      },
    },
  })
  const message = chat?.messages.find((candidate) => {
    return candidate.role === 'assistant'
      && (candidate.publicId === messageId || candidate.id === messageId)
  })

  if (!chat || !message) {
    throw createError({
      message: 'Reply not found',
      status: 404,
      code: 'read-aloud-not-found',
      fix: 'Reload the chat, then try again.',
    })
  }

  return { chat, message }
}

/**
 * Reads one piece of a saved reply aloud with the user's own key (BES-704).
 * Checks run in this order: same site, session, flag, rate limit, body, legal
 * consent, the chat and its owner, the model and the key of that space, the
 * accepted notice, the transfer consent for DeepSeek and Qwen, the Google data
 * guard. The text comes from the database, never from the request. The text
 * and the sound stay in memory for this request; the wide event holds counts,
 * the model and the cost.
 */
export default defineEventHandler(async (event) => {
  assertNotCrossSiteRequest(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, READ_ALOUD_FEATURE_KEY, null)

  const logger = useRequestLogger(event)
  const userId = parseInt(session.user.id)
  const speechLog: Record<string, unknown> = { outcome: 'started' }

  logger.set({ userId, attributes: { readAloud: speechLog } })

  const rateLimit = consumeMemoryRateLimit(`read-aloud:${userId}`, RATE_LIMIT)

  if (!rateLimit.allowed) {
    if (rateLimit.retryAfter !== null) {
      event.res.headers.set('Retry-After', String(rateLimit.retryAfter))
    }

    speechLog.outcome = 'rate-limited'

    throw createError({
      message: 'Too many requests in a short time',
      status: 429,
      code: 'read-aloud-rate-limited',
      fix: 'Wait a moment, then try again.',
    })
  }

  const body = await readValidatedBody(event, readAloudSpeechSchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const legalConsent = await requireLegalConsent(userId)
  const db = useDb()
  const { chat, message } = await readMessage(
    db,
    userId,
    body.data.chatSlug,
    body.data.messageId,
  )

  await requireFeature(event, READ_ALOUD_FEATURE_KEY, chat.organizationId)

  const scope = spaceKeyScope(userId, chat.organizationId, 'read-aloud')
  const access = await openSpeechAccess({
    db,
    scope,
    modelId: body.data.model,
    legalConsent,
    speechLog,
  })

  speechLog.piece = body.data.piece

  await assertGoogleDataRecipient({
    holdsGoogleData: chatHoldsGoogleData(chat),
    db,
    scope,
    recipient: getReadAloudRecipient(access.model),
    gatewaySafeguardsSent: false,
    site: 'read-aloud',
    isReadAloud: true,
    logger,
  })

  const pieces = getReadAloudPieces(message.parts)
  const text = pieces[body.data.piece]

  speechLog.pieces = pieces.length

  if (!text) {
    speechLog.outcome = 'nothing-to-read'

    throw createError({
      message: 'There is nothing to read here',
      status: 404,
      code: 'read-aloud-nothing-to-read',
      why: 'This reply has no more text, only code, tables or files.',
    })
  }

  const { audio, usage } = await createSpeech(access, text, speechLog)

  try {
    await recordReadAloudUsage(db, message.id, usage)
  } catch (exception) {
    speechLog.usageError = exceptionSummary(exception)
  }

  return createSpeechResponse(audio, usage, {
    [READ_ALOUD_PIECES_HEADER]: String(pieces.length),
  })
})
