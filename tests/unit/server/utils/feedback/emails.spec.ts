import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return {
    renderTemplateEmail: vi.fn(),
    sendRenderedEmail: vi.fn(),
    logger: { set: vi.fn() },
  }
})

vi.mock('~~/server/utils/email-template', () => {
  return {
    renderTemplateEmail: mocks.renderTemplateEmail,
    sendRenderedEmail: mocks.sendRenderedEmail,
  }
})

function emailError(code: string) {
  return Object.assign(new Error(code), { code })
}

const content = {
  subject: 'Re: your feedback',
  heading: 'Thanks',
  paragraphs: ['Hello'],
  closing: ['Serhii'],
}

async function sendReply() {
  const { sendFeedbackEmailWithOutcome } = await import(
    '~~/server/utils/feedback/emails'
  )

  return await sendFeedbackEmailWithOutcome({
    kind: 'reply',
    to: 'person@example.org',
    content,
    logger: mocks.logger,
  })
}

describe('sendFeedbackEmailWithOutcome', () => {
  beforeEach(() => {
    mocks.renderTemplateEmail.mockReset()
    mocks.renderTemplateEmail.mockResolvedValue({ html: '<p>Hello</p>' })
    mocks.sendRenderedEmail.mockReset()
    mocks.logger.set.mockReset()
    vi.stubGlobal('useRuntimeConfig', () => {
      return { public: { supportEmail: 'support@besidka.com' } }
    })
  })

  it('sends a reply from the support address', async () => {
    mocks.sendRenderedEmail.mockResolvedValue(undefined)

    await expect(sendReply()).resolves.toEqual({ sent: true, code: null })
    expect(mocks.sendRenderedEmail).toHaveBeenCalledTimes(1)
    expect(mocks.sendRenderedEmail.mock.calls[0]![0].from).toBe('support')
  })

  it('falls back to noreply when the support sender is refused',
    async () => {
      mocks.sendRenderedEmail
        .mockRejectedValueOnce(emailError('E_SENDER_NOT_ALLOWED'))
        .mockResolvedValueOnce(undefined)

      await expect(sendReply()).resolves.toEqual({ sent: true, code: null })
      expect(mocks.sendRenderedEmail).toHaveBeenCalledTimes(2)
      expect(mocks.sendRenderedEmail.mock.calls[1]![0].from).toBeUndefined()
    })

  it('does not retry from noreply when the recipient is suppressed',
    async () => {
      mocks.sendRenderedEmail
        .mockRejectedValue(emailError('E_RECIPIENT_SUPPRESSED'))

      await expect(sendReply()).resolves.toEqual({
        sent: false,
        code: 'E_RECIPIENT_SUPPRESSED',
      })
      expect(mocks.sendRenderedEmail).toHaveBeenCalledTimes(1)
    })

  it('reports the code of a failed noreply send', async () => {
    mocks.sendRenderedEmail
      .mockRejectedValueOnce(emailError('E_SENDER_NOT_VERIFIED'))
      .mockRejectedValueOnce(emailError('E_DAILY_LIMIT_EXCEEDED'))

    await expect(sendReply()).resolves.toEqual({
      sent: false,
      code: 'E_DAILY_LIMIT_EXCEEDED',
    })
  })

  it('reports a missing recipient without sending', async () => {
    const { sendFeedbackEmailWithOutcome } = await import(
      '~~/server/utils/feedback/emails'
    )

    await expect(sendFeedbackEmailWithOutcome({
      kind: 'reply',
      to: '',
      content,
      logger: mocks.logger,
    })).resolves.toEqual({ sent: false, code: 'E_NO_RECIPIENT' })
    expect(mocks.sendRenderedEmail).not.toHaveBeenCalled()
  })
})
