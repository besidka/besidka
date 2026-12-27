import type {
  ArtifactShareCreatedVia,
  ArtifactShareStatus,
  ArtifactShareSummary,
} from '#shared/utils/artifacts'
import { and, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  ARTIFACT_SHARE_CREATE_LIMIT,
  ARTIFACT_SHARE_DAILY_LIMIT_CODE,
  ARTIFACT_SHARE_USER_LIMIT_CODE,
  ARTIFACT_SHARE_USER_MAX_ACTIVE,
} from '#shared/utils/artifact-share-policy'
import {
  ARTIFACT_SHARE_GOOGLE_DATA_CODE,
  ARTIFACT_SHARE_LIMIT_CODE,
  ARTIFACT_SHARE_MAX_ACTIVE,
  ARTIFACT_SHARE_LINK_PREFIX,
  ARTIFACT_SHARE_PATH,
  ARTIFACT_SHARE_RECENT_DAYS,
  isArtifactShareToken,
} from '#shared/utils/artifacts'
import * as schema from '~~/server/db/schema'
import {
  ARTIFACT_ERROR_CODES,
  chunkIds,
  assertNotTakenDown,
  createArtifactNotFoundError,
  decodeArtifactId,
  findOwnedArtifact,
  hasArtifactVersion,
} from '~~/server/utils/artifacts/store'
import { decodePublicId, encodePublicId } from '~~/server/utils/custom-db-types'
import { useDecryptText, useEncryptText } from '~~/server/utils/encryption'
import { isInGivenSpace, isInReachableSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export type ArtifactShareRow = typeof schema.artifactShares.$inferSelect
export type ArtifactRow = typeof schema.artifacts.$inferSelect

export const ARTIFACT_SHARE_ID_PREFIX = 'sh_'
export const ARTIFACT_SHARE_TOKEN_BYTES = 32

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000
const NEVER_ENDS_SECONDS = 253402300799

export interface CreateArtifactShareInput {
  db: DbClient
  userId: number
  artifactId: string
  expiresAt: Date | null
  pinnedVersion: number | null
  createdVia: ArtifactShareCreatedVia
  clientId?: string | null
  now?: Date
  baseUrl?: string
}

export interface CreatedArtifactShare {
  share: ArtifactShareSummary
  token: string
  url: string
}

export interface RevokeArtifactSharesResult {
  revoked: number
  notFound: string[]
}

export type ResolvedArtifactShare
  = | {
    status: 'active'
    share: ArtifactShareRow
    artifact: ArtifactRow
    version: number
  }
  | {
    status: 'taken-down'
    share: ArtifactShareRow
    artifact: ArtifactRow
  }

/**
 * Public share ids carry a prefix outside the Hashids alphabet, so a share
 * id can never be mistaken for an artifact id with the same integer.
 */
export function encodeArtifactShareId(id: number): string {
  return `${ARTIFACT_SHARE_ID_PREFIX}${encodePublicId(id)}`
}

export function decodeArtifactShareId(publicId: string): number | null {
  if (
    typeof publicId !== 'string'
    || !publicId.startsWith(ARTIFACT_SHARE_ID_PREFIX)
  ) {
    return null
  }

  const encoded = publicId.slice(ARTIFACT_SHARE_ID_PREFIX.length)

  try {
    const id = decodePublicId(encoded)

    if (!Number.isSafeInteger(id) || id <= 0) {
      return null
    }

    return encodePublicId(id) === encoded ? id : null
  } catch {
    return null
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function generateArtifactShareToken(): string {
  const bytes = new Uint8Array(ARTIFACT_SHARE_TOKEN_BYTES)

  crypto.getRandomValues(bytes)

  return toBase64Url(bytes)
}

export async function hashArtifactShareToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token),
  )

  return Array.from(new Uint8Array(digest), (byte) => {
    return byte.toString(16).padStart(2, '0')
  }).join('')
}

export function resolveArtifactShareBaseUrl(baseUrl?: string): string {
  const value = baseUrl ?? String(useRuntimeConfig().public.baseUrl ?? '')

  return value.replace(/\/$/, '')
}

