import { TWO_FACTOR_ERROR_CODES } from 'better-auth/client/plugins'

/**
 * Codes that the app compares with `error.code` of an auth request.
 *
 * Do not read them from `client.$ERROR_CODES`. The Better Auth client is a
 * proxy: its types have that property, but at runtime every unknown property
 * is a function that calls an endpoint, so a comparison never matches.
 *
 * Better Auth exports its base codes only from server entries, so the ones in
 * use are listed here. The spec compares them with the library.
 */
export const AUTH_ERROR_CODES = {
  ...TWO_FACTOR_ERROR_CODES,
  INVALID_PASSWORD: { code: 'INVALID_PASSWORD' },
  SESSION_NOT_FRESH: { code: 'SESSION_NOT_FRESH' },
  FAILED_TO_UNLINK_LAST_ACCOUNT: { code: 'FAILED_TO_UNLINK_LAST_ACCOUNT' },
} as const
