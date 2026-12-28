import type { GoogleConnectionSummary } from '#shared/utils/google-connections'
import type {
  OrganizationGoogleServices,
  OrganizationGoogleToolRules,
} from '#shared/utils/organization-google'

/** Never the client secret or a part of it. */
export interface OrganizationGoogleClientItem {
  clientId: string
  services: OrganizationGoogleServices
  toolRules: OrganizationGoogleToolRules
  /** Google stopped accepting the client. */
  isRejected: boolean
  /** How many members are connected. Never who. */
  connectedMembers: number
}

/** The Google card on the Connectors page of owners and admins. */
export interface OrganizationGooglePayload {
  /** Null while no client is saved. */
  client: OrganizationGoogleClientItem | null
  /** The address that goes into the client at Google. */
  redirectUri: string
  /** What the site admin lets this organization use. */
  available: OrganizationGoogleServices
  /** Google is off on the Features page, so nobody can use it here. */
  isGoogleOff: boolean
}

/** Google in the space of an organization, for the person who asks. */
export interface MemberOrganizationGoogle {
  organizationName: string
  /** False when the person can only end what is left of a connection. */
  canUse: boolean
  /** Why it cannot be used now, or null. */
  refusal: string | null
  services: OrganizationGoogleServices
  toolRules: OrganizationGoogleToolRules
  /** `needs_reauth` also when the client is another one now. */
  connection: GoogleConnectionSummary | null
}
