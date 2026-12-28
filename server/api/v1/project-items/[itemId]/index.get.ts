import type { ProjectItemPage } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { readProjectItem } from '~~/server/utils/space-shares/project-items'
import {
  openSpaceShareRequest,
  requireSpaceItemFeature,
} from '~~/server/utils/space-shares/request'

/** An artifact or a document of a project, for the people of the project. */
export default defineEventHandler(async (event): Promise<ProjectItemPage> => {
  const { db, userId, params } = await openSpaceShareRequest(event)
  const item = await readProjectItem(db, userId, params.itemId ?? '')

  await requireSpaceItemFeature(event, item.content.kind, item.organizationId)

  return item
})
