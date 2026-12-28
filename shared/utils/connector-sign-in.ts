export const CONNECTOR_SIGN_IN_TOOL_NAME = 'request_connector_sign_in'

export const CONNECTOR_SIGN_IN_ACTION_LABEL = 'Sign in'

const TOOL_PART_TYPE = `tool-${CONNECTOR_SIGN_IN_TOOL_NAME}`

/** A connector of an organization that this person has to sign in to. */
export interface ConnectorSignInItem {
  /** The entry on the list of the organization. */
  id: string
  title: string
}

/** What the tool returns. The model reads `message`, the chat the rest. */
export interface ConnectorSignInRequest {
  connector: ConnectorSignInItem | null
  message: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The connectors that an answer asked this person to sign in to. */
export function getConnectorSignInItems(
  message: { parts: readonly unknown[] },
): ConnectorSignInItem[] {
  const items = new Map<string, ConnectorSignInItem>()

  for (const part of message.parts) {
    if (
      !isRecord(part)
      || part.type !== TOOL_PART_TYPE
      || !isRecord(part.output)
      || !isRecord(part.output.connector)
    ) {
      continue
    }

    const { id, title } = part.output.connector

    if (typeof id === 'string' && typeof title === 'string') {
      items.set(id, { id, title })
    }
  }

  return [...items.values()]
}
