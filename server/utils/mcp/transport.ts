import { isLegacyRequest } from '@modelcontextprotocol/server'
import type { RequestEvent } from 'nuxt/server'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { createModernMcpHandler } from '~~/server/utils/mcp/modern-handler'
import type {
  McpResolvedConfig,
  McpResultShaping,
  McpToolCallReport,
} from '~~/server/utils/mcp/modern-handler'

export const MCP_MODERN_PROTOCOL = '2026-07-28'

interface McpOriginSecurity {
  allowedOrigins?: '*' | string[]
}

interface McpTransportOptions extends McpResultShaping {
  /** The toolkit's own transport, for every version before 2026-07-28. */
  legacy: (
    createServer: () => unknown,
    event: RequestEvent,
  ) => Response | Promise<Response>
  validateOrigin: (
    event: RequestEvent,
    security: McpOriginSecurity,
  ) => Response | null
  security: McpOriginSecurity
  toWebRequest: (event: RequestEvent) => Request
  readBody: (event: RequestEvent) => Promise<unknown>
  reportToolCall: (
    call: McpToolCallReport & { event: RequestEvent },
  ) => Promise<unknown>
}

async function readMessage(
  event: RequestEvent,
  options: McpTransportOptions,
): Promise<object | null> {
  try {
    const body = await options.readBody(event)

    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? body
      : null
  } catch {
    return null
  }
}

/**
 * Sends a request of MCP specification 2026-07-28 to the newer SDK and every
 * other request, untouched, to the toolkit. A request belongs to the newer
 * specification only when it says so itself, so a client that knows only an
 * older version never notices the difference. The request guard has already
 * checked the token, the scopes and the size of the body for both.
 */
export function createMcpTransport(options: McpTransportOptions) {
  return async (
    createServer: () => unknown,
    event: RequestEvent,
  ): Promise<Response> => {
    const config = event.context.mcpConfig as McpResolvedConfig | undefined
    const request = options.toWebRequest(event)
    const message = config && request.method === 'POST'
      ? await readMessage(event, options)
      : null

    if (!config || !message || await isLegacyRequest(request, message)) {
      return await options.legacy(createServer, event)
    }

    const originError = options.validateOrigin(event, options.security)

    if (originError) {
      return originError
    }

    const logger = useRequestLogger(event)

    logger.set({ mcp: { protocol: MCP_MODERN_PROTOCOL } })

    const handler = createModernMcpHandler({
      config,
      shaping: options,
      onToolCalled: async (call) => {
        return await options.reportToolCall({ ...call, event })
      },
      onError: (exception) => {
        logger.set({
          attributes: { mcpTransportFailure: exceptionSummary(exception) },
        })
      },
    })

    return await handler.fetch(request, { parsedBody: message })
  }
}
