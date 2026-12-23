import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { RequestEvent } from 'nuxt/server'

const mocks = vi.hoisted(() => {
  return { logger: { set: vi.fn() } }
})

vi.mock('~~/server/utils/logging/request-logger', () => {
  return { useRequestLogger: () => mocks.logger }
})

const { createMcpTransport } = await import('~~/server/utils/mcp/transport')

const META = 'io.modelcontextprotocol'
const QUESTION = {
  resultType: 'input_required',
  inputRequests: {
    confirm: {
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: 'Use it?',
        requestedSchema: { type: 'object', properties: {} },
      },
    },
  },
  requestState: 'state',
}

const legacy = vi.fn(async () => new Response('legacy'))
const reportToolCall = vi.fn(async () => undefined)
const validateOrigin = vi.fn((): Response | null => null)
const echo = vi.fn(async (input: unknown, context: unknown) => {
  return { input, hasContext: Boolean(context) }
})

const transport = createMcpTransport({
  legacy,
  validateOrigin,
  security: {},
  toWebRequest: (event) => {
    return (event as unknown as { request: Request }).request
  },
  readBody: async (event) => {
    return (event as unknown as { body: unknown }).body
  },
  normalizeToolResult: (result) => {
    return { content: [{ type: 'text', text: JSON.stringify(result) }] }
  },
  normalizeErrorToResult: (exception) => {
    return {
      content: [{ type: 'text', text: (exception as Error).message }],
      isError: true,
    }
  },
  reportToolCall,
})

function createConfig() {
  return {
    name: 'Besidka',
    version: '9.9.9',
    instructions: 'Read me',
    tools: [
      {
        name: 'echo',
        title: 'Echo',
        description: 'Says it back',
        inputSchema: { text: z.string() },
        annotations: { readOnlyHint: true },
        handler: echo,
      },
      { name: 'ask', handler: async () => QUESTION },
      {
        name: 'fail',
        handler: async () => {
          throw new Error('No such skill')
        },
      },
    ],
  }
}

async function send(
  body: unknown,
  options: { method?: string, version?: string, config?: unknown } = {},
) {
  const method = options.method ?? 'POST'
  const rpc = body as { method?: string, params?: { name?: string } }
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'accept': 'application/json, text/event-stream',
    ...(options.version ? { 'mcp-protocol-version': options.version } : {}),
    ...(rpc?.method ? { 'mcp-method': rpc.method } : {}),
    ...(rpc?.params?.name ? { 'mcp-name': rpc.params.name } : {}),
  }
  const request = new Request('https://besidka.com/mcp', {
    method,
    headers,
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  })
  const event = {
    context: {
      mcpConfig: 'config' in options ? options.config : createConfig(),
    },
    request,
    body,
  } as unknown as RequestEvent
  const response = await transport(() => ({}), event)
  const text = await response.text()

  return {
    status: response.status,
    text,
    json: text.startsWith('{') ? JSON.parse(text) : null,
  }
}

function modern(method: string, params: Record<string, unknown> = {}) {
  return {
    jsonrpc: '2.0',
    id: 1,
    method,
    params: {
      ...params,
      _meta: {
        [`${META}/protocolVersion`]: '2026-07-28',
        [`${META}/clientInfo`]: { name: 'test', version: '1' },
        [`${META}/clientCapabilities`]: { elicitation: {} },
      },
    },
  }
}

const MODERN = { version: '2026-07-28' }

describe('MCP transport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    validateOrigin.mockReturnValue(null)
  })

  it.each([
    ['initialize', {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: { elicitation: {} },
        clientInfo: { name: 'test', version: '1' },
      },
    }, '2025-06-18'],
    ['tools/list', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, undefined],
    ['a notification', {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    }, '2025-11-25'],
    ['a batch', [modern('tools/list')], '2025-11-25'],
    ['a body that is not an object', 'text', undefined],
  ])('leaves %s of an older version to the toolkit', async (
    _name,
    body,
    version,
  ) => {
    const { text } = await send(body, { version })

    expect(text).toBe('legacy')
    expect(legacy).toHaveBeenCalledTimes(1)
  })

  it('leaves GET and a request without a config to the toolkit', async () => {
    expect((await send(null, { method: 'GET' })).text).toBe('legacy')
    expect((await send(modern('tools/list'), {
      ...MODERN,
      config: undefined,
    })).text).toBe('legacy')
  })

  it('answers server/discover without the toolkit', async () => {
    const { status, json } = await send(modern('server/discover'), MODERN)

    expect(status).toBe(200)
    expect(json.result).toMatchObject({
      supportedVersions: ['2026-07-28'],
      capabilities: { tools: { listChanged: false } },
      instructions: 'Read me',
    })
    expect(legacy).not.toHaveBeenCalled()
    expect(mocks.logger.set).toHaveBeenCalledWith({
      mcp: { protocol: '2026-07-28' },
    })
  })

  it('lists the tools the toolkit resolved', async () => {
    const { json } = await send(modern('tools/list'), MODERN)

    expect(json.result.tools.map((tool: { name: string }) => tool.name))
      .toEqual(['echo', 'ask', 'fail'])
    expect(json.result.tools[0]).toMatchObject({
      title: 'Echo',
      description: 'Says it back',
      annotations: { readOnlyHint: true },
      inputSchema: {
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
    })
  })

  it('runs a tool with its input and reports the call', async () => {
    const { json } = await send(modern('tools/call', {
      name: 'echo',
      arguments: { text: 'hi' },
    }), MODERN)

    expect(JSON.parse(json.result.content[0].text))
      .toEqual({ input: { text: 'hi' }, hasContext: true })
    expect(reportToolCall).toHaveBeenCalledWith(expect.objectContaining({
      name: 'echo',
      durationMs: expect.any(Number),
      event: expect.anything(),
    }))
  })

  it('refuses input that does not match the schema', async () => {
    const { json } = await send(modern('tools/call', {
      name: 'echo',
      arguments: { text: 1 },
    }), MODERN)

    expect(json.error ?? json.result.isError).toBeTruthy()
    expect(echo).not.toHaveBeenCalled()
  })

  it('passes a question through as it is', async () => {
    const { json } = await send(
      modern('tools/call', { name: 'ask', arguments: {} }),
      MODERN,
    )

    expect(json.result).toMatchObject(QUESTION)
  })

  it('answers a failed tool with the toolkit\'s error result', async () => {
    const { json } = await send(
      modern('tools/call', { name: 'fail', arguments: {} }),
      MODERN,
    )

    expect(json.result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'No such skill' }],
    })
  })

  it('applies the origin check of the toolkit', async () => {
    validateOrigin.mockReturnValue(new Response('{}', { status: 403 }))

    const { status } = await send(modern('tools/list'), MODERN)

    expect(status).toBe(403)
    expect(mocks.logger.set).not.toHaveBeenCalled()
  })

  it('refuses subscriptions', async () => {
    const { json } = await send(
      modern('subscriptions/listen', { notifications: {} }),
      MODERN,
    )

    expect(json.error).toBeTruthy()
  })
})
