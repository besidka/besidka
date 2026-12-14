import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return {
    order: [] as string[],
    session: { user: { id: '7' } } as { user: { id: string } } | null,
    featureOn: true,
    earlyLimit: null as { code: string, retryAfter: number } | null,
    submitFeedback: vi.fn(),
    readFeedbackForm: vi.fn(),
    assertFeedbackTurnstile: vi.fn(),
    logger: { set: vi.fn() },
  }
})

vi.mock('nuxt/server', () => {
  return {
    defineEventHandler: (handler: unknown) => handler,
  }
})

vi.mock('~~/server/utils/cross-site-guard', () => {
  return {
    assertNotCrossSiteRequest: () => {
      mocks.order.push('cross-site')
    },
  }
})

vi.mock('~~/server/utils/features/guards', () => {
  return {
    requireFeature: async (_event: unknown, flag: string) => {
      mocks.order.push(`feature:${flag}`)

      if (!mocks.featureOn) {
        throw Object.assign(new Error('Not found'), { status: 404 })
      }
    },
  }
})

vi.mock('~~/server/utils/logging/request-logger', () => {
  return { useRequestLogger: () => mocks.logger }
})

vi.mock('~~/server/utils/request-public-origin', () => {
  return { resolveRequestPublicOrigin: () => 'https://besidka.com' }
})

vi.mock('~~/server/utils/feedback/request', () => {
  return {
    assertFeedbackRequestLength: () => {
      mocks.order.push('length')
    },
    assertFeedbackTurnstile: async (...args: unknown[]) => {
      mocks.order.push('turnstile')

      return await mocks.assertFeedbackTurnstile(...args)
    },
    readFeedbackForm: async (...args: unknown[]) => {
      mocks.order.push('form')

      return await mocks.readFeedbackForm(...args)
    },
  }
})

vi.mock('~~/server/utils/feedback/submit', () => {
  return {
    findFeedbackLimit: async () => {
      mocks.order.push('early-limit')

      return mocks.earlyLimit
    },
    createFeedbackLimitError: (state: { retryAfter: number }) => {
      return Object.assign(new Error('Too many'), {
        status: 429,
        retryAfter: state.retryAfter,
      })
    },
    submitFeedback: async (...args: unknown[]) => {
      mocks.order.push('submit')

      return await mocks.submitFeedback(...args)
    },
  }
})

function createEvent() {
  return {
    req: new Request('https://besidka.com/api/v1/feedback', {
      method: 'POST',
    }),
    res: { headers: new Headers() },
  }
}

async function importHandler() {
  const module = await import('~~/server/api/v1/feedback/index.post')

  return module.default as unknown as (
    event: ReturnType<typeof createEvent>,
  ) => Promise<Record<string, unknown>>
}

async function caught(callback: () => Promise<unknown>): Promise<any> {
  try {
    await callback()
  } catch (exception) {
    return exception
  }

  throw new Error('Expected the call to throw')
}

describe('POST /api/v1/feedback', () => {
  beforeEach(() => {
    vi.resetModules()
    mocks.order.length = 0
    mocks.session = { user: { id: '7' } }
    mocks.featureOn = true
    mocks.earlyLimit = null
    mocks.submitFeedback.mockReset()
    mocks.readFeedbackForm.mockReset()
    mocks.assertFeedbackTurnstile.mockReset()
    mocks.readFeedbackForm.mockResolvedValue({
      channel: 'help',
      rating: 5,
      message: '',
      name: null,
      images: [],
      context: null,
      submissionKey: 'key-12345678',
    })
    mocks.submitFeedback.mockResolvedValue({
      reference: 'fb_abc',
      hasMessage: false,
      hasRating: true,
      receiptSent: false,
      imagesStored: 0,
      imagesFailed: 0,
      imagesDropped: 0,
      duplicate: false,
      retryAfter: 60,
    })
    vi.stubGlobal('useUserSession', async () => mocks.session)
    vi.stubGlobal('useUnauthorizedError', () => {
      return Object.assign(new Error('Unauthorized'), { status: 401 })
    })
    vi.stubGlobal('useDb', () => ({}))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('checks everything cheap before reading the body', async () => {
    const handler = await importHandler()
    const result = await handler(createEvent())

    expect(mocks.order).toEqual([
      'cross-site',
      'feature:feedback',
      'length',
      'early-limit',
      'turnstile',
      'form',
      'submit',
    ])
    expect(result).toMatchObject({ reference: 'fb_abc', retryAfter: 60 })
    expect(mocks.submitFeedback).toHaveBeenCalledWith(expect.objectContaining({
      userId: 7,
      channel: 'help',
      siteUrl: 'https://besidka.com',
    }))
  })

  it('refuses guests with 401', async () => {
    mocks.session = null

    const handler = await importHandler()
    const exception = await caught(() => handler(createEvent()))

    expect(exception.status).toBe(401)
    expect(mocks.order).not.toContain('form')
  })

  it('answers 404 while the flag is closed', async () => {
    mocks.featureOn = false

    const handler = await importHandler()
    const exception = await caught(() => handler(createEvent()))

    expect(exception.status).toBe(404)
    expect(mocks.order).not.toContain('turnstile')
  })

  it('refuses early with Retry-After, before Turnstile', async () => {
    mocks.earlyLimit = { code: 'feedback_rate_limited', retryAfter: 42 }

    const handler = await importHandler()
    const event = createEvent()
    const exception = await caught(() => handler(event))

    expect(exception.status).toBe(429)
    expect(event.res.headers.get('Retry-After')).toBe('42')
    expect(mocks.order).not.toContain('turnstile')
    expect(mocks.order).not.toContain('form')
  })

  it('sets Retry-After when the atomic insert refuses', async () => {
    mocks.submitFeedback.mockRejectedValueOnce(Object.assign(
      new Error('Too many'),
      { status: 429, retryAfter: 17 },
    ))

    const handler = await importHandler()
    const event = createEvent()
    const exception = await caught(() => handler(event))

    expect(exception.status).toBe(429)
    expect(event.res.headers.get('Retry-After')).toBe('17')
  })
})
