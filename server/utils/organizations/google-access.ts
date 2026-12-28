import type { GoogleService } from '#shared/utils/google-tool-catalog'
import type {
  OrganizationGoogleServices,
  OrganizationGoogleSettings,
} from '#shared/utils/organization-google'
import type { FeatureKv } from '~~/server/utils/features/evaluate'
import type {
  FeatureRules,
  FeatureUserState,
} from '~~/server/utils/features/provider'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { OrganizationGoogleClient } from '~~/server/utils/organizations/google-client'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import { createError } from 'evlog'
import {
  GOOGLE_BYO_FEATURE_FLAG,
  GOOGLE_CALENDAR_FEATURE_FLAG,
  GOOGLE_GMAIL_FEATURE_FLAG,
} from '#shared/utils/google-byo'
import {
  ORGANIZATION_GOOGLE_REFUSED_CODE,
  ORGANIZATION_GOOGLE_SERVICES_OFF,
  getOrganizationGoogleToolRule,
  getUsableOrganizationGoogleServices,
} from '#shared/utils/organization-google'
import {
  evaluateFeature,
  getFeatureEvaluationConfig,
  loadFeatureRules,
  loadUserFeatureState,
} from '~~/server/utils/features/evaluate'
import { getOrganizationRole } from '~~/server/utils/organizations/access'
import {
  readOrganizationGoogleClient,
} from '~~/server/utils/organizations/google-client'
import {
  createFeatureGroupOffError,
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'

/**
 * Whether a person may use the Google client of an organization right now
 * (BES-828). Everything is read from D1 each time, so a change of an owner or
 * admin, or the end of a membership, counts for the next token. A member
 * needs no switch in Labs: they agree when they connect their account and
 * allow it at Google.
 */

type DbClient = ReturnType<typeof useDb>

export type OrganizationGoogleVerdict
  = | 'allowed'
    | 'not-member'
    | 'group-off'
    | 'not-eligible'
    | 'flag-off'
    | 'no-client'

export interface OrganizationGoogleAccess {
  verdict: OrganizationGoogleVerdict
  policy: OrganizationPolicy
  client: OrganizationGoogleClient | null
  /** With a service that the site admin turned off for everybody as off. */
  settings: OrganizationGoogleSettings | null
  /** What the site admin lets this person use, whatever the client has on. */
  available: OrganizationGoogleServices
}

export interface OrganizationGoogleAccessInput {
  db: DbClient
  userId: number
  organizationId: number
  kv?: FeatureKv
  logger?: LoggerLike
  /** What the send loaded already for this person. */
  featureState?: {
    rules: FeatureRules
    userState: FeatureUserState | null
    userId: number | null
  }
}

const SERVICE_FLAGS: Readonly<Record<GoogleService, string>> = {
  drive: GOOGLE_BYO_FEATURE_FLAG,
  gmail: GOOGLE_GMAIL_FEATURE_FLAG,
  calendar: GOOGLE_CALENDAR_FEATURE_FLAG,
}

export async function checkOrganizationGoogleAccess(
  input: OrganizationGoogleAccessInput,
): Promise<OrganizationGoogleAccess> {
  const { db, userId, organizationId } = input
  const policy = (await loadOrganizationPolicy(db, organizationId))!
  const refuse = (
    verdict: Exclude<OrganizationGoogleVerdict, 'allowed'>,
    available = ORGANIZATION_GOOGLE_SERVICES_OFF,
  ): OrganizationGoogleAccess => {
    return { verdict, policy, client: null, settings: null, available }
  }

  if (await getOrganizationRole(db, userId, organizationId) === null) {
    return refuse('not-member')
  }

  if (isFeatureGroupOff(policy, 'google')) {
    return refuse('group-off')
  }

  const sent = input.featureState?.userId === userId
    ? input.featureState
    : null
  const userState = sent
    ? sent.userState
    : await loadUserFeatureState(db, userId)

  if (userState?.emailVerified !== true) {
    return refuse('not-eligible')
  }

  const context = {
    rules: sent?.rules
      ?? await loadFeatureRules(input.kv ?? useKV(), db, input.logger),
    userState,
    config: getFeatureEvaluationConfig(),
  }
  const isAvailable = async (service: GoogleService) => {
    return (await evaluateFeature(SERVICE_FLAGS[service], context)).value
  }

  if (!await isAvailable('drive')) {
    return refuse('flag-off')
  }

  const available = {
    drive: true,
    gmail: await isAvailable('gmail'),
    calendar: await isAvailable('calendar'),
  }
  const client = await readOrganizationGoogleClient(db, organizationId)

  if (!client) {
    return refuse('no-client', available)
  }

  return {
    verdict: 'allowed',
    policy,
    client,
    available,
    settings: {
      services: {
        drive: client.services.drive,
        gmail: client.services.gmail && available.gmail,
        calendar: client.services.calendar && available.calendar,
      },
      toolRules: client.toolRules,
    },
  }
}

const ASK_FIX = 'Ask an owner or admin of the organization.'

function createRefusedError(message: string, why: string, fix = ASK_FIX) {
  return createError({
    message,
    status: 403,
    code: ORGANIZATION_GOOGLE_REFUSED_CODE,
    why,
    fix,
  })
}

export function createOrganizationGoogleRefusal(
  { verdict, policy }: OrganizationGoogleAccess,
) {
  const { organizationName } = policy

  if (verdict === 'group-off') {
    return createFeatureGroupOffError(policy, 'google')
  }

  if (verdict === 'no-client') {
    return createRefusedError(
      `Google is not set up for ${organizationName}`,
      'An owner or admin saves the Google client of the organization first.',
    )
  }

  if (verdict === 'flag-off') {
    return createRefusedError(
      'Google is not available now',
      'The site admin turned it off.',
      'Ask the site admin.',
    )
  }

  if (verdict === 'not-eligible') {
    return createRefusedError(
      'Confirm your email address first',
      'Only an account with a confirmed email address can connect Google.',
      'Open the link in the email from Besidka.',
    )
  }

  return createRefusedError(
    'You are not a member of this organization',
    'Only its members can use its Google client.',
  )
}

export type AllowedOrganizationGoogle = OrganizationGoogleAccess & {
  client: OrganizationGoogleClient
  settings: OrganizationGoogleSettings
}

/**
 * Throws a 403 that says why, unless this person may use the client. With a
 * `toolName` that tool must be on too.
 */
export async function assertOrganizationGoogleAccess(
  input: OrganizationGoogleAccessInput & { toolName?: string },
): Promise<AllowedOrganizationGoogle> {
  const access = await checkOrganizationGoogleAccess(input)
  const { verdict, client, settings, policy } = access

  if (verdict !== 'allowed' || !client || !settings) {
    input.logger?.set({
      attributes: { organizationGoogle: { gate: verdict } },
    })

    throw createOrganizationGoogleRefusal(access)
  }

  if (
    input.toolName !== undefined
    && getOrganizationGoogleToolRule(settings, input.toolName) === 'off'
  ) {
    input.logger?.set({
      attributes: { organizationGoogle: { gate: 'tool-off' } },
    })

    throw createRefusedError(
      `${policy.organizationName} turned off this tool`,
      'An owner or admin of the organization decides which Google tools '
      + 'members can use here.',
    )
  }

  return { ...access, client, settings }
}

/** The same, for a connection: something of Google must be on. */
export async function assertCanConnectOrganizationGoogle(
  input: OrganizationGoogleAccessInput,
): Promise<AllowedOrganizationGoogle> {
  const access = await assertOrganizationGoogleAccess(input)

  if (getUsableOrganizationGoogleServices(access.settings).length === 0) {
    throw createRefusedError(
      `${access.policy.organizationName} has no Google service turned on`,
      'An owner or admin chooses Drive, Gmail or Calendar first.',
    )
  }

  return access
}
