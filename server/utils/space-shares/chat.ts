import type { SQL } from 'drizzle-orm'
import type { ChatSpaceSharing } from '#shared/types/space-sharing.d'
import type { SpaceShareSettings } from '#shared/utils/space-sharing'
import type { SpaceShareRow } from '~~/server/utils/space-shares/access'
import type { ShareableChat } from '~~/server/utils/space-shares/snapshot'
import { and, eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { isDataDocumentPart } from '#shared/utils/documents'
import { DRIVE_FILE_PART_TYPE } from '#shared/utils/google-drive'
import { widensSpaceShare } from '#shared/utils/space-sharing'
import * as schema from '~~/server/db/schema'
import {
  createGoogleDataShareOptInError,
  listChatGoogleItemNames,
} from '~~/server/utils/google/data-guard'
import {
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { filterPublicParts } from '~~/server/utils/chats/share-public-parts'
import { findOpenProject } from '~~/server/utils/projects/access'
import {
  assertPersonAdded,
  assertSharingAllowed,
  insertPerson,
  isOwnShare,
  listSharePeople,
  removeSharePerson,
  requireNewPerson,
} from '~~/server/utils/space-shares/people'
import {
  compareWithSnapshot,
  createSnapshotConflictError,
  readShareableChat,
  replaceSnapshot,
  selectSnapshotMessages,
} from '~~/server/utils/space-shares/snapshot'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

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

const { chats, spaceShares } = schema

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

/** The chat may have left the project since it was read. */
function isChatInProject(projectId: string): SQL {
  return sql`exists (select 1 from ${chats}
    where ${chats.id} = ${spaceShares.chatId}
      and ${isInReachableSpace(chats)}
      and ${eq(chats.projectId, projectId)})`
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

  await assertSharingAllowed(db, chat.organizationId)

  if (
    holdsGoogleData
    && widensSpaceShare(share, change)
    && change.includeGoogleContent !== true
  ) {
    throw createGoogleDataShareOptInError('colleagues')
  }

  const projectId = await toShareProjectId(db, userId, chat, change)
  const person = change.email
    ? await requireNewPerson(
      db,
      userId,
      { kind: 'chat', organizationId: chat.organizationId },
      change.email,
    )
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

  await assertSharingAllowed(db, chat.organizationId)

  if (chat.holdsGoogleData && input.includeGoogleContent !== true) {
    throw createGoogleDataShareOptInError('colleagues')
  }

  await replaceSnapshot(db, userId, share, chat)

  return await describeSharing(db, userId, chat)
}

export async function removeChatSharePerson(
  db: DbClient,
  userId: number,
  slug: string,
  personId: string,
): Promise<ChatSpaceSharing> {
  const chat = await requireOrganizationChat(db, userId, slug)
  const share = await findChatShare(db, chat)

  await removeSharePerson(db, { kind: 'chat', share }, personId)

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
