import { createError } from 'evlog'
import { z } from 'zod'
import {
  deleteOwnedFile,
  deleteOwnedFiles,
} from '~~/server/utils/files/delete-files'
import type { DeleteOwnedFileOutcome } from '~~/server/utils/files/delete-files'
import {
  assertDocumentVersionFilesFit,
  expandDocumentVersionFileIds,
} from '~~/server/utils/documents/version-groups'
import { defineEventHandler, getQuery, setResponseStatus } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const paramsSchema = z.object({
  id: z.string().min(1),
})

const querySchema = z.object({
  versions: z.enum(['all']).optional(),
})

interface DeleteWithVersionsResult {
  outcome: DeleteOwnedFileOutcome
  deleted: string[]
  incomplete: boolean
}

/**
 * Deletes a file and, when it renders a document version, the files of the
 * document's other versions, so the one row the Documents page and the Files
 * manager show for a document deletes the whole document (BES-562). The
 * outcome follows the file that was asked for; when it went but another
 * version did not, the result is `incomplete`, so the client still drops
 * what was deleted and shows the version left behind as the newest.
 */
async function deleteWithVersions(input: {
  userId: number
  fileId: string
  logger: ReturnType<typeof useRequestLogger>
}): Promise<DeleteWithVersionsResult> {
  const fileIds = await expandDocumentVersionFileIds(
    useDb(),
    input.userId,
    [input.fileId],
  )

  assertDocumentVersionFilesFit(fileIds)

  const result = await deleteOwnedFiles({
    userId: input.userId,
    fileIds,
    logger: input.logger,
  })

  input.logger.set({
    attributes: {
      fileDeleteVersions: {
        requested: fileIds.length,
        deleted: result.deleted.length,
      },
    },
  })

  if (result.notFound.includes(input.fileId)) {
    return { outcome: 'not_found', deleted: result.deleted, incomplete: false }
  }

  const hasFailures = result.failed.length > 0 || result.errored.length > 0

  if (hasFailures && !result.deleted.includes(input.fileId)) {
    return {
      outcome: 'storage_error',
      deleted: result.deleted,
      incomplete: false,
    }
  }

  return {
    outcome: 'deleted',
    deleted: result.deleted,
    incomplete: hasFailures,
  }
}

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const params = paramsSchema.safeParse(event.context.params)

  if (!params.success) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const query = querySchema.safeParse(getQuery(event))

  if (!query.success) {
    throw createError({
      message: 'Invalid query parameters',
      status: 400,
      why: query.error.message,
    })
  }

  const deleteInput = {
    userId: parseInt(session.user.id),
    fileId: params.data.id,
    logger,
  }
  const withVersions = query.data.versions === 'all'
    ? await deleteWithVersions(deleteInput)
    : null
  const outcome = withVersions
    ? withVersions.outcome
    : await deleteOwnedFile(deleteInput)

  if (outcome === 'not_found') {
    throw createError({
      message: 'File not found',
      status: 404,
    })
  }

  if (outcome === 'storage_error') {
    throw createError({
      message: 'Failed to delete file from storage. Please try again.',
      status: 409,
    })
  }

  if (withVersions) {
    return withVersions.incomplete
      ? { deleted: withVersions.deleted, incomplete: true }
      : { deleted: withVersions.deleted }
  }

  return setResponseStatus(event, 204, 'File deleted successfully')
})
