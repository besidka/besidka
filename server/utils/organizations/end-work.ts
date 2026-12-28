import type { SQL } from 'drizzle-orm'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  endOrganizationGoogleConnections,
} from '~~/server/utils/google/organization-connections'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  removePersonFromConnectors,
} from '~~/server/utils/organizations/connector-store'
import { deleteSharesOf } from '~~/server/utils/projects/share-cleanup'
import { deleteSpaceSharesOf } from '~~/server/utils/space-shares/cleanup'
import { cancelResearchJob } from '~~/server/utils/research/cancel'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import {
  removeOrganizationCopies,
} from '~~/server/utils/skills/organization-copies'
import { hangUpVoiceCall } from '~~/server/utils/voice-chat/calls'

type DbClient = ReturnType<typeof useDb>

/** One person in one organization, or everything of either. */
export type OrganizationWorkOwner
  = | { organizationId: number, userId?: number }
    | { organizationId?: undefined, userId: number }

const { researchJobs, voiceCalls } = schema

/**
 * Ends what goes on at a provider with the keys of an organization after a
 * person lost access to it (BES-762): open voice calls and running research.
 * Every other request asks the key resolver again and gets no key. OpenAI is
 * the only provider that the server can hang up; the other calls end with the
 * browser, 30 minutes at most.
 *
 * Nothing here may stop the removal itself, so a failure is only logged.
 */
export async function endOrganizationWork(
  db: DbClient,
  owner: OrganizationWorkOwner,
  logger: LoggerLike,
): Promise<void> {
  const errors: unknown[] = []
  let voiceCallsEnded = 0
  let researchJobsCanceled = 0

  try {
    const calls = await db.update(voiceCalls)
      .set({ endedAt: new Date(), endReason: 'access-ended' })
      .where(and(isWorkOf(voiceCalls, owner), isNull(voiceCalls.endedAt)))
      .returning()

    voiceCallsEnded = calls.length

    for (const call of calls) {
      await hangUpVoiceCall(call, logger)
    }
  } catch (exception) {
    errors.push(exceptionSummary(exception))
  }

  try {
    const jobs = await db.select()
      .from(researchJobs)
      .where(and(
        isWorkOf(researchJobs, owner),
        inArray(researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
      ))

    for (const job of jobs) {
      const { cancelled } = await cancelResearchJob(db, job, logger)

      researchJobsCanceled += cancelled ? 1 : 0
    }
  } catch (exception) {
    errors.push(exceptionSummary(exception))
  }

  logger.set({
    attributes: {
      organizationWorkEnd: {
        voiceCallsEnded,
        researchJobsCanceled,
        ...(errors.length > 0 ? { errors } : {}),
      },
    },
  })
}

/**
 * For a person or an organization that is gone for good, unlike a suspended
 * one: also deletes the copies of skills that the key of the organization
 * made at Anthropic (BES-794) and the shares of projects (BES-818) and chats
 * (BES-825), takes the person off the lists of chosen people of its connectors
 * (BES-817), and ends their sign-ins to those connectors (BES-820) and to
 * Google (BES-828).
 */
export async function endOrganizationAccess(
  db: DbClient,
  owner: OrganizationWorkOwner,
  logger: LoggerLike,
): Promise<void> {
  const { organizationId, userId } = owner

  try {
    await deleteSharesOf(db, owner)
  } catch (exception) {
    logger.set({
      attributes: { organizationProjectShares: exceptionSummary(exception) },
    })
  }

  try {
    await deleteSpaceSharesOf(db, owner)
  } catch (exception) {
    logger.set({
      attributes: { organizationSpaceShares: exceptionSummary(exception) },
    })
  }

  if (userId !== undefined) {
    try {
      await removePersonFromConnectors(db, { organizationId, userId })
    } catch (exception) {
      logger.set({
        attributes: {
          organizationConnectorPeople: exceptionSummary(exception),
        },
      })
    }
  }

  await endOrganizationWork(db, owner, logger)
  await endOrganizationConnections(db, owner, logger)
  await endOrganizationGoogleConnections(db, owner, logger)
  await removeOrganizationCopies({ db, owner, logger })
}

function isWorkOf(
  table: typeof voiceCalls | typeof researchJobs,
  owner: OrganizationWorkOwner,
): SQL | undefined {
  return and(
    owner.organizationId === undefined
      ? isNotNull(table.organizationId)
      : eq(table.organizationId, owner.organizationId),
    owner.userId === undefined ? undefined : eq(table.userId, owner.userId),
  )
}
