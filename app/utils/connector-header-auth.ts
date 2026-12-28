import type {
  ConnectorHeaderAuthInput,
  ConnectorHeaderAuthKind,
} from '#shared/utils/connectors-auth'

/** What the fields for an API key or a custom header hold. */
export interface ConnectorHeaderDraft {
  kind: ConnectorHeaderAuthKind
  name: string
  value: string
}

export function isHeaderAuthComplete(draft: ConnectorHeaderDraft): boolean {
  return draft.kind === 'bearer'
    ? !!draft.value.trim()
    : !!draft.name.trim() && !!draft.value
}

export function toHeaderAuthInput(
  draft: ConnectorHeaderDraft,
): ConnectorHeaderAuthInput {
  return draft.kind === 'bearer'
    ? { kind: 'bearer', token: draft.value }
    : { kind: 'header', name: draft.name.trim(), value: draft.value }
}
