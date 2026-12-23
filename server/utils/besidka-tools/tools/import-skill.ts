import { createError } from 'evlog'
import { z } from 'zod'
import {
  SKILL_MCP_ARCHIVE_MAX_BYTES,
  SKILL_NAME_MAX,
  SKILL_NAME_PATTERN,
} from '#shared/utils/skills-policy'
import { buildMcpSkillContext } from '~~/server/utils/mcp/private/skill-context'
import {
  MCP_SKILL_ID_PATTERN,
  importMcpSkill,
} from '~~/server/utils/mcp/private/skills'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'
import { plainToken } from '~~/server/utils/besidka-tools/summary'

const ARCHIVE_BASE64_MAX_CHARS = Math.ceil(SKILL_MCP_ARCHIVE_MAX_BYTES / 3) * 4
  + 4096

const inputSchema = {
  url: z
    .string()
    .min(1)
    .max(2048)
    .optional()
    .describe('A github.com link to a repository, a folder or a SKILL.md'),
  path: z
    .string()
    .max(1024)
    .optional()
    .describe('With url: the folder of the skill to import, from the pick '
      + 'list an earlier call returned'),
  archiveBase64: z
    .string()
    .max(ARCHIVE_BASE64_MAX_CHARS)
    .optional()
    .describe('A .zip or .skill archive of one skill folder, base64 '
      + `encoded, at most ${SKILL_MCP_ARCHIVE_MAX_BYTES / 1024} KiB before `
      + 'encoding'),
  fileName: z
    .string()
    .max(255)
    .optional()
    .describe('With archiveBase64: the archive file name, ending in .zip '
      + 'or .skill'),
  asUpdateOf: z
    .string()
    .regex(MCP_SKILL_ID_PATTERN)
    .optional()
    .describe('Skill id from list_skills: save the import as a pending '
      + 'update of this skill (same name) instead of a new skill'),
  name: z
    .string()
    .min(1)
    .max(SKILL_NAME_MAX)
    .regex(SKILL_NAME_PATTERN)
    .optional()
    .describe('Import as a new skill under this name instead of the name in '
      + 'its SKILL.md'),
  command: z
    .string()
    .max(80)
    .nullable()
    .optional()
    .describe('The /command that runs the skill, unique among your skills'),
}

type ImportSkillInput = z.infer<z.ZodObject<typeof inputSchema>>

function describeSource(input: ImportSkillInput): string {
  if (input.url) {
    const path = input.path ? ` (${plainToken(input.path)})` : ''

    return `the link ${plainToken(input.url)}${path}`
  }

  return input.fileName
    ? `the archive ${plainToken(input.fileName)}`
    : 'an archive'
}

export const importSkillBesidkaTool = defineBesidkaTool({
  name: 'import_skill',
  title: 'Import a skill',
  description: 'Import a skill into your Besidka account from a github.com '
    + 'link (send url) or from a .zip or .skill archive of one skill folder '
    + '(send archiveBase64, for example a skill exported from another app). '
    + 'It goes through the same checks as an import in Besidka: archive '
    + 'rules, license gate, content scan. A restricted license is refused. '
    + 'A link that holds several skills answers with a pick list: call '
    + 'again with the same url and the chosen path. A name that is already '
    + 'used answers with the id of that skill: call again with asUpdateOf '
    + 'to save the import as an update, or with name for a new skill. You '
    + 'can also give it a /command. A new skill is saved disabled with '
    + 'status needs-review until the user reviews and enables it. An update '
    + 'waits for the user, and the skill stays on or off as it was. Give the '
    + 'user the reviewUrl in the result. At most 30 skill changes an hour. Requires '
    + 'signing in (skills:write).',
  inputSchema,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  access: 'write',
  chat: { expose: true, tier: 'ask-every-time' },
  chatDescription: 'Import a skill into the user\'s account from a github.com '
    + 'link, with an optional /command. A link with several skills answers '
    + 'with a pick list: call again with the chosen path. A new skill is '
    + 'saved switched off until the user enables it. A chat cannot send an '
    + 'archive.',
  summarize: (input: ImportSkillInput) => {
    const target = input.asUpdateOf
      ? ` as an update of the skill ${plainToken(input.asUpdateOf)}`
      : ''
    const command = input.command
      ? ` with the command /${plainToken(input.command.replace(/^\//, ''))}`
      : ''

    const outcome = input.asUpdateOf
      ? ', which waits until you accept it'
      : ', saved switched off for your review'

    return `Import a skill from ${describeSource(input)}${target}`
      + `${command}${outcome}`
  },
  handler: async (input: ImportSkillInput, context) => {
    if (
      context.currentChatSlug !== undefined
      && input.archiveBase64 !== undefined
    ) {
      throw createError({
        status: 400,
        message: 'A chat can import a skill only from a github.com link. '
          + 'Ask the user to upload the archive on the Skills page.',
      })
    }

    const result = await importMcpSkill(buildMcpSkillContext(context), input)

    context.log({
      source: input.url ? 'github' : 'zip',
      imported: result.imported,
      ...(result.imported ? { skill_id: result.id } : {}),
    })

    return result
  },
})
