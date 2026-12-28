import {
  isModelAllowed,
  useOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import type { ArtifactBridgeInfo } from '#shared/utils/artifacts'
import {
  ARTIFACT_BRIDGE_DAILY_LIMIT,
  ARTIFACT_BRIDGE_HOURLY_LIMIT,
} from '#shared/utils/artifacts'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { resolvePriceTierFromPerMillion } from '~~/providers/merge'
import {
  readAvailableKeys,
  resolveCheapestDirectModel,
} from '~~/server/utils/ai/resolve-cheapest-model'
import { resolveArtifactViewerAccess } from '~~/server/utils/artifacts/access'
import {
  listArtifactBridgeModels,
  readArtifactBridgeRemaining,
} from '~~/server/utils/artifacts/bridge'
import { listArtifactBridgeGatewayModels } from '~~/server/utils/artifacts/bridge-gateways'
import { requireFeature } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import {
  assertLegalConsent,
  hasArtifactConsent,
  readLegalConsent,
} from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { loadDefaultModels } from '~~/server/utils/site/default-models'

const paramsSchema = z.object({
  id: z.string().min(1).max(64),
})

/**
 * What the confirmation modal needs: the models the viewer can call on their
 * own keys, direct providers first and then gateways, and the calls left. The
 * default is always a direct model, so a gateway is the viewer's own choice.
 */
export default defineEventHandler(async (
  event,
): Promise<ArtifactBridgeInfo> => {
  await requireFeature(event, 'artifacts.llm-bridge', null, { active: false })

  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const params = paramsSchema.safeParse(getDecodedRouterParams(event))

  if (!params.success) {
    throw createError({
      message: 'Invalid artifact',
      status: 400,
      why: params.error.message,
    })
  }

  const viewerUserId = parseInt(session.user.id)
  const db = useDb()

  logger.set({
    userId: viewerUserId,
    attributes: {
      artifactBridge: { operation: 'models', artifactId: params.data.id },
    },
  })

  const access = await resolveArtifactViewerAccess({
    db,
    viewerUserId,
    artifactId: params.data.id,
  })

  await requireFeature(event, 'artifacts.llm-bridge', access.spaceId)

  const legalConsent = await readLegalConsent(viewerUserId, db)

  assertLegalConsent(legalConsent)
  const availableKeys = await readAvailableKeys(
    access.keyScope,
    db,
    legalConsent,
  )
  const policy = await useOrganizationPolicy(event, access.spaceId)
  const directModels = listArtifactBridgeModels(availableKeys)
    .filter(({ id }) => isModelAllowed(policy, { modelId: id }))
  const gatewaysAllowed = !access.googleDerived
  const gateways = gatewaysAllowed
    ? await listArtifactBridgeGatewayModels(
      { keyScope: access.keyScope, availableKeys, legalConsent },
      logger,
    )
    : { models: [], unavailableGateways: [] }
  const gatewayModels = gateways.models.filter((model) => {
    return isModelAllowed(policy, {
      gatewayId: model.gatewayId,
      modelId: model.id,
      priceTier: model.inputPricePerMillion === null
        ? null
        : resolvePriceTierFromPerMillion(model.inputPricePerMillion),
    })
  })
  const defaultModels = await loadDefaultModels(logger)
  const remaining = await readArtifactBridgeRemaining({
    viewerUserId,
    artifactInternalId: access.artifactInternalId,
  })

  event.res.headers.set('Cache-Control', 'private, no-store')

  return {
    models: [...directModels, ...gatewayModels],
    defaultModelId: resolveCheapestDirectModel(
      availableKeys,
      policy,
      defaultModels.background,
    )?.modelId
    ?? directModels[0]?.id
    ?? null,
    consentGranted: hasArtifactConsent(legalConsent, 'ai'),
    gatewaysAllowed,
    unavailableGateways: gateways.unavailableGateways,
    remaining,
    limits: {
      hour: ARTIFACT_BRIDGE_HOURLY_LIMIT.max,
      day: ARTIFACT_BRIDGE_DAILY_LIMIT.max,
    },
  }
})