/**
 * The public link carries the token as the last path segment
 * (`/artifacts/<token>`). The page answers `Referrer-Policy: no-referrer`
 * and `Cache-Control: private, no-store`, and the evlog redaction replaces
 * the token in every log field.
 */
export function buildArtifactShareUrl(token: string, baseUrl?: string): string {
  return `${resolveArtifactShareBaseUrl(baseUrl)}${ARTIFACT_SHARE_LINK_PREFIX}${token}`
}

const ARTIFACT_SHARE_RELATIVE_LINK = /^\/?artifacts\/([^#?/]+)\/?$/

function readTokenFromAbsoluteLink(candidate: string): string | null {
  let url: URL

  try {
    url = new URL(candidate)
  } catch {
    return null
  }

  const [, firstSegment, token, ...rest] = url.pathname
    .replace(/\/$/, '')
    .split('/')

  if (`/${firstSegment}` !== ARTIFACT_SHARE_PATH || !token || rest.length) {
    return null
  }

  return token
}

/**
 * Pulls the token out of a public link in any of the forms an admin may
 * paste: `https://<host>/artifacts/<token>`, `/artifacts/<token>`,
 * `artifacts/<token>`, or a bare token. Returns null for anything else.
 */
export function extractArtifactShareToken(value: string): string | null {
  const candidate = value.trim()

  if (isArtifactShareToken(candidate)) {
    return candidate
  }

  const token = readTokenFromAbsoluteLink(candidate)
    ?? candidate.match(ARTIFACT_SHARE_RELATIVE_LINK)?.[1]
    ?? null

  return token && isArtifactShareToken(token) ? token : null
}

/**
 * Matches the share rows that are live: not revoked, not taken down at the
 * share level and not past their expiry. An artifact-level takedown is
 * checked separately, on the artifact row.
 */
export function buildActiveArtifactShareFilter(now: Date = new Date()) {
  return and(
    isNull(schema.artifactShares.revokedAt),
    isNull(schema.artifactShares.takedownAt),
    or(
      isNull(schema.artifactShares.expiresAt),
      gt(schema.artifactShares.expiresAt, now),
    ),
  )
}

function shareEndedAtSql() {
  const shares = schema.artifactShares

  return sql<number>`min(
    coalesce(${shares.revokedAt}, ${NEVER_ENDS_SECONDS}),
    coalesce(${shares.takedownAt}, ${NEVER_ENDS_SECONDS}),
    coalesce(${shares.expiresAt}, ${NEVER_ENDS_SECONDS})
  )`
}

export function resolveArtifactShareStatus(
  share: Pick<ArtifactShareRow, 'revokedAt' | 'takedownAt' | 'expiresAt'>,
  now: Date,
  artifactTakedownAt: Date | null = null,
): ArtifactShareStatus {
  if (share.takedownAt || artifactTakedownAt) {
    return 'taken-down'
  }

  if (share.revokedAt) {
    return 'revoked'
  }

  if (share.expiresAt && share.expiresAt <= now) {
    return 'expired'
  }

  return 'active'
}

function createShareInvalidInputError(why: string, fix?: string) {
  return createError({
    message: 'Invalid share link settings',
    status: 400,
    code: ARTIFACT_ERROR_CODES.invalidInput,
    why,
    fix,
  })
}

async function assertPinnedVersion(
  db: DbClient,
  artifact: Pick<ArtifactRow, 'id' | 'currentVersion'>,
  pinnedVersion: number | null,
): Promise<void> {
  if (pinnedVersion === null) {
    return
  }

  const isPossible = Number.isSafeInteger(pinnedVersion)
    && pinnedVersion >= 1
    && pinnedVersion <= artifact.currentVersion

  if (
    isPossible
    && await hasArtifactVersion(db, artifact.id, pinnedVersion)
  ) {
    return
  }

  throw createShareInvalidInputError(
    `Version ${pinnedVersion} does not exist; the latest is `
    + `${artifact.currentVersion}`,
    'Pin an existing version or always show the latest one',
  )
}

interface ArtifactShareCapState {
  createdInWindow: number
  oldestInWindowAt: number | null
  activeForUser: number
  activeForArtifact: number
}

function toEpochSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000)
}

