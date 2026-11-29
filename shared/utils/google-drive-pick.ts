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

const RETURN_PATH_PATTERN = /^\/chats(?:\/[A-Za-z0-9_-]+)+$/
const WEBKIT_TOKEN_PATTERN = /\bAppleWebKit\//
const NON_SAFARI_ENGINE_PATTERN
  = /\b(?:Chrome|Chromium|CriOS|Edg|EdgiOS|EdgA|Firefox|FxiOS|Android)\b/

/**
 * Whether `path` may be the page the redirect Picker returns to: a
 * same-origin path under `/chats/` made only of path segments with
 * letters, digits, `_` and `-`, at most 200 characters. That rules out a
 * scheme, a host (`//`), a backslash, dot segments, a query and a fragment.
 */
export function isGoogleDrivePickReturnPath(path: unknown): path is string {
  return typeof path === 'string'
    && path.length <= GOOGLE_DRIVE_PICK_RETURN_PATH_MAX
    && RETURN_PATH_PATTERN.test(path)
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
