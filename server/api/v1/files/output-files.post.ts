import { createError } from 'evlog'
import { z } from 'zod'
import { defineEventHandler, readBody } from 'nuxt/server'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isOfficeMediaType } from '#shared/utils/office-files'
import { readSavedDriveCopyId } from '#shared/utils/google-drive-tools'
import { isDriveFileId } from '#shared/utils/google-drive'
import { enforceOfficeOutputRateLimit } from '~~/server/utils/files/output-rate-limit'
import {
  OFFICE_OUTPUT_FILES_MAX_KEYS,
  OFFICE_OUTPUT_STORAGE_KEY_MAX_LENGTH,
  toOfficeOutputTextState,
} from '#shared/utils/office-output-files'
import type {
  OfficeOutputFileMeta,
  OfficeOutputFilesResponse,
} from '#shared/utils/office-output-files'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const bodySchema = z.object({
  storageKeys: z.array(
    z.string().min(1).max(OFFICE_OUTPUT_STORAGE_KEY_MAX_LENGTH),
  )
    .min(1)
    .max(OFFICE_OUTPUT_FILES_MAX_KEYS),
})

/**
 * What the output file cards of the owner's chat need beyond the stored file
 * part: the size, whether a text preview can be offered, and the Drive copy
 * a save made (by the user or by the model's save tool). Only the signed-in
 * user's own `assistant` files answer; a shared chat and MCP never call it.
 */
export default defineEventHandler(async (
  event,
): Promise<OfficeOutputFilesResponse> => {
  applyResponseHeaders(event, { 'Cache-Control': 'private, no-store' })

  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const body = bodySchema.safeParse(await readBody(event))

  if (!body.success) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const userId = parseInt(session.user.id)
  const storageKeys = [...new Set(body.data.storageKeys)]

  enforceOfficeOutputRateLimit(event, userId, 'files')

  const rows = await useDb().query.files.findMany({
    where: {
      userId,
      source: 'assistant',
      storageKey: { in: storageKeys },
      RAW: isInReachableSpace,
    },
    columns: {
      storageKey: true,
      size: true,
      type: true,
      textStatus: true,
      driveCopyId: true,
    },
  })

  const files = rows.map((row): OfficeOutputFileMeta => {
    const driveCopyId = readSavedDriveCopyId(row.driveCopyId)

    return {
      storageKey: row.storageKey,
      size: row.size,
      textState: isOfficeMediaType(row.type)
        ? toOfficeOutputTextState(row.textStatus)
        : 'none',
      driveCopyId: driveCopyId && isDriveFileId(driveCopyId)
        ? driveCopyId
        : null,
    }
  })

  logger.set({
    userId,
    attributes: {
      officeOutputFiles: {
        requested: storageKeys.length,
        found: files.length,
        withDriveCopy: files.filter(file => file.driveCopyId).length,
      },
    },
  })

  return { files }
})