async function readArtifactShareCapState(input: {
  db: DbClient
  userId: number
  artifactInternalId: number
  now: Date
}): Promise<ArtifactShareCapState> {
  const nowSeconds = toEpochSeconds(input.now)
  const windowStart = nowSeconds - ARTIFACT_SHARE_CREATE_LIMIT.window
  const [row] = await input.db.all<{
    createdInWindow: number
    oldestInWindowAt: number | null
    activeForUser: number
    activeForArtifact: number
  }>(sql`
    select
      (
        select count(*) from artifact_shares
        where user_id = ${input.userId} and created_at > ${windowStart}
      ) as createdInWindow,
      (
        select min(created_at) from artifact_shares
        where user_id = ${input.userId} and created_at > ${windowStart}
      ) as oldestInWindowAt,
      (
        select count(*) from artifact_shares
        where user_id = ${input.userId}
          and revoked_at is null and takedown_at is null
          and (expires_at is null or expires_at > ${nowSeconds})
      ) as activeForUser,
      (
        select count(*) from artifact_shares
        where artifact_id = ${input.artifactInternalId}
          and revoked_at is null and takedown_at is null
          and (expires_at is null or expires_at > ${nowSeconds})
      ) as activeForArtifact
  `)

  return {
    createdInWindow: Number(row?.createdInWindow ?? 0),
    oldestInWindowAt: row?.oldestInWindowAt ?? null,
    activeForUser: Number(row?.activeForUser ?? 0),
    activeForArtifact: Number(row?.activeForArtifact ?? 0),
  }
}

function formatRetryWait(seconds: number): string {
  if (seconds < 3600) {
    const minutes = Math.max(1, Math.ceil(seconds / 60))

    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  }

  const hours = Math.ceil(seconds / 3600)

  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
}

function describeArtifactShareCap(
  state: ArtifactShareCapState,
  now: Date,
) {
  if (state.createdInWindow >= ARTIFACT_SHARE_CREATE_LIMIT.max) {
    const retryAfter = Math.max(
      1,
      (state.oldestInWindowAt ?? toEpochSeconds(now))
      + ARTIFACT_SHARE_CREATE_LIMIT.window
      - toEpochSeconds(now),
    )

    return createError({
      message: `You can create ${ARTIFACT_SHARE_CREATE_LIMIT.max} public `
        + 'links in 24 hours',
      status: 429,
      code: ARTIFACT_SHARE_DAILY_LIMIT_CODE,
      why: 'Revoked links count too. Try again in about '
        + `${formatRetryWait(retryAfter)}.`,
      fix: 'Reuse a link you already have, or wait',
      data: { retryAfter },
    })
  }

  if (state.activeForUser >= ARTIFACT_SHARE_USER_MAX_ACTIVE) {
    return createError({
      message: `You already have ${ARTIFACT_SHARE_USER_MAX_ACTIVE} active `
        + 'public links',
      status: 409,
      code: ARTIFACT_SHARE_USER_LIMIT_CODE,
      why: `An account can have at most ${ARTIFACT_SHARE_USER_MAX_ACTIVE} `
        + 'active public links at a time',
      fix: 'Revoke a link you no longer need, then create a new one',
    })
  }

  if (state.activeForArtifact >= ARTIFACT_SHARE_MAX_ACTIVE) {
    return createError({
      message: `This artifact already has ${ARTIFACT_SHARE_MAX_ACTIVE} `
        + 'active links',
      status: 409,
      code: ARTIFACT_SHARE_LIMIT_CODE,
      why: `An artifact can have at most ${ARTIFACT_SHARE_MAX_ACTIVE} `
        + 'active share links at a time',
      fix: 'Revoke a link you no longer need, then create a new one',
    })
  }

  return null
}

function toIso(date: Date | null): string | null {
  return date ? date.toISOString() : null
}

