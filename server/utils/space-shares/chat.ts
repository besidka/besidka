import type { SQL } from 'drizzle-orm'
import type {
  ChatSpaceSharing,
  SpaceSharePerson,
} from '#shared/types/space-sharing.d'
import type { SpaceShareSettings } from '#shared/utils/space-sharing'
import type { SpaceShareRow } from '~~/server/utils/space-shares/access'
import type { ShareableChat } from '~~/server/utils/space-shares/snapshot'
import { and, asc, eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { isDataDocumentPart } from '#shared/utils/documents'
import { DRIVE_FILE_PART_TYPE } from '#shared/utils/google-drive'
import {
  SPACE_SHARE_PEOPLE_LIMIT,
  widensSpaceShare,
} from '#shared/utils/space-sharing'
import * as schema from '~~/server/db/schema'
import {
  createGoogleDataShareOptInError,
  listChatGoogleItemNames,
} from '~~/server/utils/google/data-guard'
import {
  assertFeatureGroupAllowed,
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { filterPublicParts } from '~~/server/utils/chats/share-public-parts'
import { findOpenProject } from '~~/server/utils/projects/access'
import {
  compareWithSnapshot,
  createSnapshotConflictError,
  readShareableChat,
  replaceSnapshot,
  selectSnapshotMessages,
} from '~~/server/utils/space-shares/snapshot'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { findMemberByEmail } from '~~/server/utils/spaces/membership'

/**
 * How the author shares a chat inside its organization (BES-825). Only the
 * author of the chat gets here: owners and admins cannot see, change or stop
 * a share. See "Shared chats" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

type OrganizationChat = ShareableChat & { organizationId: number }

export interface SpaceShareChange extends SpaceShareSettings {
  /** Adds one member to the chosen people. */
  email?: string
  /** The author confirmed the Google data that the window names. */
  includeGoogleContent?: boolean
}

const {
  chats,
  organizationMembers,
  spaceSharePeople,
  spaceShares,
  users,
} = schema

async function requireOrganizationChat(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<OrganizationChat> {
  const chat = await readShareableChat(db, userId, slug)

  if (!chat) {
    throw createError({ message: 'Chat not found', status: 404 })
  }

  if (chat.organizationId === null) {
    throw createError({
      message: 'A personal chat cannot be shared inside an organization',
      status: 400,
      why: 'Only chats of an organization have colleagues to share with.',
      fix: 'Create a public link, or start the chat in the space of your '
        + 'organization.',
    })
  }

  return { ...chat, organizationId: chat.organizationId }
}

/** The share of a chat. It counts only while the chat is where it was. */
async function findChatShare(
  db: DbClient,
  chat: OrganizationChat,
): Promise<SpaceShareRow | null> {
  const [share] = await db
    .select()
    .from(spaceShares)
    .where(eq(spaceShares.chatId, chat.id))
    .limit(1)

  const isShown = share
    && share.snapshotId !== null
    && (share.audience !== 'project' || share.projectId === chat.projectId)

  return isShown ? share : null
}

async function listSharePeople(
  db: DbClient,
  share: SpaceShareRow,
): Promise<SpaceSharePerson[]> {
  const rows = await db
    .select({
      id: spaceSharePeople.id,
      name: users.name,
      email: users.email,
    })
    .from(spaceSharePeople)
    .innerJoin(users, eq(users.id, spaceSharePeople.userId))
    .innerJoin(organizationMembers, and(
      eq(organizationMembers.organizationId, share.organizationId),
      eq(organizationMembers.userId, spaceSharePeople.userId),
    ))
    .where(eq(spaceSharePeople.shareId, share.id))
    .orderBy(asc(sql`${users.name} collate nocase`), asc(spaceSharePeople.id))
    .limit(SPACE_SHARE_PEOPLE_LIMIT)

  return rows.map(row => ({ ...row, id: String(row.id) }))
}

async function describeSharing(
  db: DbClient,
  userId: number,
  chat: OrganizationChat,
): Promise<ChatSpaceSharing> {
  const [policy, project, share] = await Promise.all([
    loadOrganizationPolicy(db, chat.organizationId),
    chat.projectId ? findOpenProject(db, userId, chat.projectId) : null,
    findChatShare(db, chat),
  ])
  const holdsGoogleData = chat.holdsGoogleData
    || Boolean(share?.googleOptInAt)

  return {
    organizationName: policy?.organizationName ?? '',
    project: project ? { id: project.id, name: project.name } : null,
    isOff: isFeatureGroupOff(policy, 'project-sharing'),
    hasFiles: chat.messages.some((message) => {
      return message.parts.some((part) => {
        return part.type === 'file'
          || part.type === DRIVE_FILE_PART_TYPE
          || isDataDocumentPart(part)
      })
    }),
    usedConnector: chat.usedConnector,
    holdsGoogleData,
    googleItems: holdsGoogleData
      ? await listChatGoogleItemNames({ db, userId, chatId: chat.id })
      : [],
    share: share
      ? {
        slug: share.slug,
        audience: share.audience,
        showFiles: share.showFiles,
        sharedAt: (share.sharedAt ?? share.createdAt).toISOString(),
        holdsGoogleData: share.googleOptInAt !== null,
        people: await listSharePeople(db, share),
        ...compareWithSnapshot(chat, {
          title: share.title,
          messages: filterPublicParts(
            await selectSnapshotMessages(db, share.id),
          ),
        }),
      }
      : null,
  }
}

export async function loadChatSharing(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<ChatSpaceSharing> {
  return await describeSharing(
    db,
    userId,
    await requireOrganizationChat(db, userId, slug),
  )
}

async function assertSharingAllowed(
  db: DbClient,
  chat: OrganizationChat,
): Promise<void> {
  assertFeatureGroupAllowed(
    await loadOrganizationPolicy(db, chat.organizationId),
    'project-sharing',
  )
}

async function toShareProjectId(
  db: DbClient,
  userId: number,
  chat: OrganizationChat,
  change: SpaceShareChange,
): Promise<string | null> {
  if (change.audience !== 'project') {
    return null
  }

  const project = chat.projectId
    ? await findOpenProject(db, userId, chat.projectId)
    : null

  if (project?.organizationId !== chat.organizationId) {
    throw createError({
      message: 'This chat is not in a project',
      status: 409,
      fix: 'Move the chat to a project first, or share it with chosen people.',
    })
  }

  return project.id
}

async function requireNewPerson(
  db: DbClient,
  userId: number,
  chat: OrganizationChat,
  email: string,
): Promise<{ id: number, name: string }> {
  const person = await findMemberByEmail(db, chat.organizationId, email)

  if (!person) {
    throw createError({
      message: 'No member of the organization has this address',
      status: 404,
      why: 'A chat is shared only with members of its organization.',
      fix: 'Check the address, or ask an owner or admin to invite the person.',
    })
  }

  if (person.id === userId) {
    throw createError({
      message: 'This is your own address',
      status: 409,
      why: 'You can always open your own chat.',
    })
  }

  return person
}

/** Still a share of this person, who is still a member. */
function isOwnShare(shareId: string, userId: number): SQL | undefined {
  return and(
    eq(spaceShares.id, shareId),
    eq(spaceShares.userId, userId),
    isInReachableSpace(spaceShares),
  )
}

/** The chat may have left the project since it was read. */
function isChatInProject(projectId: string): SQL {
  return sql`exists (select 1 from ${chats}
    where ${chats.id} = ${spaceShares.chatId}
      and ${isInReachableSpace(chats)}
      and ${eq(chats.projectId, projectId)})`
}

function insertPerson(
  db: DbClient,
  shareId: string,
  userId: number,
  personId: number,
) {
  const now = Math.floor(Date.now() / 1000)

  return db.run(sql`
    insert into ${spaceSharePeople} (
      share_id, organization_id, user_id, created_at, updated_at
    )
    select ${spaceShares.id}, ${spaceShares.organizationId}, ${personId},
      ${now}, ${now}
    from ${spaceShares}
    where ${isOwnShare(shareId, userId)}
      and exists (
        select 1 from ${organizationMembers}
        where ${organizationMembers.organizationId}
          = ${spaceShares.organizationId}
          and ${organizationMembers.userId} = ${personId}
      )
      and (
        select count(*) from ${spaceSharePeople}
        where ${spaceSharePeople.shareId} = ${spaceShares.id}
      ) < ${SPACE_SHARE_PEOPLE_LIMIT}
    on conflict (share_id, user_id) do nothing
  `)
}

async function assertPersonAdded(
  db: DbClient,
  shareId: string,
  personId: number,
): Promise<void> {
  const [row] = await db
    .select({ id: spaceSharePeople.id })
    .from(spaceSharePeople)
    .where(and(
      eq(spaceSharePeople.shareId, shareId),
      eq(spaceSharePeople.userId, personId),
    ))
    .limit(1)

  if (!row) {
    throw createError({
      message: 'The person was not added',
      status: 409,
      why: `A chat can be shared with ${SPACE_SHARE_PEOPLE_LIMIT} chosen `
        + 'people, and somebody may have left just now.',
      fix: 'Reload the page and try again.',
    })
  }
}

/** The row waits without a copy, so nobody can open it yet. */
async function prepareShare(
  db: DbClient,
  userId: number,
  chat: OrganizationChat,
): Promise<string> {
  await db.delete(spaceShares).where(and(
    eq(spaceShares.chatId, chat.id),
    eq(spaceShares.userId, userId),
    sql`(${spaceShares.snapshotId} is null
      or ${spaceShares.audience} = 'project')`,
  ))

  const [created] = await db.insert(spaceShares)
    .values({
      organizationId: chat.organizationId,
      userId,
      kind: 'chat',
      chatId: chat.id,
      audience: 'people',
    })
    .onConflictDoNothing()
    .returning({ id: spaceShares.id })

  if (!created) {
    throw createError({
      message: 'This chat was shared from another tab just now',
      status: 409,
      fix: 'Close this window and open it again.',
    })
  }

  return created.id
}

/**
 * Shares the chat, or changes who can open it. The first time, readers get
 * the messages up to now. Later only "Update" adds messages, so a change of
 * the audience never shows more of the chat.
 */
export async function shareChat(
  db: DbClient,
  userId: number,
  slug: string,
  change: SpaceShareChange,
): Promise<ChatSpaceSharing> {
  const chat = await requireOrganizationChat(db, userId, slug)
  const share = await findChatShare(db, chat)
  const holdsGoogleData = share
    ? share.googleOptInAt !== null
    : chat.holdsGoogleData

  await assertSharingAllowed(db, chat)

  if (
    holdsGoogleData
    && widensSpaceShare(share, change)
    && change.includeGoogleContent !== true
  ) {
    throw createGoogleDataShareOptInError('colleagues')
  }

  const projectId = await toShareProjectId(db, userId, chat, change)
  const person = change.email
    ? await requireNewPerson(db, userId, chat, change.email)
    : null
  const shareId = share?.id ?? await prepareShare(db, userId, chat)

  const [changed] = await db.batch([
    db.update(spaceShares)
      .set({
        audience: change.audience,
        projectId: projectId ?? sql`NULL`,
        showFiles: change.showFiles,
      })
      .where(and(
        isOwnShare(shareId, userId),
        projectId === null ? undefined : isChatInProject(projectId),
      ))
      .returning({ id: spaceShares.id }),
    ...(person ? [insertPerson(db, shareId, userId, person.id)] : []),
  ])

  if (changed.length === 0) {
    throw createSnapshotConflictError()
  }

  if (person) {
    await assertPersonAdded(db, shareId, person.id)
  }

  if (!share) {
    await replaceSnapshot(db, userId, { id: shareId }, chat)
  }

  return await describeSharing(db, userId, chat)
}

/** Shows the readers the chat as it is now. */
export async function updateChatShare(
  db: DbClient,
  userId: number,
  slug: string,
  input: { includeGoogleContent?: boolean },
): Promise<ChatSpaceSharing> {
  const chat = await requireOrganizationChat(db, userId, slug)
  const share = await findChatShare(db, chat)

  if (!share) {
    throw createError({
      message: 'This chat is not shared any more',
      status: 409,
      fix: 'Share it again.',
    })
  }

  await assertSharingAllowed(db, chat)

  if (chat.holdsGoogleData && input.includeGoogleContent !== true) {
    throw createGoogleDataShareOptInError('colleagues')
  }

  await replaceSnapshot(db, userId, share, chat)

  return await describeSharing(db, userId, chat)
}

/** The person loses access at once. The author can add them again. */
export async function removeChatSharePerson(
  db: DbClient,
  userId: number,
  slug: string,
  personId: string,
): Promise<ChatSpaceSharing> {
  const chat = await requireOrganizationChat(db, userId, slug)
  const share = await findChatShare(db, chat)
  const removed = share && /^[1-9]\d{0,14}$/.test(personId)
    ? await db.delete(spaceSharePeople)
      .where(and(
        eq(spaceSharePeople.id, Number(personId)),
        eq(spaceSharePeople.shareId, share.id),
      ))
      .returning({ id: spaceSharePeople.id })
    : []

  if (removed.length === 0) {
    throw createError({
      message: 'The chat is not shared with this person any more',
      status: 404,
    })
  }

  return await describeSharing(db, userId, chat)
}

/** Works also while sharing is off: closing is always allowed. */
export async function stopChatShare(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<ChatSpaceSharing> {
  const chat = await requireOrganizationChat(db, userId, slug)

  await db.delete(spaceShares).where(and(
    eq(spaceShares.chatId, chat.id),
    eq(spaceShares.userId, userId),
  ))

  return await describeSharing(db, userId, chat)
}
