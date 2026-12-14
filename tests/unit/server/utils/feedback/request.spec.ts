import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return {
    verifyTurnstileToken: vi.fn(),
    logger: { set: vi.fn() },
  }
})

vi.mock('~~/server/utils/turnstile', () => {
  return {
    TURNSTILE_MISCONFIGURED_CODE: 'turnstile-misconfigured',
    TURNSTILE_MISSING_RESPONSE_CODE: 'missing-input-response',
    verifyTurnstileToken: mocks.verifyTurnstileToken,
  }
})

const PNG = new Uint8Array([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
])

function createEvent(
  headers: Record<string, string>,
  body?: FormData,
) {
  const request = new Request('https://besidka.com/api/v1/feedback', {
    method: 'POST',
    headers,
    body,
  })

  return { req: request, res: { headers: new Headers() } } as never
}

function createForm(values: Record<string, string>): FormData {
  const form = new FormData()

  for (const [key, value] of Object.entries(values)) {
    form.set(key, value)
  }

  return form
}

async function importRequest() {
  return await import('~~/server/utils/feedback/request')
}

async function caught(callback: () => unknown): Promise<any> {
  try {
    await callback()
  } catch (exception) {
    return exception
  }

  throw new Error('Expected the call to throw')
}

describe('feedback request parsing', () => {
  beforeEach(() => {
    mocks.verifyTurnstileToken.mockReset()
    mocks.logger.set.mockReset()
  })

  it('reads ratings and refuses anything but 1 to 5', async () => {
    const { parseFeedbackRating } = await importRequest()

    expect(parseFeedbackRating('')).toBeNull()
    expect(parseFeedbackRating(' ')).toBeNull()
    expect(parseFeedbackRating('4')).toBe(4)
    expect((await caught(() => parseFeedbackRating('6'))).status).toBe(400)
    expect((await caught(() => parseFeedbackRating('2.5'))).status).toBe(400)
  })

  it('cleans the name and caps it', async () => {
    const { normalizeFeedbackName } = await importRequest()

    expect(normalizeFeedbackName('  Ada \n Lovelace\u0007 ')).toBe(
      'Ada Lovelace',
    )
    expect(normalizeFeedbackName('   ')).toBeNull()
    expect((await caught(() => normalizeFeedbackName('a'.repeat(81))))
      .status).toBe(400)
  })

  it('keeps only the four checked context fields', async () => {
    const { parseFeedbackContext } = await importRequest()

    expect(parseFeedbackContext(JSON.stringify({
      path: '/chats/:slug()',
      device: 'phone',
      standalone: true,
      build: 'abc-123',
      email: 'someone@example.com',
    }))).toEqual({
      path: '/chats/:slug()',
      device: 'phone',
      standalone: true,
      build: 'abc-123',
    })
    expect(parseFeedbackContext(JSON.stringify({
      path: 'https://evil.example/',
      device: 'fridge',
      build: '<script>',
    }))).toBeNull()
    expect(parseFeedbackContext('not json')).toBeNull()
    expect(parseFeedbackContext('[1,2]')).toBeNull()
    expect(parseFeedbackContext('x'.repeat(2000))).toBeNull()
  })

  it('needs a Content-Length and caps it', async () => {
    const { assertFeedbackRequestLength } = await importRequest()

    expect((await caught(() => {
      assertFeedbackRequestLength(createEvent({}))
    })).status).toBe(411)
    expect((await caught(() => {
      assertFeedbackRequestLength(createEvent({
        'content-length': String(50 * 1024 * 1024),
      }))
    })).status).toBe(413)
    expect(() => {
      assertFeedbackRequestLength(createEvent({ 'content-length': '1200' }))
    }).not.toThrow()
  })

  it('reads a valid form with a screenshot', async () => {
    const { readFeedbackForm } = await importRequest()
    const form = createForm({
      channel: 'help',
      rating: '2',
      message: '  The export button does nothing  ',
      name: 'Ada',
      submissionKey: 'abcdef12-3456',
      context: JSON.stringify({ path: '/help', device: 'desktop' }),
    })

    form.append('images', new File([PNG], 'shot.png', { type: 'image/png' }))

    const result = await readFeedbackForm(createEvent({}, form))

    expect(result).toMatchObject({
      channel: 'help',
      rating: 2,
      message: 'The export button does nothing',
      name: 'Ada',
      submissionKey: 'abcdef12-3456',
      context: { path: '/help', device: 'desktop' },
    })
    expect(result.images).toHaveLength(1)
    expect(result.images[0]!.type).toBe('image/png')
  })

  it('refuses tool channels, long text and bad keys in the web form', async () => {
    const { readFeedbackForm } = await importRequest()

    for (const values of [
      { channel: 'mcp', message: 'Hi' },
      { channel: 'help', message: 'a'.repeat(4001) },
      { channel: 'help', message: 'Hi', submissionKey: 'no spaces!' },
    ]) {
      const exception = await caught(() => {
        return readFeedbackForm(createEvent({}, createForm(values)))
      })

      expect(exception.status).toBe(400)
    }
  })

  it('refuses a file that is not an image', async () => {
    const { readFeedbackForm } = await importRequest()
    const form = createForm({ channel: 'help', message: 'Hi' })

    form.append('images', new File(['<svg/>'], 'a.png', {
      type: 'image/png',
    }))

    const exception = await caught(() => {
      return readFeedbackForm(createEvent({}, form))
    })

    expect(exception.status).toBeGreaterThanOrEqual(400)
    expect(exception.status).toBeLessThan(500)
  })

  it('maps Turnstile results to 503, 400 and 403', async () => {
    const { assertFeedbackTurnstile } = await importRequest()
    const cases = [
      { errorCodes: ['turnstile-misconfigured'], status: 503 },
      { errorCodes: ['missing-input-response'], status: 400 },
      { errorCodes: ['invalid-input-response'], status: 403 },
    ]

    for (const testCase of cases) {
      mocks.verifyTurnstileToken.mockResolvedValueOnce({
        ok: false,
        skipped: false,
        errorCodes: testCase.errorCodes,
      })

      const exception = await caught(() => {
        return assertFeedbackTurnstile(
          createEvent({ 'x-captcha-response': 'token' }),
          mocks.logger,
        )
      })

      expect(exception.status).toBe(testCase.status)
    }

    mocks.verifyTurnstileToken.mockResolvedValueOnce({
      ok: true,
      skipped: false,
      errorCodes: [],
    })

    await expect(assertFeedbackTurnstile(
      createEvent({ 'x-captcha-response': 'token' }),
      mocks.logger,
    )).resolves.toBeUndefined()
    expect(mocks.verifyTurnstileToken).toHaveBeenLastCalledWith(
      'token',
      expect.objectContaining({ expectedAction: 'feedback' }),
    )
  })

  it('drops an oversized Turnstile token before checking it', async () => {
    const { assertFeedbackTurnstile } = await importRequest()

    mocks.verifyTurnstileToken.mockResolvedValueOnce({
      ok: false,
      skipped: false,
      errorCodes: ['missing-input-response'],
    })

    await caught(() => {
      return assertFeedbackTurnstile(
        createEvent({ 'x-captcha-response': 'x'.repeat(3000) }),
        mocks.logger,
      )
    })

    expect(mocks.verifyTurnstileToken).toHaveBeenCalledWith(
      undefined,
      expect.anything(),
    )
  })
})
