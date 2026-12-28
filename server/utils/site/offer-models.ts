import type { GatewayModel } from '#shared/types/gateways.d'
import type {
  OfferableModel,
  SiteOfferItem,
} from '#shared/types/site-offers.d'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  getKeyGatewayId,
  isChatKeyProvider,
  listOfferableDirectModels,
  toOfferableGatewayModel,
} from '#shared/utils/site-offers'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { throwAdminError } from '~~/server/utils/features/admin'
import {
  getCachedCloudflareGatewayCatalog,
  getCachedGatewayCatalog,
} from '~~/server/utils/gateways/catalog'
import { parseCloudflareCredentials } from '~~/server/utils/gateways/cloudflare'
import { readSiteKeyForAdmin } from '~~/server/utils/keys/resolver'

/** Cloudflare lists its models only for an account: here that of the site. */
async function loadCloudflareCatalog(
  logger: LoggerLike,
): Promise<GatewayModel[]> {
  const value = await readSiteKeyForAdmin({ provider: 'cloudflare-gateway' })
  const credentials = value === null
    ? undefined
    : parseCloudflareCredentials(value)

  if (!credentials) {
    throwAdminError(
      409,
      'The site has no Cloudflare AI Gateway key',
      'Cloudflare lists its models only for an account.',
      'Add the key on the Site keys page first.',
    )
  }

  return await getCachedCloudflareGatewayCatalog(credentials, { logger })
}

async function loadGatewayCatalog(
  provider: SiteKeyProviderId,
  logger: LoggerLike,
): Promise<GatewayModel[]> {
  const gatewayId = getKeyGatewayId(provider)

  if (gatewayId === 'cloudflare') {
    return await loadCloudflareCatalog(logger)
  }

  return gatewayId
    ? await getCachedGatewayCatalog(gatewayId, { logger })
    : []
}

/**
 * The chat models with a known price that an offer of this provider can name.
 */
export async function listOfferableModels(
  provider: SiteKeyProviderId,
  logger: LoggerLike,
): Promise<OfferableModel[]> {
  if (!getKeyGatewayId(provider)) {
    return listOfferableDirectModels(provider)
  }

  try {
    return (await loadGatewayCatalog(provider, logger)).flatMap((model) => {
      return toOfferableGatewayModel(model) ?? []
    })
  } catch (exception) {
    if ((exception as { status?: number }).status === 409) {
      throw exception
    }

    logger.set({
      attributes: {
        siteOfferCatalog: { provider, error: exceptionMessage(exception) },
      },
    })

    throwAdminError(
      502,
      'The models of this gateway did not load',
      'The gateway did not answer with its list of models.',
      'Try again in a minute, and check the key on the Site keys page.',
    )
  }
}

/** The list on the page may be old, so the server checks each model again. */
export async function assertOfferableModels(
  provider: SiteKeyProviderId,
  items: readonly SiteOfferItem[],
  logger: LoggerLike,
): Promise<void> {
  if (!isChatKeyProvider(provider)) {
    throwAdminError(
      400,
      'A search key cannot be offered yet',
      'An offer can open only chat models for now.',
    )
  }

  const known = new Set((await listOfferableModels(provider, logger))
    .map(({ id }) => id))
  const unknown = items.find(({ model }) => !known.has(model))

  if (unknown) {
    throwAdminError(
      400,
      'This model cannot be free',
      `${unknown.model} is not a chat model of this provider with a known `
      + 'price, or it has retired.',
      'Take it out of the offer and save again.',
    )
  }
}
