import type { SQL } from 'drizzle-orm'
import type { OrganizationStorage } from '#shared/types/organizations.d'
import { sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { formatFileSize } from '#shared/utils/files'
import {
  getOrganizationStorageLimit,
} from '#shared/utils/organization-storage'

/**
 * What counts toward the storage of an organization (BES-823): the files and
 * the text of the projects whose files belong to it. The library of a member
 * counts toward the storage of that member, also inside the organization.
 */

type DbClient = ReturnType<typeof useDb>

export const ORGANIZATION_STORAGE_FULL_CODE = 'organization-storage-full'

export function organizationStorageUsedBytesSql(
  organizationId: number,
): SQL<number> {
  return sql<number>`((
    select coalesce(sum(held.size), 0) from files as held
    where held.organization_id = ${organizationId}
      and held.held_by_project_id is not null
  ) + (
    select coalesce(sum(given_item.text_bytes), 0)
    from project_knowledge_items as given_item
    inner join projects as given_project
      on given_project.id = given_item.project_id
    where given_project.organization_id = ${organizationId}
      and given_project.files_given_at is not null
  ))`
}

export function organizationItemsCountSql(
  organizationId: number,
): SQL<number> {
  return sql<number>`(
    select count(*) from project_knowledge_items as given_item
    inner join projects as given_project
      on given_project.id = given_item.project_id
    where given_project.organization_id = ${organizationId}
      and given_project.files_given_at is not null
  )`
}

/** The limit as SQL, so a change by the site admin counts at once. */
export function organizationStorageLimitSql(
  organizationId: number,
): SQL<number> {
  return sql<number>`(
    select coalesce(
      limited.storage_limit_bytes, ${getOrganizationStorageLimit(null)}
    )
    from organizations as limited where limited.id = ${organizationId}
  )`
}

export async function loadOrganizationStorage(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationStorage> {
  const [row] = await db.all<OrganizationStorage>(sql`
    select
      ${organizationStorageUsedBytesSql(organizationId)} as "usedBytes",
      ${organizationStorageLimitSql(organizationId)} as "totalBytes",
      ${organizationItemsCountSql(organizationId)} as "items"
  `)

  return {
    usedBytes: Number(row?.usedBytes ?? 0),
    totalBytes: Number(row?.totalBytes ?? 0),
    items: Number(row?.items ?? 0),
  }
}

export function createOrganizationStorageFullError(
  storage: Pick<OrganizationStorage, 'usedBytes' | 'totalBytes'>,
) {
  return createError({
    message: 'The storage of the organization is full',
    status: 413,
    code: ORGANIZATION_STORAGE_FULL_CODE,
    why: `${formatFileSize(storage.usedBytes)} of `
      + `${formatFileSize(storage.totalBytes)} used`,
    fix: 'Delete files from shared projects, or ask the site admin for more '
      + 'storage.',
  })
}
