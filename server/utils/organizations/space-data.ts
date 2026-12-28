import type {
  OrganizationFormerMember,
  OrganizationSpaceTotals,
} from '#shared/types/organizations.d'
import { sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { isPrivateProject } from '~~/server/utils/projects/share-cleanup'
import { isLibraryFile } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

/** The next ones appear once the data of the first ones is deleted. */
const FORMER_MEMBERS_LIMIT = 100

/**
 * How much there is in an organization, for its owners and admins. It counts
 * rows and never reads a title, a message or a file name. An artifact counts
 * as a file.
 */
export async function loadOrganizationTotals(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationSpaceTotals> {
  const { artifacts, chats, files, projects } = schema
  const totals = await db.get<OrganizationSpaceTotals>(sql`
    select
      (select count(*) from ${chats}
        where ${chats.organizationId} = ${organizationId}) as chats,
      (select count(*) from ${projects}
        where ${projects.organizationId} = ${organizationId}) as projects,
      coalesce(sum(stored.files), 0) as files,
      coalesce(sum(stored.bytes), 0) as filesBytes
    from (
      select count(*) as files, sum(${files.size}) as bytes
      from ${files}
      where ${files.organizationId} = ${organizationId}
      union all
      select count(*), sum(${artifacts.totalBytes})
      from ${artifacts}
      where ${artifacts.organizationId} = ${organizationId}
    ) as stored
  `)

  return totals ?? { chats: 0, projects: 0, files: 0, filesBytes: 0 }
}

/**
 * People who are no longer members and whose data is still here. A shared
 * project is not theirs to lose: it waits for a new owner (BES-818), and its
 * files with it (BES-823).
 */
export async function listFormerMembers(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationFormerMember[]> {
  const {
    artifacts,
    chats,
    files,
    memoryEntries,
    organizationMembers,
    projects,
    users,
  } = schema
  const rows = await db.all<
    Omit<OrganizationFormerMember, 'userId'> & { userId: number }
  >(sql`
    select
      ${users.id} as userId,
      ${users.name} as name,
      ${users.email} as email,
      sum(left_data.chats) as chats,
      sum(left_data.projects) as projects,
      sum(left_data.files) as files,
      sum(left_data.memory) as memoryEntries
    from (
      select ${chats.userId} as owner_id,
        count(*) as chats, 0 as projects, 0 as files, 0 as memory
      from ${chats}
      where ${chats.organizationId} = ${organizationId}
      group by ${chats.userId}
      union all
      select ${projects.userId}, 0, count(*), 0, 0
      from ${projects}
      where ${projects.organizationId} = ${organizationId}
        and ${isPrivateProject()}
      group by ${projects.userId}
      union all
      select ${files.userId}, 0, 0, count(*), 0
      from ${files}
      where ${files.organizationId} = ${organizationId}
        and ${isLibraryFile()}
      group by ${files.userId}
      union all
      select ${artifacts.userId}, 0, 0, count(*), 0
      from ${artifacts}
      where ${artifacts.organizationId} = ${organizationId}
        and (
          ${artifacts.legalHoldUntil} is null
          or ${artifacts.legalHoldUntil} <= unixepoch()
        )
      group by ${artifacts.userId}
      union all
      select ${memoryEntries.userId}, 0, 0, 0, count(*)
      from ${memoryEntries}
      where ${memoryEntries.organizationId} = ${organizationId}
      group by ${memoryEntries.userId}
      union all
      select ${memoryEntries.userId}, 0, 0, 0, count(*)
      from ${projects}
      inner join ${memoryEntries} on ${memoryEntries.projectId} = ${projects.id}
      where ${projects.organizationId} = ${organizationId}
      group by ${memoryEntries.userId}
    ) as left_data
    inner join ${users} on ${users.id} = left_data.owner_id
    where not exists (
      select 1 from ${organizationMembers}
      where ${organizationMembers.organizationId} = ${organizationId}
        and ${organizationMembers.userId} = left_data.owner_id
    )
    group by left_data.owner_id
    order by ${users.name} collate nocase, ${users.id}
    limit ${FORMER_MEMBERS_LIMIT}
  `)

  return rows.map(row => ({ ...row, userId: String(row.userId) }))
}
