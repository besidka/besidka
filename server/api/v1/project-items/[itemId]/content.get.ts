import type { ArtifactVersionContent } from '#shared/utils/artifacts'
import { defineEventHandler } from 'nuxt/server'
import {
  readProjectItemSource,
} from '~~/server/utils/space-shares/project-items'
import {
  openSpaceShareRequest,
  requireSpaceItemFeature,
} from '~~/server/utils/space-shares/request'

/** The source of an artifact of a project, for the artifact panel. */
export default defineEventHandler(async (
  event,
): Promise<ArtifactVersionContent> => {
  const { db, userId, params } = await openSpaceShareRequest(event)
  const { organizationId, ...content } = await readProjectItemSource(
    db,
    userId,
    params.itemId ?? '',
  )

  await requireSpaceItemFeature(event, 'artifact', organizationId)

  return content
})
