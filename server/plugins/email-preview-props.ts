import {
  buildFeedbackOwnerEmail,
  buildFeedbackReceiptEmail,
  buildFeedbackReplyEmail,
} from '~~/server/utils/feedback/emails'
import {
  buildInvitationEmailProps,
} from '~~/server/utils/organizations/invitation-email'
import type { FeedbackEmailContent } from '~~/server/utils/feedback/emails'

const actionEmailVariants = [
  {
    preview: 'Reset your Besidka account password',
    heading: 'Reset your password',
    intro: 'We received a request to reset your Besidka account password.',
    ctaLabel: 'Reset password',
    url: 'https://besidka.com/new-password?token=preview-token',
    footnote: 'If you didn\'t request this, you can safely ignore this '
      + 'email.',
  },
  {
    preview: 'Verify your Besidka email address',
    heading: 'Verify your email address',
    intro: 'Confirm this is your email address to finish setting up your '
      + 'Besidka account.',
    ctaLabel: 'Verify email',
    url: 'https://besidka.com/api/auth/verify-email/preview-token',
    footnote: 'If you didn\'t create a Besidka account, you can safely '
      + 'ignore this email.',
  },
  {
    preview: 'Confirm your new Besidka email address',
    heading: 'Confirm your new email address',
    intro: 'We received a request to change your Besidka account email '
      + 'address to new.address@example.com.',
    ctaLabel: 'Confirm change',
    url: 'https://besidka.com/api/auth/change-email/preview-token',
    footnote: 'If you didn\'t request this, you can safely ignore this '
      + 'email.',
  },
  {
    preview: 'Confirm deleting your Besidka account',
    heading: 'Confirm deleting your account',
    intro: 'We received a request to permanently delete your Besidka '
      + 'account.',
    ctaLabel: 'Delete my account',
    url: 'https://besidka.com/api/auth/delete-user/preview-token',
    footnote: 'This permanently deletes your account and all associated '
      + 'data - chats, files, and settings - and cannot be undone.',
  },
  {
    preview: 'A new app was connected to your Besidka account',
    heading: 'A new app was connected to your Besidka account',
    intro: 'Example App was just connected to your Besidka account at '
      + 'Thu, 29 Oct 2026 12:00:00 GMT. It chose its own name and Besidka '
      + 'has not verified it. It can: read your chats, read your memory.',
    ctaLabel: 'Review connected apps',
    url: 'https://besidka.com/profile/connected-apps',
    footnote: 'If this was not you, disconnect the app from Connected apps '
      + 'and change your password.',
  },
  buildInvitationEmailProps({
    organizationName: 'Acme',
    inviterName: 'Alex Example',
    inviterEmail: 'alex@example.com',
    role: 'member',
    expiresAt: new Date('2026-12-31T12:00:00Z'),
    url: 'https://besidka.com/organizations/invitations/1',
  }),
]

const noticeEmailVariants = [
  {
    preview: 'Your password was changed',
    heading: 'Your password was changed',
    body: 'Your Besidka account password was just changed. If this was '
      + 'not you, reset your password immediately and review your '
      + 'account’s active sessions.',
  },
  {
    preview: 'New sign-in method connected',
    heading: 'New sign-in method connected',
    body: 'Google was just connected as a sign-in method on your Besidka '
      + 'account. If this was not you, disconnect it from your account '
      + 'security settings and change your password.',
  },
  {
    preview: 'Sign-in method disconnected',
    heading: 'Sign-in method disconnected',
    body: 'GitHub was just disconnected as a sign-in method from your '
      + 'Besidka account. If this was not you, contact support '
      + 'immediately.',
  },
  {
    preview: 'Two-factor authentication turned on',
    heading: 'Two-factor authentication turned on',
    body: 'Two-factor authentication was just turned on for your Besidka '
      + 'account. If this was not you, turn it off from your account '
      + 'security settings and change your password immediately.',
  },
  {
    preview: 'Two-factor authentication turned off',
    heading: 'Two-factor authentication turned off',
    body: 'Two-factor authentication was just turned off for your '
      + 'Besidka account. If this was not you, turn it back on from your '
      + 'account security settings and change your password immediately.',
  },
  {
    preview: 'Your account email address was changed',
    heading: 'Your account email address was changed',
    body: 'Your Besidka account email address was just changed to '
      + 'new.address@example.com. If this was not you, contact support '
      + 'immediately.',
  },
  {
    preview: 'Two-factor backup codes regenerated',
    heading: 'Two-factor backup codes regenerated',
    body: 'Your two-factor authentication backup codes were just '
      + 'regenerated on your Besidka account, invalidating every previous '
      + 'code. If this was not you, turn off two-factor authentication '
      + 'from your account security settings and change your password '
      + 'immediately.',
  },
  {
    preview: 'New passkey added',
    heading: 'New passkey added',
    body: 'A new passkey was just added to your Besidka account. If this '
      + 'was not you, remove it from your account security settings and '
      + 'change your password immediately.',
  },
  {
    preview: 'Passkey removed',
    heading: 'Passkey removed',
    body: 'A passkey was just removed from your Besidka account. If this '
      + 'was not you, review your account security settings and change '
      + 'your password immediately.',
  },
]

