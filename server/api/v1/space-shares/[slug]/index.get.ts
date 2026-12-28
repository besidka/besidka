import type { SharedSpacePage } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { readSpaceShare } from '~~/server/utils/space-shares/reader'
import {
  openSpaceShareRequest,
  requireSpaceItemFeature,
} from '~~/server/utils/space-shares/request'

/**
 * A shared chat, artifact or document, for its author and the people it is
 * shared with.
 */
export default defineEventHandler(async (event): Promise<SharedSpacePage> => {
  const { db, userId, slug } = await openSpaceShareRequest(event)
  const page = await readSpaceShare(db, userId, slug)

  if (page.kind !== 'chat') {
    await requireSpaceItemFeature(event, page.kind, page.organizationId)
  }

  return page
})
