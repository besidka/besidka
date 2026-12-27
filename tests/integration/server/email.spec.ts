import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('cloudflare:workers', () => ({ env: {} }))

function createRuntimeConfig(overrides: {
  emailNoopEnabled?: boolean | string
  emailSenderNoreply?: string
  emailSenderPersonalized?: string
} = {}) {
  return {
    emailNoopEnabled: false,
    emailSenderNoreply: '',
    emailSenderPersonalized: '',
    ...overrides,
  }
}

describe('useEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    vi.stubGlobal('createError', (input: string | {
      statusCode?: number
      statusMessage?: string
      message?: string
    }) => {
      if (typeof input === 'string') {
        return new Error(input)
      }

      const exception = new Error(input.statusMessage || input.message)

      Object.assign(exception, input)

      return exception
    })
  })

  it('skips sending when noop mode is enabled', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const email = useEmail(createRuntimeConfig({
      emailNoopEnabled: true,
    }))

    await expect(email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
    })).resolves.toEqual({ messageId: 'email-noop' })
  })

  it('throws when email binding is missing in strict mode', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const email = useEmail(createRuntimeConfig({
      emailNoopEnabled: false,
      emailSenderNoreply: 'noreply@example.com',
      emailSenderPersonalized: 'personal@example.com',
    }), undefined)

    await expect(email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
    })).rejects.toMatchObject({
      statusCode: 500,
      statusMessage: 'Email binding (EMAIL) is not available in the runtime.',
    })
  })

  it('throws when sender is missing in strict mode', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const fakeBinding = { send: vi.fn() }
    const email = useEmail(createRuntimeConfig({
      emailNoopEnabled: false,
      emailSenderNoreply: '',
      emailSenderPersonalized: '',
    }), fakeBinding)

    await expect(email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
      from: 'noreply',
    })).rejects.toMatchObject({
      message: 'Sender email is required for noreply emails',
    })
    expect(fakeBinding.send).not.toHaveBeenCalled()
  })

  it('sends via the binding with from, to, subject, html and text', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const fakeBinding = {
      send: vi.fn().mockResolvedValue({ messageId: 'm1' }),
    }
    const email = useEmail(createRuntimeConfig({
      emailNoopEnabled: false,
      emailSenderNoreply: 'noreply@example.com',
      emailSenderPersonalized: 'personal@example.com',
    }), fakeBinding)

    await expect(email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
    })).resolves.toEqual({ messageId: 'm1' })
    expect(fakeBinding.send).toHaveBeenCalledTimes(1)
    expect(fakeBinding.send).toHaveBeenCalledWith({
      from: { name: 'Besidka', email: 'noreply@example.com' },
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
      text: 'Hello',
    })
  })

  it('uses an explicit text override instead of deriving from html', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const fakeBinding = {
      send: vi.fn().mockResolvedValue({ messageId: 'm2' }),
    }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@example.com',
    }), fakeBinding)

    await email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
      text: 'Custom plain text',
    })

    expect(fakeBinding.send).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Custom plain text' }),
    )
  })

  it('derives a link-aware, entity-decoded text part from html', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const fakeBinding = {
      send: vi.fn().mockResolvedValue({ messageId: 'm3' }),
    }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@example.com',
    }), fakeBinding)

    await email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Reset here: <a href="https://besidka.com/r?a=1&amp;b=2">Reset</a></p>',
    })

    expect(fakeBinding.send).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Reset here: Reset (https://besidka.com/r?a=1&b=2)',
      }),
    )
  })

  it('sends from the personalized sender when from is personalized', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const fakeBinding = {
      send: vi.fn().mockResolvedValue({ messageId: 'm4' }),
    }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@example.com',
      emailSenderPersonalized: 'personal@example.com',
    }), fakeBinding)

    await email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hi</p>',
      from: 'personalized',
    })

    expect(fakeBinding.send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { name: 'Besidka', email: 'personal@example.com' },
      }),
    )
  })

  it('wraps a binding send failure via createError', async () => {
    const { useEmail } = await import('../../../server/utils/email')
    const fakeBinding = {
      send: vi.fn().mockRejectedValue(new Error('E_DELIVERY_FAILED')),
    }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@example.com',
    }), fakeBinding)

    await expect(email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
    })).rejects.toThrow('E_DELIVERY_FAILED')
    expect(fakeBinding.send).toHaveBeenCalledTimes(1)
  })

  it('keeps the binding error code on the error it throws', async () => {
    const { useEmail, getEmailErrorCode } = await import(
      '../../../server/utils/email'
    )
    const bindingError = Object.assign(new Error('Too many emails'), {
      code: 'E_RATE_LIMIT_EXCEEDED',
    })
    const fakeBinding = {
      send: vi.fn().mockRejectedValue(bindingError),
    }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@example.com',
    }), fakeBinding)

    const exception = await email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
    }).catch((caught: unknown) => caught)

    expect(exception).toMatchObject({
      message: 'Too many emails',
      status: 500,
      code: 'E_RATE_LIMIT_EXCEEDED',
      cause: bindingError,
    })
    expect(getEmailErrorCode(exception)).toBe('E_RATE_LIMIT_EXCEEDED')
  })

  it('marks a missing binding and a missing sender as not configured',
    async () => {
      const {
        useEmail,
        getEmailErrorCode,
        EMAIL_NOT_CONFIGURED_CODE,
      } = await import('../../../server/utils/email')
      const message = {
        to: 'person@besidka.com',
        subject: 'Subject',
        html: '<p>Hello</p>',
      }
      const withoutBinding = await useEmail(createRuntimeConfig({
        emailSenderNoreply: 'noreply@example.com',
      }), undefined).send(message).catch((caught: unknown) => caught)
      const withoutSender = await useEmail(
        createRuntimeConfig(),
        { send: vi.fn() },
      ).send(message).catch((caught: unknown) => caught)

      expect(EMAIL_NOT_CONFIGURED_CODE).toBe('E_EMAIL_NOT_CONFIGURED')
      expect(getEmailErrorCode(withoutBinding)).toBe(EMAIL_NOT_CONFIGURED_CODE)
      expect(getEmailErrorCode(withoutSender)).toBe(EMAIL_NOT_CONFIGURED_CODE)
    })

  it.each([
    'person@example.com',
    'person@example.net',
    'person@example.org',
    'person@EXAMPLE.COM',
    'person@mail.example.com',
    'person@example.com.',
    'person@company.test',
    'person@company.example',
    'person@company.invalid',
    'person@localhost',
    'success+one@simulator.amazonses.com',
  ])('never hands %s to Cloudflare', async (to) => {
    const { useEmail, EMAIL_UNDELIVERABLE_MESSAGE_ID } = await import(
      '../../../server/utils/email'
    )
    const fakeBinding = { send: vi.fn() }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@besidka.com',
    }), fakeBinding)

    await expect(email.send({
      to,
      subject: 'Subject',
      html: '<p>Hello</p>',
    })).resolves.toEqual({ messageId: EMAIL_UNDELIVERABLE_MESSAGE_ID })
    expect(fakeBinding.send).not.toHaveBeenCalled()
  })

  it.each([
    'person@gmail.com',
    'person@myexample.com',
    'person@example.com.ua',
    'person@latest',
    'example.com@gmail.com',
    'person@amazonses.com',
  ])('still sends to %s', async (to) => {
    const { useEmail } = await import('../../../server/utils/email')
    const fakeBinding = {
      send: vi.fn().mockResolvedValue({ messageId: 'm5' }),
    }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@besidka.com',
    }), fakeBinding)

    await expect(email.send({
      to,
      subject: 'Subject',
      html: '<p>Hello</p>',
    })).resolves.toEqual({ messageId: 'm5' })
  })

  it('exports the noop message id the legal notice sweep refuses', async () => {
    const { EMAIL_NOOP_MESSAGE_ID } = await import(
      '../../../server/utils/email'
    )

    expect(EMAIL_NOOP_MESSAGE_ID).toBe('email-noop')
  })

  it('throws without a code when the binding error has none', async () => {
    const { useEmail, getEmailErrorCode } = await import(
      '../../../server/utils/email'
    )
    const fakeBinding = {
      send: vi.fn().mockRejectedValue(new Error('plain failure')),
    }
    const email = useEmail(createRuntimeConfig({
      emailSenderNoreply: 'noreply@example.com',
    }), fakeBinding)

    const exception = await email.send({
      to: 'person@besidka.com',
      subject: 'Subject',
      html: '<p>Hello</p>',
    }).catch((caught: unknown) => caught)

    expect(getEmailErrorCode(exception)).toBeNull()
  })

  it('reads an error code from a cause and ignores non-string codes', async () => {
    const { getEmailErrorCode } = await import('../../../server/utils/email')

    expect(getEmailErrorCode(new Error('x', {
      cause: { code: 'E_DAILY_LIMIT_EXCEEDED' },
    }))).toBe('E_DAILY_LIMIT_EXCEEDED')
    expect(getEmailErrorCode({ code: 429 })).toBeNull()
    expect(getEmailErrorCode(undefined)).toBeNull()
    expect(getEmailErrorCode('E_RATE_LIMIT_EXCEEDED')).toBeNull()
  })
})
