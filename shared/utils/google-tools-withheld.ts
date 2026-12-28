import type { KeyAdder } from '#shared/types/organization-keys.d'
import type { SupportedProviderId } from '#shared/types/providers.d'
import { GOOGLE_DATA_PROVIDER_RULES } from '#shared/utils/google-data-policy'
import type { GoogleDataRule } from '#shared/utils/google-data-policy'
import type { GoogleClientMode } from '#shared/utils/google-scopes'
import { providerMeta } from '#shared/utils/provider-meta'

export const GOOGLE_TOOLS_WITHHELD_PART_TYPE = 'data-google-tools-withheld'

export const GOOGLE_TOOLS_WITHHELD_REASONS = [
  'model_may_not_receive_google_data',
  'voice_may_not_receive_google_data',
  'provider_tool_not_removable',
] as const

export type GoogleToolsWithheldReason
  = typeof GOOGLE_TOOLS_WITHHELD_REASONS[number]

export const GOOGLE_TOOLS_WITHHELD_KEYS_PATH = '/profile/keys?provider=google'

export const GOOGLE_TOOLS_OPEN_KEYS_LABEL = 'Open API Keys'

export const GOOGLE_TOOLS_MODEL_REFUSED_INSTRUCTION = 'The user has Google '
  + 'services connected in Besidka (Drive, Gmail, Calendar), but they are '
  + 'not available to this model. If the request needs them, say so and '
  + 'suggest switching to another model; do not suggest connecting a '
  + 'service.'

export const GOOGLE_TOOLS_VOICE_REFUSED_INSTRUCTION = 'The user has Google '
  + 'services connected in Besidka (Drive, Gmail, Calendar), but they are '
  + 'not available while this voice reads the answers aloud. If the request '
  + 'needs them, say so and suggest asking in writing after the voice chat; '
  + 'do not suggest connecting a service.'

/** Whose connection ended: a personal one, or the one of the organization. */
export type GoogleExpiredClient = GoogleClientMode | 'organization'

const GOOGLE_EXPIRED_CLIENT_TEXT: Record<GoogleExpiredClient, string> = {
  besidka: 'The user\'s Google Drive connection in Besidka has expired, so '
    + 'the tools that read a picked Drive file and save a file to Drive are '
    + 'not available now.',
  byo: 'The connection to the user\'s own Google client in Besidka has '
    + 'expired, so the tools that search Drive, create a file or a folder in '
    + 'Drive and move files there, and any Gmail and Calendar tools, are '
    + 'not available now.',
  organization: 'The Google connection that the user made for the '
    + 'organization of this chat has expired, so the Google Drive, Gmail and '
    + 'Calendar tools are not available now.',
}

/**
 * Tells the model that a Google connection the user made has expired
 * (`needs_reauth`), so it says that instead of quietly making a local file
 * in place of the one the user asked for in Google (BES-650). Fixed text,
 * with no account or connection data.
 */
export function buildGoogleReconnectInstruction(
  expiredClients: readonly GoogleExpiredClient[],
): string {
  const rowName = expiredClients.includes('organization')
    ? 'Google'
    : 'Google Drive'

  return [
    ...expiredClients.map(client => GOOGLE_EXPIRED_CLIENT_TEXT[client]),
    'If the request needs one of these tools, say first that the connection '
    + 'has expired and that the user can reconnect it in Besidka on the '
    + `Connectors page, under ${rowName}. Do not make a file in another `
    + 'place instead unless the user agrees.',
  ].join(' ')
}

export interface GoogleToolsWithheldNote {
  summary: string
  detail: string
  linkLabel: string | null
}

const PAID_TIER_STEPS: Record<KeyAdder, string> = {
  own: 'confirm on the API Keys page that your Gemini key is a paid one',
  organization: 'confirm on the Keys page of the organization that its Gemini '
    + 'key is a paid one',
  nobody: 'ask an owner or admin of the organization to confirm that its '
    + 'Gemini key is a paid one',
}

export const GOOGLE_TOOLS_WITHHELD_NOTES: Record<
  GoogleToolsWithheldReason,
  GoogleToolsWithheldNote
> = {
  model_may_not_receive_google_data: {
    summary: 'Google tools were not offered to this model.',
    detail: 'Besidka does not send Google data to a model that may use it '
      + `for training. Pick another model, or ${PAID_TIER_STEPS.own}.`,
    linkLabel: GOOGLE_TOOLS_OPEN_KEYS_LABEL,
  },
  voice_may_not_receive_google_data: {
    summary: 'Google tools were not offered in this voice chat.',
    detail: 'The voice reads the answer aloud, and Besidka does not send '
      + 'Google data to a voice provider that may use it for training. Ask '
      + 'in writing after the voice chat, pick another voice in '
      + `Preferences, or ${PAID_TIER_STEPS.own}.`,
    linkLabel: GOOGLE_TOOLS_OPEN_KEYS_LABEL,
  },
  provider_tool_not_removable: {
    summary: 'Google tools were not offered with a built-in provider tool.',
    detail: 'Turn off the provider\'s built-in tool for this message (web '
      + 'search or Run code), or ask again after a Google file is in the '
      + 'chat.',
    linkLabel: null,
  },
}

export const GOOGLE_TOOLS_NEUTRAL_REFUSED_DETAIL = 'Besidka does not send '
  + 'Google data to a model that may use it for training. Pick another '
  + 'model.'

export interface GoogleToolsRecipientHint {
  providerId?: string | null
  isGateway?: boolean
}