async function toShareSummary(input: {
  share: ArtifactShareRow
  clientName: string | null
  artifactTakedownAt: Date | null
  now: Date
  baseUrl: string
  token?: string
}): Promise<ArtifactShareSummary> {
  const status = resolveArtifactShareStatus(
    input.share,
    input.now,
    input.artifactTakedownAt,
  )
  const token = status === 'active'
    ? input.token ?? await decryptShareToken(input.share.tokenEncrypted)
    : null

  return {
    shareId: encodeArtifactShareId(input.share.id),
    url: token ? buildArtifactShareUrl(token, input.baseUrl) : null,
    createdVia: input.share.createdVia,
    clientName: input.clientName,
    pinnedVersion: input.share.pinnedVersion,
    expiresAt: toIso(input.share.expiresAt),
    revokedAt: toIso(input.share.revokedAt),
    takedownAt: toIso(input.share.takedownAt ?? input.artifactTakedownAt),
    createdAt: input.share.createdAt.toISOString(),
    status,
  }
}

async function decryptShareToken(encrypted: string): Promise<string | null> {
  try {
    return await useDecryptText(encrypted)
  } catch {
    return null
  }
}

async function findOwnedArtifactOrThrow(
  db: DbClient,
  userId: number,
  artifactId: string,
): Promise<ArtifactRow> {
  const internalId = decodeArtifactId(artifactId)

  if (internalId === null) {
    throw createArtifactNotFoundError()
  }

  const artifact = await findOwnedArtifact(db, userId, internalId)

  if (!artifact) {
    throw createArtifactNotFoundError()
  }

  return artifact
}

/**
 * Runs every refusal a new link can meet before anything is written, in this
 * order: unknown artifact (404), taken-down artifact (451), a pinned version
 * that does not exist (400), then the three share caps: ten new links in 24
 * hours per user (429 `artifact_share_daily_limit`), 25 active links per
 * user (409 `artifact_share_user_limit`) and ten active links per artifact
 * (409 `artifact_share_limit`). Returns the owned artifact row. This read is
 * a courtesy for callers that spend something before creating (MCP); the
 * atomic check is the insert in `createArtifactShare`.
 */
export async function assertArtifactShareable(input: {
  db: DbClient
  userId: number
  artifactId: string
  pinnedVersion: number | null
  now?: Date
}): Promise<ArtifactRow> {
  const artifact = await findOwnedArtifactOrThrow(
    input.db,
    input.userId,
    input.artifactId,
  )

  assertNotTakenDown(artifact)
  await assertPinnedVersion(input.db, artifact, input.pinnedVersion)

  if (artifact.googleDerivedAt) {
    throw createError({
      message: 'An artifact with Google content cannot get a public link',
      status: 409,
      code: ARTIFACT_SHARE_GOOGLE_DATA_CODE,
      why: 'It was written in a chat that holds content from Google Drive, '
        + 'Calendar or Gmail.',
      fix: 'Share the chat instead, which asks you to confirm sharing the '
        + 'Google content.',
    })
  }

  const now = input.now ?? new Date()
  const refusal = describeArtifactShareCap(
    await readArtifactShareCapState({
      db: input.db,
      userId: input.userId,
      artifactInternalId: artifact.id,
      now,
    }),
    now,
  )

  if (refusal) {
    throw refusal
  }

  return artifact
}

/**
 * Creates a public link to an owned artifact: 32 random bytes as a base64url
 * token, looked up by its sha256 (`tokenHash`) and kept encrypted
 * (`tokenEncrypted`) only so the owner can copy the link again. Refuses a
 * taken-down artifact (451), a version that does not exist (400) and, in this
 * order, ten new links in 24 hours per user (429
 * `artifact_share_daily_limit`), 25 active links per user (409
 * `artifact_share_user_limit`) and ten active links per artifact (409
 * `artifact_share_limit`). The three caps are checked inside the one
 * `INSERT ... SELECT ... WHERE` that writes the row, and D1 runs one
 * statement atomically, so parallel creates cannot overshoot them (BES-506);
 * the read in `assertArtifactShareable` only picks a readable refusal first.
 * The unused `bridge_allowed` and `storage_allowed` columns are always
 * written false (BES-506: shared artifacts are view only, and no code reads
 * them). The title is
 * copied onto the link, so a later rename never reaches visitors. The
 * token is returned to the caller and must never be logged.
 */
