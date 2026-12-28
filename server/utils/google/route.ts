import { resolveRequestSpace } from '~~/server/utils/spaces/request'
import { createError } from 'evlog'
import type { RequestEvent } from 'nuxt/server'
import { GOOGLE_FILE_DOWNLOADS_PER_HOUR } from '#shared/utils/google-file-download'
import { GOOGLE_TOOL_PERMISSION_WRITES_PER_MINUTE } from '#shared/utils/google-tool-catalog'
import { getRequestHeader } from 'nuxt/server'
import { createAuthRateLimitStorage } from '~~/server/utils/auth-rate-limit'
import { assertConnectorWriteRequest } from '~~/server/utils/connectors/route'
import { evaluateFeatureForEvent } from '~~/server/utils/features/context'
import { requireFeature } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import type { SpaceId } from '~~/server/utils/spaces/filters'

export const PERSONAL_GOOGLE_ONLY_CODE = 'PERSONAL_GOOGLE_ONLY'
export const GOOGLE_FEATURE_FLAG = 'google.drive'
export const GOOGLE_WRITES_PER_MINUTE = 10
export const GOOGLE_READS_PER_MINUTE = 60
export const GOOGLE_PICKER_TOKENS_PER_MINUTE = 30
export const GOOGLE_DRIVE_IMPORTS_PER_MINUTE = 10
export const GOOGLE_DRIVE_PICK_STARTS_PER_MINUTE = 10
export const GOOGLE_DRIVE_SAVES_PER_MINUTE = 10
export const GOOGLE_DRIVE_LINKS_PER_MINUTE = 20
export const GOOGLE_CALLBACK_FAILURE_KEY_PREFIX = 'google:callback-failures:'
export const GOOGLE_CALLBACKS_PER_WINDOW = 20

const RATE_LIMIT_WINDOW_SECONDS = 60
const HOUR_RATE_LIMIT_WINDOW_SECONDS = 60 * 60
const CALLBACK_RATE_LIMIT_WINDOW_SECONDS = 10 * 60
const RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS = 60

export type GoogleRateLimitBucket
  = | 'write'
    | 'read'
    | 'picker'
    | 'pick'
    | 'import'
    | 'link'
    | 'save'
    | 'download'
    | 'callback'
    | 'permission'
    | 'chat-service'
    | 'none'

const RATE_LIMIT_BUCKETS: Readonly<Record<
  Exclude<GoogleRateLimitBucket, 'none'>,
  { prefix: string, max: number, windowSeconds?: number }
>> = {
  'write': {
    prefix: 'google-rate-limit',
    max: GOOGLE_WRITES_PER_MINUTE,
  },
  'read': {
    prefix: 'google-read-rate-limit',
    max: GOOGLE_READS_PER_MINUTE,
  },
  'picker': {
    prefix: 'google-picker-rate-limit',
    max: GOOGLE_PICKER_TOKENS_PER_MINUTE,
  },
  'pick': {
    prefix: 'google-drive-pick-rate-limit',
    max: GOOGLE_DRIVE_PICK_STARTS_PER_MINUTE,
  },
  'import': {
    prefix: 'google-drive-import-rate-limit',
    max: GOOGLE_DRIVE_IMPORTS_PER_MINUTE,
  },
  'link': {
    prefix: 'google-drive-link-rate-limit',
    max: GOOGLE_DRIVE_LINKS_PER_MINUTE,
  },
  'permission': {
    prefix: 'google-tool-permission-rate-limit',
    max: GOOGLE_TOOL_PERMISSION_WRITES_PER_MINUTE,
  },
  'chat-service': {
    prefix: 'google-chat-service-rate-limit',
    max: GOOGLE_TOOL_PERMISSION_WRITES_PER_MINUTE,
  },
  'save': {
    prefix: 'google-drive-save-rate-limit',
    max: GOOGLE_DRIVE_SAVES_PER_MINUTE,
  },
  'download': {
    prefix: 'google-file-download-rate-limit',
    max: GOOGLE_FILE_DOWNLOADS_PER_HOUR,
    windowSeconds: HOUR_RATE_LIMIT_WINDOW_SECONDS,
  },
  'callback': {
    prefix: 'google-callback-rate-limit',
    max: GOOGLE_CALLBACKS_PER_WINDOW,
    windowSeconds: CALLBACK_RATE_LIMIT_WINDOW_SECONDS,
  },
}

