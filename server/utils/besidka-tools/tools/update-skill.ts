import { z } from 'zod'
import { SKILL_SAVE_MAX_CHANGES } from '#shared/utils/skills-policy'
import { buildMcpSkillContext } from '~~/server/utils/mcp/private/skill-context'
import {
  MCP_SKILL_FILE_MAX_CHARS,
  MCP_SKILL_ID_PATTERN,
} from '~~/server/utils/mcp/private/skills'
import {
  updateMcpSkillWithQuestion,
} from '~~/server/utils/mcp/private/skill-question'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'
import {
  joinPhrases,
  plainToken,
  pluralize,
} from '~~/server/utils/besidka-tools/summary'

const pathSchema = z.string().min(1).max(400)

const changeSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('put'),
    path: pathSchema,
    content: z.string().max(MCP_SKILL_FILE_MAX_CHARS),
  }),
  z.object({
    op: z.literal('delete'),
    path: pathSchema,
  }),
  z.object({
    op: z.literal('rename'),
    from: pathSchema,
    to: pathSchema,
  }),
])

const inputSchema = {
  id: z
    .string()
    .regex(MCP_SKILL_ID_PATTERN)
    .describe('Skill id from list_skills'),
  baseVersion: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('The current version number you read; a skill that changed '
      + 'since is refused. Required with changes'),
  changes: z
    .array(changeSchema)
    .max(SKILL_SAVE_MAX_CHANGES)
    .optional()
    .describe('Put (add or replace a file), delete or rename a file, in '
      + `order, at most ${SKILL_SAVE_MAX_CHANGES}, at most 400 KiB of file `
      + 'content in all'),
  command: z
    .string()
    .max(80)
    .nullable()
    .optional()
    .describe('The /command that runs the skill, such as review-pr (the '
      + 'same rules as a skill name, unique among your skills). null removes '
      + 'the command. A new command switches the skill off until the user '
      + 'reviews it'),
}

type UpdateSkillInput = z.infer<z.ZodObject<typeof inputSchema>>

export const updateSkillBesidkaTool = defineBesidkaTool({
  name: 'update_skill',
  title: 'Update a skill',
  description: 'Change the files of one of your skills, its /command, or '
    + 'both (send changes, command or both). File changes are '
    + 'saved as a pending version that waits for the user. The skill stays '
    + 'on or off as it was and keeps using the current version until the '
    + 'user accepts the update. An app that can show questions asks the '
    + 'user right away, and the result says accepted: true or false. '
    + 'Otherwise give the user the reviewUrl from the '
    + 'result: it opens the changes with one button to accept them. A '
    + 'pending update that was already '
    + 'waiting is replaced. SKILL.md cannot be deleted or renamed, LICENSE '
    + 'and NOTICE files are protected, and changing the name is refused: '
    + 'use rename_skill. A new command switches the skill off with status '
    + 'needs-review until the user reviews it and switches it on; '
    + 'removing the command (null) does not. The result also '
    + 'lists the findings of the scan and a summary of the changed files. '
    + 'At most 30 skill changes an hour. Requires signing in '
    + '(skills:write).',
  inputSchema,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  access: 'write',
  chat: { expose: true, tier: 'ask-every-time' },
  chatDescription: 'Change the files of one of the user\'s skills or its '
    + '/command. Approval on the card accepts file changes; if the result '
    + 'says accepted: false, give its reviewUrl. Read the skill with '
    + 'get_skill first and send its version as baseVersion. Omit command '
    + 'unless asked to change it; null alone removes it.',
  summarize: (input: UpdateSkillInput) => {
    const parts: string[] = []

    if (input.changes && input.changes.length > 0) {
      parts.push(`change ${pluralize(input.changes.length, 'file')}`)
    }

    if (input.command === null) {
      parts.push('remove its command')
    } else if (input.command !== undefined) {
      parts.push(`set its command to /${
        plainToken(input.command.replace(/^\//, ''))
      }`)
    }

    return `Update the skill ${plainToken(input.id)}: ${joinPhrases(parts)}`
  },
  handler: async (input: UpdateSkillInput, context) => {
    const result = await updateMcpSkillWithQuestion(
      buildMcpSkillContext(context),
      input,
      context.question,
    )

    context.log({
      skill_id: input.id,
      change_count: input.changes?.length ?? 0,
      command_change: input.command !== undefined,
      ...(context.question?.answer
        ? { answer: context.question.answer.status }
        : {}),
    })

    return result
  },
})
