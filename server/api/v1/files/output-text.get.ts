import { createError } from 'evlog'
import { z } from 'zod'
import { defineEventHandler, getQuery } from 'nuxt/server'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  readStoredOfficeText,
  truncateUtf8,
} from '~~/server/utils/files/office-text'
import { enforceOfficeOutputRateLimit } from '~~/server/utils/files/output-rate-limit'
import { isOfficeMediaType } from '#shared/utils/office-files'
import {
  OFFICE_OUTPUT_FILE_TEXT_MAX_BYTES,
  OFFICE_OUTPUT_STORAGE_KEY_MAX_LENGTH,
} from '#shared/utils/office-output-files'
import type { OfficeOutputFileTextResponse } from '#shared/utils/office-output-files'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const querySchema = z.object({
  storageKey: z.string().min(1).max(OFFICE_OUTPUT_STORAGE_KEY_MAX_LENGTH),
}).strict()

/**
 * The extracted text of one of the signed-in user's own Office files that a
 * reply made, for the output card's preview. It only reads: the text was
 * extracted when the file was saved (or at the first send that needed it),
 * so a file whose text is not ready, or whose stored text is missing or too
 * large (remembered for an hour), answers 404. The route is rate limited
 * per user, never caches, and the text is capped and shown as plain text
 * only.
 */
export default defineEventHandler(async (
  event,
): Promise<OfficeOutputFileTextResponse> => {
  applyResponseHeaders(event, { 'Cache-Control': 'private, no-store' })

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

  enforceOfficeOutputRateLimit(event, userId, 'text')

  const file = await useDb().query.files.findFirst({
    where: {
      userId,
      source: 'assistant',
      storageKey: query.data.storageKey,
      RAW: isInReachableSpace,
    },
    columns: {
      storageKey: true,
      type: true,
      textStatus: true,
    },
  })

  const isPreviewable = !!file
    && isOfficeMediaType(file.type)
    && file.textStatus === 'ready'
  const loaded = isPreviewable
    ? await readStoredOfficeText(file, logger)
    : null

  logger.set({
    userId,
    attributes: {
      officeOutputText: {
        found: !!file,
        previewable: isPreviewable,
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
