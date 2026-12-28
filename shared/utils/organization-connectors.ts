import { isDomainName } from '#shared/utils/organization-domains'

/**
 * Which connectors the members of an organization can use in its space
 * (BES-817): `listed` allows only the connectors on its list, `open`
 * everything except blocked hosts. Without a choice it is `listed`. See
 * "Connectors" in `docs/organizations.md`.
 */
export const ORGANIZATION_CONNECTOR_RULES = ['listed', 'open'] as const

export type OrganizationConnectorRule
  = typeof ORGANIZATION_CONNECTOR_RULES[number]

export const DEFAULT_ORGANIZATION_CONNECTOR_RULE: OrganizationConnectorRule
  = 'listed'

export const ORGANIZATION_CONNECTOR_ACCESS = ['everyone', 'chosen'] as const

export type OrganizationConnectorAccess
  = typeof ORGANIZATION_CONNECTOR_ACCESS[number]

/**
 * `allow` sets no limit, so the settings of the member decide. `ask` asks
 * before every use, whatever the member allowed before.
 */
export const ORGANIZATION_TOOL_RULES = ['allow', 'ask', 'off'] as const

export type OrganizationToolRule = typeof ORGANIZATION_TOOL_RULES[number]

/**
 * Services where one account for everybody would open the mail, files or
 * messages of a person to the others, so each person signs in (BES-822).
 */
const OWN_SIGN_IN_HOSTS = ['google.com', 'googleapis.com', 'slack.com'] as const

export function needsOwnSignIn(host: string): boolean {
  return OWN_SIGN_IN_HOSTS.some(parent => isHostUnder(host, parent))
}

/** What a member reads on such a connector and before a call of its tools. */
export const ORGANIZATION_ACCOUNT_TEXT = 'Uses the account of your organization'

/** Shorter secrets cannot be taken out of the answers of a service. */
export const ORGANIZATION_CONNECTOR_KEY_MIN_LENGTH = 8

/** The app of an organization at the service of a connector (BES-827). */
export const MAX_CONNECTOR_APP_CLIENT_ID_LENGTH = 512
export const MAX_CONNECTOR_APP_SECRET_LENGTH = 2048
/** Printable ASCII without spaces (RFC 6749, appendix A). */
export const CONNECTOR_APP_FIELD_PATTERN = /^[\x21-\x7E]+$/
/** Scopes with a space or comma between them, or none. */
export const CONNECTOR_APP_SCOPES_PATTERN
  = /^[\s\x21\x23-\x5B\x5D-\x7E]*$/

/** The headers for a gateway in front of a connector (BES-829). */
export const MAX_CONNECTOR_GATEWAY_HEADERS = 2
export const MAX_ORGANIZATION_CONNECTORS = 50
/** The days of the calls that owners and admins see as a number. */
export const ORGANIZATION_CONNECTOR_CALLS_DAYS = 30
export const MAX_ORGANIZATION_BLOCKED_HOSTS = 100
export const MAX_ORGANIZATION_CONNECTOR_PEOPLE = 200
/** Tools that are gone from the server keep their rule and count too. */
export const MAX_ORGANIZATION_CONNECTOR_TOOLS = 1000
export const ORGANIZATION_CONNECTOR_EVENTS_LIMIT = 50

/**
 * What members ask for (BES-821). A blocked connector is `declined` too, and
 * nobody can ask for it again while its host is blocked.
 */
export const CONNECTOR_REQUEST_STATUSES = [
  'pending',
  'approved',
  'declined',
] as const

export type ConnectorRequestStatus = typeof CONNECTOR_REQUEST_STATUSES[number]

export const MAX_OPEN_CONNECTOR_REQUESTS = 10
export const CONNECTOR_REQUEST_REASON_MAX_LENGTH = 500
export const CONNECTOR_REQUEST_NOTE_MAX_LENGTH = 500
/** An answered request is deleted after this time. */
export const CONNECTOR_REQUEST_RETENTION_DAYS = 90

export const ORGANIZATION_CONNECTOR_ACTIONS = [
  'rule-listed',
  'rule-open',
  'connector-added',
  'connector-on',
  'connector-off',
  'connector-deleted',
  'account-saved',
  'account-replaced',
  'account-deleted',
  'app-saved',
  'app-replaced',
  'app-deleted',
  'gateway-saved',
  'gateway-replaced',
  'gateway-deleted',
  'access-everyone',
  'access-chosen',
  'person-added',
  'person-removed',
  'tools-allow',
  'tools-ask',
  'tools-off',
  'tools-reviewed',
  'host-blocked',
  'host-unblocked',
  'request-declined',
  'requests-on',
  'requests-off',
] as const

export type OrganizationConnectorAction
  = typeof ORGANIZATION_CONNECTOR_ACTIONS[number]

/**
 * Why a connector does not work in the space of the organization:
 *
 * - `closed`: the organization is suspended or gone, turned connectors off,
 *   or the person is not a member.
 * - `blocked`: its host is blocked.
 * - `not-listed`: only listed connectors are allowed.
 * - `other-address`: another address on the host of a listed connector.
 * - `off`: the organization turned it off.
 * - `person`: only chosen people can use it.
 * - `own-sign-in`: a personal connection to a listed address. The listed
 *   connector has a sign-in of its own (BES-820).
 * - `shared-account`: a sign-in of one's own to a listed address that works
 *   with the one key of the organization (BES-822).
 */
export const ORGANIZATION_CONNECTOR_REFUSALS = [
  'closed',
  'blocked',
  'not-listed',
  'other-address',
  'off',
  'person',
  'own-sign-in',
  'shared-account',
] as const

export type OrganizationConnectorRefusal
  = typeof ORGANIZATION_CONNECTOR_REFUSALS[number]

/** A member can ask for a connector that is refused for one of these. */
export function canAskForConnector(
  refusal: OrganizationConnectorRefusal | null,
): boolean {
  return refusal === 'not-listed' || refusal === 'other-address'
}

const REFUSAL_TEXTS: Readonly<
  Record<OrganizationConnectorRefusal, (name: string) => string>
> = {
  'closed': name => `Connectors are off in ${name}`,
  'blocked': name => `Blocked by ${name}`,
  'not-listed': name => `Not on the list of ${name}`,
  'other-address': name => `${name} allows another address of this server`,
  'off': name => `Turned off by ${name}`,
  'person': name => `${name} chose who can use it`,
  'own-sign-in': name => `${name} has its own sign-in for this server`,
  'shared-account': name => `${name} uses one account for this server`,
}

export function getConnectorRefusalText(
  refusal: OrganizationConnectorRefusal,
  organizationName: string,
): string {
  return REFUSAL_TEXTS[refusal](organizationName)
}

/** The host of an address or of a bare host, or null. The port is dropped. */
export function normalizeBlockedHostInput(input: string): string | null {
  const value = input.trim()

  if (!value || /\s/.test(value)) {
    return null
  }

  try {
    const { hostname, protocol } = new URL(
      value.includes('://') ? value : `https://${value}`,
    )
    const host = hostname.toLowerCase().replace(/\.$/, '')

    return protocol === 'https:' && isDomainName(host) ? host : null
  } catch {
    return null
  }
}

/** A blocked host also blocks everything under it. */
export function isHostUnder(host: string, parent: string): boolean {
  return host === parent || host.endsWith(`.${parent}`)
}
