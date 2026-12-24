import type { BesidkaToolContext } from '~~/server/utils/besidka-tools/types'
import type { McpSkillContext } from '~~/server/utils/mcp/private/skills'
import { resolveMcpSiteUrl } from '~~/server/utils/mcp/auth'

export function buildMcpSkillContext(
  context: BesidkaToolContext,
): McpSkillContext {
  return {
    db: context.db,
    kv: useKV(),
    bucket: useFileStorage(),
    userId: context.userId,
    clientId: context.clientId,
    logger: context.logger,
    siteUrl: context.siteUrl ?? resolveMcpSiteUrl(),
    acceptsUpdate: context.isApprovedInFull === true,
    isGoogleDerived: context.isGoogleDerived,
  }
}
