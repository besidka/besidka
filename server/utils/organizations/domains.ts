import type {
  OrganizationDomainItem,
  OrganizationDomainState,
} from '#shared/types/organization-domains.d'
import type { OrganizationJoinMode } from '#shared/utils/organization-domains'
import type { SQL } from 'drizzle-orm'
import type { DomainProof } from '~~/server/utils/organizations/domain-proof'
import {
  and,
  asc,
  count,
  eq,
  gt,
  isNotNull,
  lt,
  lte,
  ne,
  notExists,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  MAX_ORGANIZATION_DOMAINS,
  ORGANIZATION_DOMAIN_CHECK_HOURS,
  ORGANIZATION_DOMAIN_GRACE_DAYS,
  buildDomainRecordName,
  buildDomainRecordValue,
} from '#shared/utils/organization-domains'
import * as schema from '~~/server/db/schema'
import { readDomainProof } from '~~/server/utils/organizations/domain-proof'

/**
 * The email domains that an organization has proven (BES-766). Everything
 * that lets a person in by their address goes through `isDomainActive`.
 */

type DbClient = ReturnType<typeof useDb>

export type OrganizationDomainRow
  = typeof schema.organizationDomains.$inferSelect

const HOUR_IN_MS = 60 * 60 * 1000
const GRACE_IN_MS = ORGANIZATION_DOMAIN_GRACE_DAYS * 24 * HOUR_IN_MS
const TOKEN_BYTES = 16

const { organizationDomains, organizationJoinRequests, organizations } = schema

function getGraceCutoff(now: Date): Date {
  return new Date(now.getTime() - GRACE_IN_MS)
}

/**
 * The condition of a domain that opens its organization. It needs no
 * schedule to end: when nobody has seen the record for days, it is false,
 * also if the hourly check does not run.
 */
export function isDomainActive(now: Date = new Date()): SQL {
  return and(
    isNotNull(organizationDomains.verifiedAt),
    gt(organizationDomains.provenAt, getGraceCutoff(now)),
  )!
}

function readDomainState(
  row: OrganizationDomainRow,
  now: Date,
): OrganizationDomainState {
  if (
    !row.verifiedAt
    || !row.provenAt
    || row.provenAt <= getGraceCutoff(now)
  ) {
    return 'unverified'
  }

  return row.checkedAt && row.checkedAt > row.provenAt ? 'missing' : 'verified'
}

export function toOrganizationDomainItem(
  row: OrganizationDomainRow,
  now: Date = new Date(),
): OrganizationDomainItem {
  const state = readDomainState(row, now)

  return {
    id: String(row.id),
    domain: row.domain,
    state,
    joinMode: row.joinMode,
    recordName: buildDomainRecordName(row.domain),
    recordValue: buildDomainRecordValue(row.token),
    provenAt: row.provenAt?.toISOString() ?? null,
    endsAt: state === 'missing'
      ? new Date(row.provenAt!.getTime() + GRACE_IN_MS).toISOString()
      : null,
  }
}

export async function listOrganizationDomains(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationDomainRow[]> {
  return await db
    .select()
    .from(organizationDomains)
    .where(eq(organizationDomains.organizationId, organizationId))
    .orderBy(asc(organizationDomains.domain))
}

export async function findOrganizationDomain(
  db: DbClient,
  organizationId: number,
  domainId: number,
): Promise<OrganizationDomainRow | null> {
  const [row] = await db
    .select()
    .from(organizationDomains)
    .where(and(
      eq(organizationDomains.id, domainId),
      eq(organizationDomains.organizationId, organizationId),
    ))
    .limit(1)

  return row ?? null
}

function createToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES))

  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Adds a claim that proves nothing yet. Every claim has its own token, so the
 * record of one organization cannot prove the domain for another one. The
 * limit is part of the statement. Null means that the limit is reached or
 * that the domain is on the list already.
 */
export async function addOrganizationDomain(
  db: DbClient,
  organizationId: number,
  domain: string,
): Promise<OrganizationDomainRow | null> {
  const now = Math.floor(Date.now() / 1000)
  const [created] = await db.all<{ id: number }>(sql`
    insert into ${organizationDomains}
      (created_at, updated_at, organization_id, domain, token, join_mode)
    select ${now}, ${now}, ${organizationId}, ${domain}, ${createToken()},
      'approval'
    where (
      select count(*) from ${organizationDomains}
      where organization_id = ${organizationId}
    ) < ${MAX_ORGANIZATION_DOMAINS}
    on conflict do nothing
    returning id
  `)

  return created
    ? await findOrganizationDomain(db, organizationId, created.id)
    : null
}

export async function countOrganizationDomains(
  db: DbClient,
  organizationId: number,
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(organizationDomains)
    .where(eq(organizationDomains.organizationId, organizationId))

  return row?.total ?? 0
}

