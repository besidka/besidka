import type { BesidkaToolContext } from '~~/server/utils/besidka-tools/types'
import type { McpSkillContext } from '~~/server/utils/mcp/private/skills'
import { resolveBesidkaToolSiteUrl } from '~~/server/utils/besidka-tools/site-url'

export function buildMcpSkillContext(
  context: BesidkaToolContext,
): McpSkillContext {
  return {
    db: context.db,
    kv: useKV(),
    bucket: useFileStorage(),
    userId: context.userId,
    spaceId: context.spaceId,
    clientId: context.clientId,
    logger: context.logger,
    siteUrl: resolveBesidkaToolSiteUrl(context),
    acceptsUpdate: context.isApprovedInFull === true,
    isGoogleDerived: context.isGoogleDerived,
  }
}
