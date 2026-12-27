import type { z } from 'zod'
import type { McpResourceScope } from '#shared/utils/mcp-oauth-scopes'
import type { BesidkaToolPermissionTier } from '#shared/utils/besidka-tool-permissions'
import type { FeatureKey } from '#shared/utils/features/registry'
import type { ToolAccess } from '#shared/utils/tool-approval-policy'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { GoogleContentAccess } from '~~/server/utils/google/data-guard'
import type { McpPrivateToolName } from '~~/server/utils/mcp/tool-scopes'
import type { SpaceId } from '~~/server/utils/spaces/filters'

export type BesidkaToolLogValue = string | number | boolean

export type BesidkaToolAccess = ToolAccess

export type BesidkaToolTier = BesidkaToolPermissionTier

export type BesidkaToolChatExposure
  = | { expose: true, tier: BesidkaToolTier }
    | { excluded: string }

export interface BesidkaToolAnnotations {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

/**
 * The user's answer to a question an earlier run of the same call asked, as
 * the client passed it on. `declined` is an explicit no, `unanswered` a
 * closed question, and `invalid` an answer whose signed state is missing,
 * expired or belongs to another call.
 */
export type BesidkaToolAnswer
  = | { status: 'accepted' | 'declined' | 'unanswered', data: unknown }
    | { status: 'invalid' }

export interface BesidkaToolQuestionInput {
  message: string
  title: string
  yes: string
  no: string
  /** Comes back with the answer, signed. The client can read it. */
  data: unknown
}

export interface BesidkaToolQuestion {
  /** Whether the app that made this call can show a question. */
  canAsk: boolean
  answer: BesidkaToolAnswer | null
  /** The result to return from the tool, so the app asks the user. */
  ask: (question: BesidkaToolQuestionInput) => Promise<unknown>
}

export interface BesidkaToolContext {
  userId: number
  /**
   * The space that the call works in: the one of the chat, and always the
   * personal space (null) over MCP.
   */
  spaceId: SpaceId
  clientId: string
  scopes: readonly string[]
  currentChatSlug?: string
  /** The site the user is on, for links in results (PR previews differ). */
  siteUrl?: string
  db: ReturnType<typeof useDb>
  logger: LoggerLike
  log: (fields: Record<string, BesidkaToolLogValue>) => void
  googleContent?: GoogleContentAccess
  isGoogleDerived?: () => boolean
  onGoogleDerivedRead?: () => void
  /**
   * Set by a chat only: the user approved this very call on its card, and
   * the card showed everything the call saves. Never true over MCP, or for a
   * call that ran without a card.
   */
  isApprovedInFull?: boolean
  /** Set only over MCP, for a client on specification 2026-07-28. */
  question?: BesidkaToolQuestion
}

export interface BesidkaToolDefinition {
  name: McpPrivateToolName
  title: string
  description: string
  chatDescription?: string
  inputSchema?: z.ZodRawShape
  annotations: BesidkaToolAnnotations
  access: BesidkaToolAccess
  chat: BesidkaToolChatExposure
  /**
   * A feature flag the tool belongs to. While it is off for a user, chats,
   * the tool permission list and approvals treat the tool as absent
   * (Blocked); MCP keeps it in `tools/list` and the handler refuses.
   */
  feature?: FeatureKey
  summarize?: (input: never) => string
  handler: (input: never, context: BesidkaToolContext) => Promise<unknown>
}

export interface BesidkaTool extends BesidkaToolDefinition {
  mcpScope: McpResourceScope
}