export async function setOrganizationDomainJoinMode(
  db: DbClient,
  domain: Pick<OrganizationDomainRow, 'id' | 'organizationId'>,
  joinMode: OrganizationJoinMode,
): Promise<void> {
  await db
    .update(organizationDomains)
    .set({ joinMode })
    .where(and(
      eq(organizationDomains.id, domain.id),
      eq(organizationDomains.organizationId, domain.organizationId),
    ))
}

export async function deleteOrganizationDomain(
  db: DbClient,
  organizationId: number,
  domainId: number,
): Promise<string | null> {
  const [row] = await db
    .delete(organizationDomains)
    .where(and(
      eq(organizationDomains.id, domainId),
      eq(organizationDomains.organizationId, organizationId),
    ))
    .returning({ domain: organizationDomains.domain })

  return row?.domain ?? null
}

/** Takes the verification from every claim whose record is gone for days. */
function releaseLapsedDomains(db: DbClient, now: Date, domain?: string) {
  return db
    .update(organizationDomains)
    .set({ verifiedAt: null })
    .where(and(
      domain === undefined
        ? undefined
        : eq(organizationDomains.domain, domain),
      isNotNull(organizationDomains.verifiedAt),
      lte(organizationDomains.provenAt, getGraceCutoff(now)),
    ))
}

export type DomainCheckResult = DomainProof | 'taken'

/**
 * Reads the record and saves what it proves. A domain belongs to one
 * organization: `taken` means that another one has it verified. The person
 * learns that only after they have proven the domain. A failed check only
 * notes the time (`updatedAt` when DNS did not answer), and `isDomainActive`
 * ends the domain after the grace days.
 */
export async function checkOrganizationDomain(
  db: DbClient,
  row: Pick<OrganizationDomainRow, 'id' | 'domain' | 'token'>,
): Promise<DomainCheckResult> {
  const proof = await readDomainProof(row.domain, row.token)
  const now = new Date()

  if (proof === 'unknown') {
    await db
      .update(organizationDomains)
      .set({ updatedAt: now })
      .where(eq(organizationDomains.id, row.id))

    return proof
  }

  if (proof === 'missing') {
    await db
      .update(organizationDomains)
      .set({ checkedAt: now })
      .where(eq(organizationDomains.id, row.id))

    return proof
  }

  const other = alias(organizationDomains, 'other')
  const [, proven] = await db.batch([
    releaseLapsedDomains(db, now, row.domain),
    db
      .update(organizationDomains)
      .set({
        verifiedAt: sql`coalesce(
          ${organizationDomains.verifiedAt},
          ${Math.floor(now.getTime() / 1000)}
        )`,
        provenAt: now,
        checkedAt: now,
      })
      .where(and(
        eq(organizationDomains.id, row.id),
        notExists(db.select({ id: other.id }).from(other).where(and(
          eq(other.domain, row.domain),
          ne(other.id, row.id),
          isNotNull(other.verifiedAt),
        ))),
      ))
      .returning({ id: organizationDomains.id }),
  ])

  return proven.length > 0 ? 'proven' : 'taken'
}

export interface DomainSweepResult {
  checked: number
  missing: number
  unanswered: number
}

/**
 * Checks the verified domains whose record was last seen a day ago. One that
 * fails is tried again every hour until its grace days are over. The one that
 * waited longest goes first, so domains without an answer cannot hold up the
 * others.
 */
export async function sweepOrganizationDomains(
  db: DbClient,
  now: Date,
  limit: number,
): Promise<DomainSweepResult> {
  const result: DomainSweepResult = { checked: 0, missing: 0, unanswered: 0 }

  const due = await db
    .select()
    .from(organizationDomains)
    .where(and(
      isNotNull(organizationDomains.verifiedAt),
      lt(
        organizationDomains.provenAt,
        new Date(now.getTime() - ORGANIZATION_DOMAIN_CHECK_HOURS * HOUR_IN_MS),
      ),
    ))
    .orderBy(asc(organizationDomains.updatedAt), asc(organizationDomains.id))
    .limit(limit)

  for (const row of due) {
    const proof = await checkOrganizationDomain(db, row)

    result.checked += 1
    result.missing += proof === 'missing' ? 1 : 0
    result.unanswered += proof === 'unknown' ? 1 : 0
  }

  await releaseLapsedDomains(db, now)

  return result
}

/** For the batch that deletes an organization. */
export function deleteJoinDataOfOrganization(
  db: DbClient,
  organizationId: number,
) {
  return [
    db.delete(organizationDomains)
      .where(eq(organizationDomains.organizationId, organizationId)),
    db.delete(organizationJoinRequests)
      .where(eq(organizationJoinRequests.organizationId, organizationId)),
  ] as const
}

/** Domains and requests of organizations that are gone. */
export async function deleteOrphanedOrganizationJoinData(
  db: DbClient,
): Promise<void> {
  for (const table of [organizationDomains, organizationJoinRequests]) {
    await db.delete(table).where(notExists(db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, table.organizationId))))
  }
}
