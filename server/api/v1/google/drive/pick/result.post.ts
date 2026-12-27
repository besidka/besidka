import { defineEventHandler } from 'nuxt/server'
import { createError } from 'evlog'
import { z } from 'zod'
import { GOOGLE_DRIVE_PICK_ID_PATTERN } from '#shared/utils/google-drive-pick'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { importDriveFiles } from '~~/server/utils/google/drive-import'
import type { DrivePickedMetadata } from '~~/server/utils/google/drive-import'
import { consumeGoogleDrivePick } from '~~/server/utils/google/drive-pick'
import { requireGoogleAccess } from '~~/server/utils/google/route'
import { requireGoogleAccessToken } from '~~/server/utils/google/tokens'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

const bodySchema = z.object({
  pickId: z.string().regex(GOOGLE_DRIVE_PICK_ID_PATTERN),
}).strict()

/**
 * Copies the files of one finished redirect Picker run (BES-495) through
 * the same import path as `POST /api/v1/google/drive/files`, with the
 * stored Besidka connection's token: the `drive.file` grant belongs to the
 * user and the client, so the picking device does not matter. The pick id
 * is single use and bound to the user. Answers the files route's
 * `{ results }` plus `items`, the name and type of each file whose Drive
 * metadata the import read, since the browser has no names of its own
 * after a redirect.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireGoogleAccess(event, {
    write: true,
    rateLimit: 'import',
    isSpaceWork: true,
  })
  const logger = useRequestLogger(event)
  const body = await readConnectorBody(event, bodySchema)

  await requireLegalConsent(userId)

  const organizationId = await resolveRequestSpace(event, userId)

  const db = useDb()
  const kv = useKV()

  await requireGoogleAccessToken({
    userId,
    clientMode: 'besidka',
    requiredScopes: [GOOGLE_SCOPES.driveFile],
  }, { db, kv, logger })

  event.res.headers.set('cache-control', 'no-store')

  const fileIds = await consumeGoogleDrivePick(kv, body.pickId, userId)

  if (!fileIds) {
    logger.set({
      attributes: {
        googleDrivePick: { step: 'result', outcome: 'expired', count: 0 },
      },
    })

    throw createError({
      message: 'This Google Drive pick has expired',
      status: 404,
      why: 'Picked files are kept for ten minutes and can be copied once',
      fix: 'Pick the files from Google Drive again',
    })
  }

  const items: DrivePickedMetadata[] = []
  const results = await importDriveFiles({
    event,
    db,
    kv,
    userId,
    organizationId,
    items: fileIds.map(id => ({ id })),
    logger,
    retryFreshPick: true,
    onMetadata: (metadata) => {
      items.push(metadata)
    },
  })

  logger.set({
    attributes: {
      googleDrivePick: {
        step: 'result',
        outcome: 'imported',
        count: fileIds.length,
      },
    },
  })

  return { results, items }
})
