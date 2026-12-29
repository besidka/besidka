import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { OfferStopReason } from '#shared/utils/free-access-limits'
import { eq } from 'drizzle-orm'
import { log } from 'evlog'
import {
  LIMIT_ALERT_SHARE,
  formatOfferAmount,
} from '#shared/utils/free-access-limits'
import {
  resolveProviderMetaByKeyProviderId,
} from '#shared/utils/provider-meta'
import * as schema from '~~/server/db/schema'
import { getEmailErrorCode } from '~~/server/utils/email'
import {
  renderTemplateEmail,
  sendRenderedEmail,
} from '~~/server/utils/email-template'
import { isFeedbackPreviewSite } from '~~/server/utils/feedback/submit'

/**
 * The emails about the money of free offers (BES-802). They go to the support
 * mailbox of the site and name no person and no text of a chat.
 */

type DbClient = ReturnType<typeof useDb>

interface OwnerEmail {
  subject: string
  paragraphs: string[]
}

function getProviderLabel(provider: SiteKeyProviderId): string {
  return resolveProviderMetaByKeyProviderId(provider)?.label ?? provider
}

/** False when it did not go out. It never throws. */
async function sendOwnerEmail(
  { paragraphs, subject }: OwnerEmail,
): Promise<boolean> {
  try {
    const { public: { baseUrl, supportEmail } } = useRuntimeConfig()
    const heading = isFeedbackPreviewSite(String(baseUrl ?? ''))
      ? `[preview] ${subject}`
      : subject
    const closing = [
      `Look at the offer: ${new URL('/admin/free-access', String(baseUrl))}`,
    ]

    await sendRenderedEmail({
      to: String(supportEmail ?? ''),
      subject: heading,
      ...await renderTemplateEmail({
        template: 'FeedbackEmail',
        props: { preview: heading, heading, paragraphs, closing },
      }),
    })

    return true
  } catch (exception) {
    log.error({
      action: 'site-offer-email-not-sent',
      attributes: {
        siteOfferEmail: { code: getEmailErrorCode(exception) ?? 'unknown' },
      },
    })

    return false
  }
}

export interface LimitAlert {
  cost: number
  limit: number
  /** The limit of the whole offer, not the one of a day. */
  isTotal: boolean
}

export function buildLimitAlertEmail(
  provider: SiteKeyProviderId,
  { cost, isTotal, limit }: LimitAlert,
): OwnerEmail {
  const label = getProviderLabel(provider)
  const share = `${Math.round(LIMIT_ALERT_SHARE * 100)}%`
  const spent = `${formatOfferAmount(cost)} of ${formatOfferAmount(limit)}`

  return isTotal
    ? {
      subject: `Free access on ${label}: ${share} of the total is spent`,
      paragraphs: [
        `The free offer on ${label} has cost ${spent}.`,
        'When the rest is spent, the offer stops by itself and its models are '
        + 'no longer free.',
      ],
    }
    : {
      subject: `Free access on ${label}: ${share} of today is spent`,
      paragraphs: [
        `The free offer on ${label} has cost ${spent} today.`,
        'When the rest is spent, its models answer again at 00:00 UTC.',
      ],
    }
}

export async function sendLimitAlert(
  db: DbClient,
  offerId: number,
  alert: LimitAlert,
): Promise<boolean> {
  const [offer] = await db
    .select({ provider: schema.siteOffers.provider })
    .from(schema.siteOffers)
    .where(eq(schema.siteOffers.id, offerId))

  return offer
    ? await sendOwnerEmail(buildLimitAlertEmail(offer.provider, alert))
    : true
}

export function buildOfferStoppedEmail(
  provider: SiteKeyProviderId,
  reason: OfferStopReason,
): OwnerEmail {
  const label = getProviderLabel(provider)

  return reason === 'total-limit'
    ? {
      subject: `Free access on ${label} has stopped: the total is spent`,
      paragraphs: [
        `The free offer on ${label} has reached its limit for the whole time, `
        + 'so Besidka stopped it. Its models are no longer free.',
        'To go on, raise the total and open the offer again.',
      ],
    }
    : {
      subject: `Free access on ${label} has stopped: a billing problem`,
      paragraphs: [
        `${label} refused a request because of the balance or a limit of the `
        + 'account behind the site key, so Besidka stopped every open offer '
        + 'on this key.',
        `Check the billing of the account at ${label}, then open the offer `
        + 'again.',
      ],
    }
}

export async function sendOfferStopped(
  provider: SiteKeyProviderId,
  reason: OfferStopReason,
): Promise<void> {
  await sendOwnerEmail(buildOfferStoppedEmail(provider, reason))
}
