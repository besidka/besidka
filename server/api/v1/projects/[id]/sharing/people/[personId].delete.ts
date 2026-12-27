import { defineEventHandler } from 'nuxt/server'
import { removeProjectPerson } from '~~/server/utils/projects/sharing'
import {
  openProjectSharingChange,
} from '~~/server/utils/projects/sharing-request'

/**
 * Removes a person, who can be added again. `me` is the person who asks, so
 * everybody can leave a project. Their chats stay with them.
 */
export default defineEventHandler(async (event) => {
  const { db, userId, projectId, personId } = await openProjectSharingChange(
    event,
    'person-remove',
  )

  return await removeProjectPerson(db, userId, projectId, personId)
})
