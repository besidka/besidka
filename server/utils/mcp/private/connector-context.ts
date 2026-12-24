import type { McpPrivateToolContext } from '~~/server/utils/mcp/private-tool'
import type { McpConnectorContext } from '~~/server/utils/mcp/private/connectors'
import { resolveBesidkaToolSiteUrl } from '~~/server/utils/besidka-tools/site-url'

export function buildMcpConnectorContext(
  context: McpPrivateToolContext,
): McpConnectorContext {
  return {
    db: context.db,
    kv: useKV(),
    userId: context.userId,
    clientId: context.clientId,
    logger: context.logger,
    siteUrl: resolveBesidkaToolSiteUrl(context),
  }
}