function tooManyRequests(
  event: RequestEvent,
  retryAfterSeconds: number,
  max: number,
  windowSeconds: number = RATE_LIMIT_WINDOW_SECONDS,
) {
  event.res.headers.set('Retry-After', String(retryAfterSeconds))

  const isHourly = windowSeconds === HOUR_RATE_LIMIT_WINDOW_SECONDS
  const isLongWindow = windowSeconds > RATE_LIMIT_WINDOW_SECONDS

  return createError({
    message: 'Too many Google requests',
    status: 429,
    why: isHourly
      ? `At most ${max} Google downloads are allowed per hour`
      : isLongWindow
        ? `At most ${max} Google connection callbacks are allowed per `
        + `${windowSeconds / 60} minutes`
        : `At most ${max} Google connection requests are allowed per minute`,
    fix: isLongWindow
      ? 'Try again later'
      : 'Wait a moment before retrying',
  })
}

/**
 * A per-user KV counter, read-then-write and so a flood guard rather than
 * exact accounting. Fails closed: when KV cannot count, the request is
 * refused with `Retry-After: 60`. With a `target` the counter key is the
 * user plus that target: KV takes about one write a second per key, so
 * routes whose callers change several things in a row (the per-chat Google
 * switches, the tool permissions) count each thing on its own key and two
 * quick changes of different things never share one.
 */
export async function enforceGoogleRateLimit(
  event: RequestEvent,
  userId: number,
  bucket: Exclude<GoogleRateLimitBucket, 'none'>,
  target?: string,
): Promise<void> {
  const { max, prefix, windowSeconds = RATE_LIMIT_WINDOW_SECONDS }
    = RATE_LIMIT_BUCKETS[bucket]
  let result: { allowed: boolean, retryAfter: number | null }

  try {
    result = await createAuthRateLimitStorage(useKV(), prefix).consume(
      target ? `${userId}:${target}` : String(userId),
      { window: windowSeconds, max },
    )
  } catch {
    useRequestLogger(event).set({
      attributes: { google: { rateLimit: 'unavailable' } },
    })

    throw tooManyRequests(
      event,
      RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS,
      max,
      windowSeconds,
    )
  }

  if (!result.allowed) {
    throw tooManyRequests(
      event,
      result.retryAfter ?? RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS,
      max,
      windowSeconds,
    )
  }
}

const CROSS_SITE_FETCH_SITES: ReadonlySet<string> = new Set([
  'cross-site',
  'same-site',
])

function assertNotCrossSiteRead(event: RequestEvent): void {
  const fetchSite = getRequestHeader(event, 'sec-fetch-site')

  if (fetchSite && CROSS_SITE_FETCH_SITES.has(fetchSite)) {
    throw createError({
      message: 'Forbidden',
      status: 403,
      why: 'The request did not come from the same origin',
      fix: 'Open the page in the Besidka app',
    })
  }
}

/**
 * Refuses personal Google for the work of an organization (BES-828). Ask it
 * for the space of the file too, not only for the open one: a request can
 * name a file of another space.
 */
export async function requirePersonalGoogleSpace(
  event: Pick<RequestEvent, 'context'>,
  spaceId: SpaceId,
): Promise<void> {
  await requireFeature(event, GOOGLE_FEATURE_FLAG, spaceId)

  if (spaceId === null) {
    return
  }

  throw createError({
    message: 'This works only in your personal space',
    status: 403,
    code: PERSONAL_GOOGLE_ONLY_CODE,
    why: 'Files picked in Google Drive and files saved to it use your '
      + 'personal Google connection, which an organization never gets.',
    fix: 'Switch to your personal space, or upload the file from your device.',
  })
}

