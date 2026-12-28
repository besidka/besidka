import { createError } from 'evlog'
import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import {
  decodeKnowledgeEntityId,
  resolveGivenKnowledgeProject,
} from '~~/server/utils/knowledge/access'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { deleteUnusedHeldFile } from '~~/server/utils/projects/files'

/**
 * Takes back an uploaded original that no item of the project uses. One that
 * an item uses goes with the item.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  const access = await resolveGivenKnowledgeProject(event)

  logger.set({
    userId: access.actorId,
    projectId: access.projectPublicId,
    attributes: { knowledge: { operation: 'original-delete' } },
  })

  const fileId = decodeKnowledgeEntityId(getDecodedRouterParams(event).fileId)
  const isDeleted = fileId !== null && await deleteUnusedHeldFile(
    useDb(),
    access.projectId,
    fileId,
    logger,
  )

  if (!isDeleted) {
    throw createError({
      message: 'File not found',
      status: 404,
      why: 'No unused file of this project has this id',
    })
  }

  setResponseStatus(event, 204)

  return null
})
