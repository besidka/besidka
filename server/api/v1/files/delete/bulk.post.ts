import { createError } from 'evlog'
import { z } from 'zod'
import { deleteOwnedFiles } from '~~/server/utils/files/delete-files'
import {
  assertDocumentVersionFilesFit,
  expandDocumentVersionFileIds,
} from '~~/server/utils/documents/version-groups'
import { defineEventHandler, readBody, setResponseStatus } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const bodySchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(100),
  versions: z.enum(['all']).optional(),
})

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const rawBody = await readBody(event)
  const body = bodySchema.safeParse(rawBody)

  if (!body.success) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const userId = parseInt(session.user.id)
  const fileIds = body.data.versions === 'all'
    ? await expandDocumentVersionFileIds(useDb(), userId, body.data.ids)
    : body.data.ids

  if (body.data.versions === 'all') {
    assertDocumentVersionFilesFit(fileIds)
  }

  const result = await deleteOwnedFiles({
    userId,
    fileIds,
    logger,
  })
  const { deleted } = result
  const failed = [...result.failed, ...result.errored]

  if (deleted.length === 0) {
    throw createError({
      message: failed.length > 0
        ? 'Failed to delete files from storage. Please try again.'
        : 'No files found',
      status: failed.length > 0 ? 409 : 404,
    })
  }

  if (failed.length > 0 && body.data.versions === 'all') {
    return { deleted, incomplete: true }
  }

  if (failed.length > 0) {
    throw createError({
      message: `Failed to delete ${failed.length} file(s) from storage`,
      status: 409,
    })
  }

  if (body.data.versions === 'all') {
    return { deleted }
  }

  return setResponseStatus(event, 204, 'Files deleted successfully')
})
