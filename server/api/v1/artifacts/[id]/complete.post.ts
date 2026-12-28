import { withGatewayPrice } from '~~/server/utils/organizations/model-price'
import {
  assertModelAllowed,
  getOffTools,
  useOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { SupportedProviderId } from '#shared/types/providers.d'
import type { ArtifactBridgeCompletion } from '#shared/utils/artifacts'
import {
  ARTIFACT_BRIDGE_BODY_MAX_BYTES,
  ARTIFACT_BRIDGE_DEFAULT_OUTPUT_TOKENS,
  ARTIFACT_BRIDGE_MAX_OUTPUT_TOKENS,
  ARTIFACT_BRIDGE_NO_KEY_CODE,
  ARTIFACT_BRIDGE_PROMPT_MAX,
  ARTIFACT_BRIDGE_SYSTEM_MAX,
  ARTIFACT_BRIDGE_TIMEOUT_MS,
  buildArtifactBridgeSystem,
} from '#shared/utils/artifacts'
import { gatewayIds } from '#shared/utils/gateways'
import { getModel } from '#shared/utils/model'
import { generateText } from 'ai'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { buildMessageUsage } from '~~/server/utils/ai/message-usage'
import type { DirectModelInstance } from '~~/server/utils/ai/resolve-cheapest-model'
import {
  instantiateDirectModel,
  isDirectModelProvider,
  readAvailableKeys,
} from '~~/server/utils/ai/resolve-cheapest-model'
import { resolveArtifactViewerAccess } from '~~/server/utils/artifacts/access'
import {
  consumeArtifactBridgeCall,
  findArtifactBridgeModel,
  readArtifactBridgeRemaining,
} from '~~/server/utils/artifacts/bridge'
import {
  findArtifactBridgeGatewayModel,
  getArtifactBridgeGatewayCost,
  getBridgeGatewayName,
} from '~~/server/utils/artifacts/bridge-gateways'
import {
  assertRequestBodyLength,
  getShareSlug,
} from '~~/server/utils/artifacts/viewer-storage-request'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import { requireFeature } from '~~/server/utils/features/guards'
import { assertGoogleDataRecipient } from '~~/server/utils/google/data-guard'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import type { LegalConsentRecord } from '~~/server/utils/legal/consent'
import {
  assertArtifactConsent,
  assertLegalConsent,
  assertModelTransferConsent,
  assertProviderTransferConsent,
  readLegalConsent,
} from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { instantiateMemoryModel } from '~~/server/utils/memory/resolve-model'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import {
  createMissingKeyError,
  getKeyCheckAdvice,
} from '~~/server/utils/keys/owner-copy'

const BRIDGE_ANALYTICS_EVENT = 'artifact_bridge_call'

const paramsSchema = z.object({
  id: z.string().min(1).max(64),
})

const bodySchema = z.object({
  prompt: z.string().min(1).max(ARTIFACT_BRIDGE_PROMPT_MAX),
  system: z.string().max(ARTIFACT_BRIDGE_SYSTEM_MAX).optional(),
  modelId: z.string().min(1).max(200),
  gatewayId: z.enum(gatewayIds).nullish(),
  maxOutputTokens: z.number().int().min(1)
    .max(ARTIFACT_BRIDGE_MAX_OUTPUT_TOKENS)
    .optional(),
})

interface BridgeTarget {
  modelId: string
  providerId: SupportedProviderId | GatewayId
  providerName: string
  gatewayId: GatewayId | null
  gatewayModel: GatewayModel | null
}

interface BridgeTargetInput {
  keyScope: KeyScope
  availableKeys: ReadonlySet<string>
  legalConsent: LegalConsentRecord
  modelId: string
}

function createNoKeyError(scope: KeyScope) {
  return createMissingKeyError(scope, { feature: 'This model' }, {
    message: 'This needs your own API key',
    status: 400,
    code: ARTIFACT_BRIDGE_NO_KEY_CODE,
    why: 'Artifacts can call a model only with your own key for its '
      + 'provider or gateway.',
    fix: 'Add a key in Profile → API keys, or choose another model.',
    data: { reason: ARTIFACT_BRIDGE_NO_KEY_CODE },
  })
}

function resolveDirectTarget(input: BridgeTargetInput): BridgeTarget {
  const { provider } = getModel(input.modelId)

  if (!provider || !isDirectModelProvider(provider.id)) {
    throw createNoKeyError(input.keyScope)
  }

  assertProviderTransferConsent(input.legalConsent, provider.id)

  const directModel = findArtifactBridgeModel(
    input.availableKeys,
    input.modelId,
  )

  if (!directModel || directModel.providerId !== provider.id) {
    throw createNoKeyError(input.keyScope)
  }

  return {
    modelId: directModel.id,
    providerId: provider.id,
    providerName: provider.name,
    gatewayId: null,
    gatewayModel: null,
  }
}

async function resolveGatewayTarget(
  input: BridgeTargetInput,
  gatewayId: GatewayId,
  logger: ReturnType<typeof useRequestLogger>,
): Promise<BridgeTarget> {
  const providerName = getBridgeGatewayName(gatewayId)
  let gatewayModel: GatewayModel | null

  assertModelTransferConsent(input.legalConsent, {
    gatewayId,
    modelId: input.modelId,
  })

  try {
    gatewayModel = await findArtifactBridgeGatewayModel(
      input,
      gatewayId,
      input.modelId,
      logger,
    )
  } catch {
    throw createError({
      message: 'The model request failed',
      status: 502,
      why: `The model list of ${providerName} could not be read.`,
      fix: getKeyCheckAdvice(input.keyScope),
    })
  }

  if (!gatewayModel) {
    throw createNoKeyError(input.keyScope)
  }

  return {
    modelId: gatewayModel.id,
    providerId: gatewayId,
    providerName,
    gatewayId,
    gatewayModel,
  }
}

async function instantiateTarget(
  target: BridgeTarget,
  keyScope: KeyScope,
  logger: ReturnType<typeof useRequestLogger>,
): Promise<DirectModelInstance> {
  if (!target.gatewayId) {
    return await instantiateDirectModel(
      target.providerId,
      target.modelId,
      keyScope,
    )
  }

  return await instantiateMemoryModel(
    {
      scope: 'profile',
      source: 'chat',
      providerId: null,
      gatewayId: target.gatewayId,
      modelId: target.modelId,
      modelName: target.modelId,
    },
    keyScope,
    logger,
  )
}

function recordBridgeAnalytics(blobs: string[]) {
  try {
    useAnalytics()?.writeDataPoint({
      blobs: [BRIDGE_ANALYTICS_EVENT, ...blobs],
      indexes: [BRIDGE_ANALYTICS_EVENT],
    })
  } catch {
    return
  }
}

/**
 * Runs one capped, non-streaming completion for an artifact on the
 * viewer's own key, after the viewer confirmed it in the parent. The key is
 * the one of a direct provider, or of a gateway when the viewer picked one of
 * its models; an artifact with Google data never goes to a gateway. No tools,
 * memory, chat history or web search; the system text is the fixed Besidka
 * prefix plus the artifact's own text, exactly as the confirmation modal
 * showed it. The legal consent, the consent for AI requests from artifacts
 * and the transfer consent are checked before the key, the caps and the
 * provider call. Prompts and answers are never stored or logged; the wide
 * event carries ids, tokens and cost only.
 */
export default defineEventHandler(async (
  event,
): Promise<ArtifactBridgeCompletion> => {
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

  assertRequestBodyLength(event, ARTIFACT_BRIDGE_BODY_MAX_BYTES)

  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (!body.success) {
    throw createError({
      message: 'Invalid AI request',
      status: 400,
      why: body.error.message,
    })
  }

  const viewerUserId = parseInt(session.user.id)
  const db = useDb()
  const startedAt = Date.now()
  const bridgeLog: Record<string, unknown> = {
    origin: 'artifact-bridge',
    artifactId: params.data.id,
    modelId: body.data.modelId,
  }

  logger.set({
    userId: viewerUserId,
    attributes: { artifactBridge: bridgeLog },
  })

  const access = await resolveArtifactViewerAccess({
    db,
    viewerUserId,
    artifactId: params.data.id,
    shareSlug: getShareSlug(event),
  })

  await requireFeature(event, 'artifacts.llm-bridge', access.spaceId)

  const { keyScope } = access
  const legalConsent = await readLegalConsent(viewerUserId, db)

  const policy = await useOrganizationPolicy(event, access.spaceId)

  assertModelAllowed(
    policy,
    await withGatewayPrice(policy, body.data, keyScope, logger),
  )
  assertLegalConsent(legalConsent)
  assertArtifactConsent(legalConsent, 'ai')

  const availableKeys = await readAvailableKeys(
    keyScope,
    db,
    legalConsent,
  )
  const targetInput: BridgeTargetInput = {
    keyScope,
    availableKeys,
    legalConsent,
    modelId: body.data.modelId,
  }
  const target = body.data.gatewayId
    ? await resolveGatewayTarget(targetInput, body.data.gatewayId, logger)
    : resolveDirectTarget(targetInput)

  bridgeLog.providerId = target.providerId
  bridgeLog.gatewayId = target.gatewayId
  logger.set({ attributes: { artifactBridge: bridgeLog } })

  await assertGoogleDataRecipient({
    holdsGoogleData: access.googleDerived,
    db,
    scope: keyScope,
    recipient: {
      providerId: target.gatewayId ? null : target.providerId,
      gatewayId: target.gatewayId,
      modelId: target.modelId,
    },
    gatewaySafeguardsSent: false,
    site: 'artifact-bridge',
    logger,
  })

  const limitScope = {
    viewerUserId,
    artifactInternalId: access.artifactInternalId,
  }

  await consumeArtifactBridgeCall(event, limitScope)

  const maxOutputTokens = Math.min(
    body.data.maxOutputTokens ?? ARTIFACT_BRIDGE_DEFAULT_OUTPUT_TOKENS,
    target.gatewayModel?.maxOutputTokens ?? ARTIFACT_BRIDGE_MAX_OUTPUT_TOKENS,
  )
  let result: Awaited<ReturnType<typeof generateText>>

  try {
    const instance = await instantiateTarget(target, keyScope, logger)

    result = await generateText({
      model: instance.model,
      system: buildArtifactBridgeSystem(body.data.system),
      prompt: body.data.prompt,
      maxOutputTokens,
      providerOptions: instance.providerOptions,
      ...(getOffTools(policy).has('high-reasoning')
        ? { reasoning: instance.reasoning }
        : {}),
      abortSignal: AbortSignal.timeout(ARTIFACT_BRIDGE_TIMEOUT_MS),
    })
  } catch (exception) {
    const chatError = normalizeChatError({
      error: exception,
      providerId: target.providerId,
    })

    bridgeLog.durationMs = Date.now() - startedAt
    bridgeLog.error = exception instanceof Error
      ? exception.name
      : 'unknown'
    logger.set({ attributes: { artifactBridge: bridgeLog } })
    recordBridgeAnalytics([target.providerId, target.modelId, 'error'])

    bridgeLog.providerStatus = chatError.status ?? null
    logger.set({ attributes: { artifactBridge: bridgeLog } })

    throw createError({
      message: 'The model request failed',
      status: 502,
      why: chatError.status && chatError.status !== 500
        ? `${target.providerName} answered with status ${chatError.status}.`
        : `The request to ${target.providerName} failed or timed out.`,
      fix: getKeyCheckAdvice(keyScope),
    })
  }

  const usage = buildMessageUsage(
    result.usage,
    target.modelId,
    target.providerId,
  )
  const directCostUsd = usage?.inputCost === undefined
    ? null
    : usage.inputCost + (usage.outputCost ?? 0)
  const costUsd = target.gatewayModel
    ? getArtifactBridgeGatewayCost({
      model: target.gatewayModel,
      usage: result.usage,
      providerMetadata: result.providerMetadata,
    })
    : directCostUsd
  const inputTokens = usage?.inputTokens ?? null
  const outputTokens = usage?.outputTokens ?? null

  Object.assign(bridgeLog, {
    inputTokens,
    outputTokens,
    costUsd,
    durationMs: Date.now() - startedAt,
    finishReason: result.finishReason,
  })
  logger.set({ attributes: { artifactBridge: bridgeLog } })
  recordBridgeAnalytics([target.providerId, target.modelId, 'ok'])

  return {
    text: result.text,
    modelId: target.modelId,
    gatewayId: target.gatewayId,
    usage: { inputTokens, outputTokens },
    costUsd,
    remaining: await readArtifactBridgeRemaining(limitScope),
  }
})
