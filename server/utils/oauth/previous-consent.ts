import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm'
import type { PreviousMcpConsent } from '#shared/utils/mcp-oauth-scopes'
import * as schema from '~~/server/db/schema'
import { findSupersededClientIds } from '~~/server/utils/oauth/revoke-superseded-clients'
import type { OAuthClientIdentity } from '~~/server/utils/oauth/revoke-superseded-clients'
import { parseStoredOAuthScopes } from '~~/server/utils/oauth/stored-scopes'

const CONSENT_LIMIT = 50

/**
 * What the user allowed the last time they connected this app, or `null` for
 * a first connection. The consent of the same client wins. Without one, the
 * newest consent of an earlier client with the same name and the identical
 * redirect URIs counts, the match that `revokeSupersededClients` uses,
 * because claude.ai registers a new client on every reconnect. A client that
 * Besidka disabled does not count as an earlier one. `isSameClient`
 * tells the two apart: only the same client already holds these permissions,
 * and a name and redirect URIs are chosen by whoever registers a client.
 */
export async function findPreviousConsent(
  db: ReturnType<typeof useDb>,
  userId: number,
  current: OAuthClientIdentity,
): Promise<PreviousMcpConsent | null> {
  const [ownConsent] = await db.select({
    scopes: schema.oauthConsents.scopes,
  })
    .from(schema.oauthConsents)
    .where(and(
      eq(schema.oauthConsents.userId, userId),
      eq(schema.oauthConsents.clientId, current.clientId),
    ))
    .orderBy(desc(schema.oauthConsents.updatedAt))
    .limit(1)

  if (ownConsent) {
    return {
      isSameClient: true,
      scopes: parseStoredOAuthScopes(ownConsent.scopes),
    }
  }

  const consents = await db.select({
    clientId: schema.oauthConsents.clientId,
    scopes: schema.oauthConsents.scopes,
  })
    .from(schema.oauthConsents)
    .where(eq(schema.oauthConsents.userId, userId))
    .orderBy(desc(schema.oauthConsents.updatedAt))
    .limit(CONSENT_LIMIT)

  if (!consents.length) {
    return null
  }

  const candidates = await db.select({
    clientId: schema.oauthClients.clientId,
    name: schema.oauthClients.name,
    redirectUris: schema.oauthClients.redirectUris,
    createdAt: schema.oauthClients.createdAt,
  })
    .from(schema.oauthClients)
    .where(and(
      inArray(
        schema.oauthClients.clientId,
        consents.map(consent => consent.clientId),
      ),
      or(
        isNull(schema.oauthClients.disabled),
        eq(schema.oauthClients.disabled, false),
      ),
    ))
  const matchedClientIds = findSupersededClientIds(current, candidates)
  const matchedConsent = consents.find((consent) => {
    return matchedClientIds.includes(consent.clientId)
  })

  return matchedConsent
    ? {
      isSameClient: false,
      scopes: parseStoredOAuthScopes(matchedConsent.scopes),
    }
    : null
}
