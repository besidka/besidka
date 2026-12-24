import { CONNECTORS_NOTICE_PART_TYPE } from '#shared/utils/connectors-parts'

export interface ConnectorConsentItem {
  id: string
  title: string
}

const CONNECTORS_PATH = '/chats/connectors'
const NAMED_CONNECTORS_MAX = 3

export const CONNECTOR_CONSENT_ACTION_LABEL = 'Review consent'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isConnectorConsentItem(value: unknown): value is ConnectorConsentItem {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.title === 'string'
    && value.title.trim() !== ''
}

/**
 * Where the user reviews the consent: the panel of the one connector that
 * waits, or the connector list, which marks each of several.
 */
export function buildConnectorConsentPath(ids: readonly string[]): string {
  return ids.length === 1
    ? `${CONNECTORS_PATH}?connector=${encodeURIComponent(ids[0]!)}`
    : CONNECTORS_PATH
}

export function formatConnectorNames(titles: readonly string[]): string {
  const names = titles.length > NAMED_CONNECTORS_MAX
    ? [
      ...titles.slice(0, NAMED_CONNECTORS_MAX - 1),
      `${titles.length - NAMED_CONNECTORS_MAX + 1} more connectors`,
    ]
    : [...titles]

  if (names.length <= 2) {
    return names.join(' and ')
  }

  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

export function buildConnectorConsentNotice(
  titles: readonly string[],
): string {
  return titles.length === 1
    ? `${titles[0]} needs your consent before the model can use it.`
    : `${formatConnectorNames(titles)} need your consent before the model `
      + 'can use them.'
}

export function getConnectorConsentItems(
  message: { parts: readonly unknown[] },
): ConnectorConsentItem[] {
  const items = new Map<string, ConnectorConsentItem>()

  for (const part of message.parts) {
    if (
      !isRecord(part)
      || part.type !== CONNECTORS_NOTICE_PART_TYPE
      || !isRecord(part.data)
      || !Array.isArray(part.data.consentConnectors)
    ) {
      continue
    }

    for (const item of part.data.consentConnectors) {
      if (isConnectorConsentItem(item)) {
        items.set(item.id, { id: item.id, title: item.title.trim() })
      }
    }
  }

  return [...items.values()]
}

/**
 * The connectors each answer names as waiting for consent, by message id.
 * The server reports them on every send, so only the first answer of the
 * open chat that reports a connector names it.
 */
export function getFirstConnectorConsentItems(
  messages: readonly { id: string, parts: readonly unknown[] }[],
): Map<string, ConnectorConsentItem[]> {
  const itemsByMessageId = new Map<string, ConnectorConsentItem[]>()
  const namedIds = new Set<string>()

  for (const message of messages) {
    const items = getConnectorConsentItems(message).filter((item) => {
      return !namedIds.has(item.id)
    })

    if (items.length === 0) {
      continue
    }

    items.forEach(item => namedIds.add(item.id))
    itemsByMessageId.set(message.id, items)
  }

  return itemsByMessageId
}
