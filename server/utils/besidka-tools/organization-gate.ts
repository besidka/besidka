import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { McpPrivateToolName } from '~~/server/utils/mcp/tool-scopes'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import { isFeatureGroupOff } from '~~/server/utils/organizations/policy'

/**
 * The Besidka tools that do the work of a feature that an organization can
 * turn off (BES-763). A tool that only deletes, disconnects, cancels or stops
 * sharing is left out, because a member can always take their things away.
 */
export const BESIDKA_TOOL_FEATURE_GROUPS: Partial<
  Record<McpPrivateToolName, OrganizationFeatureGroupKey>
> = {
  list_artifacts: 'artifacts',
  get_artifact: 'artifacts',
  create_artifact: 'artifacts',
  update_artifact: 'artifacts',
  share_artifact: 'artifacts',
  create_document: 'documents',
  list_connectors: 'connectors',
  get_connector: 'connectors',
  add_connector: 'connectors',
  update_connector_tools: 'connectors',
  list_google_connections: 'google',
  list_skills: 'skills',
  get_skill: 'skills',
  create_skill: 'skills',
  update_skill: 'skills',
  rename_skill: 'skills',
  import_skill: 'skills',
  set_project_skills: 'skills',
  list_research_jobs: 'research',
  get_research_job: 'research',
  list_memory: 'memory',
  add_memory: 'memory',
  update_memory: 'memory',
}

/** The registry names that a chat of this organization must not offer. */
export function listBesidkaToolsOffByOrganization(
  policy: OrganizationPolicy | null,
): string[] {
  return Object.entries(BESIDKA_TOOL_FEATURE_GROUPS)
    .filter(([, groupKey]) => isFeatureGroupOff(policy, groupKey))
    .map(([toolName]) => toolName)
}
