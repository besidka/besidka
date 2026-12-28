import type { SpaceKeysPayload } from '#shared/types/organization-keys.d'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { ORGANIZATION_KEY_PROVIDERS } from '#shared/utils/organization-keys'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { readOrganizationKeySettings } from '~~/server/utils/keys/organization-store'
import { listAvailableKeys, spaceKeyScope } from '~~/server/utils/keys/resolver'
import { areModelKeysOff } from '~~/server/utils/spaces/keys'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

const RATE_LIMIT_RULE = { window: 60, max: 300 }
const RATE_LIMIT_KEY_PREFIX = 'keys-rate-limit:space:get'

/**
 * Which providers work for a member in the organization that they are in,
 * and who pays. A member learns only that a key is there. The personal space
 * has its own list, `/api/v1/profiles/keys`.
 */
export default defineEventHandler(async (event): Promise<SpaceKeysPayload> => {
  event.res.headers.set('Cache-Control', 'private, no-store')

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const userId = Number(session.user.id)

  await enforceKeysRateLimit(
    event,
    session.user.id,
    RATE_LIMIT_KEY_PREFIX,
    RATE_LIMIT_RULE,
  )

  const spaceId = await resolveRequestSpace(event, userId)

  if (spaceId === null) {
    throw createError({
      message: 'Choose an organization',
      status: 400,
      why: 'The personal space has its own list of keys.',
    })
  }

  const db = useDb()
  const scope = spaceKeyScope(userId, spaceId)
  const available = await listAvailableKeys({ db, scope })
  const { isMemberKeyAllowed } = await readOrganizationKeySettings(db, spaceId)

  return {
    keys: ORGANIZATION_KEY_PROVIDERS.map((provider) => {
      const key = available.find(saved => saved.provider === provider)

      return {
        provider,
        hasKey: key !== undefined,
        owner: key
          ? key.ownerType === 'organization' ? 'organization' : 'you'
          : null,
        ...(provider === 'google'
          ? { paidTierConfirmed: key?.isPaidTierConfirmed ?? false }
          : {}),
      }
    }),
    isMemberKeyAllowed,
    areModelKeysOff: await areModelKeysOff({ db, scope, available }),
  }
})
