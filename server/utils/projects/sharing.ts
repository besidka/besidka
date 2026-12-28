import type {
  ProjectPerson,
  ProjectSharing,
} from '#shared/types/project-sharing.d'
import type {
  ProjectAudience,
  ProjectShareRole,
} from '#shared/utils/project-sharing'
import type { OpenProject } from '~~/server/utils/projects/access'
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  PROJECT_PEOPLE_LIMIT,
  hasProjectRole,
} from '#shared/utils/project-sharing'
import * as schema from '~~/server/db/schema'
import {
  assertFeatureGroupAllowed,
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import {
  createProjectNotFoundError,
  isOpenProject,
  requireOpenProject,
} from '~~/server/utils/projects/access'
import {
  deleteSharesOfProject,
  detachPeopleWithoutShare,
} from '~~/server/utils/projects/share-cleanup'

/**
 * Who a project of an organization is shared with (BES-818). The owner of the
 * project decides who it is for. Everybody with "Can edit" manages the
 * chosen people. See "Shared projects" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

type OrganizationProject = OpenProject & { organizationId: number }

const { organizationMembers, projectMembers, projects, users } = schema

function createPersonNotFoundError() {
  return createError({
    message: 'This person is not in the project any more',
    status: 404,
  })
}

async function requireOrganizationProject(
  db: DbClient,
  userId: number,
  projectId: string,
  needed: 'use' | 'edit' | 'owner',
): Promise<OrganizationProject> {
  const project = await requireOpenProject(db, userId, projectId, needed)

  if (project.organizationId === null) {
    throw createError({
      message: 'A personal project cannot be shared',
      status: 400,
      why: 'Only projects of an organization have people.',
      fix: 'Create the project in the space of your organization.',
    })
  }

  return { ...project, organizationId: project.organizationId }
}

async function assertSharingAllowed(
  db: DbClient,
  project: OrganizationProject,
): Promise<void> {
  assertFeatureGroupAllowed(
    await loadOrganizationPolicy(db, project.organizationId),
    'project-sharing',
  )
}

async function listProjectPeople(
  db: DbClient,
  project: OrganizationProject,
  userId: number,
): Promise<ProjectPerson[]> {
  const rows = await db
    .select({
      id: projectMembers.id,
      userId: projectMembers.userId,
      role: projectMembers.role,
      name: users.name,
      email: users.email,
    })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .innerJoin(organizationMembers, and(
      eq(organizationMembers.organizationId, project.organizationId),
      eq(organizationMembers.userId, projectMembers.userId),
    ))
    .where(eq(projectMembers.projectId, project.id))
    .orderBy(asc(sql`${users.name} collate nocase`), asc(projectMembers.id))
    .limit(PROJECT_PEOPLE_LIMIT)

  return rows.map(row => ({
    id: String(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
    isYou: row.userId === userId,
  }))
}

/**
 * The names and addresses of the people are for those who manage them. A
 * person with "Can use" sees who owns the project and who it is for.
 */
export async function loadProjectSharing(
  db: DbClient,
  userId: number,
  projectId: string,
): Promise<ProjectSharing> {
  const project = await requireOrganizationProject(db, userId, projectId, 'use')
  const [owner] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, project.userId))
    .limit(1)
  const policy = await loadOrganizationPolicy(db, project.organizationId)

  return {
    role: project.role,
    organizationName: policy?.organizationName ?? '',
    ownerName: owner?.name ?? '',
    audience: project.audience,
    everyoneRole: project.everyoneRole ?? 'use',
    isOff: isFeatureGroupOff(policy, 'project-sharing'),
    people: hasProjectRole(project.role, 'edit')
      ? await listProjectPeople(db, project, userId)
      : [],
  }
}

/**
 * Null makes the project private again and removes everybody. The people of a
 * project that becomes shared start from nothing, so a row that a race left
 * behind never opens it.
 */
export async function setProjectAudience(
  db: DbClient,
  userId: number,
  projectId: string,
  input: {
    audience: ProjectAudience | null
    everyoneRole?: ProjectShareRole
  },
): Promise<void> {
  const project = await requireOrganizationProject(
    db,
    userId,
    projectId,
    'owner',
  )

  if (input.audience !== null) {
    await assertSharingAllowed(db, project)
  }

  const isOwned = and(
    eq(projects.id, project.id),
    isOpenProject(projects, userId, 'owner'),
  )
  const update = db.update(projects)
    .set({
      audience: input.audience,
      everyoneRole: input.audience === 'organization'
        ? input.everyoneRole ?? project.everyoneRole ?? 'use'
        : null,
      updatedAt: new Date(),
    })
    .where(isOwned)

  if (input.audience === null || project.audience === null) {
    await db.batch([
      update,
      ...deleteSharesOfProject(db, project.id, userId),
      ...detachPeopleWithoutShare(db, project.id),
    ])

    return
  }

  await db.batch([update, ...detachPeopleWithoutShare(db, project.id)])
}

