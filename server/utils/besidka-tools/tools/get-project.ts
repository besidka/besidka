import { z } from 'zod'
import { buildMcpSkillContext } from '~~/server/utils/mcp/private/skill-context'
import { readMcpProjectSkills } from '~~/server/utils/mcp/private/project-skills'
import { getMcpProject } from '~~/server/utils/mcp/private/projects'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'

const inputSchema = {
  projectId: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .describe('Project id from list_projects'),
}

type GetProjectInput = z.infer<z.ZodObject<typeof inputSchema>>

export const getProjectBesidkaTool = defineBesidkaTool({
  name: 'get_project',
  title: 'Read a project',
  description: 'Read one of your Besidka projects: name, instructions and '
    + 'their version, '
    + 'pinned and archived state, knowledge mode, project memory state '
    + '(enabled, status, account memory, entry count), knowledge totals '
    + 'against the limits and the knowledge items (id, kind, title, size, '
    + 'status, flagged, pinned). With the skills:read scope it also lists '
    + 'the skills pinned to the project (id, name, level, state). Use '
    + 'read_project_knowledge_item to read an item. A project that a '
    + 'colleague shared with you comes with your role and without its '
    + 'skills, and the memory is your own notes there. Requires signing in '
    + '(projects:read).',
  inputSchema,
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  access: 'read',
  chat: { expose: true, tier: 'read' },
  chatDescription: 'Read one project: name, instructions, pinned and archived '
    + 'state, knowledge mode, project memory state and the knowledge '
    + 'item list. Use read_project_knowledge_item to read an item.',
  handler: async (input: GetProjectInput, context) => {
    const project = await getMcpProject(
      context.db,
      context.userId,
      context.spaceId,
      input.projectId,
    )

    const isOwner = !('role' in project) || project.role === 'owner'
    const skills = isOwner
      ? await readMcpProjectSkills(
        buildMcpSkillContext(context),
        context.scopes,
        project.id,
      )
      : null

    context.log({
      project_id: project.id,
      result_count: project.knowledge.length,
    })

    return skills === null ? project : { ...project, skills }
  },
})
