import { z } from 'zod'
import { buildMcpSkillContext } from '~~/server/utils/mcp/private/skill-context'
import {
  MCP_SKILL_DELETE_MAX,
  MCP_SKILL_ID_PATTERN,
  deleteMcpSkills,
} from '~~/server/utils/mcp/private/skills'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'
import { listTokens, pluralize } from '~~/server/utils/besidka-tools/summary'

const inputSchema = {
  ids: z
    .array(z.string().regex(MCP_SKILL_ID_PATTERN))
    .min(1)
    .max(MCP_SKILL_DELETE_MAX)
    .describe('Skill ids from list_skills, 1 to '
      + `${MCP_SKILL_DELETE_MAX}`),
  confirm: z
    .literal(true)
    .describe('Must be true, confirmed by the user'),
}

type DeleteSkillsInput = z.infer<z.ZodObject<typeof inputSchema>>

export const deleteSkillsBesidkaTool = defineBesidkaTool({
  name: 'delete_skills',
  title: 'Delete skills',
  description: 'Permanently delete skills from your Besidka account with '
    + 'all their versions and files, and the per-chat choices that refer to '
    + 'them. This cannot be undone: ask the user to confirm first and send '
    + 'confirm: true. Reports the ids that were deleted and the ones that '
    + 'were not found among your skills; providerCopyFailed lists deleted '
    + 'skills whose copy may still be in your Anthropic workspace. At most '
    + '20 deletes an hour. '
    + 'Requires signing in (skills:write).',
  inputSchema,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  access: 'write',
  chat: { expose: true, tier: 'ask-every-time' },
  chatDescription: 'Permanently delete skills from the user\'s account '
    + 'with all their versions and files. This cannot be undone. Besidka '
    + 'asks the user to approve the call; send confirm: true.',
  summarize: (input: DeleteSkillsInput) => {
    return `Delete ${pluralize(input.ids.length, 'skill')} permanently: `
      + listTokens(input.ids)
  },
  handler: async (input: DeleteSkillsInput, context) => {
    const result = await deleteMcpSkills(
      buildMcpSkillContext(context),
      { ids: input.ids },
    )

    context.log({
      requested_count: input.ids.length,
      deleted_count: result.deleted.length,
    })

    return result
  },
})
