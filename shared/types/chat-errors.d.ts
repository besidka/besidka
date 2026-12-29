import type { GatewayId } from './gateways.d'
import type { SupportedProviderId } from './providers.d'

export type ChatErrorCode
  = 'provider-rate-limit'
    | 'provider-quota-exceeded'
    | 'provider-unavailable'
    | 'provider-auth'
    | 'provider-model-restricted'
    | 'provider-model-not-found'
    | 'generation-busy'
    | 'storage-quota'
    | 'provider-safety'
    | 'invalid-provider-output'
    | 'image-save-failed'
    | 'source-image-unavailable'
    | 'message-persist-failed'
    | 'chat-request-invalid'
    | 'research-tier-required'
    | 'research-verification-required'
    | 'research-paid-tier-required'
    | 'research-timeout'
    | 'research-cancelled'
    | 'research-start-failed'
    | 'clarification-failed'
    | 'assistant-empty-answer'
    | 'provider-queued'
    | 'provider-stalled'
    | 'generation-time-limit'
    | 'connector-consent-required'
    | 'organization-limit-reached'
    | 'free-access-limit'
    | 'free-access-too-long'
    | 'free-access-busy'
    | 'unknown'

export type ChatToolCallErrorKind
  = 'unavailable-tool'
    | 'invalid-tool-input'

export interface ChatErrorPayload {
  code: ChatErrorCode
  message: string
  why?: string
  fix?: string
  status?: number
  requestId?: string
  providerId?: SupportedProviderId | GatewayId
  providerRequestId?: string
  kind?: ChatToolCallErrorKind
  /** The connectors that refused the send until the user agrees again. */
  connectorIds?: string[]
  /**
   * A Google quota error while the built-in search was on. The default model
   * needs a paid key for that search too, so the card does not offer it.
   */
  isGoogleSearchQuota?: boolean
  /**
   * Set when the key of an organization or of the site failed. The person who
   * reads the card may not be able to change it.
   */
  keyOwner?: 'organization' | 'site'
  /** Free access ended for now, and here an own key goes on (BES-802). */
  isOwnKeyOffered?: boolean
}
