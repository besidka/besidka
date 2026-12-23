import type { McpResolvedConfig } from '~~/server/utils/mcp/modern-handler'

/**
 * Keeps what the toolkit resolved for a request, so the transport can serve
 * the same tools to clients on MCP specification 2026-07-28.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('mcp:config:resolved', ({ config, event }) => {
    event.context.mcpConfig = config as unknown as McpResolvedConfig
  })
})
