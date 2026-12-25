import { z } from 'zod'
import {
  MCP_RESEARCH_LIST_MAX_LIMIT,
  MCP_RESEARCH_STATUSES,
  listMcpResearchJobs,
} from '~~/server/utils/mcp/private/research'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'

const inputSchema = {
  status: z
    .enum(MCP_RESEARCH_STATUSES)
    .optional()
    .describe('Only the jobs in this state. pending and running are active'),
  chatSlug: z
    .ulid()
    .optional()
    .describe('Only the jobs of this chat, by slug from list_chats'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MCP_RESEARCH_LIST_MAX_LIMIT)
    .optional()
    .describe('Jobs per page, 1 to 50 (default 20)'),
  cursor: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe('nextCursor from the previous page'),
}

type ListResearchJobsInput = z.infer<z.ZodObject<typeof inputSchema>>

export const listResearchJobsBesidkaTool = defineBesidkaTool({
  name: 'list_research_jobs',
  title: 'List research jobs',
  description: 'List your deep research jobs in Besidka, newest first: the '
    + 'chat, the model, the size, the state, the number of sources and the '
    + 'estimated cost. When `hasUnknownCost` is true, a part had no known '
    + 'price and the real cost is higher than `costUsd`. The numbers of a '
    + 'running job can be a few minutes old or null: get_research_job reads '
    + 'the current ones. Covers custom research and the research agents '
    + 'of a provider. Research starts only in the Besidka app, because it '
    + 'spends your provider keys: no tool can start it. Requires signing in '
    + '(chats:read).',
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
  handler: async (input: ListResearchJobsInput, context) => {
    const result = await listMcpResearchJobs({
      db: context.db,
      kv: useKV(),
      userId: context.userId,
      logger: context.logger,
    }, input)

    context.log({ result_count: result.jobs.length })

    return result
  },
})
