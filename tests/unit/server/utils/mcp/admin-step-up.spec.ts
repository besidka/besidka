import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  guardAdminScopeAuthorization,
  isAdminScopeStepUpNeeded,
} from '~~/server/utils/mcp/admin-step-up'

const mocks = vi.hoisted(() => ({
  hasRecentStepUp: vi.fn(),
  isFeatureAdminUserId: vi.fn(),
  isAdminTwoFactorRequired: vi.fn(),
}))

vi.mock('~~/server/utils/admin/step-up', () => ({
  hasRecentStepUp: mocks.hasRecentStepUp,
}))

vi.mock('~~/server/utils/mcp/admin-scopes', () => ({
  isFeatureAdminUserId: mocks.isFeatureAdminUserId,
}))

vi.mock('~~/server/utils/features/evaluate', () => ({
  isAdminTwoFactorRequired: mocks.isAdminTwoFactorRequired,
}))

const db = {} as never
const session = { userId: 7, token: 'session-token' }
const SCOPE = 'openid chats:read admin:features'

describe('admin scope step-up', () => {
  beforeEach(() => {
    mocks.hasRecentStepUp.mockReset().mockResolvedValue(false)
    mocks.isFeatureAdminUserId.mockReset().mockResolvedValue(true)
    mocks.isAdminTwoFactorRequired.mockReset().mockReturnValue(true)
  })

  it('is needed for an admin with no fresh code', async () => {
    expect(await isAdminScopeStepUpNeeded(db, session, SCOPE.split(' ')))
      .toBe(true)
  })

  it.each([
    ['the admin scope is not asked for', () => {}, ['chats:read'], session],
    ['nobody is signed in', () => {}, ['admin:features'], null],
    ['the code is fresh', () => {
      mocks.hasRecentStepUp.mockResolvedValue(true)
    }, ['admin:features'], session],
    ['the user is not an admin', () => {
      mocks.isFeatureAdminUserId.mockResolvedValue(false)
    }, ['admin:features'], session],
    ['admins need no two-factor authentication', () => {
      mocks.isAdminTwoFactorRequired.mockReturnValue(false)
    }, ['admin:features'], session],
  ])('is not needed when %s', async (_label, arrange, scopes, current) => {
    arrange()

    expect(await isAdminScopeStepUpNeeded(db, current, scopes)).toBe(false)
  })

  it('shows the consent page again instead of skipping it', async () => {
    expect(await guardAdminScopeAuthorization(db, session, { scope: SCOPE }))
      .toEqual({ scope: SCOPE, prompt: 'consent' })
    expect(await guardAdminScopeAuthorization(db, session, {
      scope: SCOPE,
      prompt: 'login',
    })).toEqual({ scope: SCOPE, prompt: 'login consent' })
  })

  it('treats a request without a scope as a request for every scope',
    async () => {
      expect(await guardAdminScopeAuthorization(db, session, {}))
        .toEqual({ prompt: 'consent' })
    })

  it('leaves a request alone that already shows the page', async () => {
    expect(await guardAdminScopeAuthorization(db, session, {
      scope: SCOPE,
      prompt: 'consent',
    })).toBeNull()
  })

  it('drops the admin scope when no page may be shown', async () => {
    expect(await guardAdminScopeAuthorization(db, session, {
      scope: SCOPE,
      prompt: 'none',
    })).toEqual({ scope: 'openid chats:read', prompt: 'none' })
  })

  it('changes nothing after a fresh code', async () => {
    mocks.hasRecentStepUp.mockResolvedValue(true)

    expect(await guardAdminScopeAuthorization(db, session, { scope: SCOPE }))
      .toBeNull()
  })
})
