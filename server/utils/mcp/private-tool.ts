import type { RequestEvent } from 'nuxt/server'
import type {
  BesidkaToolContext,
  BesidkaToolLogValue,
} from '~~/server/utils/besidka-tools/types'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveMcpSiteUrl } from '~~/server/utils/mcp/auth'
import {
  assertMcpToolAuthorized,
  enforceMcpToolRateLimit,
  requireMcpLegalConsent,
} from '~~/server/utils/mcp/private-access'
import {
  isMcpQuestionResult,
  readMcpQuestion,
} from '~~/server/utils/mcp/question'
import { toJsonToolResult } from '~~/server/utils/mcp/result'
import { withSafeToolErrors } from '~~/server/utils/mcp/safe-tool'
import type { McpPrivateToolName } from '~~/server/utils/mcp/tool-scopes'
import { assertMcpFeatureAdmin } from '~~/server/utils/mcp/private/features'
import {
  isMcpAdminTool,
  isMcpWriteTool,
} from '~~/server/utils/mcp/tool-scopes'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'

export type McpLogValue = BesidkaToolLogValue

export type McpPrivateToolContext = BesidkaToolContext

/**
 * Wraps a private MCP tool: the token and scope the request guard verified,
 * the per-user call limits, the legal-consent gate, id-only logging under
 * the toolkit's `mcp` wide-event key, compact JSON output and the
 * safe-error wrapper. Content is never logged. A tool may answer with a
 * question for the user (`context.question`), which passes through as it is.
 */
export function withMcpPrivateTool<Args>(
  toolName: McpPrivateToolName,
  handler: (args: Args, context: McpPrivateToolContext) => Promise<unknown>,
) {
  return withSafeToolErrors(async (args: Args, request?: unknown) => {
    const event = useEvent()
    const logger = useRequestLogger(event)
    const auth = assertMcpToolAuthorized(event.context.mcpAuth, toolName)
    const log = (fields: Record<string, McpLogValue>) => {
      logger.set({ mcp: fields })
    }

    log({
      user_id: auth.userId,
      client_id: auth.clientId,
      tool_kind: isMcpWriteTool(toolName) ? 'write' : 'read',
    })

    await enforceMcpToolRateLimit(auth.userId, toolName)

    const db = useDb()

    await requireMcpLegalConsent(auth.userId, resolveMcpSiteUrl(), db)

    if (isMcpAdminTool(toolName)) {
      await assertMcpFeatureAdmin(db, auth.userId)
    }

    const question = await readMcpQuestion({
      request,
      toolName,
      toolArguments: args,
      userId: auth.userId,
      clientId: auth.clientId,
    })
    const result = await handler(args, {
      userId: auth.userId,
      spaceId: null,
      clientId: auth.clientId,
      scopes: auth.scopes,
      get siteUrl() {
        return resolveRequestPublicOrigin(event as unknown as RequestEvent)
      },
      db,
      logger,
      log,
      question,
    })

    if (isMcpQuestionResult(result)) {
      return result
    }

    return toJsonToolResult(result)
  }, toolName)
}
