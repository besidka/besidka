import type { RequestEvent } from 'nuxt/server'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import { FREE_ACCESS_FEATURE_KEY, isSiteKeyProvider } from '#shared/utils/site-keys'
import { throwAdminError } from '~~/server/utils/features/admin'
import type { FeatureRequestContext } from '~~/server/utils/features/context'
import { evaluateFeatureForEvent } from '~~/server/utils/features/context'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'

const RATE_LIMITS = {
  change: { window: 60, max: 30 },
  check: { window: 60, max: 10 },
}

/** After `createFeatureAdminWriteContext`, so only an admin counts. */
export async function limitSiteKeyRequests(
  event: RequestEvent,
  { userId }: Pick<FeatureRequestContext, 'userId'>,
  kind: keyof typeof RATE_LIMITS,
): Promise<void> {
  await enforceKeysRateLimit(
    event,
    String(userId),
    `keys-rate-limit:site:${kind}`,
    RATE_LIMITS[kind],
  )
}

/** Only for adding a key: an admin can always delete one. */
export async function assertFreeAccessOn(event: RequestEvent): Promise<void> {
  const { value } = await evaluateFeatureForEvent(
    event,
    FREE_ACCESS_FEATURE_KEY,
    null,
  )

  if (!value) {
    throwAdminError(
      409,
      'Free access is switched off',
      'The feature "Free access" is off, so the site takes no new keys. '
      + 'You can still delete the saved ones.',
      'Turn the feature on in Admin, Features, or remove it from '
      + 'NUXT_FEATURES_DISABLED.',
    )
  }
}

export function readSiteKeyProvider(event: RequestEvent): SiteKeyProviderId {
  const { provider } = getDecodedRouterParams(event)

  if (!isSiteKeyProvider(provider)) {
    throwAdminError(
      404,
      'Unknown provider',
      'The site cannot have a key for this provider.',
    )
  }

  return provider
}

/** For a route of one provider, as in the keys of an organization. */
export function assertSiteKeyProvider(
  event: RequestEvent,
  expected: SiteKeyProviderId,
): void {
  if (readSiteKeyProvider(event) !== expected) {
    throwAdminError(
      404,
      'Not available for this provider',
      `Only the ${expected} key has this.`,
    )
  }
}
