import { createError } from 'evlog'
import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { BESIDKA_CHAT_CLIENT_ID } from '#shared/utils/besidka-chat-client'
import { FEEDBACK_FLAG } from '#shared/utils/feedback'
import type { FeedbackChannel } from '#shared/utils/feedback'
import {
  evaluateFeature,
  getFeatureEvaluationConfig,
  isFeatureActive,
  loadFeatureRules,
  loadUserFeatureState,
} from '~~/server/utils/features/evaluate'
import type { FeatureKv } from '~~/server/utils/features/evaluate'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  resolveFeedbackAccountName,
  submitFeedback,
} from '~~/server/utils/feedback/submit'
import { readable } from '~~/server/utils/mcp/readable-error'

export const FEEDBACK_TOOL_UNAVAILABLE_MESSAGE = 'Sending feedback is not '
  + 'available for this account yet.'

type DbClient = ReturnType<typeof useDb>

export interface SendFeedbackFromToolInput {
  db: DbClient
  kv: FeatureKv
  userId: number
  clientId: string
  message: string | undefined
  rating: number | undefined
  siteUrl: string
  logger: LoggerLike
}

export interface SendFeedbackFromToolResult {
  sent: true
  reference: string
  receiptEmailed: boolean
}

export function resolveFeedbackToolChannel(clientId: string): FeedbackChannel {
  return clientId === BESIDKA_CHAT_CLIENT_ID ? 'chat-tool' : 'mcp'
}

async function isFeedbackAvailable(
  input: Pick<SendFeedbackFromToolInput, 'db' | 'kv' | 'userId' | 'logger'>,
): Promise<boolean> {
  const [rules, userState] = await Promise.all([
    loadFeatureRules(input.kv, input.db, input.logger),
    loadUserFeatureState(input.db, input.userId),
  ])
  const resolution = await evaluateFeature(FEEDBACK_FLAG, {
    rules,
    userState,
    config: getFeatureEvaluationConfig(),
  })

  return isFeatureActive(FEEDBACK_FLAG, resolution, userState, null)
}

async function findClientName(
  db: DbClient,
  clientId: string,
): Promise<string | null> {
  const [client] = await db
    .select({ name: schema.oauthClients.name })
    .from(schema.oauthClients)
    .where(eq(schema.oauthClients.clientId, clientId))
    .limit(1)

  return client?.name ?? null
}

/**
 * The `send_feedback` tool for MCP clients and chats: text and stars only,
 * always linked to the account and named with the account name. The flag is
 * checked here, not with the toolkit's `enabled` guard, so the tool stays in
 * an anonymous `tools/list`. Limits, validation and emails are the web
 * form's, through `submitFeedback`; refusals carry their reason and fix in
 * the message, because an MCP client prints only the message.
 */
export async function sendFeedbackFromTool(
  input: SendFeedbackFromToolInput,
): Promise<SendFeedbackFromToolResult> {
  if (!await isFeedbackAvailable(input)) {
    throw createError({
      message: FEEDBACK_TOOL_UNAVAILABLE_MESSAGE,
      status: 404,
      why: 'feature_unavailable',
    })
  }

  const channel = resolveFeedbackToolChannel(input.clientId)
  const [name, clientName] = await Promise.all([
    resolveFeedbackAccountName(input.db, input.userId),
    channel === 'mcp'
      ? findClientName(input.db, input.clientId)
      : Promise.resolve(null),
  ])
  const result = await readable(() => {
    return submitFeedback({
      db: input.db,
      userId: input.userId,
      channel,
      clientId: channel === 'mcp' ? input.clientId : null,
      clientName,
      rating: input.rating ?? null,
      message: input.message ?? '',
      name,
      siteUrl: input.siteUrl,
      logger: input.logger,
    })
  })

  return {
    sent: true,
    reference: result.reference,
    receiptEmailed: result.receiptSent,
  }
}
