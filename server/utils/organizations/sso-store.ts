import type { CompanyProviderItem } from '#shared/types/organization-sso.d'
import type { SQL } from 'drizzle-orm'
import type { CompanyOidcConfig } from '~~/server/utils/organizations/sso-discovery'
import { and, eq, exists, isNull, notExists, sql } from 'drizzle-orm'
import {
  buildCompanyProviderId,
  readCompanyProviderKind,
} from '#shared/utils/organization-sso'
import * as schema from '~~/server/db/schema'
import { useEncryptText } from '~~/server/utils/encryption'
import { isDomainActive } from '~~/server/utils/organizations/domains'

/**
 * The identity provider of an organization and the accounts linked with it
 * (BES-767). A link is a row in `accounts` whose provider is
 * `org-<organization id>`. Whoever runs the provider can sign in as a linked
 * person, so a link must never outlive the membership or the provider.
 */

type DbClient = ReturnType<typeof useDb>

const { accounts, organizationDomains, organizations, ssoProviders } = schema

export interface CompanyProvider {
  providerId: string
  issuer: string
  organizationId: number
  organizationName: string
}

/** The provider for an address, on exactly its domain and never a parent. */
export async function findCompanyProviderByDomain(
  db: DbClient,
  domain: string,
): Promise<CompanyProvider | null> {
  return await findCompanyProvider(db, domain, undefined)
}

/**
 * The provider if its organization works and has proven this domain now.
 * Everything that lets a person in goes through this one query.
 */
export async function findCompanyProviderForDomain(
  db: DbClient,
  organizationId: number,
  domain: string,
): Promise<CompanyProvider | null> {
  return await findCompanyProvider(
    db,
    domain,
    eq(ssoProviders.organizationId, organizationId),
  )
}

async function findCompanyProvider(
  db: DbClient,
  domain: string,
  condition: SQL | undefined,
): Promise<CompanyProvider | null> {
  const [row] = await db
    .select({
      providerId: ssoProviders.providerId,
      issuer: ssoProviders.issuer,
      organizationId: organizations.id,
      organizationName: organizations.name,
    })
    .from(organizationDomains)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationDomains.organizationId),
    )
    .innerJoin(ssoProviders, eq(ssoProviders.organizationId, organizations.id))
    .where(and(
      eq(organizationDomains.domain, domain),
      isDomainActive(),
      isNull(organizations.suspendedAt),
      condition,
    ))
    .limit(1)

  return row ?? null
}

export async function hasAnyCompanyProvider(db: DbClient): Promise<boolean> {
  const [row] = await db
    .select({ id: ssoProviders.id })
    .from(ssoProviders)
    .limit(1)

  return row !== undefined
}

export async function findOrganizationSsoProvider(
  db: DbClient,
  organizationId: number,
): Promise<CompanyProviderItem | null> {
  const [row] = await db
    .select({ issuer: ssoProviders.issuer, clientId: ssoProviders.clientId })
    .from(ssoProviders)
    .where(eq(ssoProviders.organizationId, organizationId))
    .limit(1)

  return row
    ? { ...row, kind: readCompanyProviderKind(row.issuer) }
    : null
}

export async function listActiveDomainNames(
  db: DbClient,
  organizationId: number,
): Promise<string[]> {
  const rows = await db
    .select({ domain: organizationDomains.domain })
    .from(organizationDomains)
    .where(and(
      eq(organizationDomains.organizationId, organizationId),
      isDomainActive(),
    ))
    .orderBy(organizationDomains.domain)

  return rows.map(row => row.domain)
}

/**
 * Copies the active domains into the row that the plugin reads. A domain ends
 * by time and without a write, so this runs before every use and not when a
 * domain changes.
 */
export async function syncCompanyProviderDomains(
  db: DbClient,
  providerId: string,
): Promise<void> {
  const active = db
    .select({ domain: organizationDomains.domain })
    .from(organizationDomains)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationDomains.organizationId),
    )
    .where(and(
      sql`${organizationDomains.organizationId}
        = "sso_providers"."organization_id"`,
      isDomainActive(),
      isNull(organizations.suspendedAt),
    ))
    .orderBy(organizationDomains.domain)

  await db
    .update(ssoProviders)
    .set({
      domain: sql`coalesce(
        (select group_concat("domain", ',') from ${active}), ''
      )`,
      domainVerified: sql`${exists(active)}`,
    })
    .where(eq(ssoProviders.providerId, providerId))
}

/** The links of everybody, or of one person. */
function deleteCompanyLinks(
  db: DbClient,
  organizationId: number,
  condition?: SQL,
) {
  return db.delete(accounts).where(and(
    eq(accounts.providerId, buildCompanyProviderId(organizationId)),
    condition,
  ))
}

export async function deleteCompanyLinksOfMember(
  db: DbClient,
  organizationId: number,
  userId: number,
): Promise<void> {
  await deleteCompanyLinks(db, organizationId, eq(accounts.userId, userId))
}

/**
 * Saves the provider in place of the old one. Another issuer is another list
 * of people, where the same id can mean somebody else, so all links go.
 */
export async function saveCompanyProvider(
  db: DbClient,
  organizationId: number,
  config: CompanyOidcConfig,
): Promise<void> {
  const providerId = buildCompanyProviderId(organizationId)
  const values = {
    issuer: config.issuer,
    clientId: config.clientId,
    oidcConfig: await useEncryptText(JSON.stringify(config)),
  }

  await db.batch([
    deleteCompanyLinks(db, organizationId, notExists(db
      .select({ id: ssoProviders.id })
      .from(ssoProviders)
      .where(and(
        eq(ssoProviders.providerId, providerId),
        eq(ssoProviders.issuer, config.issuer),
      )))),
    db.insert(ssoProviders)
      .values({
        ...values,
        providerId,
        organizationId,
        domain: '',
        domainVerified: false,
      })
      .onConflictDoUpdate({
        target: ssoProviders.organizationId,
        set: { ...values, updatedAt: new Date() },
      }),
  ])
}

/**
 * For the batch that deletes the organization, and for an owner who deletes
 * the provider. The provider goes first, so no new link can follow.
 */
export function deleteCompanySignInOfOrganization(
  db: DbClient,
  organizationId: number,
) {
  return [
    db.delete(ssoProviders)
      .where(eq(ssoProviders.organizationId, organizationId)),
    deleteCompanyLinks(db, organizationId),
  ] as const
}

/** Providers of organizations that are gone, then links without a provider. */
export async function deleteOrphanedCompanySignIn(
  db: DbClient,
): Promise<void> {
  await db.delete(ssoProviders).where(notExists(db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, ssoProviders.organizationId))))
  await db.delete(accounts).where(and(
    sql`${accounts.providerId} glob 'org-[1-9]*'`,
    notExists(db
      .select({ id: ssoProviders.id })
      .from(ssoProviders)
      .where(eq(ssoProviders.providerId, accounts.providerId))),
  ))
}
