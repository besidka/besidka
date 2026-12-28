import type { SpaceItemSharing } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { removeItemSharePerson } from '~~/server/utils/space-shares/items'
import {
  openSpaceShareChange,
  readSpaceItemRef,
} from '~~/server/utils/space-shares/request'

/** Removes one of the chosen people, who can be added again. */
export default defineEventHandler(async (event): Promise<SpaceItemSharing> => {
  const request = await openSpaceShareChange(event, 'person-remove')

  return await removeItemSharePerson(
    request.db,
    request.userId,
    readSpaceItemRef(request),
    request.params.personId ?? '',
  )
})
