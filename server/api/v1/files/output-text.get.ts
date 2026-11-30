import { createError } from 'evlog'
import { z } from 'zod'
import { defineEventHandler, getQuery } from 'nuxt/server'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  loadOfficeText,
  truncateUtf8,
} from '~~/server/utils/files/office-text'
import { isOfficeMediaType } from '#shared/utils/office-files'
import {
  OFFICE_OUTPUT_FILE_TEXT_MAX_BYTES,
  toOfficeOutputTextState,
} from '#shared/utils/office-output-files'
import type { OfficeOutputFileTextResponse } from '#shared/utils/office-output-files'

const STORAGE_KEY_MAX_LENGTH = 256

const querySchema = z.object({
  storageKey: z.string().min(1).max(STORAGE_KEY_MAX_LENGTH),
}).strict()

/**
 * The extracted text of one of the signed-in user's own Office files that a
 * reply made, for the output card's preview. A file whose text was never
 * extracted is extracted once here, the same lazy step a send takes; a file
 * with no usable text answers 404. The text is capped and shown as plain
 * text only.
 */
export default defineEventHandler(async (
  event,
): Promise<OfficeOutputFileTextResponse> => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const query = querySchema.safeParse(getQuery(event))

  if (!query.success) {
    throw createError({
      message: 'Invalid query',
      status: 400,
      why: query.error.message,
    })
  }

  const userId = parseInt(session.user.id)

  applyResponseHeaders(event, { 'Cache-Control': 'no-store' })

  const file = await useDb().query.files.findFirst({
    where: {
      userId,
      source: 'assistant',
      storageKey: query.data.storageKey,
    },
    columns: {
      id: true,
      storageKey: true,
      type: true,
      textStatus: true,
      textBytes: true,
      textVersion: true,
      textOmittedMedia: true,
      textOmittedCharts: true,
    },
  })

  const isPreviewable = file
    && isOfficeMediaType(file.type)
    && toOfficeOutputTextState(file.textStatus) !== 'none'
  const loaded = isPreviewable
    ? await loadOfficeText({ ...file, userId }, logger)
    : null

  logger.set({
    userId,
    attributes: {
      officeOutputText: {
        found: !!file,
        previewable: !!isPreviewable,
        loaded: !!loaded,
      },
    },
  })

  if (!loaded) {
    throw createError({
      message: 'No preview is available for this file',
      status: 404,
      why: 'The file is not one of your Office files with extracted text',
      fix: 'Download the file to open it',
    })
  }

  const truncated = truncateUtf8(
    loaded.text,
    OFFICE_OUTPUT_FILE_TEXT_MAX_BYTES,
  )

  return {
    text: truncated.text,
    isTruncated: truncated.truncated,
  }
})
