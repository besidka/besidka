import { createError } from 'evlog'
import { z } from 'zod'
import { ARTIFACT_MAX_VERSIONS } from '#shared/utils/artifacts'
import { defineEventHandler } from 'nuxt/server'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import { deleteArtifactVersion } from '~~/server/utils/artifacts/delete-version'
import { requireFeature } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const paramsSchema = z.object({
  id: z.string().min(1).max(64),
  version: z.coerce.number().int().min(1).max(ARTIFACT_MAX_VERSIONS),
})

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, 'artifacts', null, { active: false })

  const params = paramsSchema.safeParse(getDecodedRouterParams(event))

  if (!params.success) {
    throw createError({
      message: 'Invalid artifact version',
      status: 400,
      why: params.error.message,
    })
  }

  const userId = parseInt(session.user.id)
  const attributes = {
    operation: 'delete-version',
    artifactId: params.data.id,
    version: params.data.version,
  }

  logger.set({ userId, attributes: { artifacts: attributes } })

  const result = await deleteArtifactVersion({
    db: useDb(),
    storage: useArtifactBlobStore(),
    userId,
    artifactId: params.data.id,
    version: params.data.version,
    logger,
  })

  logger.set({
    attributes: {
      artifacts: {
        ...attributes,
        currentVersion: result.currentVersion,
        revokedShares: result.revokedShares,
      },
    },
  })

  return result
})
