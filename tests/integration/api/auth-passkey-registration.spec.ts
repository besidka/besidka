import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import {
  createAuthHarness,
  insertAuthUser,
  mergeCookies,
} from '../../setup/helpers/auth-harness'
import type { AuthHarness } from '../../setup/helpers/auth-harness'

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: vi.fn() }),
}))

vi.mock('~~/server/utils/account/security-emails', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/account/security-emails')
  >()

  return Object.fromEntries(Object.keys(original).map((name) => {
    return [name, vi.fn(async () => {})]
  }))
})

vi.mock('~~/server/utils/analytics/activation', () => ({
  recordSignupActivation: vi.fn(async () => {}),
  resolveSignupUtm: vi.fn(async () => null),
}))

const PASSWORD = 'Password123!'
const EMAIL = 'person@example.test'
const OPTIONS_PATH = '/api/auth/passkey/generate-register-options'
const VERIFY_PATH = '/api/auth/passkey/verify-registration'

describe('adding a passkey through Better Auth', () => {
  let harness: AuthHarness
  let cookie: string

  async function signUpAndIn(): Promise<string> {
    const { useServerAuth } = await import('~~/server/utils/auth')
    const context = await useServerAuth().$context
    const user = await insertAuthUser(harness.testDb.db, {
      name: 'Person',
      email: EMAIL,
      emailVerified: true,
    })

    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: await context.password.hash(PASSWORD),
    })

    return mergeCookies('', await harness.request('/api/auth/sign-in/email', {
      body: { email: EMAIL, password: PASSWORD },
    }))
  }

  async function setSessionAge(minutes: number): Promise<void> {
    await harness.testDb.db.update(schema.sessions).set({
      createdAt: new Date(Date.now() - minutes * 60_000),
    })
  }

  function verifyRegistration(): Promise<Response> {
    return harness.request(VERIFY_PATH, {
      body: { response: { id: 'credential' } },
      cookie,
    })
  }

  beforeEach(async () => {
    vi.resetModules()
    harness = await createAuthHarness()
    cookie = await signUpAndIn()
  })

  afterEach(() => {
    harness.close()
    vi.unstubAllGlobals()
  })

  it('offers registration after a recent sign-in', async () => {
    await setSessionAge(9)

    const response = await harness.request(OPTIONS_PATH, { cookie })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      challenge: expect.any(String),
    })
  })

  it('refuses both steps after an older sign-in, although the cached session '
    + 'looks new', async () => {
    await setSessionAge(11)

    for (const response of [
      await harness.request(OPTIONS_PATH, { cookie }),
      await verifyRegistration(),
    ]) {
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({
        code: 'SESSION_NOT_FRESH',
      })
    }

    expect(await harness.testDb.db.select().from(schema.passkeys)).toEqual([])
  })

  it('does not answer a verify step after a recent sign-in with the age error',
    async () => {
      await setSessionAge(9)

      const response = await verifyRegistration()

      expect(await response.json()).not.toMatchObject({
        code: 'SESSION_NOT_FRESH',
      })
    })

  it('leaves a request without a session to Better Auth', async () => {
    const response = await harness.request(OPTIONS_PATH)

    expect(response.status).toBe(401)
  })
})
