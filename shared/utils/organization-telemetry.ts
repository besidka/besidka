import type { KeyUsageFeature } from '#shared/utils/key-usage'
import { CONNECTOR_REJECTED_HEADER_NAMES } from '#shared/utils/connectors-policy'
import { ORGANIZATION_CONNECTOR_ACTIONS } from '#shared/utils/organization-connectors'
import { ORGANIZATION_KEY_ACTIONS } from '#shared/utils/organization-keys'
import {
  ORGANIZATION_APPEARANCE_ACTIONS,
  ORGANIZATION_LIMIT_ACTIONS,
  ORGANIZATION_POLICY_ACTIONS,
  ORGANIZATION_TELEMETRY_ACTIONS,
} from '#shared/utils/organization-features'

/**
 * What an organization sends to its own monitoring service (BES-849). The
 * types here are the whole list of what can leave Besidka. See "Telemetry" in
 * `docs/organizations.md`.
 */

export const TELEMETRY_EVENT_KINDS = ['usage', 'error', 'admin'] as const

export type TelemetryEventKind = typeof TELEMETRY_EVENT_KINDS[number]

/** Changes that Besidka shows in no list of changes. */
export const TELEMETRY_OTHER_ACTIONS = [
  'key-saved',
  'domain-add',
  'domain-check',
  'domain-join-mode',
  'domain-delete',
  'join-request-approve',
  'join-request-decline',
  'company-sign-in-save',
  'company-sign-in-delete',
  'logo-set',
  'logo-delete',
  'project-owner-name',
  'ownerless-project-delete',
  'former-member-data-delete',
  'invitation-send',
  'invitation-cancel',
  'member-join',
  'member-leave',
  'member-remove',
  'member-role',
  'organization-update',
] as const

const KEY_ACTIONS = ORGANIZATION_KEY_ACTIONS.map((action) => {
  return `key-${action}` as const
})

export const TELEMETRY_ADMIN_ACTIONS = [
  ...ORGANIZATION_POLICY_ACTIONS,
  ...ORGANIZATION_LIMIT_ACTIONS,
  ...ORGANIZATION_APPEARANCE_ACTIONS,
  ...ORGANIZATION_TELEMETRY_ACTIONS,
  ...ORGANIZATION_CONNECTOR_ACTIONS,
  ...KEY_ACTIONS,
  ...TELEMETRY_OTHER_ACTIONS,
] as const

export type TelemetryAdminAction = typeof TELEMETRY_ADMIN_ACTIONS[number]

export function isTelemetryAdminAction(
  action: string,
): action is TelemetryAdminAction {
  return TELEMETRY_ADMIN_ACTIONS.some(known => known === action)
}

/** What went wrong with a request to a provider, never in its own words. */
export const TELEMETRY_REQUEST_ERRORS = [
  'key-rejected',
  'no-credit',
  'rate-limited',
  'request-refused',
  'provider-error',
  'timeout',
  'unknown',
] as const

export type TelemetryRequestError = typeof TELEMETRY_REQUEST_ERRORS[number]

export interface TelemetryUsageData {
  feature: KeyUsageFeature
  provider: string
  model: string
  requests: number
  inputTokens: number
  outputTokens: number
  /** In USD. Null when Besidka does not know the price. */
  cost: number | null
  isEstimated: boolean
}

export interface TelemetryErrorData {
  feature: KeyUsageFeature
  provider: string
  model: string
  error: TelemetryRequestError
  status: number | null
}

/** What an admin changed: a name from a list, a host, a number or a role. */
export interface TelemetryAdminDetails {
  feature?: string
  provider?: string
  host?: string
  domain?: string
  role?: string
  amount?: number
  models?: number
}

export interface TelemetryAdminData extends TelemetryAdminDetails {
  action: TelemetryAdminAction
}

/** Why the last delivery failed. The words of the service are never kept. */
export const TELEMETRY_DELIVERY_ERRORS = [
  'key-rejected',
  'not-found',
  'format-refused',
  'records-refused',
  'rate-limited',
  'service-error',
  'redirected',
  'timeout',
  'unreachable',
  'address-refused',
  'other',
] as const

export type TelemetryDeliveryError = typeof TELEMETRY_DELIVERY_ERRORS[number]