export async function createArtifactShare(
  input: CreateArtifactShareInput,
): Promise<CreatedArtifactShare> {
  const now = input.now ?? new Date()
  const artifact = await assertArtifactShareable({
    db: input.db,
    userId: input.userId,
    artifactId: input.artifactId,
    pinnedVersion: input.pinnedVersion,
    now,
  })

  const token = generateArtifactShareToken()
  const nowSeconds = toEpochSeconds(now)
  const windowStart = nowSeconds - ARTIFACT_SHARE_CREATE_LIMIT.window
  const expiresAtSeconds = input.expiresAt
    ? toEpochSeconds(input.expiresAt)
    : null
  const [inserted] = await input.db.all<{ id: number }>(sql`
    insert into artifact_shares (
      created_at, updated_at, artifact_id, user_id, token_hash,
      token_encrypted, created_via, client_id, pinned_version, expires_at,
      bridge_allowed, storage_allowed, title
    )
    select
      ${nowSeconds}, ${nowSeconds}, ${artifact.id}, ${input.userId},
      ${await hashArtifactShareToken(token)}, ${await useEncryptText(token)},
      ${input.createdVia}, ${input.clientId ?? null}, ${input.pinnedVersion},
      ${expiresAtSeconds}, 0, 0, ${artifact.title}
    where (
      select count(*) from artifact_shares
      where user_id = ${input.userId} and created_at > ${windowStart}
    ) < ${ARTIFACT_SHARE_CREATE_LIMIT.max}
    and (
      select count(*) from artifact_shares
      where user_id = ${input.userId}
        and revoked_at is null and takedown_at is null
        and (expires_at is null or expires_at > ${nowSeconds})
    ) < ${ARTIFACT_SHARE_USER_MAX_ACTIVE}
    and (
      select count(*) from artifact_shares
      where artifact_id = ${artifact.id}
        and revoked_at is null and takedown_at is null
        and (expires_at is null or expires_at > ${nowSeconds})
    ) < ${ARTIFACT_SHARE_MAX_ACTIVE}
    and (
      ${input.pinnedVersion} is null
      or exists (
        select 1 from artifact_versions
        where artifact_id = ${artifact.id}
          and version = ${input.pinnedVersion}
      )
    )
    returning id
  `)

  if (!inserted) {
    throw describeArtifactShareCap(
      await readArtifactShareCapState({
        db: input.db,
        userId: input.userId,
        artifactInternalId: artifact.id,
        now,
      }),
      now,
    ) ?? createError({
      message: 'The link could not be created right now',
      status: 409,
      why: 'Another link was created at the same time',
      fix: 'Try again in a moment',
    })
  }

  const [share] = await input.db
    .select()
    .from(schema.artifactShares)
    .where(eq(schema.artifactShares.id, inserted.id))
    .limit(1)

  if (!share) {
    throw createError({
      message: 'Failed to create the share link',
      status: 500,
      code: ARTIFACT_ERROR_CODES.writeFailed,
    })
  }

  const baseUrl = resolveArtifactShareBaseUrl(input.baseUrl)
  const clientName = await findOAuthClientName(input.db, share.clientId)

  return {
    share: await toShareSummary({
      share,
      clientName,
      artifactTakedownAt: artifact.takedownAt,
      now,
      baseUrl,
      token,
    }),
    token,
    url: buildArtifactShareUrl(token, baseUrl),
  }
}

async function findOAuthClientName(
  db: DbClient,
  clientId: string | null,
): Promise<string | null> {
  if (!clientId) {
    return null
  }

  const [client] = await db
    .select({ name: schema.oauthClients.name })
    .from(schema.oauthClients)
    .where(eq(schema.oauthClients.clientId, clientId))
    .limit(1)

  return client?.name ?? null
}

/**
 * Lists the links of an owned artifact: active ones first, then, with
 * `includeEnded`, links that ended (revoked, expired or taken down) in the
 * last 30 days, newest first. Active links carry the decrypted URL; ended
 * ones never do. MCP-created links name their OAuth client.
 */
