import type { ConnectorToolDefinition } from '~~/server/utils/connectors/tool-definitions'
import type {
  ConnectorRecord,
  ConnectorToolSettingInput,
} from '~~/server/utils/connectors/store'
import {
  CONNECTOR_BASELINE_MARKER_SETTING,
  deleteConnectorToolSettings,
  readConnectorToolBaseline,
  upsertConnectorToolSettings,
} from '~~/server/utils/connectors/store'
import {
  isDefinitionReadOnly,
} from '~~/server/utils/connectors/tool-definitions'

type DbClient = ReturnType<typeof useDb>

type ConnectorToolBaseline = Awaited<
  ReturnType<typeof readConnectorToolBaseline>
>

const SETTINGS_WRITE_CHUNK = 50

/**
 * The baseline of a connection. The tools of a connector of an organization
 * are reviewed by its owners and admins (`judgeTool` in the rules of the
 * organization), so a member never reviews them again: their baseline
 * follows the current list by itself.
 *
 * A new tool starts at its default. A changed one keeps the switch of the
 * member, but an "Always allow" was given for the old definition and becomes
 * "Needs approval". The row of a tool that is gone stays only when it holds a
 * choice of the member, so a tool that comes back is not on again.
 */
export async function readCurrentToolBaseline(
  db: DbClient,
  userId: number,
  connector: ConnectorRecord,
  tools: {
    definitions: readonly ConnectorToolDefinition[]
    hashes: ReadonlyMap<string, string>
  },
): Promise<ConnectorToolBaseline> {
  const baseline = await readConnectorToolBaseline(db, userId, connector.id)

  if (connector.organizationConnectorId === null) {
    return baseline
  }

  const settingsByName = new Map(baseline.settings.map((setting) => {
    return [setting.toolName, setting]
  }))
  const rows: ConnectorToolSettingInput[] = baseline.isBaselined
    ? []
    : [CONNECTOR_BASELINE_MARKER_SETTING]

  for (const definition of tools.definitions) {
    const definitionHash = tools.hashes.get(definition.name)!
    const previous = settingsByName.get(definition.name)

    if (previous?.definitionHash === definitionHash) {
      continue
    }

    rows.push({
      toolName: definition.name,
      definitionHash,
      serverReadOnly: isDefinitionReadOnly(definition),
      enabled: previous?.enabled ?? true,
      approval: previous && previous.approval !== 'ask'
        ? 'needs-approval'
        : 'ask',
      approvedDefinitionHash: null,
    })
  }

  const goneNames = baseline.settings
    .filter((setting) => {
      return !tools.hashes.has(setting.toolName)
        && setting.enabled
        && setting.approval === 'ask'
    })
    .map(({ toolName }) => toolName)

  if (rows.length === 0 && goneNames.length === 0) {
    return baseline
  }

  for (let start = 0; start < rows.length; start += SETTINGS_WRITE_CHUNK) {
    await upsertConnectorToolSettings(
      db,
      userId,
      connector.id,
      rows.slice(start, start + SETTINGS_WRITE_CHUNK),
    )
  }

  await deleteConnectorToolSettings(db, userId, connector.id, goneNames)

  return await readConnectorToolBaseline(db, userId, connector.id)
}
