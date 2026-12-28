import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MCP_OAUTH_SCOPES } from '#shared/utils/mcp-oauth-scopes'

const mocks = vi.hoisted(() => ({
  sendTemplateEmail: vi.fn(async () => undefined),
}))

function stubSendTemplateEmail() {
  vi.stubGlobal('sendTemplateEmail', mocks.sendTemplateEmail)
}

async function importSecurityEmails() {
  return import('../../../../server/utils/account/security-emails')
}

describe('security-emails', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stubSendTemplateEmail()
  })

  it('sends the password-changed email to the account address', async () => {
    const { sendPasswordChangedEmail } = await importSecurityEmails()

    await sendPasswordChangedEmail({
      user: { email: 'user@example.com' },
      logger: { set: vi.fn() },
    })

    expect(mocks.sendTemplateEmail).toHaveBeenCalledTimes(1)
    expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        subject: 'Your password was changed',
        template: 'NoticeEmail',
      }),
    )
  })

  it('sends the sign-in-method-connected email with the provider label',
    async () => {
      const { sendSignInMethodConnectedEmail } = await importSecurityEmails()

      await sendSignInMethodConnectedEmail({
        user: { email: 'user@example.com' },
        providerId: 'google',
        logger: { set: vi.fn() },
      })

      expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@example.com',
          subject: 'New sign-in method connected',
          template: 'NoticeEmail',
          props: expect.objectContaining({
            body: expect.stringContaining('Google'),
          }),
        }),
      )
    })

  it('sends the sign-in-method-disconnected email with the provider label',
    async () => {
      const { sendSignInMethodDisconnectedEmail }
        = await importSecurityEmails()

      await sendSignInMethodDisconnectedEmail({
        user: { email: 'user@example.com' },
        providerId: 'github',
        logger: { set: vi.fn() },
      })

      expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@example.com',
          subject: 'Sign-in method disconnected',
          template: 'NoticeEmail',
          props: expect.objectContaining({
            body: expect.stringContaining('GitHub'),
          }),
        }),
      )
    })

  it('sends the two-factor-enabled email to the account address', async () => {
    const { sendTwoFactorEnabledEmail } = await importSecurityEmails()

    await sendTwoFactorEnabledEmail({
      user: { email: 'user@example.com' },
      logger: { set: vi.fn() },
    })

    expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        subject: 'Two-factor authentication turned on',
        template: 'NoticeEmail',
      }),
    )
  })

  it('sends the two-factor-disabled email to the account address', async () => {
    const { sendTwoFactorDisabledEmail } = await importSecurityEmails()

    await sendTwoFactorDisabledEmail({
      user: { email: 'user@example.com' },
      logger: { set: vi.fn() },
    })

    expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        subject: 'Two-factor authentication turned off',
        template: 'NoticeEmail',
      }),
    )
  })

  it('sends the email-changed email to the previous address', async () => {
    const { sendEmailChangedEmail } = await importSecurityEmails()

    await sendEmailChangedEmail({
      user: { email: 'old@example.com' },
      newEmail: 'new@example.com',
      logger: { set: vi.fn() },
    })

    expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'old@example.com',
        subject: 'Your account email address was changed',
        template: 'NoticeEmail',
        props: expect.objectContaining({
          body: expect.stringContaining('new@example.com'),
        }),
      }),
    )
  })

  it(
    'sends the backup-codes-regenerated email to the account address',
    async () => {
      const { sendTwoFactorBackupCodesRegeneratedEmail }
        = await importSecurityEmails()

      await sendTwoFactorBackupCodesRegeneratedEmail({
        user: { email: 'user@example.com' },
        logger: { set: vi.fn() },
      })

      expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@example.com',
          subject: 'Two-factor backup codes regenerated',
          template: 'NoticeEmail',
        }),
      )
    },
  )

  it('sends the passkey-added email to the account address', async () => {
    const { sendPasskeyAddedEmail } = await importSecurityEmails()

    await sendPasskeyAddedEmail({
      user: { email: 'user@example.com' },
      logger: { set: vi.fn() },
    })

    expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        subject: 'New passkey added',
        template: 'NoticeEmail',
      }),
    )
  })

  it('sends the passkey-removed email to the account address', async () => {
    const { sendPasskeyRemovedEmail } = await importSecurityEmails()

    await sendPasskeyRemovedEmail({
      user: { email: 'user@example.com' },
      logger: { set: vi.fn() },
    })

    expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        subject: 'Passkey removed',
        template: 'NoticeEmail',
      }),
    )
  })

  it('falls back to the raw provider id when it has no display label',
    async () => {
      const { sendSignInMethodDisconnectedEmail }
        = await importSecurityEmails()

      await sendSignInMethodDisconnectedEmail({
        user: { email: 'user@example.com' },
        providerId: 'custom-provider',
        logger: { set: vi.fn() },
      })

      expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          props: expect.objectContaining({
            body: expect.stringContaining('custom-provider'),
          }),
        }),
      )
    })

  it('catches a send failure and logs it instead of throwing', async () => {
    mocks.sendTemplateEmail.mockRejectedValueOnce(
      new Error('E_DELIVERY_FAILED'),
    )

    const logger = { set: vi.fn() }
    const { sendPasswordChangedEmail } = await importSecurityEmails()

    await expect(sendPasswordChangedEmail({
      user: { email: 'user@example.com' },
      logger,
    })).resolves.toBeUndefined()

    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      securityEmail: expect.objectContaining({
        subject: 'Your password was changed',
        error: 'E_DELIVERY_FAILED',
      }),
    }))
  })

  it('sends the app-connected email with the app, scopes, time and link',
    async () => {
      const { sendOAuthAppConnectedEmail } = await importSecurityEmails()

      await sendOAuthAppConnectedEmail({
        user: { email: 'user@example.com' },
        appName: 'Claude',
        scopes: ['openid', 'chats:read', 'memory:write'],
        connectedAt: new Date('2026-10-29T12:00:00.000Z'),
        connectedAppsUrl: 'https://besidka.com/profile/connected-apps',
        logger: { set: vi.fn() },
      })

      expect(mocks.sendTemplateEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@example.com',
          subject: 'A new app was connected to your Besidka account',
          template: 'ActionEmail',
          props: expect.objectContaining({
            url: 'https://besidka.com/profile/connected-apps',
            intro: expect.stringContaining('Claude'),
          }),
        }),
      )

      const { props } = (mocks.sendTemplateEmail.mock.calls[0] as any)[0]

      expect(props.intro).toContain('Thu, 29 Oct 2026 12:00:00 GMT')
      expect(props.intro).toContain('read your chats')
      expect(props.intro).toContain('change your memory')
      expect(props.intro).toContain('not verified')
    })

  it('describes every OAuth scope in words, never by its raw id', async () => {
    const { sendOAuthAppConnectedEmail } = await importSecurityEmails()

    await sendOAuthAppConnectedEmail({
      user: { email: 'user@example.com' },
      appName: 'Claude',
      scopes: [...MCP_OAUTH_SCOPES],
      connectedAt: new Date('2026-10-29T12:00:00.000Z'),
      connectedAppsUrl: 'https://besidka.com/profile/connected-apps',
      logger: { set: vi.fn() },
    })

    const { props } = (mocks.sendTemplateEmail.mock.calls[0] as any)[0]

    for (const scope of MCP_OAUTH_SCOPES) {
      if (scope.includes(':')) {
        expect(props.intro, scope).not.toContain(scope)
      }
    }

    expect(props.intro).toContain('read your files')
    expect(props.intro).toContain('change your chats')
    expect(props.intro).toContain('change your settings')
    expect(props.intro).toContain('permanently delete your data')
  })

  it('strips control characters and caps the app name', async () => {
    const { sanitizeOAuthAppName } = await importSecurityEmails()

    expect(sanitizeOAuthAppName('Evil\n\nApp\u202E\u0000')).toBe('Evil App')
    expect(sanitizeOAuthAppName('x'.repeat(500))).toHaveLength(120)
    expect(sanitizeOAuthAppName('   ')).toBe('An app')
    expect(sanitizeOAuthAppName(null)).toBe('An app')
  })

  it.each([
    ['evil.com', 'evil. com'],
    ['https://www.evil.com/pay?now=1', 'https: / /www. evil. com/pay?now=1'],
    ['HTTP:\\\\EVIL.COM', 'HTTP: \\ \\EVIL. COM'],
    ['ht://tp://evil.com', 'ht: / /tp: / /evil. com'],
    ['//evil.com', '/ /evil. com'],
    ['Pay (evil.co.uk:80)', 'Pay (evil. co. uk: 80)'],
    ['pay@evil.com', 'pay@evil. com'],
    ['mailto:pay@evil.com', 'mailto: pay@evil. com'],
    ['tel:+123456789', 'tel: +123456789'],
    ['дія.укр', 'дія. укр'],
    ['xn--d1acj3b.xn--p1ai', 'xn--d1acj3b. xn--p1ai'],
    ['evil\u3002com', 'evil\u3002 com'],
    ['evil.\u200Bcom', 'evil. com'],
    ['http://1.2.3.4/x', 'http: / /1. 2. 3. 4/x'],
    ['http://1.2.3/x', 'http: / /1. 2. 3/x'],
  ])('breaks the web address in %j', async (name, expected) => {
    const { sanitizeEmailName } = await importSecurityEmails()

    expect(sanitizeEmailName(name, 'Someone')).toBe(expected)
  })

  it.each([
    'Acme Inc.', 'St. Mary', 'J.P. Morgan', 'U.S.A.', '.NET Club',
    'Studio 3.14', 'v2.0', 'Team: Kyiv', '10:30 Club', 'AC/DC', 'Кафе «Дім»',
  ])('leaves %j as it is', async (name) => {
    const { sanitizeEmailName } = await importSecurityEmails()

    expect(sanitizeEmailName(name, 'Someone')).toBe(name)
  })

  it('caps a name after the address is broken', async () => {
    const { sanitizeEmailName } = await importSecurityEmails()

    expect(sanitizeEmailName('a.co'.repeat(100), 'Someone')).toHaveLength(120)
  })

  it('catches an app-connected send failure instead of throwing', async () => {
    mocks.sendTemplateEmail.mockRejectedValueOnce(new Error('E_DELIVERY'))

    const logger = { set: vi.fn() }
    const { sendOAuthAppConnectedEmail } = await importSecurityEmails()

    await expect(sendOAuthAppConnectedEmail({
      user: { email: 'user@example.com' },
      appName: 'Claude',
      scopes: [],
      connectedAt: new Date(),
      connectedAppsUrl: 'https://besidka.com/profile/connected-apps',
      logger,
    })).resolves.toBeUndefined()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      securityEmail: expect.objectContaining({ error: 'E_DELIVERY' }),
    }))
  })
})