export async function listArtifactShares(input: {
  db: DbClient
  userId: number
  artifactId: string
  includeEnded: boolean
  now?: Date
  baseUrl?: string
}): Promise<ArtifactShareSummary[]> {
  const now = input.now ?? new Date()
  const artifact = await findOwnedArtifactOrThrow(
    input.db,
    input.userId,
    input.artifactId,
  )
  const cutoffSeconds = Math.floor(
    (now.getTime() - ARTIFACT_SHARE_RECENT_DAYS * DAY_MILLISECONDS) / 1000,
  )
  const visible = input.includeEnded
    ? sql`${shareEndedAtSql()} >= ${cutoffSeconds}`
    : buildActiveArtifactShareFilter(now)
  const rows = await input.db
    .select({
      share: schema.artifactShares,
      clientName: schema.oauthClients.name,
    })
    .from(schema.artifactShares)
    .leftJoin(
      schema.oauthClients,
      eq(schema.oauthClients.clientId, schema.artifactShares.clientId),
    )
    .where(and(
      eq(schema.artifactShares.artifactId, artifact.id),
      eq(schema.artifactShares.userId, input.userId),
      visible,
    ))
    .orderBy(
      desc(schema.artifactShares.createdAt),
      desc(schema.artifactShares.id),
    )
  const baseUrl = resolveArtifactShareBaseUrl(input.baseUrl)
  const summaries: ArtifactShareSummary[] = []

  for (const row of rows) {
    summaries.push(await toShareSummary({
      share: row.share,
      clientName: row.clientName ?? null,
      artifactTakedownAt: artifact.takedownAt,
      now,
      baseUrl,
    }))
  }

  return summaries.sort((left, right) => {
    return Number(right.status === 'active') - Number(left.status === 'active')
  })
}

function ownedArtifactIdsSubquery(
  db: DbClient,
  userId: number,
  spaceId: SpaceId | undefined,
) {
  return db.select({ id: schema.artifacts.id })
    .from(schema.artifacts)
    .where(and(
      eq(schema.artifacts.userId, userId),
      isInGivenSpace(schema.artifacts, spaceId),
    ))
}

async function revokeByShareIds(
  db: DbClient,
  userId: number,
  spaceId: SpaceId | undefined,
  shareIds: string[],
  now: Date,
): Promise<RevokeArtifactSharesResult> {
  const notFound: string[] = []
  const decoded = new Map<number, string>()

  for (const shareId of shareIds) {
    const internalId = decodeArtifactShareId(shareId)

    if (internalId === null) {
      notFound.push(shareId)
    } else {
      decoded.set(internalId, shareId)
    }
  }

  let revoked = 0

  for (const ids of chunkIds([...decoded.keys()])) {
    const owned = await db
      .select({ id: schema.artifactShares.id })
      .from(schema.artifactShares)
      .where(and(
        inArray(schema.artifactShares.id, ids),
        inArray(
          schema.artifactShares.artifactId,
          ownedArtifactIdsSubquery(db, userId, spaceId),
        ),
      ))
    const ownedIds = new Set(owned.map((row) => {
      return row.id
    }))

    for (const id of ids) {
      if (!ownedIds.has(id)) {
        notFound.push(decoded.get(id)!)
      }
    }

    if (ownedIds.size === 0) {
      continue
    }

    const updated = await db.update(schema.artifactShares)
      .set({ revokedAt: now, updatedAt: now })
      .where(and(
        inArray(schema.artifactShares.id, [...ownedIds]),
        isNull(schema.artifactShares.revokedAt),
      ))
      .returning({ id: schema.artifactShares.id })

    revoked += updated.length
  }

  return { revoked, notFound }
}

