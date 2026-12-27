/**
 * How people whose address is on a proven domain get into the organization
 * (BES-766): `approval` asks an owner or admin first, `join` lets them in at
 * once.
 */
export const ORGANIZATION_JOIN_MODES = ['approval', 'join'] as const

export type OrganizationJoinMode = typeof ORGANIZATION_JOIN_MODES[number]

export const MAX_ORGANIZATION_DOMAINS = 10

/** The record is read again after this time. */
export const ORGANIZATION_DOMAIN_CHECK_HOURS = 24

/**
 * A domain counts only while its record was seen this recently. A domain that
 * was sold or has expired stops working by itself.
 */
export const ORGANIZATION_DOMAIN_GRACE_DAYS = 3

/** Open and canceled requests are deleted after this time. */
export const ORGANIZATION_JOIN_REQUEST_RETENTION_DAYS = 30

export const ORGANIZATION_JOIN_PATH = '/organizations/join'

const RECORD_HOST = '_besidka'
const RECORD_VALUE_PREFIX = 'besidka-domain-verification='

/** Leaves room for the host of the record in the 253 characters of a name. */
const DOMAIN_MAX_LENGTH = 240
const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const TOP_LEVEL_PATTERN = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])$/
const ASCII_PATTERN = /^[\x21-\x7E]+$/
const URL_SYNTAX_PATTERN = /[\s/\\?#@:%]/

export function isDomainName(value: string): boolean {
  if (value.length > DOMAIN_MAX_LENGTH) {
    return false
  }

  const labels = value.split('.')

  return labels.length > 1
    && labels.every(label => LABEL_PATTERN.test(label))
    && TOP_LEVEL_PATTERN.test(labels.at(-1)!)
}

function toAsciiDomain(value: string): string | null {
  if (ASCII_PATTERN.test(value)) {
    return value
  }

  if (URL_SYNTAX_PATTERN.test(value)) {
    return null
  }

  try {
    return new URL(`http://${value}`).hostname
  } catch {
    return null
  }
}

/** What an owner typed, as the one spelling that is saved, or null. */
export function normalizeDomainInput(input: string): string | null {
  const value = input.trim().toLowerCase().replace(/^@/, '').replace(/\.$/, '')

  if (!value || value.length > DOMAIN_MAX_LENGTH) {
    return null
  }

  const domain = toAsciiDomain(value)

  return domain && isDomainName(domain) ? domain : null
}

/** The domain of an address, or null for one that cannot be on a list. */
export function readEmailDomain(email: string): string | null {
  const parts = email.split('@')
  const domain = parts[1]

  return parts.length === 2 && parts[0] && domain && isDomainName(domain)
    ? domain
    : null
}

export function buildDomainRecordName(domain: string): string {
  return `${RECORD_HOST}.${domain}`
}

export function buildDomainRecordValue(token: string): string {
  return `${RECORD_VALUE_PREFIX}${token}`
}
