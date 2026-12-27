import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import type {
  ResearchAnswer,
  ResearchJobLevel,
  ResearchJobProviderId,
  ResearchKeyOwners,
  ResearchTraceEntry,
  ResearchUsage,
} from '#shared/types/research.d'
import type {
  ResearchBudget,
  ResearchProgress,
  ResearchStepUsage,
} from '#shared/types/research-custom.d'
import { gatewayIds } from '#shared/utils/gateways'
import { sql } from 'drizzle-orm'
import {
  snakeCase, text, integer, real, primaryKey, uniqueIndex, index,
} from 'drizzle-orm/sqlite-core'
import { chats } from './chats'
import {
  defaultSchemaTimestamps,
  defaultSchemaWithPublicId,
} from '../../utils/schema'
import { publicId } from '../../utils/custom-db-types'

export const researchJobs = snakeCase.table(
  'research_jobs',
  {
    ...defaultSchemaWithPublicId,
    chatId: publicId()
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    userId: integer({ mode: 'number' }).notNull(),
    organizationId: integer({ mode: 'number' }),
    userMessageId: text().notNull(),
    provider: text().$type<ResearchJobProviderId>().notNull(),
    level: text().$type<ResearchJobLevel>().notNull(),
    modelId: text().notNull(),
    providerJobId: text(),
    origin: text(),
    answers: text({ mode: 'json' }).$type<ResearchAnswer[]>(),
    status: text({
      enum: ['pending', 'running', 'completed', 'failed', 'cancelled'],
    }).notNull(),
    error: text({ mode: 'json' }).$type<ChatErrorPayload>(),
    usage: text({ mode: 'json' }).$type<ResearchUsage>(),
    resultMessageId: text(),
    startedAt: integer({ mode: 'timestamp' }),
    completedAt: integer({ mode: 'timestamp' }),
    // Null on a job from before BES-793.
    keyOwners: text({ mode: 'json' }).$type<ResearchKeyOwners>(),
    // Custom research only (BES-227). All of these are null on a job that a
    // provider's own research agent runs.
    engine: text({ enum: ['provider', 'custom'] }),
    gatewayId: text({ enum: gatewayIds }),
    searchProvider: text({ enum: ['brave', 'exa', 'native'] }),
    budget: text({ mode: 'json' }).$type<ResearchBudget>(),
    costCapUsd: real(),
    progress: text({ mode: 'json' }).$type<ResearchProgress>(),
    workflowInstanceId: text(),
    stepTokenHash: text(),
    stopRequestedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_research_jobs_chat_active')
      .on(table.chatId)
      .where(sql`status in ('pending', 'running')`),
    index('idx_research_jobs_status_created')
      .on(table.status, table.createdAt),
    index('idx_research_jobs_user').on(table.userId),
  ],
)

/**
 * One row for each step of a custom run. The insert is the claim: a step that
 * already has a row never runs again, so a repeated request cannot spend the
 * user's money twice.
 */
export const researchSteps = snakeCase.table(
  'research_steps',
  {
    jobId: publicId()
      .notNull()
      .references(() => researchJobs.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    status: text({ enum: ['running', 'done', 'failed'] }).notNull(),
    usage: text({ mode: 'json' }).$type<ResearchStepUsage>(),
    sources: integer({ mode: 'number' }),
    trace: text({ mode: 'json' }).$type<ResearchTraceEntry[]>(),
    finishedAt: integer({ mode: 'timestamp' }),
    ...defaultSchemaTimestamps,
  },
  table => [
    primaryKey({ columns: [table.jobId, table.name] }),
  ],
)
