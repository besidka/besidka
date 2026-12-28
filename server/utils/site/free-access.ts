import type { RequestEvent } from 'nuxt/server'
import type { FreeAccessService } from '#shared/utils/free-access'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import { resolveSendFeatures } from '~~/server/utils/features/send-features'
import { getScopeSpaceId } from '~~/server/utils/keys/resolver'

/**
 * The same keys, and after them the key of the site for `service` (BES-800).
 * It is the only way to a key of the site: while the feature `free-access` is
 * off for the person, or its flag cannot be read, the scope comes back as it
 * is and every request resolves its keys as before.
 *
 * Give the result only to the code that runs this service. Everything else in
 * the same request, such as memory or Run code, keeps the first scope.
 */
export async function withSiteKeys(
  event: Pick<RequestEvent, 'context'>,
  scope: KeyScope,
  service: FreeAccessService,
  logger: LoggerLike,
): Promise<KeyScope> {
  const features = await resolveSendFeatures(
    event,
    [FREE_ACCESS_FEATURE_KEY],
    getScopeSpaceId(scope),
    logger,
  )

  return features.isFeatureActive(FREE_ACCESS_FEATURE_KEY)
    ? { ...scope, siteService: service }
    : scope
}