const legalNoticeEmailVariants = [
  {
    preview: 'Changes to Besidka\'s Privacy Policy and Terms of Use take '
      + 'effect on 1 December 2026',
    heading: 'Changes to Besidka\'s Privacy Policy and Terms of Use',
    intro: 'Here\'s what changes in Besidka\'s Privacy Policy and Terms of '
      + 'Use:',
    summary: [
      'I now tell you about significant changes to the policies by email '
      + 'and with a notice in the app, at least 30 days before they take '
      + 'effect.',
      'You can remove single permissions from a connected app, or '
      + 'disconnect it, at any time in Profile → Connected apps.',
    ],
    effectiveDate: '1 December 2026',
    documents: [
      {
        label: 'Privacy Policy',
        url: 'https://besidka.com/privacy-policy#change-history',
      },
      {
        label: 'Terms of Use',
        url: 'https://besidka.com/terms-of-use#change-history',
      },
    ],
    contactEmail: 'privacy@besidka.com',
    complaintUrl: 'https://besidka.com/privacy-policy#complaining',
  },
  {
    preview: 'Changes to Besidka\'s Privacy Policy take effect on '
      + '15 January 2027',
    heading: 'Changes to Besidka\'s Privacy Policy',
    intro: 'Here\'s what changes in Besidka\'s Privacy Policy:',
    summary: [
      'A new provider receives your messages only if you add its key.',
    ],
    effectiveDate: '15 January 2027',
    shortNoticeReason: 'This change is required by law, so the notice '
      + 'period is 14 days.',
    documents: [
      {
        label: 'Privacy Policy',
        url: 'https://besidka.com/privacy-policy#change-history',
      },
    ],
    contactEmail: 'privacy@besidka.com',
    complaintUrl: 'https://besidka.com/privacy-policy#complaining',
  },
]

const feedbackPreviewMessage = 'The export button does nothing on Safari. '
  + 'I click it and no file appears.'
const feedbackPreviewDate = new Date('2026-12-14T10:30:00.000Z')

function toFeedbackEmailProps(content: FeedbackEmailContent) {
  return {
    preview: content.subject,
    heading: content.heading,
    paragraphs: content.paragraphs,
    quoteLabel: content.quoteLabel,
    quote: content.quote,
    closing: content.closing,
    footnote: content.footnote,
  }
}

function buildFeedbackEmailVariants() {
  return [
    toFeedbackEmailProps(buildFeedbackReceiptEmail({
      channel: { channel: 'help', clientName: null, model: null },
      rating: 2,
      message: feedbackPreviewMessage,
      imageCount: 1,
      createdAt: feedbackPreviewDate,
    })),
    toFeedbackEmailProps(buildFeedbackOwnerEmail({
      reference: 'fb_preview',
      channel: { channel: 'chat-panel', clientName: null, model: null },
      rating: 2,
      name: 'Ada',
      message: feedbackPreviewMessage,
      imageCount: 1,
      context: { path: '/chats/:slug()', device: 'desktop', build: 'preview' },
      createdAt: feedbackPreviewDate,
      adminUrl: 'https://besidka.com/admin/feedback?id=fb_preview',
      isPreview: true,
    })),
    toFeedbackEmailProps(buildFeedbackReplyEmail({
      body: 'Thank you. It is fixed in the next release.',
      message: feedbackPreviewMessage,
      createdAt: feedbackPreviewDate,
    })),
  ]
}

const previewVariantsByTemplate: Record<
  string,
  unknown[] | (() => unknown[])
> = {
  ActionEmail: actionEmailVariants,
  NoticeEmail: noticeEmailVariants,
  LegalNoticeEmail: legalNoticeEmailVariants,
  FeedbackEmail: buildFeedbackEmailVariants,
}

const cursorByTemplate: Record<string, number> = {}

export default defineNitroPlugin((nitroApp) => {
  if (!import.meta.dev) {
    return
  }

  nitroApp.hooks.hook('nuxt-email-renderer:devtools:resolveProps', (context) => {
    const entry = previewVariantsByTemplate[context.templateName]
    const variants = typeof entry === 'function' ? entry() : entry

    if (!variants) {
      return
    }

    const cursor = cursorByTemplate[context.templateName] ?? 0

    cursorByTemplate[context.templateName] = (cursor + 1) % variants.length

    context.props = {
      ...context.props,
      ...variants[cursor],
    }
  })
})