export const TELEMETRY_DELIVERY_ERROR_TEXTS: Readonly<
  Record<TelemetryDeliveryError, string>
> = {
  'key-rejected': 'The service did not accept the key.',
  'not-found': 'The service has nothing at this address.',
  'format-refused': 'The service did not accept the format. It has to take '
    + 'OpenTelemetry logs over HTTP in Protobuf.',
  'records-refused': 'The service answered, but refused some of the records.',
  'rate-limited': 'The service got too many requests or is over its quota.',
  'service-error': 'The service had an error of its own.',
  'redirected': 'The service answered with another address. Enter that one.',
  'timeout': 'The service did not answer in time.',
  'unreachable': 'The service could not be reached.',
  'address-refused': 'Besidka does not send to this address. It has to be '
    + 'public and use port 443 or 8443.',
  'other': 'The service refused the request.',
}

/** Events that could not be delivered are deleted after this time. */
export const TELEMETRY_EVENT_TTL_HOURS = 24
export const TELEMETRY_ENDPOINT_MAX_LENGTH = 500
export const TELEMETRY_HEADERS_MAX_LENGTH = 8000
const MAX_HEADERS = 8
const MAX_HEADER_VALUE_LENGTH = 4096
const LOGS_PATH = '/v1/logs'
const OTHER_SIGNAL_PATH_PATTERN = /\/v1\/(?:traces|metrics|profiles)$/
const HEADER_PATTERN = /^([\w!#$%&'*+.^`|~-]+)\s*([=:])\s*(.+)$/
const NEXT_HEADER_PATTERN = /,(?=\s*[\w!#$%&'*+.^`|~-]+\s*[=:]\s*\S)/
const HEADER_VALUE_PATTERN = /^[\x20-\x7e]+$/
/** The sender sets these itself. */
const OWN_HEADER_NAMES = [
  'accept',
  'content-type',
  'content-encoding',
  'user-agent',
]

export interface TelemetryHeader {
  name: string
  value: string
}

/**
 * The full address of the logs. A service shows its address with or without
 * the path of the logs, so both are fine. Null for anything else.
 */
export function normalizeTelemetryEndpoint(input: string): string | null {
  let url: URL

  try {
    url = new URL(input.trim())
  } catch {
    return null
  }

  const path = url.pathname.replace(/\/+$/, '')

  if (
    url.protocol !== 'https:'
    || url.username
    || url.password
    || url.search
    || url.hash
    || OTHER_SIGNAL_PATH_PATTERN.test(path)
  ) {
    return null
  }

  const endpoint = `${url.origin}${path}${
    path.endsWith(LOGS_PATH) ? '' : LOGS_PATH}`

  return endpoint.length <= TELEMETRY_ENDPOINT_MAX_LENGTH ? endpoint : null
}

/** The `=` form of `OTEL_EXPORTER_OTLP_HEADERS` encodes its values. */
function decodeHeaderValue(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Reads headers as the services show them: `Name=value,Name2=value2`, the form
 * of `OTEL_EXPORTER_OTLP_HEADERS`, or one `Name: value` in a line. Null when a
 * part is not a header that Besidka can send.
 */
export function parseTelemetryHeaders(
  input: string,
): TelemetryHeader[] | null {
  const parts = input
    .split(/\r?\n/)
    .flatMap(line => line.split(NEXT_HEADER_PATTERN))
    .map(part => part.trim())
    .filter(Boolean)
  const headers = new Map<string, string>()

  for (const part of parts) {
    const [, name = '', separator, rawValue = ''] = HEADER_PATTERN.exec(part)
      ?? []
    const lowerName = name.toLowerCase()
    const value = separator === '=' ? decodeHeaderValue(rawValue) : rawValue

    if (
      !name
      || headers.has(lowerName)
      || OWN_HEADER_NAMES.includes(lowerName)
      || CONNECTOR_REJECTED_HEADER_NAMES.includes(lowerName)
      || value.length > MAX_HEADER_VALUE_LENGTH
      || !HEADER_VALUE_PATTERN.test(value)
    ) {
      return null
    }

    headers.set(lowerName, value)
  }

  return headers.size > 0 && headers.size <= MAX_HEADERS
    ? [...headers].map(([name, value]) => ({ name, value }))
    : null
}
