import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  TEST_MCP_AUTH,
  loadMcpTool,
  parseToolPayload,
} from '../../../../setup/helpers/mcp-tool'

const mocks = vi.hoisted(() => {
  return {
    logger: { set: vi.fn(), error: vi.fn() },
    enforceMcpToolRateLimit: vi.fn(),
    requireMcpLegalConsent: vi.fn(),
    sendFeedbackFromTool: vi.fn(),
  }
})

vi.mock('nitropack/runtime', () => {
  return {
    defineCachedFunction: vi.fn(),
    useNitroApp: vi.fn(),
    useStorage: vi.fn(),
  }
})

vi.mock('~~/server/utils/logging/request-logger', () => {
  return { useRequestLogger: () => mocks.logger }
})

vi.mock('~~/server/utils/mcp/auth', () => {
  return { resolveMcpSiteUrl: () => 'https://besidka.com' }
})

vi.mock('~~/server/utils/mcp/private-access', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/mcp/private-access')
  >()

  return {
    ...original,
    enforceMcpToolRateLimit: mocks.enforceMcpToolRateLimit,
    requireMcpLegalConsent: mocks.requireMcpLegalConsent,
  }
})

vi.mock('~~/server/utils/feedback/tool', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/feedback/tool')
  >()

  return { ...original, sendFeedbackFromTool: mocks.sendFeedbackFromTool }
})

const AUTH = { ...TEST_MCP_AUTH, scopes: ['feedback:write'] }

function loadTool(context: Record<string, unknown>) {
  vi.stubGlobal('useKV', () => ({ marker: 'kv' }))

  return loadMcpTool(
    () => import('~~/server/mcp/tools/send-feedback'),
    context,
  )
}

describe('send_feedback tool over MCP', () => {
  beforeEach(() => {
    mocks.sendFeedbackFromTool.mockReset().mockResolvedValue({
      sent: true,
      reference: 'fb_abc',
      receiptEmailed: true,
    })
  })

  it('declares an open-world write tool under feedback:write', async () => {
    const tool = await loadTool({ mcpAuth: AUTH })

    expect(tool.name).toBe('send_feedback')
    expect(tool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    })
  })

  it('sends the text and stars through the shared helper', async () => {
    const tool = await loadTool({ mcpAuth: AUTH })
    const payload = parseToolPayload(await tool.handler({
      message: 'Love the side panel',
      rating: 5,
    }))

    expect(mocks.sendFeedbackFromTool).toHaveBeenCalledWith(
      expect.objectContaining({
        db: { marker: 'db' },
        kv: { marker: 'kv' },
        userId: 42,
        message: 'Love the side panel',
        rating: 5,
        siteUrl: 'https://besidka.com',
      }),
    )
    expect(payload).toEqual({
      sent: true,
      reference: 'fb_abc',
      receiptEmailed: true,
    })
  })

  it('refuses a token without feedback:write', async () => {
    const tool = await loadTool({
      mcpAuth: { ...AUTH, scopes: ['settings:write'] },
    })

    await expect(tool.handler({ rating: 4 })).rejects.toMatchObject({
      status: 403,
    })
    expect(mocks.sendFeedbackFromTool).not.toHaveBeenCalled()
  })
})

describe('send_feedback summary', () => {
  it('names the stars and the message', async () => {
    const { summarizeSendFeedback } = await import(
      '~~/server/utils/besidka-tools/tools/send-feedback'
    )

    expect(summarizeSendFeedback({ rating: 2, message: 'Broken' }))
      .toBe('Send feedback to Besidka: 2 of 5 stars, with a message')
    expect(summarizeSendFeedback({ message: 'Hello' }))
      .toBe('Send feedback to Besidka: a message')
    expect(summarizeSendFeedback({ rating: 5 }))
      .toBe('Send feedback to Besidka: 5 of 5 stars')
  })
})

describe('send_feedback in a chat', () => {
  it('previews the exact text and refuses in a Google chat', async () => {
    const {
      GOOGLE_FEEDBACK_REFUSED_MESSAGE,
      GOOGLE_SPREADING_BESIDKA_TOOLS,
      getGoogleSpreadRefusedMessage,
      previewBesidkaToolCall,
    } = await import('~~/server/utils/besidka-tools/chat-adapter')

    expect(previewBesidkaToolCall('send_feedback', {
      message: 'Exact words',
      rating: 3,
    })).toBe('Exact words')
    expect(GOOGLE_SPREADING_BESIDKA_TOOLS.has('send_feedback')).toBe(true)
    expect(getGoogleSpreadRefusedMessage('send_feedback'))
      .toBe(GOOGLE_FEEDBACK_REFUSED_MESSAGE)
  })
})
