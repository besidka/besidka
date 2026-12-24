import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import { formatConnectorNames } from '#shared/utils/connectors-consent'
import { CONNECTOR_CONSENT_ERROR_CODE } from '#shared/utils/connectors-policy'

/**
 * The connector ids of a send the server refused because a connector needs
 * the user's consent, or null for every other response body.
 */
export function readConnectorConsentRefusal(body: unknown): string[] | null {
  const data = (body as { data?: unknown } | null)?.data as {
    code?: unknown
    connectorId?: unknown
    connectorIds?: unknown
  } | null | undefined

  if (data?.code !== CONNECTOR_CONSENT_ERROR_CODE) {
    return null
  }

  const ids = Array.isArray(data.connectorIds)
    ? data.connectorIds
    : [data.connectorId]

  return ids.filter((id): id is string => typeof id === 'string' && id !== '')
}

/**
 * Names the connectors of a consent refusal. The server sends only ids, so
 * the names come from the user's own connector list; without it the text
 * stays general. Every other error is returned unchanged.
 */
export function nameConnectorConsentError(
  error: ChatErrorPayload,
  connectors: readonly { id: string, title: string }[],
): ChatErrorPayload {
  if (error.code !== 'connector-consent-required') {
    return error
  }

  const ids = error.connectorIds ?? []
  const titles = ids
    .map(id => connectors.find(connector => connector.id === id)?.title)
    .filter((title): title is string => !!title)
  const isNamed = titles.length > 0 && titles.length === ids.length
  const isSingle = ids.length <= 1
  const subject = isNamed
    ? formatConnectorNames(titles)
    : isSingle
      ? 'A connector in this chat'
      : 'Some connectors in this chat'

  return {
    ...error,
    message: `${subject} ${isSingle ? 'needs' : 'need'} your consent`,
    why: 'Besidka sends data to a connector only after you agree to it.',
    fix: `Review the consent, or turn ${
      isSingle ? 'the connector' : 'these connectors'
    } off in this chat.`,
  }
}
