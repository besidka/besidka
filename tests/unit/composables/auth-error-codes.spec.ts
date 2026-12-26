import { BASE_ERROR_CODES } from 'better-auth'
import { twoFactor } from 'better-auth/plugins'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  installMockNuxtState,
  resetMockNuxtState,
} from '../../setup/helpers/nuxt-state'

const { useAuth } = await import('../../../app/composables/auth')

// The real client, not a mock: a mocked `errorCodes` hid that the client
// answers every unknown property with a function.
describe('useAuth errorCodes with the real Better Auth client', () => {
  beforeEach(() => {
    resetMockNuxtState()
    installMockNuxtState()
  })

  it.each([
    'INVALID_PASSWORD',
    'SESSION_NOT_FRESH',
    'FAILED_TO_UNLINK_LAST_ACCOUNT',
  ] as const)('has the base code %s that the server sends', (name) => {
    expect(useAuth().errorCodes[name].code).toBe(BASE_ERROR_CODES[name].code)
  })

  it.each([
    'INVALID_CODE',
    'INVALID_BACKUP_CODE',
    'ACCOUNT_TEMPORARILY_LOCKED',
    'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
    'INVALID_TWO_FACTOR_COOKIE',
  ] as const)('has the 2FA code %s that the server sends', (name) => {
    expect(useAuth().errorCodes[name].code)
      .toBe(twoFactor().$ERROR_CODES[name].code)
  })
})
