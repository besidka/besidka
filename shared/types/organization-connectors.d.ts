import type {
  ConnectorRequestStatus,
  OrganizationConnectorAccess,
  OrganizationConnectorAction,
  OrganizationConnectorRefusal,
  OrganizationConnectorRule,
  OrganizationToolRule,
} from '#shared/utils/organization-connectors'

export interface OrganizationConnectorItem {
  id: string
  title: string
  /** Never the whole address: it can hold a secret. */
  host: string
  presetId: string | null
  isEnabled: boolean
  /** Its host is on the list of blocked hosts, so nobody can use it. */
  isBlocked: boolean
  access: OrganizationConnectorAccess
  /** How many people were chosen. */
  people: number
  tools: {
    allow: number
    ask: number
    off: number
  }
  /** Somebody met a tool that waits for a review. */
  hasNewTools: boolean
  /** How many members are signed in. Never who. */
  connectedMembers: number
  /** How many calls ran in the last 30 days. Never which. */
  recentCalls: number
  /** One key for everybody is possible: never for Google and Slack. */
  canShareAccount: boolean
  /** Null while each member signs in. Never the key or a part of it. */
  account: OrganizationConnectorAccountState | null
  /** The app that members sign in through. Null without one. */
  app: OrganizationConnectorAppItem | null
  /** A gateway can be in front of it: never for a known public service. */
  canHaveGateway: boolean
  /** The names of the headers for its gateway. Never a value. */
  gatewayHeaderNames: string[]
}

/** Never the client secret or a part of it. */
export interface OrganizationConnectorAppItem {
  clientId: string
  /** The only host that gets the client secret. */
  tokenHost: string
  /** With a space between them. Empty when the sign-in asks for none. */
  scopes: string
  /** The service stopped accepting the app. */
  isRejected: boolean
}

/** What the form of a new app needs from the service. */
export interface OrganizationConnectorAppSetup {
  redirectUrl: string
  /** Goes back with the save, so the secret goes only where the form says. */
  tokenEndpoint: string
  suggestedScopes: string[]
}

/**
 * - `ready`: the members can use it.
 * - `rejected`: the service stopped accepting the key.
 * - `consent-outdated`: an owner or admin must agree to the current text.
 */
export type OrganizationConnectorAccountState
  = | 'ready'
    | 'rejected'
    | 'consent-outdated'

export interface OrganizationBlockedHostItem {
  id: string
  host: string
}

/** What the page of the owners and admins shows. */
export interface OrganizationConnectorsPayload {
  rule: OrganizationConnectorRule
  /** Off on the Features page or by the site admin, so no rule counts. */
  areConnectorsOff: boolean
  connectors: OrganizationConnectorItem[]
  blockedHosts: OrganizationBlockedHostItem[]
  areRequestsOn: boolean
  /** What members ask for, the oldest first. */
  requests: OrganizationConnectorRequestItem[]
}

/** Everybody who asks for the same address. */
export interface OrganizationConnectorRequestItem {
  /** The id of one of the requests, for the answer to all of them. */
  id: string
  title: string
  host: string
  /**
   * The whole address, because an approval gives it to everybody. It is one of
   * the directory, or the member typed it for this request without a query.
   */
  address: string
  presetId: string | null
  /** Off when a member typed the address and the name. */
  isFromDirectory: boolean
  people: OrganizationConnectorRequestPerson[]
}

export interface OrganizationConnectorRequestPerson {
  id: string
  name: string
  email: string
  reason: string
  requestedAt: string
}

export interface OrganizationConnectorPersonItem {
  id: string
  name: string
  email: string
}

export interface OrganizationConnectorPeoplePayload {
  people: OrganizationConnectorPersonItem[]
}

/**
 * - `none`: the rule counts for the tool as it is now.
 * - `new`, `changed`: the tool is off until an owner or admin reviews it.
 */
export type OrganizationToolChange = 'none' | 'new' | 'changed'

export interface OrganizationConnectorToolItem {
  name: string
  title: string | null
  description: string
  isReadOnly: boolean
  isDestructive: boolean
  change: OrganizationToolChange
  rule: OrganizationToolRule
  /** What a review suggests for a new or changed tool. */
  suggestedRule: OrganizationToolRule
  /** Names the definition that the page shows. A save sends it back. */
  definitionHash: string
}

export interface OrganizationConnectorToolsPayload {
  tools: OrganizationConnectorToolItem[]
}

export interface OrganizationConnectorEventItem {
  id: string
  action: OrganizationConnectorAction
  /** The title of the connector or the blocked host. */
  subject: string | null
  /** The tool, when the change was of one tool. */
  toolName: string | null
  /** How many tools were changed. */
  amount: number | null
  /** The chosen person. Null after they deleted their account. */
  memberName: string | null
  /** Null after that person deleted their account. */
  actorName: string | null
  createdAt: string
}

export interface OrganizationConnectorHistoryPayload {
  events: OrganizationConnectorEventItem[]
}

/** A connector of the organization, as a member sees it. */
export interface OrganizationListedConnector {
  id: string
  title: string
  host: string
  presetId: string | null
  /** The connection of the member. Null before they sign in. */
  connectionId: string | null
  /** Everybody uses the key of the organization, nobody signs in. */
  isShared: boolean
}

/** What a member sees about the rules of the space. */
export interface OrganizationConnectorNotice {
  organizationName: string
  rule: OrganizationConnectorRule
  /** The listed connectors that this person can use. */
  listed: OrganizationListedConnector[]
  /** By the id of the connector of the member. */
  refusals: Record<string, OrganizationConnectorRefusal>
}

/** A request, as the member who made it sees it. */
export interface MemberConnectorRequest {
  id: string
  title: string
  host: string
  presetId: string | null
  status: ConnectorRequestStatus
  /** Nobody can ask for it, because its host is blocked now. */
  isBlocked: boolean
  reason: string
  /** What an owner or admin wrote with a refusal. */
  answerNote: string | null
  requestedAt: string
  answeredAt: string | null
  /** A connection of one's own to the same address. */
  connectorId: string | null
}

/** The same rules on the Connectors page, with the requests of the member. */
export interface MemberOrganizationConnectors
  extends OrganizationConnectorNotice {
  /** Off, or the person can add connectors to the list themselves. */
  canAsk: boolean
  requests: MemberConnectorRequest[]
}

/** What the organization of the open space says about a directory entry. */
export interface DirectoryOrganizationState {
  /** Null when a connection of one's own works here. */
  refusal: OrganizationConnectorRefusal | null
  /** The entry on the list for this address, if the person can use it. */
  organizationConnectorId: string | null
  isRequested: boolean
}
