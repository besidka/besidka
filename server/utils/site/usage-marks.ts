import type { RequestEvent } from 'nuxt/server'
import type { SiteUsageMarkKind } from '#shared/utils/free-access-limits'
import { getRequestHeader } from 'nuxt/server'
import { resolveRateLimitKey } from '~~/server/utils/consents-rate-limit'
import { createKeyedHash } from '~~/server/utils/site/keyed-hash'

/**
 * Whom the daily limits of free access follow when the account does not tell
 * (BES-803): the network of a request, and the mailbox of its person. Neither
 * is saved. A keyed hash of it is, for the day alone, and the next day has
 * another hash. See "Many accounts and misuse" in
 * `docs/site-keys-and-default-models.md`.
 */

const MARK_HKDF_INFO = 'besidka:site-usage-mark:v1'

/** Everybody without a known address shares one limit. */
const UNKNOWN_NETWORK = 'unknown'

/** Gmail delivers `a.b@` and `ab@` to the same person. */
const GMAIL_DOMAINS = ['gmail.com', 'googlemail.com']

export type SiteUsageMarks = Record<
  Exclude<SiteUsageMarkKind, 'refusal'>,
  string
>

/** `day` is in UTC, such as `2027-01-31`. */
export type ReadSiteMarks = (day: string) => Promise<SiteUsageMarks>

/**
 * One name for every address that reaches the same mailbox, so `me+1@` is not
 * another person.
 */
export function normalizeMailbox(email: string): string {
  const address = email.trim().toLowerCase()
  const domainStart = address.lastIndexOf('@')

  if (domainStart < 1) {
    return address
  }

  const domain = address.slice(domainStart + 1)
  const [name = ''] = address.slice(0, domainStart).split('+')
  const mailbox = name || address.slice(0, domainStart)

  return GMAIL_DOMAINS.includes(domain)
    ? `${mailbox.replaceAll('.', '')}@gmail.com`
    : `${mailbox}@${domain}`
}

/** An IPv6 network is its /64, which one home or one phone gets as a whole. */
function readNetwork(event: RequestEvent): string {
  const address = getRequestHeader(event, 'cf-connecting-ip')

  return (address && resolveRateLimitKey(address)) || UNKNOWN_NETWORK
}

/**
 * A function and not the values, so a log that takes a whole scope never holds
 * an address.
 */
export function createSiteMarkReader(
  event: RequestEvent,
  email: string,
): ReadSiteMarks {
  const network = readNetwork(event)
  const mailbox = normalizeMailbox(email)

  return async (day) => {
    const hash = await createKeyedHash(MARK_HKDF_INFO)

    return {
      network: await hash('network', day, network),
      mailbox: await hash('mailbox', day, mailbox),
    }
  }
}

/**
 * The names of the rows that tell which models a limit refused to a person
 * today (BES-804), in the order of `models`. They hold no id of the person.
 */
export async function createRefusalMarks(
  day: string,
  userId: number,
  models: readonly string[],
): Promise<string[]> {
  const hash = await createKeyedHash(MARK_HKDF_INFO)

  return await Promise.all(models.map((model) => {
    return hash('refusal', day, userId, model)
  }))
}
