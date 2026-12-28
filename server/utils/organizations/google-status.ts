import type {
  MemberOrganizationGoogle,
  OrganizationGooglePayload,
} from '#shared/types/organization-google.d'
import type { GoogleConnectionSummary } from '#shared/utils/google-connections'
import type { GoogleConnectionRecord } from '~~/server/utils/google/store'
import type {
  OrganizationGoogleAccess,
  OrganizationGoogleAccessInput,
} from '~~/server/utils/organizations/google-access'
import {
  getUsableOrganizationGoogleServices,
  ORGANIZATION_GOOGLE_SERVICES_OFF,
  toOrganizationGoogleMode,
} from '#shared/utils/organization-google'
import {
  countOrganizationGoogleConnections,
} from '~~/server/utils/google/organization-connections'
import {
  readGoogleConnection,
  toGoogleConnectionSummary,
} from '~~/server/utils/google/store'
import {
  checkOrganizationGoogleAccess,
  createOrganizationGoogleRefusal,
} from '~~/server/utils/organizations/google-access'
import {
  readOrganizationGoogleClient,
} from '~~/server/utils/organizations/google-client'

/** What the pages show about Google in an organization (BES-828). */

function toMemberConnection(
  record: GoogleConnectionRecord | null,
  client: OrganizationGoogleAccess['client'],
): GoogleConnectionSummary | null {
  if (!record || record.status === 'revoked') {
    return null
  }

  const isCurrent = !client
    || record.organizationClientRevision === client.revision

  return toGoogleConnectionSummary(isCurrent
    ? record
    : { ...record, status: 'needs_reauth' })
}

/**
 * Null when the organization offers no Google and the person has nothing left
 * to end.
 */
export async function readMemberOrganizationGoogle(
  input: OrganizationGoogleAccessInput,
): Promise<MemberOrganizationGoogle | null> {
  const access = await checkOrganizationGoogleAccess(input)
  const { client, settings, policy, verdict } = access
  const connection = toMemberConnection(
    await readGoogleConnection(
      input.db,
      input.userId,
      toOrganizationGoogleMode(input.organizationId),
    ),
    client,
  )
  const usable = settings ? getUsableOrganizationGoogleServices(settings) : []

  if (usable.length === 0 && !connection) {
    return null
  }

  return {
    organizationName: policy.organizationName,
    canUse: usable.length > 0,
    refusal: verdict === 'allowed'
      ? null
      : createOrganizationGoogleRefusal(access).message,
    services: usable.reduce((services, service) => {
      return { ...services, [service]: true }
    }, ORGANIZATION_GOOGLE_SERVICES_OFF),
    toolRules: settings?.toolRules ?? {},
    connection,
  }
}

export async function readOrganizationGoogle(
  input: OrganizationGoogleAccessInput & { redirectUri: string },
): Promise<OrganizationGooglePayload> {
  const { db, organizationId, redirectUri } = input
  const [{ verdict, available }, client] = await Promise.all([
    checkOrganizationGoogleAccess(input),
    readOrganizationGoogleClient(db, organizationId),
  ])

  return {
    client: client && {
      clientId: client.clientId,
      services: client.services,
      toolRules: client.toolRules,
      isRejected: client.isRejected,
      connectedMembers: await countOrganizationGoogleConnections(db, client),
    },
    redirectUri,
    available,
    isGoogleOff: verdict === 'group-off',
  }
}