/**
 * Adds a member of the organization by the exact address of their account.
 * The answer for a stranger and for an address without an account is the
 * same. The insert checks everything again, so a person who just lost the
 * right to manage people adds nobody.
 */
export async function addProjectPerson(
  db: DbClient,
  userId: number,
  projectId: string,
  input: { email: string, role: ProjectShareRole },
): Promise<void> {
  const project = await requireOrganizationProject(
    db,
    userId,
    projectId,
    'edit',
  )

  await assertSharingAllowed(db, project)

  if (project.audience === null) {
    throw createError({
      message: 'This project is private',
      status: 409,
      fix: 'Share it with chosen people first.',
    })
  }

  const [person] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(organizationMembers, and(
      eq(organizationMembers.userId, users.id),
      eq(organizationMembers.organizationId, project.organizationId),
    ))
    .where(eq(users.email, input.email.trim().toLowerCase()))
    .limit(1)

  if (!person) {
    throw createError({
      message: 'No member of the organization has this address',
      status: 404,
      code: 'project-person-unknown',
      why: 'A project is shared only with members of its organization.',
      fix: 'Check the address, or ask an owner or admin to invite the person.',
    })
  }

  if (person.id === project.userId) {
    throw createError({
      message: `${person.name} owns this project`,
      status: 409,
    })
  }

  const now = Math.floor(Date.now() / 1000)
  const added = await db.all<{ id: number }>(sql`
    insert into ${projectMembers} (
      project_id, organization_id, user_id, role, added_by,
      created_at, updated_at
    )
    select ${projects.id}, ${projects.organizationId}, ${person.id},
      ${input.role}, ${userId}, ${now}, ${now}
    from ${projects}
    where ${eq(projects.id, project.id)}
      and ${projects.audience} is not null
      and ${projects.userId} <> ${person.id}
      and ${isOpenProject(projects, userId, 'edit')}
      and exists (
        select 1 from ${organizationMembers}
        where ${organizationMembers.organizationId} = ${projects.organizationId}
          and ${organizationMembers.userId} = ${person.id}
      )
      and (
        select count(*) from ${projectMembers}
        where ${projectMembers.projectId} = ${projects.id}
      ) < ${PROJECT_PEOPLE_LIMIT}
    on conflict (project_id, user_id) do nothing
    returning id
  `)

  if (added.length > 0) {
    return
  }

  const [existing] = await db
    .select({ id: projectMembers.id })
    .from(projectMembers)
    .where(and(
      eq(projectMembers.projectId, project.id),
      eq(projectMembers.userId, person.id),
    ))
    .limit(1)

  throw existing
    ? createError({
      message: `${person.name} is already in the project`,
      status: 409,
    })
    : createError({
      message: 'The person was not added',
      status: 409,
      why: `A project can have ${PROJECT_PEOPLE_LIMIT} people, and somebody `
        + 'may have changed the sharing just now.',
      fix: 'Reload the page and try again.',
    })
}

function toPersonId(personId: string): number {
  return /^[1-9]\d{0,14}$/.test(personId) ? Number(personId) : 0
}

export async function changeProjectPersonRole(
  db: DbClient,
  userId: number,
  projectId: string,
  personId: string,
  role: ProjectShareRole,
): Promise<void> {
  const project = await requireOrganizationProject(
    db,
    userId,
    projectId,
    'edit',
  )

  await assertSharingAllowed(db, project)

  const changed = await db.update(projectMembers)
    .set({ role, updatedAt: new Date() })
    .where(and(
      eq(projectMembers.id, toPersonId(personId)),
      eq(projectMembers.projectId, project.id),
      sql`exists (select 1 from ${projects}
        where ${eq(projects.id, project.id)}
          and ${isOpenProject(projects, userId, 'edit')})`,
    ))
    .returning({ id: projectMembers.id })

  if (changed.length === 0) {
    throw createPersonNotFoundError()
  }
}

