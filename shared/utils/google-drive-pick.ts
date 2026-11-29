export const GOOGLE_DRIVE_PICK_QUERY_KEY = 'google-drive-pick'
export const GOOGLE_DRIVE_PICK_RETURN_PATH_MAX = 200
export const GOOGLE_DRIVE_PICK_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/

export const GOOGLE_DRIVE_PICK_OUTCOMES = [
  'canceled',
  'other-account',
  'error',
] as const

export type GoogleDrivePickOutcome = typeof GOOGLE_DRIVE_PICK_OUTCOMES[number]

export type GoogleDrivePickReturn
  = | { kind: 'picked', pickId: string }
    | { kind: 'canceled' }
    | { kind: 'other-account' }
    | { kind: 'error' }

export const GOOGLE_PICKER_MODES = ['auto', 'redirect', 'iframe'] as const

export type GooglePickerMode = typeof GOOGLE_PICKER_MODES[number]

export type ResolvedGooglePickerMode = Exclude<GooglePickerMode, 'auto'>

const RETURN_PATH_PATTERN
  = /^\/chats(?:\/[A-Za-z0-9_-]+)+(?:\?[A-Za-z0-9_-]+=[A-Za-z0-9_-]*(?:&[A-Za-z0-9_-]+=[A-Za-z0-9_-]*){0,4})?$/
const SAFE_QUERY_PART_PATTERN = /^[A-Za-z0-9_-]*$/
const RETURN_QUERY_MAX_PARAMS = 5
const WEBKIT_TOKEN_PATTERN = /\bAppleWebKit\//
const NON_SAFARI_ENGINE_PATTERN
  = /\b(?:Chrome|Chromium|CriOS|Edg|EdgiOS|EdgA|Firefox|FxiOS|Android)\b/

/**
 * Whether `path` may be the page the redirect Picker returns to: a
 * same-origin path under `/chats/` made only of path segments with
 * letters, digits, `_` and `-`, optionally followed by up to five query
 * parameters whose names and values use the same characters, at most 200
 * characters in all. That rules out a scheme, a host (`//`), a backslash,
 * dot segments, encoded characters and a fragment.
 */
export function isGoogleDrivePickReturnPath(path: unknown): path is string {
  return typeof path === 'string'
    && path.length <= GOOGLE_DRIVE_PICK_RETURN_PATH_MAX
    && RETURN_PATH_PATTERN.test(path)
}

/**
 * The return path for the current page: the route path plus the query
 * parameters that `isGoogleDrivePickReturnPath` accepts (a project id on a
 * new chat, for example), without the redirect Picker's own parameter.
 * Parameters with other characters, repeated values and anything past the
 * fifth are left out.
 */
export function buildGoogleDrivePickReturnPath(
  path: string,
  query: Record<string, unknown> | undefined,
): string {
  const params = Object.entries(query ?? {}).filter(([key, value]) => {
    return key !== GOOGLE_DRIVE_PICK_QUERY_KEY
      && key.length > 0
      && SAFE_QUERY_PART_PATTERN.test(key)
      && typeof value === 'string'
      && SAFE_QUERY_PART_PATTERN.test(value)
  }).slice(0, RETURN_QUERY_MAX_PARAMS)

  if (params.length === 0) {
    return path
  }

  const search = params.map(([key, value]) => `${key}=${value}`).join('&')

  return `${path}?${search}`
}

export function isGoogleDrivePickId(value: unknown): value is string {
  return typeof value === 'string' && GOOGLE_DRIVE_PICK_ID_PATTERN.test(value)
}

export function readGoogleDrivePickReturn(
  value: unknown,
): GoogleDrivePickReturn | null {
  if (typeof value !== 'string') {
    return null
  }

  if (value === 'canceled' || value === 'other-account' || value === 'error') {
    return { kind: value }
  }

  return isGoogleDrivePickId(value) ? { kind: 'picked', pickId: value } : null
}

/**
 * WebKit as shipped by Safari: `AppleWebKit/` without the token of another
 * engine or browser shell. Safari on macOS and a Safari web app added to
 * the Dock both match; Chrome, Edge and Firefox on macOS do not.
 */
export function isSafariWebKitUserAgent(userAgent: string): boolean {
  return WEBKIT_TOKEN_PATTERN.test(userAgent)
    && !NON_SAFARI_ENGINE_PATTERN.test(userAgent)
}

/**
 * Which Drive Picker to open. `redirect` and `iframe` are forced by the
 * owner through `NUXT_PUBLIC_GOOGLE_PICKER_MODE`; `auto` (and any unknown
 * value) picks the redirect Picker on every iOS and iPadOS browser and
 * installed app and on Safari's WebKit elsewhere, where Google's frame
 * loses its storage access, and the frame Picker everywhere else.
 */
export function resolveGooglePickerMode(
  configured: unknown,
  environment: { userAgent: string, isIosDevice: boolean },
): ResolvedGooglePickerMode {
  if (configured === 'redirect' || configured === 'iframe') {
    return configured
  }

  if (environment.isIosDevice) {
    return 'redirect'
  }

  return isSafariWebKitUserAgent(environment.userAgent) ? 'redirect' : 'iframe'
}
