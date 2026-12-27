import type {
  VoiceCallUsage,
  VoiceCallUsageResponse,
  VoiceChatModel,
} from '#shared/types/voice-chat.d'
import type {
  VoiceCallProviderId,
  VoiceChatEndReason,
} from '#shared/utils/voice-chat'
import {
  VOICE_CHAT_MAX_CALL_SECONDS,
  clampVoiceCallSeconds,
  computeVoiceCallCost,
  findVoiceChatModel,
  getVoiceChatKeyProviderId,
  getVoiceChatRoute,
  mergeVoiceCallTokens,
} from '#shared/utils/voice-chat'
import { CHAINED_VOICE_CHAT_ID } from '#shared/utils/voice-chat-chained'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import * as schema from '~~/server/db/schema'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type {
  KeyOwner,
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import {
  readApiKeyToEndWork,
  spaceKeyScope,
  withoutKeyLimit,
} from '~~/server/utils/keys/resolver'
import { recordKeyUsage } from '~~/server/utils/keys/usage'
import { safeDecodePublicId } from '~~/server/utils/search/index-writer'
import {
  VoiceChatProviderError,
} from '~~/server/utils/voice-chat/provider-request'
import { hangUpVoiceSession } from '~~/server/utils/voice-chat/sessions'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export type VoiceCallRow = typeof schema.voiceCalls.$inferSelect

const CHAT_ID_BATCH = 90

const CLOCK_SLACK_SECONDS = 5

/** For the answer to the last words of a call that ran to its end. */
const LAST_TURN_SECONDS = 120

/**
 * Inserts the row of a new call, or returns undefined when the user already
 * has an open one: the partial unique index makes this the lock of the
 * "one call per user" rule.
 */
export async function claimVoiceCall(
  db: DbClient,
  input: {
    userId: number
    organizationId: SpaceId
    chatId: string | null
    model: Pick<VoiceChatModel, 'id' | 'gateway'> & {
      provider: VoiceCallProviderId
    }
    voice: string
    /** Whose key opens the session. A chained call has no single key. */
    keyOwnerType?: KeyOwner['type']
  },
): Promise<VoiceCallRow | undefined> {
  return await db.insert(schema.voiceCalls)
    .values({
      userId: input.userId,
      organizationId: input.organizationId,
      ...(input.chatId ? { chatId: input.chatId } : {}),
      provider: input.model.provider,
      ...(input.model.gateway ? { gateway: input.model.gateway } : {}),
      model: input.model.id,
      voice: input.voice,
      ...(input.keyOwnerType ? { keyOwnerType: input.keyOwnerType } : {}),
      startedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning()
    .get()
}

/**
 * The costs of one call are one request in the usage of an organization. They
 * count for the owner of the key that opened the call, also when the keys
 * change while it runs (BES-816).
 */
async function recordVoiceCallCost(
  db: DbClient,
  call: VoiceCallRow,
  model: VoiceChatModel | null | undefined,
  { cost, requests }: { cost: number, requests: number },
): Promise<void> {
  if (!model || (cost <= 0 && requests === 0)) {
    return
  }

  await recordKeyUsage({
    scope: spaceKeyScope(call.userId, call.organizationId, 'voice-chat'),
    provider: getVoiceChatKeyProviderId(
      getVoiceChatRoute(model),
    ) as UsableKeyProviderId,
    model: model.id,
    cost,
    requests,
    ...(call.keyOwnerType ? { ownerType: call.keyOwnerType } : {}),
  }, db)
}

/**
 * Saves the provider session of a claimed call, with the minimum that the
 * provider bills from the first second, so a call that never reports its
 * seconds still has its cost. False when another start closed the claim in
 * the meantime; the caller then hangs up the session.
 */
export async function attachVoiceCallSession(
  db: DbClient,
  call: VoiceCallRow,
  providerSessionId: string | null,
): Promise<boolean> {
  const model = findVoiceChatModel(call.model)
  const cost = model
    ? computeVoiceCallCost(model.price, {
      activeSeconds: call.activeSeconds,
      standbySeconds: call.standbySeconds,
    })
    : 0
  const row = await db.update(schema.voiceCalls)
    .set({
      providerSessionId,
      startedAt: new Date(),
      ...(model ? { cost } : {}),
    })
    .where(and(
      eq(schema.voiceCalls.id, call.id),
      isNull(schema.voiceCalls.endedAt),
    ))
    .returning({ id: schema.voiceCalls.id })
    .get()

  if (!row) {
    return false
  }

  await recordVoiceCallCost(db, call, model, { cost, requests: 1 })

  return true
}

/** Deletes the claim of a call that never reached the provider. */
export async function deleteVoiceCallClaim(
  db: DbClient,
  call: VoiceCallRow,
): Promise<void> {
  await db.delete(schema.voiceCalls).where(and(
    eq(schema.voiceCalls.id, call.id),
    isNull(schema.voiceCalls.providerSessionId),
  ))
}

/**
 * Closes a call the user left open, in another tab or after a crash, so a
 * new one can start. Its seconds stay as last reported.
 */
export async function closeOpenVoiceCalls(
  db: DbClient,
  userId: number,
): Promise<VoiceCallRow[]> {
  return await db.update(schema.voiceCalls)
    .set({ endedAt: new Date(), endReason: 'replaced' })
    .where(and(
      eq(schema.voiceCalls.userId, userId),
      isNull(schema.voiceCalls.endedAt),
    ))
    .returning()
}

export async function findVoiceCall(
  db: DbClient,
  userId: number,
  callId: string,
): Promise<VoiceCallRow> {
  const call = safeDecodePublicId(callId) === null
    ? undefined
    : await db.query.voiceCalls.findFirst({
      where: { id: callId, userId, RAW: isInReachableSpace },
    })

  if (!call) {
    throw createError({
      message: 'Voice call not found',
      status: 404,
      code: 'voice-chat-call-not-found',
    })
  }

  return call
}

/**
 * A call without a live voice model has nothing at a provider to hang up. Each
 * of its requests asks here, so a call that another one replaced stops.
 */
export async function findRunningChainedCall(
  db: DbClient,
  userId: number,
  callId: string,
): Promise<VoiceCallRow> {
  const call = await findVoiceCall(db, userId, callId)

  if (call.endReason === 'replaced') {
    throw createError({
      message: 'You started another voice chat',
      status: 410,
      code: 'voice-chat-call-replaced',
      why: 'Only one voice chat can run at a time.',
      fix: 'Go on in the new one, or start again here.',
    })
  }

  if (call.provider !== 'chained' || call.endedAt) {
    throw createError({
      message: 'This voice chat has ended',
      status: 410,
      code: 'voice-chat-call-ended',
      fix: 'Start a new one.',
    })
  }

  return call
}

/**
 * The keys for one request of such a call. A call that has started goes on
 * when the member reaches their monthly limit, but only as long as a call can
 * last: one that the browser never closed stays open here.
 */
export function chainedCallKeyScope(
  call: Pick<VoiceCallRow, 'userId' | 'organizationId' | 'startedAt'>,
): KeyScope {
  const scope = spaceKeyScope(call.userId, call.organizationId, 'voice-chat')
  const seconds = (Date.now() - call.startedAt.getTime()) / 1_000

  return seconds <= VOICE_CHAT_MAX_CALL_SECONDS + LAST_TURN_SECONDS
    ? withoutKeyLimit(scope)
    : scope
}

/**
 * Stores the seconds and tokens the browser reports, and the end of the call
 * with `endReason`. The cost comes from the catalog price, never from the
 * browser. A later report never lowers a count or changes how a call ended.
 * A call without a voice model keeps the cost that its requests have added.
 * The cost from before is read in the same batch, so two reports at once
 * never count the same seconds twice in the usage of an organization.
 */
export async function saveVoiceCallUsage(
  db: DbClient,
  call: VoiceCallRow,
  reported: VoiceCallUsage,
  endReason: VoiceChatEndReason | null = null,
): Promise<VoiceCallUsageResponse> {
  const now = new Date()
  const until = call.endedAt ?? now
  const elapsedSeconds = (until.getTime() - call.startedAt.getTime()) / 1_000
    + CLOCK_SLACK_SECONDS
  const seconds = clampVoiceCallSeconds(call, reported, elapsedSeconds)
  const tokens = mergeVoiceCallTokens(call.usage, reported.tokens)
  const model = findVoiceChatModel(call.model)
  const cost = model
    ? computeVoiceCallCost(model.price, {
      ...seconds,
      ...(tokens ? { tokens } : {}),
    })
    : call.cost
  const isEnding = endReason !== null && !call.endedAt

  const update = db.update(schema.voiceCalls)
    .set({
      ...seconds,
      ...(tokens ? { usage: tokens } : {}),
      ...(model
        ? { cost: sql`max(${schema.voiceCalls.cost}, ${cost})` }
        : {}),
      ...(isEnding ? { endedAt: now, endReason } : {}),
    })
    .where(and(
      eq(schema.voiceCalls.id, call.id),
      eq(schema.voiceCalls.userId, call.userId),
      ...(isEnding || call.endedAt
        ? []
        : [isNull(schema.voiceCalls.endedAt)]),
    ))
    .returning({ id: schema.voiceCalls.id })
  const [previous, updated] = await db.batch([
    db.select({ cost: schema.voiceCalls.cost })
      .from(schema.voiceCalls)
      .where(eq(schema.voiceCalls.id, call.id)),
    update,
  ])

  if (updated.length > 0) {
    await recordVoiceCallCost(db, call, model, {
      cost: cost - (previous[0]?.cost ?? 0),
      requests: 0,
    })
  }

  return {
    ...seconds,
    cost,
    endReason: call.endReason ?? endReason,
  }
}

/**
 * Adds what one request of a call without a live voice model cost. Other
 * calls, and calls of other users, stay as they are.
 */
export async function addVoiceCallCost(
  db: DbClient,
  userId: number,
  callId: string,
  cost: number,
): Promise<void> {
  if (safeDecodePublicId(callId) === null) {
    return
  }

  await db.update(schema.voiceCalls)
    .set({ cost: sql`${schema.voiceCalls.cost} + ${cost}` })
    .where(and(
      eq(schema.voiceCalls.id, callId),
      eq(schema.voiceCalls.userId, userId),
      eq(schema.voiceCalls.model, CHAINED_VOICE_CHAT_ID),
    ))
}

/**
 * Best effort: asks the provider to end the session of a closed call, so a
 * lost tab stops costing the user money. It uses a key of the owner whose key
 * opened the call, because another account does not know the session
 * (BES-816). Never throws.
 */
export async function hangUpVoiceCall(
  call: Pick<
    VoiceCallRow,
    | 'userId'
    | 'organizationId'
    | 'provider'
    | 'gateway'
    | 'providerSessionId'
    | 'keyOwnerType'
  >,
  logger: LoggerLike,
): Promise<void> {
  if (
    !call.providerSessionId
    || call.gateway
    || call.provider === 'chained'
  ) {
    return
  }

  try {
    const apiKey = await readApiKeyToEndWork({
      userId: call.userId,
      organizationId: call.organizationId,
      provider: call.provider,
      ownerType: call.keyOwnerType ?? undefined,
    })

    if (!apiKey) {
      return
    }

    const wasOpen = await hangUpVoiceSession(call.provider, {
      apiKey,
      sessionId: call.providerSessionId,
    })

    if (wasOpen === null) {
      return
    }

    logger.set({
      attributes: {
        voiceChatHangUp: { outcome: wasOpen ? 'ended' : 'not-found' },
      },
    })
  } catch (exception) {
    logger.set({
      attributes: {
        voiceChatHangUp: {
          errorCode: exception instanceof VoiceChatProviderError
            ? `provider-${exception.status}`
            : 'request-failed',
        },
      },
    })
  }
}

/**
 * Deletes the calls of deleted chats. Called by the chat deletion hooks. One
 * that is still open is hung up, because nobody can count it any more.
 */
export async function deleteVoiceCallsForChats(
  db: DbClient,
  userId: number,
  chatIds: readonly string[],
  logger: LoggerLike,
): Promise<void> {
  for (let start = 0; start < chatIds.length; start += CHAT_ID_BATCH) {
    const batch = chatIds.slice(start, start + CHAT_ID_BATCH)

    const calls = await db.delete(schema.voiceCalls)
      .where(and(
        eq(schema.voiceCalls.userId, userId),
        inArray(schema.voiceCalls.chatId, batch),
      ))
      .returning()

    for (const call of calls) {
      if (!call.endedAt) {
        await hangUpVoiceCall(call, logger)
      }
    }
  }
}

export async function deleteVoiceCallsForUser(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db.delete(schema.voiceCalls)
    .where(eq(schema.voiceCalls.userId, userId))
}
