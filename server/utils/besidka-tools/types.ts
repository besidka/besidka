import type { z } from 'zod'
import type { McpResourceScope } from '#shared/utils/mcp-oauth-scopes'
import type { BesidkaToolPermissionTier } from '#shared/utils/besidka-tool-permissions'
import type { FeatureKey } from '#shared/utils/features/registry'
import type { ToolAccess } from '#shared/utils/tool-approval-policy'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { GoogleContentAccess } from '~~/server/utils/google/data-guard'
import type { McpPrivateToolName } from '~~/server/utils/mcp/tool-scopes'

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

export interface BesidkaToolContext {
  userId: number
  clientId: string
  scopes: readonly string[]
  currentChatSlug?: string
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
