import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import {
  CONNECTOR_CONSENT_ACTION_LABEL,
  buildConnectorConsentPath,
} from '#shared/utils/connectors-consent'
import { providerMeta } from '#shared/utils/provider-meta'

export type ChatErrorActionKind
  = 'check-key'
    | 'add-key'
    | 'switch-model'
    | 'choose-model'
    | 'review-consent'

export interface ChatErrorAction {
  kind: ChatErrorActionKind
  label: string
  href?: string
  modelId?: string
}

export interface ChatErrorActionContext {
  currentModelId: string
  fallbackModelId: string
  fallbackModelName: string
  /** The key page of the organization, for a person who can open it. */
  getOrganizationKeysPath?: (providerId: string) => string | null
}

const MODEL_CHOICE_CODES = new Set<ChatErrorPayload['code']>([
  'provider-model-not-found',
  'provider-model-restricted',
  'provider-quota-exceeded',
])

const CHOOSE_MODEL_ACTION: ChatErrorAction = {
  kind: 'choose-model',
  label: 'Choose another model',
}

export function resolveChatErrorProvider(
  error: Pick<ChatErrorPayload, 'providerId'>,
): string {
  const providerId = error.providerId

  if (providerId && Object.hasOwn(providerMeta, providerId)) {
    return providerId
  }

  return 'unknown'
}

/**
 * Picks the one thing a user can do about a failed send, or null when there
 * is nothing better than reading the card. A rejected key leads to the key
 * card of its provider, or to another model when it is the key of an
 * organization and the person cannot change it; a Google quota error on any
 * model other than the default offers the default, which has the largest free
 * limits, unless the built-in search was on, which needs a paid key on the
 * default too; a model the account cannot use, or another quota error, opens
 * the model picker, and so does every refusal of a key of the site, unless a
 * limit of free access stopped a person who can add a key; a connector that
 * waits for consent leads to its panel.
 */
export function resolveChatErrorAction(
  error: ChatErrorPayload,
  context: ChatErrorActionContext,
): ChatErrorAction | null {
  const providerId = resolveChatErrorProvider(error)
  const meta = providerId === 'unknown' ? null : providerMeta[providerId]

  if (error.code === 'connector-consent-required') {
    return {
      kind: 'review-consent',
      label: CONNECTOR_CONSENT_ACTION_LABEL,
      href: buildConnectorConsentPath(error.connectorIds ?? []),
    }
  }

  if (error.isOwnKeyOffered && meta) {
    return {
      kind: 'add-key',
      label: 'Add your own key',
      href: `/profile/keys?provider=${meta.keyProviderId}`,
    }
  }

  if (error.keyOwner === 'site') {
    return CHOOSE_MODEL_ACTION
  }

  if (error.code === 'provider-auth') {
    if (!meta) {
      return null
    }

    const href = error.keyOwner === 'organization'
      ? context.getOrganizationKeysPath?.(meta.keyProviderId)
      : `/profile/keys?provider=${meta.keyProviderId}`

    return href
      ? { kind: 'check-key', label: `Check ${meta.label} key`, href }
      : CHOOSE_MODEL_ACTION
  }

  if (
    error.code === 'provider-quota-exceeded'
    && providerId === 'google'
    && !error.isGoogleSearchQuota
    && context.currentModelId !== context.fallbackModelId
  ) {
    return {
      kind: 'switch-model',
      label: `Switch to ${context.fallbackModelName}`,
      modelId: context.fallbackModelId,
    }
  }

  if (MODEL_CHOICE_CODES.has(error.code)) {
    return CHOOSE_MODEL_ACTION
  }

  return null
}

export function buildChatErrorEventTarget(
  error: ChatErrorPayload,
  action?: ChatErrorAction | null,
): string {
  const base = `${error.code}:${resolveChatErrorProvider(error)}`

  return action ? `${base}:${action.kind}` : base
}

const shownChatErrors = new Set<string>()

/**
 * Returns true the first time a page session sees an error card, so a card
 * that remounts (scrolling, a chat-to-chat round trip) counts once.
 */
export function markChatErrorShown(key: string): boolean {
  if (shownChatErrors.has(key)) {
    return false
  }

  shownChatErrors.add(key)

  return true
}
