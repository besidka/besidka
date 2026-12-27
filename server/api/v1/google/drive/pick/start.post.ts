import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  GOOGLE_DRIVE_FILE_ID_PATTERN,
  GOOGLE_DRIVE_PICK_MAX,
} from '#shared/utils/google-drive'
import {
  GOOGLE_DRIVE_PICK_RETURN_PATH_MAX,
  isGoogleDrivePickReturnPath,
} from '#shared/utils/google-drive-pick'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { startGoogleDrivePick } from '~~/server/utils/google/drive-pick'
import {
  isConnectorsFeatureActive,
  requireGoogleAccess,
} from '~~/server/utils/google/route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'

const bodySchema = z.object({
  returnTo: z.string()
    .max(GOOGLE_DRIVE_PICK_RETURN_PATH_MAX)
    .refine(isGoogleDrivePickReturnPath, {
      message: 'The return path must be a chat page.',
    }),
  maxItems: z.number().int().min(1).max(GOOGLE_DRIVE_PICK_MAX).optional(),
  fileIds: z.array(z.string().regex(GOOGLE_DRIVE_FILE_ID_PATTERN))
    .max(GOOGLE_DRIVE_PICK_MAX)
    .optional(),
}).strict()

/**
 * Starts Google's redirect Picker (BES-495) for the user's Besidka Drive
 * connection and returns the URL for a top-level navigation. The same
 * gates as the Picker token route (same-origin write guard, session,
 * `google.drive`, legal consent, an active connection with `drive.file`)
 * plus a rate bucket of its own, 10 a minute. `returnTo` must be a plain
 * chat path; Google comes back to the registered callback, which sends the
 * user there with `?google-drive-pick=`.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireGoogleAccess(event, {
    write: true,
    rateLimit: 'pick',
    isSpaceWork: true,
  })
  const body = await readConnectorBody(event, bodySchema)

  await requireLegalConsent(userId)

  event.res.headers.set('cache-control', 'no-store')
  event.res.headers.set('referrer-policy', 'no-referrer')

  return await startGoogleDrivePick({
    db: useDb(),
    kv: useKV(),
    userId,
    origin: resolveRequestPublicOrigin(event),
    returnTo: body.returnTo,
    maxItems: body.maxItems ?? GOOGLE_DRIVE_PICK_MAX,
    fileIds: body.fileIds ?? [],
    isConnectorsActive: await isConnectorsFeatureActive(event),
    logger: useRequestLogger(event),
  })
})