async function revokeByArtifactIds(
  db: DbClient,
  userId: number,
  spaceId: SpaceId | undefined,
  artifactIds: string[],
  now: Date,
): Promise<RevokeArtifactSharesResult> {
  const notFound: string[] = []
  const decoded = new Map<number, string>()

  for (const artifactId of artifactIds) {
    const internalId = decodeArtifactId(artifactId)

    if (internalId === null) {
      notFound.push(artifactId)
    } else {
      decoded.set(internalId, artifactId)
    }
  }

  let revoked = 0

  for (const ids of chunkIds([...decoded.keys()])) {
    const owned = await db
      .select({ id: schema.artifacts.id })
      .from(schema.artifacts)
      .where(and(
        eq(schema.artifacts.userId, userId),
        isInGivenSpace(schema.artifacts, spaceId),
        inArray(schema.artifacts.id, ids),
      ))
    const ownedIds = new Set(owned.map((row) => {
      return row.id
    }))

    for (const id of ids) {
      if (!ownedIds.has(id)) {
        notFound.push(decoded.get(id)!)
      }
    }

    if (ownedIds.size === 0) {
      continue
    }

    const updated = await db.update(schema.artifactShares)
      .set({ revokedAt: now, updatedAt: now })
      .where(and(
        inArray(schema.artifactShares.artifactId, [...ownedIds]),
        isNull(schema.artifactShares.revokedAt),
      ))
      .returning({ id: schema.artifactShares.id })

    revoked += updated.length
  }

  return { revoked, notFound }
}

/**
 * Soft-revokes links: sets `revokedAt` and never deletes the row, because
 * viewer saved-progress retention (30 days after the last link ended) and
 * the takedown record depend on it. Pass `shareIds` (public share ids) or
 * `artifactIds` (every link of those artifacts). Ownership is checked by a
 * subquery on `artifacts`, so foreign and unknown ids land in `notFound`
 * and are never touched. Already revoked links count as found but not as
 * revoked.
 */
export async function revokeArtifactShares(input: {
  db: DbClient
  userId: number
  spaceId?: SpaceId
  shareIds?: string[]
  artifactIds?: string[]
  now?: Date
}): Promise<RevokeArtifactSharesResult> {
  const now = input.now ?? new Date()
  const byShare = await revokeByShareIds(
    input.db,
    input.userId,
    input.spaceId,
    [...new Set(input.shareIds ?? [])],
    now,
  )
  const byArtifact = await revokeByArtifactIds(
    input.db,
    input.userId,
    input.spaceId,
    [...new Set(input.artifactIds ?? [])],
    now,
  )

  return {
    revoked: byShare.revoked + byArtifact.revoked,
    notFound: [...byShare.notFound, ...byArtifact.notFound],
  }
}

export async function findArtifactShareByToken(input: {
  db: DbClient
  token: string
}): Promise<{ share: ArtifactShareRow, artifact: ArtifactRow } | null> {
  if (!isArtifactShareToken(input.token)) {
    return null
  }

  const [row] = await input.db
    .select({
      share: schema.artifactShares,
      artifact: schema.artifacts,
    })
    .from(schema.artifactShares)
    .innerJoin(schema.artifacts, and(
      eq(schema.artifacts.id, schema.artifactShares.artifactId),
      eq(schema.artifacts.userId, schema.artifactShares.userId),
      isInReachableSpace(schema.artifacts),
      gt(schema.artifacts.currentVersion, 0),
    ))
    .where(eq(
      schema.artifactShares.tokenHash,
      await hashArtifactShareToken(input.token),
    ))
    .limit(1)

  return row ?? null
}

/**
 * Resolves a public link by its token: null for an unknown, malformed,
 * revoked or expired link (callers answer 404), `taken-down` when the link
 * or its artifact was taken down (callers answer 410), otherwise the share,
 * the artifact and the version to show (the pinned one, else the current
 * one).
 */
export async function resolveActiveArtifactShare(input: {
  db: DbClient
  token: string | null | undefined
  now?: Date
}): Promise<ResolvedArtifactShare | null> {
  if (!input.token) {
    return null
  }

  const now = input.now ?? new Date()
  const row = await findArtifactShareByToken({
    db: input.db,
    token: input.token,
  })

  if (!row) {
    return null
  }

  const { share, artifact } = row

  if (share.revokedAt || (share.expiresAt && share.expiresAt <= now)) {
    return null
  }

  if (artifact.googleDerivedAt) {
    return null
  }

  if (share.takedownAt || artifact.takedownAt) {
    return { status: 'taken-down', share, artifact }
  }

  const version = share.pinnedVersion ?? artifact.currentVersion

  if (version < 1 || version > artifact.currentVersion) {
    return null
  }

  return { status: 'active', share, artifact, version }
}
