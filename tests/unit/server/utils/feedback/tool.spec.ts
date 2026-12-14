import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return {
    submitFeedback: vi.fn(),
    resolveFeedbackAccountName: vi.fn(),
    loadFeatureRules: vi.fn(),
    loadUserFeatureState: vi.fn(),
    evaluateFeature: vi.fn(),
    isFeatureActive: vi.fn(),
    clientRows: [] as Array<{ name: string }>,
  }
})

vi.mock('~~/server/utils/feedback/submit', () => {
  return {
    submitFeedback: mocks.submitFeedback,
    resolveFeedbackAccountName: mocks.resolveFeedbackAccountName,
  }
})

vi.mock('~~/server/utils/features/evaluate', () => {
  return {
    loadFeatureRules: mocks.loadFeatureRules,
    loadUserFeatureState: mocks.loadUserFeatureState,
    evaluateFeature: mocks.evaluateFeature,
    isFeatureActive: mocks.isFeatureActive,
    getFeatureEvaluationConfig: () => {
      return {}
    },
  }
})

const db = {
  select: () => {
    return {
      from: () => {
        return {
          where: () => {
            return {
              limit: async () => {
                return mocks.clientRows
              },
            }
          },
        }
      },
    }
  },
}

const logger = { set: vi.fn() }

async function send(values: Record<string, unknown> = {}) {
  const { sendFeedbackFromTool } = await import(
    '~~/server/utils/feedback/tool'
  )

  return await sendFeedbackFromTool({
    db: db as never,
    kv: {} as never,
    userId: 7,
    clientId: 'client-abc',
    message: 'The export button does nothing',
    rating: 2,
    siteUrl: 'https://besidka.com',
    logger,
    ...values,
  })
}

describe('sendFeedbackFromTool', () => {
  beforeEach(() => {
    vi.resetModules()
    Object.values(mocks).forEach((mock) => {
      if (typeof mock === 'function') {
        mock.mockReset()
      }
    })
    mocks.clientRows = [{ name: 'Claude Desktop' }]
    mocks.loadFeatureRules.mockResolvedValue([])
    mocks.loadUserFeatureState.mockResolvedValue({})
    mocks.evaluateFeature.mockResolvedValue({ enabled: true })
    mocks.isFeatureActive.mockReturnValue(true)
    mocks.resolveFeedbackAccountName.mockResolvedValue('Dana')
    mocks.submitFeedback.mockResolvedValue({
      reference: 'fb_abc',
      receiptSent: true,
    })
  })

  it('refuses while the feedback flag is closed for the account', async () => {
    mocks.isFeatureActive.mockReturnValue(false)

    await expect(send()).rejects.toMatchObject({
      status: 404,
      message: 'Sending feedback is not available for this account yet.',
    })
    expect(mocks.submitFeedback).not.toHaveBeenCalled()
  })

  it('sends MCP feedback with the app name and the account name', async () => {
    const result = await send()

    expect(result).toEqual({
      sent: true,
      reference: 'fb_abc',
      receiptEmailed: true,
    })
    expect(mocks.submitFeedback).toHaveBeenCalledWith(expect.objectContaining({
      userId: 7,
      channel: 'mcp',
      clientId: 'client-abc',
      clientName: 'Claude Desktop',
      name: 'Dana',
      rating: 2,
      message: 'The export button does nothing',
      siteUrl: 'https://besidka.com',
    }))
  })

  it('labels a chat call as the chat tool, without a client id', async () => {
    await send({ clientId: 'besidka-chat' })

    expect(mocks.submitFeedback).toHaveBeenCalledWith(expect.objectContaining({
      channel: 'chat-tool',
      clientId: null,
      clientName: null,
    }))
  })

  it('passes a rating alone with an empty message', async () => {
    await send({ message: undefined, rating: 5 })

    expect(mocks.submitFeedback).toHaveBeenCalledWith(expect.objectContaining({
      rating: 5,
      message: '',
    }))
  })

  it('folds the fix of a refused limit into the message', async () => {
    const { createError } = await import('evlog')

    mocks.submitFeedback.mockRejectedValue(createError({
      message: 'You sent feedback less than a minute ago.',
      status: 429,
      why: 'Feedback can be sent once a minute',
      fix: 'Try again in 40 seconds',
    }))

    await expect(send()).rejects.toMatchObject({
      status: 429,
      message: 'You sent feedback less than a minute ago. Feedback can be '
        + 'sent once a minute. Try again in 40 seconds.',
    })
  })

  it('uses the same chat client id as the chat adapter', async () => {
    const { FEEDBACK_TOOL_CHAT_CLIENT_ID } = await import(
      '~~/server/utils/feedback/tool'
    )
    const { BESIDKA_CHAT_CLIENT_ID } = await import(
      '~~/server/utils/besidka-tools/chat-adapter'
    )

    expect(FEEDBACK_TOOL_CHAT_CLIENT_ID).toBe(BESIDKA_CHAT_CLIENT_ID)
  })
})
