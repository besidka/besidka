import { z } from 'zod'
import { getMcpResearchJob } from '~~/server/utils/mcp/private/research'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'

const inputSchema = {
  jobId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe('Job id from list_research_jobs'),
}

type GetResearchJobInput = z.infer<z.ZodObject<typeof inputSchema>>

export const getResearchJobBesidkaTool = defineBesidkaTool({
  name: 'get_research_job',
  title: 'Get research job',
  description: 'One deep research job: its state, the phase, the counts of '
    + 'sources, searches and page reads, its limits, the estimated cost so '
    + 'far, the cost limit and the error of a failed run. When '
    + '`hasUnknownCost` is true, a part had no known price and the real cost '
    + 'is higher than `costUsd`. When the job is completed, read the report '
    + 'with get_chat and chatSlug; resultMessageId is the id of the message. '
    + 'A run takes minutes, so wait at least 30 seconds between two calls. '
    + 'Requires signing in (chats:read).',
  inputSchema,
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  access: 'read',
  chat: {
    excluded: 'The research card of the chat shows the run itself.',
  },
  handler: async (input: GetResearchJobInput, context) => {
    const job = await getMcpResearchJob({
      db: context.db,
      kv: useKV(),
      userId: context.userId,
      logger: context.logger,
    }, input)

    context.log({ research_job_id: job.jobId, research_status: job.status })

    return job
  },
})
