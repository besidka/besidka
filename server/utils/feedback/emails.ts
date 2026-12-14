import type { FeedbackChannel } from '#shared/utils/feedback'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { FEEDBACK_CHANNEL_LABELS } from '#shared/utils/feedback'
import {
  renderTemplateEmail,
  sendRenderedEmail,
} from '~~/server/utils/email-template'
import { getEmailErrorCode } from '~~/server/utils/email'

export const FEEDBACK_EMAIL_SIGNATURE = 'Serhii Chernenko, Besidka'

export const FEEDBACK_REPLY_QUOTE_MAX = 500

export type FeedbackEmailKind = 'receipt' | 'owner' | 'reply'

export interface FeedbackEmailContent {
  subject: string
  heading: string
  paragraphs: string[]
  quoteLabel?: string
  quote?: string
  closing: string[]
  footnote?: string
}

export interface FeedbackChannelDescription {
  channel: FeedbackChannel
  clientName?: string | null
  model?: string | null
}

function stripHeaderBreaks(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

export function formatFeedbackEmailDay(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

export function formatFeedbackEmailTime(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

export function describeFeedbackChannelLabel(
  input: FeedbackChannelDescription,
): string {
  if (input.channel === 'mcp') {
    return input.clientName
      ? `${input.clientName} (MCP)`
      : FEEDBACK_CHANNEL_LABELS.mcp
  }

  if (input.channel === 'chat-tool' && input.model) {
    return `${FEEDBACK_CHANNEL_LABELS['chat-tool']}, ${input.model}`
  }

  return FEEDBACK_CHANNEL_LABELS[input.channel]
}

function describeReceiptChannel(input: FeedbackChannelDescription): string {
  if (input.channel === 'help') {
    return 'from the Help page'
  }

  if (input.channel === 'mcp') {
    return input.clientName
      ? `through ${input.clientName}, an app connected to your account`
      : 'through an app connected to your account'
  }

  if (input.channel === 'chat-tool') {
    return 'from a chat, written with the assistant and approved by you'
  }

  return 'from the Besidka app'
}

/**
 * The receipt a user gets for feedback with a message: the exact text, so
 * they can see what was sent in their name (also by a connected app or a
 * chat), and one line that depends on the rating. Never sent for a rating
 * alone.
 */
export function buildFeedbackReceiptEmail(input: {
  channel: FeedbackChannelDescription
  rating: number | null
  message: string
  imageCount: number
  createdAt: Date
}): FeedbackEmailContent {
  const paragraphs = [
    `I got the feedback you sent on ${
      formatFeedbackEmailDay(input.createdAt)
    } ${describeReceiptChannel(input.channel)}.`,
  ]

  if (input.rating !== null) {
    paragraphs.push(`Your rating: ${input.rating} of 5.`)
  }

  const closing: string[] = []

  if (input.imageCount > 0) {
    closing.push(`Screenshots attached: ${input.imageCount}.`)
  }

  closing.push(
    input.rating !== null && input.rating <= 3
      ? 'I am sorry Besidka did not work well for you. I will look into '
      + 'what you wrote.'
      : 'I read every message myself. I reply when I have a question or an '
        + 'answer.',
  )
  closing.push('You can reply to this email to add details.')

  if (input.channel.channel === 'mcp') {
    closing.push('If you did not send this, open Connected apps in your '
      + 'profile and disconnect the app.')
  }

  closing.push(FEEDBACK_EMAIL_SIGNATURE)

  return {
    subject: 'Thank you for your feedback',
    heading: 'Thank you for your feedback',
    paragraphs,
    quoteLabel: 'You wrote:',
    quote: input.message,
    closing,
    footnote: 'You get this email because feedback was sent from your '
      + 'Besidka account.',
  }
}

/**
 * The notice to the support mailbox for feedback with a message: the text,
 * the rating, the given name and where it came from, plus the admin link.
 * No account email, no user id and no screenshots: those stay in the admin
 * area. A subject never holds user text.
 */
export function buildFeedbackOwnerEmail(input: {
  reference: string
  channel: FeedbackChannelDescription
  rating: number | null
  name: string | null
  message: string
  imageCount: number
  context: { path?: string, device?: string, build?: string } | null
  createdAt: Date
  adminUrl: string
  isPreview: boolean
}): FeedbackEmailContent {
  const channelLabel = describeFeedbackChannelLabel(input.channel)
  const ratingPart = input.rating === null
    ? 'message'
    : `${input.rating}/5`
  const subject = stripHeaderBreaks(`${input.isPreview ? '[preview] ' : ''}`
    + `Feedback ${input.reference}: ${ratingPart}, ${channelLabel}`)
  const contextParts = [
    input.context?.path ? `Page: ${input.context.path}.` : '',
    input.context?.device ? `Device: ${input.context.device}.` : '',
    input.context?.build ? `Build: ${input.context.build}.` : '',
  ].filter(Boolean)
  const paragraphs = [
    `Feedback ${input.reference}, received ${
      formatFeedbackEmailTime(input.createdAt)
    }.`,
    input.rating === null ? 'No rating.' : `Rating: ${input.rating} of 5.`,
    input.name ? `Name: ${input.name}` : 'No name given.',
    `Channel: ${channelLabel}.`,
  ]

  if (contextParts.length > 0) {
    paragraphs.push(contextParts.join(' '))
  }

  const closing: string[] = []

  if (input.imageCount > 0) {
    closing.push(`Screenshots: ${input.imageCount}. They open in the admin `
      + 'area only.')
  }

  closing.push(`Read and reply: ${input.adminUrl}`)
  closing.push('Reply from the admin page so the answer is kept with the '
    + 'feedback.')

  return {
    subject,
    heading: subject,
    paragraphs,
    quoteLabel: 'Message:',
    quote: input.message,
    closing,
  }
}

export function buildFeedbackReplyEmail(input: {
  body: string
  message: string | null
  createdAt: Date
}): FeedbackEmailContent {
  const quote = input.message
    ? input.message.length > FEEDBACK_REPLY_QUOTE_MAX
      ? `${input.message.slice(0, FEEDBACK_REPLY_QUOTE_MAX).trimEnd()}...`
      : input.message
    : undefined

  return {
    subject: 'A reply to your feedback',
    heading: 'A reply to your feedback',
    paragraphs: [input.body],
    quoteLabel: quote
      ? `Your message from ${formatFeedbackEmailDay(input.createdAt)}:`
      : undefined,
    quote,
    closing: [FEEDBACK_EMAIL_SIGNATURE],
    footnote: 'You get this email because you sent feedback from your '
      + 'Besidka account. Reply to this email to answer.',
  }
}

export function feedbackEmailToText(content: FeedbackEmailContent): string {
  return [
    content.heading,
    ...content.paragraphs,
    ...(content.quote
      ? [content.quoteLabel ?? '', content.quote].filter(Boolean)
      : []),
    ...content.closing,
    ...(content.footnote ? [content.footnote] : []),
  ].join('\n\n')
}

function supportMailbox(): string {
  return String(useRuntimeConfig().public.supportEmail ?? '')
}

export interface FeedbackEmailOutcome {
  sent: boolean
  code: string | null
}

/**
 * A reply that failed for the recipient or a sending limit fails the same
 * way from noreply, so only a sender problem (or an unknown one) is tried
 * again from noreply.
 */
function shouldRetryFromNoreply(code: string | null): boolean {
  if (!code) {
    return true
  }

  return !code.startsWith('E_RECIPIENT_')
    && !code.startsWith('E_VALIDATION')
    && code !== 'E_RATE_LIMIT_EXCEEDED'
    && code !== 'E_DAILY_LIMIT_EXCEEDED'
}

/**
 * Sends one feedback email. A failure is logged with the kind and the error
 * code only, never the address or the text, and never thrown, so a
 * submission or a saved reply never fails on email. The reply goes from the
 * support address and falls back to noreply with Reply-To support when the
 * binding refuses that sender. The outcome carries the error code so the
 * admin page can say why a reply was not sent.
 */
export async function sendFeedbackEmailWithOutcome(input: {
  kind: FeedbackEmailKind
  to: string
  content: FeedbackEmailContent
  logger: LoggerLike
}): Promise<FeedbackEmailOutcome> {
  if (!input.to) {
    input.logger.set({
      feedbackEmail: { kind: input.kind, skipped: 'no-recipient' },
    })

    return { sent: false, code: 'E_NO_RECIPIENT' }
  }

  try {
    const rendered = await renderTemplateEmail({
      template: 'FeedbackEmail',
      props: {
        preview: input.content.subject,
        heading: input.content.heading,
        paragraphs: input.content.paragraphs,
        quoteLabel: input.content.quoteLabel,
        quote: input.content.quote,
        closing: input.content.closing,
        footnote: input.content.footnote,
      },
    })
    const text = feedbackEmailToText(input.content)
    const replyTo = input.kind === 'owner'
      ? undefined
      : supportMailbox() || undefined

    if (input.kind === 'reply') {
      try {
        await sendRenderedEmail({
          to: input.to,
          subject: input.content.subject,
          html: rendered.html,
          text,
          from: 'support',
          replyTo,
        })

        return { sent: true, code: null }
      } catch (exception) {
        const code = getEmailErrorCode(exception)

        input.logger.set({
          feedbackEmail: {
            kind: input.kind,
            supportSender: 'failed',
            code,
          },
        })

        if (!shouldRetryFromNoreply(code)) {
          return { sent: false, code }
        }
      }
    }

    await sendRenderedEmail({
      to: input.to,
      subject: input.content.subject,
      html: rendered.html,
      text,
      replyTo,
    })

    return { sent: true, code: null }
  } catch (exception) {
    const code = getEmailErrorCode(exception) ?? 'unknown'

    input.logger.set({
      feedbackEmail: { kind: input.kind, code },
    })

    return { sent: false, code: code === 'unknown' ? null : code }
  }
}

/**
 * `sendFeedbackEmailWithOutcome` for callers that only need to know whether
 * the email went out.
 */
export async function sendFeedbackEmail(
  input: Parameters<typeof sendFeedbackEmailWithOutcome>[0],
): Promise<boolean> {
  const outcome = await sendFeedbackEmailWithOutcome(input)

  return outcome.sent
}