/** Everybody can take themselves out. It is no right to manage people. */
export async function removeProjectPerson(
  db: DbClient,
  userId: number,
  projectId: string,
  personId: string,
): Promise<{ isYou: boolean }> {
  const project = await requireOrganizationProject(db, userId, projectId, 'use')
  const isManaging = hasProjectRole(project.role, 'edit')
  const [person] = await db
    .select({ id: projectMembers.id, userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(
      eq(projectMembers.projectId, project.id),
      personId === 'me'
        ? eq(projectMembers.userId, userId)
        : eq(projectMembers.id, toPersonId(personId)),
    ))
    .limit(1)

  if (!person || (!isManaging && person.userId !== userId)) {
    throw createPersonNotFoundError()
  }

  await db.batch([
    db.delete(projectMembers).where(and(
      eq(projectMembers.id, person.id),
      person.userId === userId
        ? undefined
        : sql`exists (select 1 from ${projects}
          where ${eq(projects.id, project.id)}
            and ${isOpenProject(projects, userId, 'edit')})`,
    )),
    ...detachPeopleWithoutShare(db, project.id),
  ])

  return { isYou: person.userId === userId }
}

/**
 * What the owner alone had on the row of the project. Their pin goes to
 * `project_states`, and the settings of memory and files start again, because
 * the memory and the files belong to the person (BES-823, BES-824).
 */
export function buildOwnerChange(newOwnerId: number) {
  const { projectStates } = schema
  const stateOfNewOwner = (column: typeof projectStates.pinnedAt) => sql`(
    select ${column} from ${projectStates}
    where ${projectStates.projectId} = ${projects.id}
      and ${projectStates.userId} = ${newOwnerId}
  )`

  return {
    userId: newOwnerId,
    pinnedAt: stateOfNewOwner(projectStates.pinnedAt),
    activityAt: sql`coalesce(
      ${stateOfNewOwner(projectStates.activityAt)}, ${projects.createdAt}
    )`,
    instructionsUpdatedBy: sql`coalesce(
      ${projects.instructionsUpdatedBy},
      case when ${projects.instructions} is not null
        then ${projects.userId} end
    )`,
    memory: null,
    memoryStatus: 'idle' as const,
    memoryUpdatedAt: null,
    memoryDirtyAt: null,
    memoryProvider: null,
    memoryModel: null,
    memoryError: null,
    useAccountMemory: null,
    memoryMigratedAt: null,
    memoryAutoUpdate: null,
    memoryAutoUpdateEnabledAt: null,
    knowledgeMode: null,
    knowledgeVersion: sql`coalesce(${projects.knowledgeVersion}, 0) + 1`,
    updatedAt: new Date(),
  }
}

/**
 * The owner makes a person of the project its owner and stays with "Can
 * edit". Every statement after the first asks for the new owner, so nothing
 * changes when the first one found that the project has changed.
 */
export async function handOverProject(
  db: DbClient,
  userId: number,
  projectId: string,
  personId: string,
): Promise<void> {
  const { projectStates } = schema
  const project = await requireOrganizationProject(
    db,
    userId,
    projectId,
    'owner',
  )

  await assertSharingAllowed(db, project)

  const [person] = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(
      eq(projectMembers.id, toPersonId(personId)),
      eq(projectMembers.projectId, project.id),
    ))
    .limit(1)

  if (!person) {
    throw createPersonNotFoundError()
  }

  const now = Math.floor(Date.now() / 1000)
  const pinnedAt = project.pinnedAt
    ? Math.floor(project.pinnedAt.getTime() / 1000)
    : null
  const activityAt = Math.floor(project.activityAt.getTime() / 1000)
  const isHandedOver = sql`${eq(projects.id, project.id)}
    and ${projects.userId} = ${person.userId}
    and ${projects.audience} is not null`

  const [changed] = await db.batch([
    db.update(projects)
      .set(buildOwnerChange(person.userId))
      .where(and(
        eq(projects.id, project.id),
        isOpenProject(projects, userId, 'owner'),
        isNotNull(projects.audience),
        sql`exists (select 1 from ${projectMembers}
          where ${projectMembers.projectId} = ${projects.id}
            and ${projectMembers.userId} = ${person.userId})`,
        isOpenProject(projects, person.userId),
      ))
      .returning({ id: projects.id }),
    db.run(sql`
      insert into ${projectMembers} (
        project_id, organization_id, user_id, role, added_by,
        created_at, updated_at
      )
      select ${projects.id}, ${projects.organizationId}, ${userId}, 'edit',
        ${userId}, ${now}, ${now}
      from ${projects} where ${isHandedOver}
      on conflict (project_id, user_id) do update set role = 'edit'
    `),
    db.run(sql`
      insert into ${projectStates} (
        project_id, organization_id, user_id, pinned_at, activity_at,
        created_at, updated_at
      )
      select ${projects.id}, ${projects.organizationId}, ${userId},
        ${pinnedAt}, ${activityAt}, ${now}, ${now}
      from ${projects} where ${isHandedOver}
      on conflict (project_id, user_id) do update set
        pinned_at = excluded.pinned_at, activity_at = excluded.activity_at
    `),
    ...deleteOwnerFromPeople(db, project.id, person.userId),
  ])

  if (changed.length === 0) {
    throw createProjectNotFoundError()
  }
}

/** The owner of a project is never one of its people. */
export function deleteOwnerFromPeople(
  db: DbClient,
  projectId: string,
  ownerId: number,
) {
  const { projectStates } = schema
  const isOwner = sql`exists (select 1 from ${projects}
    where ${eq(projects.id, projectId)} and ${projects.userId} = ${ownerId})`

  return [
    db.delete(projectMembers).where(and(
      eq(projectMembers.projectId, projectId),
      eq(projectMembers.userId, ownerId),
      isOwner,
    )),
    db.delete(projectStates).where(and(
      eq(projectStates.projectId, projectId),
      eq(projectStates.userId, ownerId),
      isOwner,
    )),
  ] as const
}