/**
 * The gate of every Google connection route, in this order: the same-origin
 * guard (the full write guard for POST and DELETE routes; for a GET only a
 * refusal of a cross-site `Sec-Fetch-Site`, because a same-origin GET sends
 * no `Origin`; none for `navigation: true`, the OAuth callbacks, which
 * Google reaches through a cross-site top-level redirect and which the
 * single-use state bound to the user protects instead), a session, the
 * `google.drive` flag active for this user (enabled and opted in) unless
 * `feature: false`, the `authorize` check when given (the bring-your-own
 * routes pass the verified email and `google.byo` gate), then the per-user rate
 * limit (before the `authorize` check with `rateLimitFirst`, so a route whose
 * gate reads D1 counts a caller first). Disconnect and the status read pass
 * `feature: false`: a user who is connected must always be able to see and
 * end the connection, even after the flag is turned off or they opt out.
 * `isSpaceWork` is for a route that brings Drive files into the open space or
 * saves its files to Drive with a personal connection. It works only in the
 * personal space (BES-828): personal Google and the Google of an organization
 * never mix, and Google's Picker needs Besidka's own Google app.
 * Returns the user id.
 */
export async function requireGoogleAccess(
  event: RequestEvent,
  options: {
    write: boolean
    rateLimit: GoogleRateLimitBucket
    feature?: boolean
    isSpaceWork?: boolean
    navigation?: boolean
    rateLimitFirst?: boolean
    authorize?: (userId: number) => Promise<void>
  },
): Promise<number> {
  if (options.write) {
    assertConnectorWriteRequest(event)
  } else if (!options.navigation) {
    assertNotCrossSiteRead(event)
  }

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)

  if (options.feature !== false) {
    await requirePersonalGoogleSpace(
      event,
      options.isSpaceWork ? await resolveRequestSpace(event, userId) : null,
    )
  }

  const bucket = options.rateLimit

  if (bucket !== 'none' && options.rateLimitFirst) {
    await enforceGoogleRateLimit(event, userId, bucket)
  }

  if (options.authorize) {
    await options.authorize(userId)
  }

  if (bucket !== 'none' && !options.rateLimitFirst) {
    await enforceGoogleRateLimit(event, userId, bucket)
  }

  useRequestLogger(event).set({ userId })

  return userId
}

export async function isGoogleFeatureActive(
  event: RequestEvent,
): Promise<boolean> {
  try {
    return (await evaluateFeatureForEvent(
      event,
      GOOGLE_FEATURE_FLAG,
      null,
    )).active
  } catch {
    return false
  }
}

/**
 * Whether the in-place Google Docs tools (BES-538) are on for this user:
 * `google.docs-edit`, a child of `google.drive`.
 */
export async function isGoogleDocsEditFeatureActive(
  event: RequestEvent,
): Promise<boolean> {
  try {
    return (await evaluateFeatureForEvent(
      event,
      'google.docs-edit',
      null,
    )).active
  } catch {
    return false
  }
}

export async function isConnectorsFeatureActive(
  event: RequestEvent,
): Promise<boolean> {
  try {
    return (await evaluateFeatureForEvent(event, 'connectors', null)).active
  } catch {
    return false
  }
}

/**
 * The failed-callback budget key of a client: a SHA-256 of its IP, so KV
 * never holds the address. Separate from the connectors budget.
 */
export async function googleCallbackClientKey(
  ip: string | null | undefined,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(ip || 'unknown'),
  )

  return `${GOOGLE_CALLBACK_FAILURE_KEY_PREFIX}${Buffer.from(digest).toString('base64url')}`
}
