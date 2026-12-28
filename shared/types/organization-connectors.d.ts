import type {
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
}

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
