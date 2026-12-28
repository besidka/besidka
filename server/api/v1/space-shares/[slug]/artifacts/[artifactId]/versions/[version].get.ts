import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { ARTIFACT_MAX_VERSIONS } from '#shared/utils/artifacts'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import { createSharedArtifactNotFoundError } from '~~/server/utils/artifacts/shared-chat'
import { readArtifactVersionForShare } from '~~/server/utils/artifacts/store'
import { requireFeature } from '~~/server/utils/features/guards'
import { findSharedArtifact } from '~~/server/utils/space-shares/reader'
import { openSpaceShareRequest } from '~~/server/utils/space-shares/request'

const paramsSchema = z.object({
  artifactId: z.string().min(1).max(64),
  version: z.coerce.number().int().min(1).max(ARTIFACT_MAX_VERSIONS),
})

/** An artifact version that the shared copy of a chat shows. */
export default defineEventHandler(async (event) => {
  const request = await openSpaceShareRequest(event)
  const params = paramsSchema.safeParse(request.params)

  if (!params.success) {
    throw createError({
      message: 'Invalid artifact version',
      status: 400,
      why: params.error.message,
    })
  }

  const artifact = await findSharedArtifact(request.db, request.userId, {
    slug: request.slug,
    ...params.data,
  })

  if (!artifact) {
    throw createSharedArtifactNotFoundError()
  }

  await requireFeature(event, 'artifacts', artifact.organizationId)

  return await readArtifactVersionForShare({
    db: request.db,
    storage: useArtifactBlobStore(),
    chatOwnerUserId: artifact.authorId,
    artifactId: params.data.artifactId,
    version: params.data.version,
    referencedTitle: artifact.title,
  })
})
