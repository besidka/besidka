import type { McpPrivateToolContext } from '~~/server/utils/mcp/private-tool'
import type { McpArtifactContext } from '~~/server/utils/mcp/private/artifacts'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import { resolveBesidkaToolSiteUrl } from '~~/server/utils/besidka-tools/site-url'

export function buildMcpArtifactContext(
  context: McpPrivateToolContext,
): McpArtifactContext {
  return {
    db: context.db,
    storage: useArtifactBlobStore(),
    kv: useKV(),
    userId: context.userId,
    spaceId: context.spaceId,
    clientId: context.clientId,
    logger: context.logger,
    siteUrl: resolveBesidkaToolSiteUrl(context),
    googleContent: context.googleContent,
    isGoogleDerived: context.isGoogleDerived,
    onGoogleDerivedRead: context.onGoogleDerivedRead,
  }
}
