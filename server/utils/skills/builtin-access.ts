import type { RequestEvent } from 'nuxt/server'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { eq } from 'drizzle-orm'
import { isBuiltinCommandName } from '#shared/utils/builtin-commands'
import { GOOGLE_SCOPES, hasScopes } from '#shared/utils/google-scopes'
import { normalizeSkillCommand } from '#shared/utils/skills-policy'
import {
  BUILTIN_SKILLS,
  isBuiltinSkillId,
} from '#shared/utils/skills/builtin'
import type { BuiltinSkill } from '#shared/utils/skills/builtin'
import * as schema from '~~/server/db/schema'
import { resolveSendFeatures } from '~~/server/utils/features/send-features'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { readGoogleConnection } from '~~/server/utils/google/store'

type DbClient = ReturnType<typeof useDb>

export interface BuiltinSkillAccess {
  isGoogleDriveActive: boolean
  isCodeExecutionAvailable: boolean
}

export const NO_BUILTIN_SKILL_ACCESS: BuiltinSkillAccess = {
  isGoogleDriveActive: false,
  isCodeExecutionAvailable: false,
}

/**
 * The two flags the built-in Google skills need for this user: `google.drive`
 * and `code-execution` (the Labs opt-in included). Run code being on for one
 * send is a separate, later check that only the catalog makes. The list and
 * the view routes pass `recordExposure: false`, so opening the skills page
 * records no exposure; the send path keeps it. These skills work on files
 * through the personal Google connection, so an organization has none.
 */
export async function resolveBuiltinSkillAccess(
  event: Pick<RequestEvent, 'context'>,
  spaceId: SpaceId,
  logger: LoggerLike,
  options: { recordExposure?: boolean } = {},
): Promise<BuiltinSkillAccess> {
  const features = await resolveSendFeatures(
    event,
    ['google.drive', 'code-execution'],
    spaceId,
    logger,
    options,
  )

  return {
    isGoogleDriveActive: spaceId === null
      && features.isFeatureActive('google.drive'),
    isCodeExecutionAvailable: features.isFeatureActive('code-execution'),
  }
}

async function hasActiveDriveConnection(
  db: DbClient,
  userId: number,
): Promise<boolean> {
  const connection = await readGoogleConnection(db, userId, 'besidka')

  return connection?.status === 'active'
    && hasScopes(connection.grantedScopes, [GOOGLE_SCOPES.driveFile])
}

function withFreeCommand(
  skill: BuiltinSkill,
  takenCommands: ReadonlySet<string>,
): BuiltinSkill {
  const command = skill.command
    && !takenCommands.has(skill.command)
    && !isBuiltinCommandName(skill.command)
    ? skill.command
    : null

  return command === skill.command ? skill : { ...skill, command }
}

/**
 * The built-in skills this user may see and run: both flags on and
 * Besidka's Google client connected with `drive.file`, checked in that order
 * so a user without the flags costs no query. A skill of the user's own with
 * the same name hides the built-in, in any state; a skill that holds the
 * command (or a reserved built-in command name) only takes the command away.
 * The manager, the picker, an attached `/command` and the send path all use
 * this one list.
 */
export async function listAvailableBuiltinSkills(input: {
  db: DbClient
  userId: number
  access: BuiltinSkillAccess
}): Promise<BuiltinSkill[]> {
  const { db, userId, access } = input

  if (!access.isGoogleDriveActive || !access.isCodeExecutionAvailable) {
    return []
  }

  if (!await hasActiveDriveConnection(db, userId)) {
    return []
  }

  const userSkills = await db.select({
    name: schema.skills.name,
    command: schema.skills.slashName,
  })
    .from(schema.skills)
    .where(eq(schema.skills.userId, userId))
  const takenNames = new Set(userSkills.map((skill) => {
    return skill.name.toLowerCase()
  }))
  const takenCommands = new Set(userSkills
    .map(skill => normalizeSkillCommand(skill.command))
    .filter((command): command is string => command !== null))

  return BUILTIN_SKILLS
    .filter(skill => !takenNames.has(skill.name))
    .map(skill => withFreeCommand(skill, takenCommands))
}

/**
 * The built-in skills for one chat send, read once: empty unless the
 * `skills` flag is on, then the same list the manager shows. The send path
 * passes it to the attached-skill check, the skill loader and the skill
 * runtime, so none of them reads the Google connection again.
 */
export async function listBuiltinSkillsForSend(input: {
  event: Pick<RequestEvent, 'context'>
  db: DbClient
  userId: number
  /** The space of the chat. */
  organizationId: SpaceId
  logger: LoggerLike
}): Promise<BuiltinSkill[]> {
  const features = await resolveSendFeatures(
    input.event,
    ['skills'],
    input.organizationId,
    input.logger,
  )

  if (!features.isFeatureActive('skills')) {
    return []
  }

  return listAvailableBuiltinSkills({
    db: input.db,
    userId: input.userId,
    access: await resolveBuiltinSkillAccess(
      input.event,
      input.organizationId,
      input.logger,
    ),
  })
}

/**
 * One built-in skill by id, when this user may run it right now, else
 * `null`. Used to validate a built-in skill attached to a message.
 */
export async function findAvailableBuiltinSkill(input: {
  event: Pick<RequestEvent, 'context'>
  db: DbClient
  userId: number
  /** The space of the chat. */
  organizationId: SpaceId
  skillId: string
  logger: LoggerLike
}): Promise<BuiltinSkill | null> {
  if (!isBuiltinSkillId(input.skillId)) {
    return null
  }

  const available = await listAvailableBuiltinSkills({
    db: input.db,
    userId: input.userId,
    access: await resolveBuiltinSkillAccess(
      input.event,
      input.organizationId,
      input.logger,
    ),
  })

  return available.find(skill => skill.id === input.skillId) ?? null
}
