import type { TextUIPart, UIMessage } from 'ai'
import type { ResearchAnswer, ResearchJobStatus } from '#shared/types/research.d'
import { createError } from 'evlog'
import { and, count, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import { findUniqueViolation } from '~~/server/utils/skills/unique-violation'

type DbClient = ReturnType<typeof useDb>

export const ACTIVE_RESEARCH_JOB_STATUSES: ResearchJobStatus[] = [
  'pending',
  'running',
]

const MAX_ACTIVE_RESEARCH_JOBS_PER_USER = 3

export async function assertResearchJobCapacity(
  db: DbClient,
  userId: number,
): Promise<void> {
  const [activeJobCount] = await db
    .select({ total: count() })
    .from(schema.researchJobs)
    .where(and(
      eq(schema.researchJobs.userId, userId),
      inArray(schema.researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
    ))

  if ((activeJobCount?.total ?? 0) >= MAX_ACTIVE_RESEARCH_JOBS_PER_USER) {
    throw createError({
      message: 'Too many active research jobs.',
      status: 429,
      why: 'You can run up to 3 research jobs at the same time.',
      fix: 'Wait for a running research job to finish or cancel one.',
    })
  }
}

function isActiveResearchJobConflict(exception: unknown): boolean {
  return Boolean(findUniqueViolation(exception)?.includes('research_jobs'))
}

function createActiveResearchJobError() {
  return createError({
    message: 'A research job is already running for this chat.',
    status: 409,
    why: 'Only one active research job is allowed per chat.',
    fix: 'Wait for the current research to finish or cancel it first.',
  })
}

/** Asked before the message is saved. The claim below still decides. */
export async function assertNoActiveResearchJob(
  db: DbClient,
  chatId: string,
): Promise<void> {
  const activeJob = await db.query.researchJobs.findFirst({
    where: { chatId, status: { in: ACTIVE_RESEARCH_JOB_STATUSES } },
    columns: { id: true },
  })

  if (activeJob) {
    throw createActiveResearchJobError()
  }
}

/** The insert is the claim: a chat can have one active job. */
export async function claimResearchJob(
  db: DbClient,
  values: Omit<typeof schema.researchJobs.$inferInsert, 'status'>,
): Promise<{ id: string }> {
  try {
    return await db.insert(schema.researchJobs)
      .values({
        ...values,
        status: 'pending',
      })
      .returning({ id: schema.researchJobs.id })
      .get()
  } catch (exception) {
    if (isActiveResearchJobConflict(exception)) {
      throw createActiveResearchJobError()
    }

    throw createError({
      ...normalizeChatError({
        error: exception,
        code: 'research-start-failed',
        message: 'Could not start the research job.',
        status: 500,
      }),
    })
  }
}

export function normalizeResearchAnswers(
  answers?: ResearchAnswer[],
): ResearchAnswer[] | null {
  if (!answers?.length) {
    return null
  }

  const nonEmptyAnswers = answers.filter((answer) => {
    return answer.answer.trim().length > 0
  })

  return nonEmptyAnswers.length ? nonEmptyAnswers : null
}

export function getUserMessageText(parts: UIMessage['parts']): string {
  return parts
    .filter((part): part is TextUIPart => part.type === 'text')
    .map(part => part.text.trim())
    .join('\n')
}
