import { and, eq } from 'drizzle-orm'
import {
  GOOGLE_BYO_KEY_PROVIDER,
  isGoogleOAuthClientId,
  isGoogleOAuthClientSecret,
} from '#shared/utils/google-byo'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'

type DbClient = ReturnType<typeof useDb>

export interface GoogleByoClientCredentials {
  clientId: string
  clientSecret: string
}

export interface GoogleByoStoredClient extends GoogleByoClientCredentials {
  acknowledgedAt?: string
}

function toBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

/**
 * Compares two texts without stopping at the first differing byte: every
 * byte of the longer one is visited, and a length difference counts as a
 * mismatch.
 */
function areTextsEqualInConstantTime(left: string, right: string): boolean {
  const leftBytes = toBytes(left)
  const rightBytes = toBytes(right)
  const longest = Math.max(leftBytes.length, rightBytes.length)
  let mismatch = leftBytes.length ^ rightBytes.length

  for (let index = 0; index < longest; index++) {
    mismatch |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0)
  }

  return mismatch === 0
}

/**
 * Whether the stored client and these credentials are the same pair. Id and
 * secret are both always compared, in constant time, and a client that is
 * missing or unreadable is never the same.
 */
export function isSameGoogleByoClient(
  stored: GoogleByoClientCredentials | null,
  credentials: GoogleByoClientCredentials,
): boolean {
  if (!stored) {
    return false
  }

  const isSameId = areTextsEqualInConstantTime(
    stored.clientId,
    credentials.clientId,
  )
  const isSameSecret = areTextsEqualInConstantTime(
    stored.clientSecret,
    credentials.clientSecret,
  )

  return isSameId && isSameSecret
}

function isOwnKeyRow(userId: number) {
  return and(
    eq(schema.keys.userId, userId),
    eq(schema.keys.provider, GOOGLE_BYO_KEY_PROVIDER),
  )
}

function logUnreadable(logger: LoggerLike | undefined, exception: unknown) {
  logger?.set({
    attributes: {
      google: {
        byoClientUnreadable: 'failed',
        ...exceptionSummary(exception),
      },
    },
  })
}

function parseAcknowledgedAt(value: unknown): string | undefined {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
    ? value
    : undefined
}

function parseStoredClient(
  plain: string,
  logger?: LoggerLike,
): GoogleByoStoredClient | null {
  let value: unknown

  try {
    value = JSON.parse(plain)
  } catch (exception) {
    logUnreadable(logger, exception)

    return null
  }

  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as Record<string, unknown>

  if (
    typeof candidate.clientId !== 'string'
    || typeof candidate.clientSecret !== 'string'
    || !isGoogleOAuthClientId(candidate.clientId)
    || !isGoogleOAuthClientSecret(candidate.clientSecret)
  ) {
    return null
  }

  const acknowledgedAt = parseAcknowledgedAt(candidate.acknowledgedAt)

  return {
    clientId: candidate.clientId,
    clientSecret: candidate.clientSecret,
    ...acknowledgedAt ? { acknowledgedAt } : {},
  }
}

/**
 * The user's own OAuth client, decrypted. The only place that decrypts
 * the stored client: it lives in one `keys` row of the
 * `google-oauth-client` kind as one encrypted JSON value holding the
 * client id and secret, and the time the user acknowledged that the project
 * is theirs (absent on a client saved before the acknowledgement existed).
 * `null` when nothing is stored or the value cannot be decrypted or read.
 * The secret never leaves the server.
 */
export async function readGoogleByoClient(
  db: DbClient,
  userId: number,
  logger?: LoggerLike,
): Promise<GoogleByoStoredClient | null> {
  const [row] = await db
    .select({ apiKey: schema.keys.apiKey })
    .from(schema.keys)
    .where(isOwnKeyRow(userId))
    .limit(1)

  if (!row) {
    return null
  }

  let plain: string

  try {
    plain = await useDecryptText(row.apiKey)
  } catch (exception) {
    logUnreadable(logger, exception)

    return null
  }

  return parseStoredClient(plain, logger)
}

/**
 * Whether a client is stored, without decrypting anything: the status
 * route answers only "saved" or "not saved", so a status read never
 * touches the secret.
 */
export async function hasStoredGoogleByoClient(
  db: DbClient,
  userId: number,
): Promise<boolean> {
  const [row] = await db
    .select({ id: schema.keys.id })
    .from(schema.keys)
    .where(isOwnKeyRow(userId))
    .limit(1)

  return !!row
}

/**
 * Whether saving these credentials changes the stored client: a different
 * client id, a different client secret, or a stored value that can no
 * longer be read. The caller then ends the connection made with the old
 * client and clears its Always allow grants before saving, because the
 * refresh token belongs to that client and a new secret is a new trust
 * decision. Saving the same pair again changes nothing. Nothing is logged
 * from the compared values.
 */
export async function isGoogleByoClientChange(
  db: DbClient,
  userId: number,
  credentials: GoogleByoClientCredentials,
): Promise<boolean> {
  if (!await hasStoredGoogleByoClient(db, userId)) {
    return false
  }

  const previous = await readGoogleByoClient(db, userId)

  return !isSameGoogleByoClient(previous, credentials)
}

/**
 * Whether these credentials are still the stored client: `false` when no
 * client is stored, the stored value cannot be read, or its client id or
 * secret differ. A connect checks it right before saving, so a grant made
 * with a client that was replaced or removed meanwhile is never stored.
 * Nothing is logged from the compared values.
 */
export async function isStoredGoogleByoClient(
  db: DbClient,
  userId: number,
  credentials: GoogleByoClientCredentials,
): Promise<boolean> {
  const stored = await readGoogleByoClient(db, userId)

  return isSameGoogleByoClient(stored, credentials)
}

/**
 * The acknowledgement time to store with these credentials: the stored one
 * when the same client id and secret are saved again (the user acknowledged
 * that exact client once), otherwise `now`, because a new pair or a client
 * stored before the acknowledgement existed needs the user's confirmation
 * now.
 */
export async function resolveGoogleByoAcknowledgedAt(
  db: DbClient,
  userId: number,
  credentials: GoogleByoClientCredentials,
  now: string,
): Promise<string> {
  const previous = await readGoogleByoClient(db, userId)

  return previous?.acknowledgedAt
    && isSameGoogleByoClient(previous, credentials)
    ? previous.acknowledgedAt
    : now
}

/**
 * Creates or replaces the stored client as one encrypted JSON value (client
 * id, secret and the ISO time the user acknowledged that the project is
 * theirs; values stored before the acknowledgement existed have no
 * `acknowledgedAt` and are read as before), in a single upsert on the unique
 * `(user_id, provider)` index, so two saves at the same moment cannot
 * collide.
 */
export async function saveGoogleByoClient(
  db: DbClient,
  userId: number,
  credentials: GoogleByoClientCredentials,
  acknowledgedAt: string,
): Promise<void> {
  const apiKey = await useEncryptText(JSON.stringify({
    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,
    acknowledgedAt,
  }))
  const now = new Date()

  await db
    .insert(schema.keys)
    .values({
      userId,
      provider: GOOGLE_BYO_KEY_PROVIDER,
      apiKey,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [schema.keys.userId, schema.keys.provider],
      set: { apiKey, updatedAt: now },
    })
}

export async function deleteGoogleByoClient(
  db: DbClient,
  userId: number,
): Promise<boolean> {
  const deleted = await db
    .delete(schema.keys)
    .where(isOwnKeyRow(userId))
    .returning({ id: schema.keys.id })

  return deleted.length > 0
}
