import type { BesidkaToolContext } from '~~/server/utils/besidka-tools/types'
import { resolveMcpSiteUrl } from '~~/server/utils/mcp/auth'

/**
 * The site to put in links a Besidka tool returns: the host the user is on
 * when the caller knows it, else the configured base URL. Links only. The MCP
 * resource, audience and legal consent stay on `resolveMcpSiteUrl()`.
 */
export function resolveBesidkaToolSiteUrl(
  context: Pick<BesidkaToolContext, 'siteUrl'>,
): string {
  return context.siteUrl || resolveMcpSiteUrl()
}