export function findGoogleProviderRule(
  providerId: string | null | undefined,
): GoogleDataRule | null {
  if (!providerId || !Object.hasOwn(GOOGLE_DATA_PROVIDER_RULES, providerId)) {
    return null
  }

  return GOOGLE_DATA_PROVIDER_RULES[providerId as SupportedProviderId]
}

export function googleProviderNeedsPaidTier(
  providerId: string | null | undefined,
): boolean {
  return findGoogleProviderRule(providerId)
    ?.conditions.includes('gemini-paid-tier-confirmed') === true
}

function getProviderDisplayName(providerId: string): string {
  const meta = providerMeta[providerId]

  return meta?.shortLabel ?? meta?.label ?? providerId
}

function describeAllowedAlternatives(): string {
  const rules = Object.values(GOOGLE_DATA_PROVIDER_RULES)
  const allowedNames = rules
    .filter(rule => rule.verdict === 'allowed')
    .map(rule => getProviderDisplayName(rule.id))
  const hasPaidTierProvider = rules.some((rule) => {
    return rule.conditions.includes('gemini-paid-tier-confirmed')
  })

  return hasPaidTierProvider
    ? `${allowedNames.join(', ')} or Gemini on a paid key`
    : allowedNames.join(' or ')
}

function describeProviderRefusal(rule: GoogleDataRule): string {
  const providerName = getProviderDisplayName(rule.id)

  return rule.refusalKind === 'owner-decision'
    ? `Besidka does not send Google data to ${providerName}.`
    : `${providerName} may use API inputs for training, so Besidka does `
      + 'not send Google data to it.'
}

/**
 * The text on the API key card of a provider that never gets Google data, or
 * null for every other provider (BES-476). The same words as the notice over
 * the Google services in the connector picker.
 */
export function getGoogleDataKeyCardNote(providerId: string): string | null {
  const rule = findGoogleProviderRule(providerId)

  if (rule?.verdict !== 'refused') {
    return null
  }

  return `${describeProviderRefusal(rule)} Google Drive, Gmail and Google `
    + 'Calendar are off in chats with its models. To use them, pick '
    + `${describeAllowedAlternatives()}.`
}

/**
 * The note for a refused recipient, worded for the recipient's own verdict in
 * the Google data allow-list (`GOOGLE_DATA_PROVIDER_RULES`). Only a Gemini
 * model keeps the paid-tier wording and the API Keys link, because the
 * confirmation on that page lifts the refusal for Gemini and for nothing
 * else. A provider the list refuses (its API terms allow training on inputs,
 * or the owner decided against it) has no route, so it gets no link. A
 * gateway keeps the generic wording, and anything unresolved (a past message
 * whose model is unknown) gets a neutral text without a link.
 */
export function getGoogleToolsWithheldNote(
  reason: GoogleToolsWithheldReason,
  recipient: GoogleToolsRecipientHint = {},
): GoogleToolsWithheldNote {
  const note = GOOGLE_TOOLS_WITHHELD_NOTES[reason]

  if (
    reason !== 'model_may_not_receive_google_data'
    || recipient.isGateway === true
  ) {
    return note
  }

  const rule = findGoogleProviderRule(recipient.providerId)
  const neutralNote: GoogleToolsWithheldNote = {
    summary: note.summary,
    detail: GOOGLE_TOOLS_NEUTRAL_REFUSED_DETAIL,
    linkLabel: null,
  }

  if (!rule) {
    return neutralNote
  }

  if (googleProviderNeedsPaidTier(rule.id)) {
    return note
  }

  if (rule.verdict === 'refused') {
    return {
      summary: note.summary,
      detail: `${describeProviderRefusal(rule)} Pick `
        + `${describeAllowedAlternatives()}.`,
      linkLabel: null,
    }
  }

  return neutralNote
}

/** The same note for a person who works on the key of an organization. */
export function toGoogleNoteOfKeyAdder(
  note: GoogleToolsWithheldNote,
  adder: KeyAdder,
): GoogleToolsWithheldNote {
  return {
    ...note,
    detail: note.detail.replace(PAID_TIER_STEPS.own, PAID_TIER_STEPS[adder]),
    linkLabel: adder === 'nobody' ? null : note.linkLabel,
  }
}

/**
 * The one part a send writes on the assistant message when it offered no
 * Google tool for a reason the user can act on. It holds only the reason
 * code: the texts live in `GOOGLE_TOOLS_WITHHELD_NOTES`, so nothing the
 * model or the server wrote is ever rendered, and it never reaches a model.
 */
export interface GoogleToolsWithheldPart {
  type: typeof GOOGLE_TOOLS_WITHHELD_PART_TYPE
  data: { reason: GoogleToolsWithheldReason }
}

export function isGoogleToolsWithheldReason(
  value: unknown,
): value is GoogleToolsWithheldReason {
  return typeof value === 'string'
    && (GOOGLE_TOOLS_WITHHELD_REASONS as readonly string[]).includes(value)
}

export function createGoogleToolsWithheldPart(
  reason: GoogleToolsWithheldReason,
): GoogleToolsWithheldPart {
  return {
    type: GOOGLE_TOOLS_WITHHELD_PART_TYPE,
    data: { reason },
  }
}

export function getGoogleToolsWithheldReason(
  message: { parts?: readonly unknown[] },
): GoogleToolsWithheldReason | null {
  for (const part of message.parts ?? []) {
    if (
      typeof part !== 'object'
      || part === null
      || (part as { type?: unknown }).type !== GOOGLE_TOOLS_WITHHELD_PART_TYPE
    ) {
      continue
    }

    const reason = (part as { data?: { reason?: unknown } }).data?.reason

    if (isGoogleToolsWithheldReason(reason)) {
      return reason
    }
  }

  return null
}
