import type { RequestEvent } from 'nuxt/server'
import type { GatewayModel } from '#shared/types/gateways.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import { readAllowedModelKey } from '#shared/utils/allowed-models'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { useFeatureContext } from '~~/server/utils/features/context'
import { getCachedCloudflareGatewayCatalog } from '~~/server/utils/gateways/catalog'
import { getCloudflareGatewayCredentials } from '~~/server/utils/gateways/cloudflare'
import { withSiteKeys } from '~~/server/utils/site/free-access'
import { listFreeModelsForPerson } from '~~/server/utils/site/free-models'
import { loadSiteSnapshot } from '~~/server/utils/site/snapshot'

async function listFreeModelIds(
  event: RequestEvent,
  logger: LoggerLike,
): Promise<string[]> {
  const [context, { offers }] = await Promise.all([
    useFeatureContext(event),
    loadSiteSnapshot(logger),
  ])
  const { freeModels, usedUpFreeModels } = await listFreeModelsForPerson(
    event,
    context,
    offers,
  )

  return [...freeModels.chat ?? [], ...usedUpFreeModels.chat ?? []]
    .map(readAllowedModelKey)
    .filter(({ gatewayId }) => gatewayId === 'cloudflare')
    .map(({ modelId }) => modelId)
}

/**
 * The free models of Cloudflare AI Gateway for a person without a key for it
 * (BES-804). Cloudflare lists its models only for an account, so the account
 * of the site is asked, and nothing but the free models leaves the server.
 * Empty when the site does not pay for this person here.
 */
export async function listFreeCloudflareModels(
  event: RequestEvent,
  scope: KeyScope,
  logger: LoggerLike,
): Promise<GatewayModel[]> {
  const freeModelIds = await listFreeModelIds(event, logger)

  if (!freeModelIds.length) {
    return []
  }

  const credentials = await getCloudflareGatewayCredentials(
    await withSiteKeys(event, scope, 'chat', logger),
    freeModelIds[0],
  )

  if (!credentials) {
    return []
  }

  try {
    const models = await getCachedCloudflareGatewayCatalog(credentials, {
      logger,
    })

    return models.filter(({ id }) => freeModelIds.includes(id))
  } catch (exception) {
    logger.set({
      attributes: {
        freeCloudflareCatalog: { error: exceptionMessage(exception) },
      },
    })

    throw createError({
      message: 'The free models did not load',
      status: 502,
      why: 'Cloudflare did not answer with its list of models.',
      fix: 'Try again in a minute.',
    })
  }
}
