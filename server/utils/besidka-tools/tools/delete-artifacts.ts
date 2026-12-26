import { z } from 'zod'
import { ARTIFACT_MAX_VERSIONS } from '#shared/utils/artifacts'
import { buildMcpArtifactContext } from '~~/server/utils/mcp/private/artifact-context'
import {
  MCP_ARTIFACT_DELETE_MAX_IDS,
  MCP_ARTIFACT_ID_MAX_CHARS,
  deleteMcpArtifacts,
} from '~~/server/utils/mcp/private/artifacts'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'
import { pluralize, listTokens } from '~~/server/utils/besidka-tools/summary'

const inputSchema = {
  ids: z
    .array(z.string().trim().min(1).max(MCP_ARTIFACT_ID_MAX_CHARS))
    .min(1)
    .max(MCP_ARTIFACT_DELETE_MAX_IDS)
    .describe('Artifact ids from list_artifacts, up to '
      + `${MCP_ARTIFACT_DELETE_MAX_IDS} per call`),
  version: z
    .number()
    .int()
    .min(1)
    .max(ARTIFACT_MAX_VERSIONS)
    .optional()
    .describe('Delete only this version and keep the others. Needs exactly '
      + 'one id. Leave it out to delete whole artifacts'),
  confirm: z
    .literal(true)
    .describe('Must be true: deleted artifacts and versions cannot be '
      + 'restored'),
}

type DeleteArtifactsInput = z.infer<z.ZodObject<typeof inputSchema>>

export const deleteArtifactsBesidkaTool = defineBesidkaTool({
  name: 'delete_artifacts',
  title: 'Delete artifacts',
  description: 'Permanently delete Besidka artifacts with all their '
    + 'versions, their public links and the progress visitors saved in '
    + 'them. Artifacts under a legal hold are not deleted and come back in '
    + '`held`; ids that are not yours or do not exist come back in '
    + '`notFound`. With `version` and one id, only that version is deleted '
    + 'with the public links pinned to it: the other versions keep their '
    + 'numbers, and the only version left cannot be deleted this way. '
    + 'Deleted artifacts and versions cannot be restored. '
    + 'Requires signing in (data:delete).',
  inputSchema,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  access: 'delete',
  chat: { expose: true, tier: 'ask-every-time' },
  chatDescription: 'Permanently delete artifacts with all versions, public links '
    + 'and the progress visitors saved, or one version of one artifact with '
    + '`version`. This cannot be undone.',
  summarize: (input: DeleteArtifactsInput) => {
    if (input.version !== undefined) {
      return `Delete version ${input.version} and the public links pinned to `
        + `it, other versions stay: ${listTokens(input.ids)}`
    }

    return `Delete ${pluralize(input.ids.length, 'artifact')} with all `
      + `versions and public links: ${listTokens(input.ids)}`
  },
  handler: async (input: DeleteArtifactsInput, context) => {
    const result = await deleteMcpArtifacts(
      buildMcpArtifactContext(context),
      input,
    )

    context.log({
      requested_count: input.ids.length,
      deleted_count: result.deleted.length,
      held_count: result.held.length,
      not_found_count: result.notFound.length,
      is_version_delete: input.version !== undefined,
    })

    return result
  },
})
