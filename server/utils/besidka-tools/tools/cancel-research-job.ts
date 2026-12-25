import { z } from 'zod'
import { cancelMcpResearchJob } from '~~/server/utils/mcp/private/research'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'

const inputSchema = {
  jobId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe('Job id from list_research_jobs'),
  confirm: z
    .literal(true)
    .describe('Must be true. Only set it after the user agreed to cancel '
      + 'this research'),
}

type CancelResearchJobInput = z.infer<z.ZodObject<typeof inputSchema>>

export const cancelResearchJobBesidkaTool = defineBesidkaTool({
  name: 'cancel_research_job',
  title: 'Cancel research job',
  description: 'Cancel a deep research job that is pending or running, so '
    + 'it stops spending. First tell the user the title of its chat and the '
    + 'model, and cancel only after they agree to cancel that one. The run '
    + 'ends without a report and cannot continue; what it already spent stays '
    + 'spent. To get a report from what is found so far, the user presses "Write report now" in the chat '
    + 'instead. Returns the job and `cancelled`, false when the job had '
    + 'already ended. Requires signing in (chats:write).',
  inputSchema,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  access: 'write',
  chat: {
    excluded: 'The research card of the chat has its own Cancel button.',
  },
  handler: async (input: CancelResearchJobInput, context) => {
    const result = await cancelMcpResearchJob({
      db: context.db,
      kv: useKV(),
      userId: context.userId,
      logger: context.logger,
    }, input)

    context.log({
      research_job_id: result.job.jobId,
      cancelled: result.cancelled,
    })

    return result
  },
})
