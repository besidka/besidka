import type {
  OrganizationKeyAction,
  OrganizationKeyProviderId,
} from '#shared/utils/organization-keys'
import type { RequestEvent } from 'nuxt/server'
import type { OrganizationKeyChange } from '~~/server/utils/keys/organization-store'
import type { OrganizationRequestContext } from '~~/server/utils/organizations/request'
import { createError } from 'evlog'
import { isOrganizationKeyProvider } from '#shared/utils/organization-keys'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  requireOrganizationChange,
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'
import {
  readKeyOfOrganizationCopies,
  releaseOrganizationCopiesOfKey,
} from '~~/server/utils/skills/organization-copies'

const READ_RATE_LIMIT = { window: 60, max: 120 }
const CHANGE_RATE_LIMIT = { window: 60, max: 30 }
const RATE_LIMIT_PREFIX = 'keys-rate-limit:organization'

/** Owners and admins see which keys are saved, and never a key. */
export async function openOrganizationKeys(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationManager(event)

  await enforceKeysRateLimit(
    event,
    String(context.userId),
    `${RATE_LIMIT_PREFIX}:get`,
    READ_RATE_LIMIT,
  )

  return context
}

/** Every change of the keys asks for a fresh authenticator code. */
export async function openOrganizationKeyChange(
  event: RequestEvent,
): Promise<OrganizationKeyChange> {
  const { organization, userId } = await requireOrganizationChange(event)

  await requireLegalConsent(userId)
  await enforceKeysRateLimit(
    event,
    String(userId),
    `${RATE_LIMIT_PREFIX}:change`,
    CHANGE_RATE_LIMIT,
  )

  return { organizationId: organization.id, actorUserId: userId }
}

export function readOrganizationKeyProvider(
  event: RequestEvent,
): OrganizationKeyProviderId {
  const { provider } = getDecodedRouterParams(event)

  if (!provider || !isOrganizationKeyProvider(provider)) {
    throw createError({
      message: 'Unknown provider',
      status: 404,
      why: 'An organization cannot have a key for this provider.',
    })
  }

  return provider
}

/**
 * For a route of one provider. It still lives under `[provider]`, because the
 * router would look for `keys/google` only in a folder with that name and
 * never reach the shared routes next to it.
 */
export function assertOrganizationKeyProvider(
  event: RequestEvent,
  expected: OrganizationKeyProviderId,
): void {
  if (readOrganizationKeyProvider(event) !== expected) {
    throw createError({
      message: 'Not available for this provider',
      status: 404,
      why: `Only the ${expected} key has this.`,
    })
  }
}

/**
 * Runs a change of the Anthropic key, then deletes the copies of the members'
 * skills that only the old key can reach (BES-794). The key changes first, so
 * no copy is made with the old one after its copies were counted. Returns how
 * many copies are left at Anthropic.
 */
export async function changeKeyWithSkillCopies(
  event: RequestEvent,
  change: OrganizationKeyChange,
  key: { provider: OrganizationKeyProviderId, newApiKey: string | null },
  saveChange: () => Promise<unknown>,
): Promise<number> {
  if (key.provider !== 'anthropic') {
    await saveChange()

    return 0
  }

  const db = useDb()
  const logger = useRequestLogger(event)
  const { organizationId } = change
  const oldApiKey = await readKeyOfOrganizationCopies(
    db,
    organizationId,
    logger,
  )

  await saveChange()

  return await releaseOrganizationCopiesOfKey({
    db,
    organizationId,
    oldApiKey,
    newApiKey: key.newApiKey,
    logger,
  })
}

/** Call it after the change: the organization's own service gets it too. */
export function logOrganizationKeyChange(
  event: RequestEvent,
  change: OrganizationKeyChange,
  action: OrganizationKeyAction | 'saved',
  provider?: OrganizationKeyProviderId,
): void {
  useRequestLogger(event).set({
    userId: change.actorUserId,
    attributes: {
      organization: {
        action: `key-${action}`,
        organizationId: change.organizationId,
        ...(provider ? { provider } : {}),
      },
    },
  })
  reportAdminChange(event, change, `key-${action}`, { provider })
}
