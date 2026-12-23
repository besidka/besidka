import { McpServer, createMcpHandler } from '@modelcontextprotocol/server'
import type {
  CallToolResult,
  Icon,
  InputRequiredResult,
  McpHttpHandler,
  ServerContext,
  ToolAnnotations,
} from '@modelcontextprotocol/server'
import { z } from 'zod'
import { isMcpQuestionResult } from '~~/server/utils/mcp/question'

export interface McpToolEntry {
  name?: string
  title?: string
  description?: string
  inputSchema?: z.ZodRawShape
  annotations?: ToolAnnotations
  handler: (...args: never[]) => unknown
}

/**
 * What the toolkit resolved for one request: the tools after its own
 * filters, and the identity of the server.
 */
export interface McpResolvedConfig {
  name: string
  version: string
  description?: string
  instructions?: string
  icons?: Icon[]
  tools: McpToolEntry[]
}

/** The toolkit's own result shaping, so both paths answer the same. */
export interface McpResultShaping {
  normalizeToolResult: (result: unknown) => CallToolResult
  normalizeErrorToResult: (exception: unknown) => CallToolResult
}

export interface McpToolCallReport {
  name: string
  result: CallToolResult | InputRequiredResult
  durationMs: number
}

interface McpModernHandlerOptions {
  config: McpResolvedConfig
  shaping: McpResultShaping
  onToolCalled: (call: McpToolCallReport) => Promise<unknown>
  onError: (exception: Error) => void
}

type AnyToolHandler = (...args: unknown[]) => unknown

function registerTool(
  server: McpServer,
  tool: McpToolEntry & { name: string },
  options: McpModernHandlerOptions,
): void {
  const { shaping, onToolCalled } = options
  const handler = tool.handler as unknown as AnyToolHandler
  const run = async (...args: unknown[]) => {
    const startedAt = performance.now()
    let result: CallToolResult | InputRequiredResult

    try {
      const output = await handler(...args)

      result = isMcpQuestionResult(output)
        ? output
        : shaping.normalizeToolResult(output)
    } catch (exception) {
      result = shaping.normalizeErrorToResult(exception)
    }

    await onToolCalled({
      name: tool.name,
      result,
      durationMs: performance.now() - startedAt,
    })

    return result
  }
  const definition = {
    title: tool.title,
    description: tool.description,
    annotations: tool.annotations,
  }

  if (!tool.inputSchema) {
    server.registerTool(
      tool.name,
      definition,
      async (context: ServerContext) => await run(context),
    )

    return
  }

  server.registerTool(
    tool.name,
    { ...definition, inputSchema: z.object(tool.inputSchema) },
    async (input: unknown, context: ServerContext) => {
      return await run(input, context)
    },
  )
}

function createModernServer(options: McpModernHandlerOptions): McpServer {
  const { config } = options
  const server = new McpServer({
    name: config.name,
    version: config.version,
    description: config.description,
    icons: config.icons,
  }, {
    instructions: config.instructions,
    capabilities: { tools: { listChanged: false } },
  })

  for (const tool of config.tools) {
    if (!tool.name) {
      continue
    }

    registerTool(server, { ...tool, name: tool.name }, options)
  }

  return server
}

/**
 * Serves one request of MCP specification 2026-07-28 with the same tools as
 * the older versions. The server keeps nothing between requests, so it offers
 * no change notifications and refuses subscriptions. The SDK's logger only
 * repeats remarks about these options on every request, so it stays silent.
 */
export function createModernMcpHandler(
  options: McpModernHandlerOptions,
): McpHttpHandler {
  return createMcpHandler(() => createModernServer(options), {
    legacy: 'reject',
    responseMode: 'json',
    maxSubscriptions: 0,
    onerror: options.onError,
    logger: { debug: () => {}, warn: () => {} },
  })
}
