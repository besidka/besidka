import type { SpaceItemCopy } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { copyProjectItem } from '~~/server/utils/space-shares/project-items'
import {
  openSpaceShareChange,
  requireSpaceItemFeature,
} from '~~/server/utils/space-shares/request'

/** A private copy of the reader, which the project does not see. */
export default defineEventHandler(async (event): Promise<SpaceItemCopy> => {
  const { db, userId, params } = await openSpaceShareChange(event, 'copy')

  return await copyProjectItem(
    db,
    userId,
    params.itemId ?? '',
    useRequestLogger(event),
    async (kind, organizationId) => {
      await requireSpaceItemFeature(event, kind, organizationId)
    },
  )
})
