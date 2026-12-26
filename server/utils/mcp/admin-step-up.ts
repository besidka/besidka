import {
  isMcpAdminScope,
  MCP_OAUTH_SCOPES,
  withoutMcpAdminScopes,
} from '#shared/utils/mcp-oauth-scopes'
import { hasRecentStepUp } from '~~/server/utils/admin/step-up'
import { isAdminTwoFactorRequired } from '~~/server/utils/features/evaluate'
import { isFeatureAdminUserId } from '~~/server/utils/mcp/admin-scopes'

type DbClient = ReturnType<typeof useDb>

export interface AdminScopeSession {
  userId: number
  token: string
}

function readRequestedScopes(scope: unknown): string[] {
  return typeof scope === 'string'
    ? scope.split(' ').filter(Boolean)
    : [...MCP_OAUTH_SCOPES]
}

/**
 * True when an admin is about to hand out `admin:features` from a session
 * with no fresh authenticator code. The scope lets an app change feature
 * access over MCP, where nobody can type a code, so the code is asked for
 * before the permission is given.
 */
export async function isAdminScopeStepUpNeeded(
  db: DbClient,
  session: AdminScopeSession | null,
  scopes: readonly string[],
): Promise<boolean> {
  if (
    !session
    || !isAdminTwoFactorRequired()
    || !scopes.some(isMcpAdminScope)
  ) {
    return false
  }

  if (await hasRecentStepUp(db, session.token)) {
    return false
  }

  return await isFeatureAdminUserId(db, session.userId)
}

/**
 * Better Auth skips the consent page when the user already approved the
 * requested permissions, so a signed-in session could get a new token with
 * `admin:features` and no code. Returns the authorization query that shows
 * the page again, or null when nothing changes. `prompt=none` forbids any
 * page, so that request loses the admin permission instead.
 */
export async function guardAdminScopeAuthorization(
  db: DbClient,
  session: AdminScopeSession | null,
  query: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const scopes = readRequestedScopes(query.scope)

  if (!await isAdminScopeStepUpNeeded(db, session, scopes)) {
    return null
  }

  const prompts = typeof query.prompt === 'string'
    ? query.prompt.split(' ').filter(Boolean)
    : []

  if (prompts.includes('none')) {
    return { ...query, scope: withoutMcpAdminScopes(scopes).join(' ') }
  }

  if (prompts.includes('consent')) {
    return null
  }

  return { ...query, prompt: [...prompts, 'consent'].join(' ') }
}
