import { z } from 'zod'
import type { GatewayId } from '#shared/types/gateways.d'
import type { Providers } from '#shared/types/providers.d'
import type {
  MessageVoiceInput,
  TranscriptionModel,
  VoiceInputLanguages,
  VoiceInputSettings,
} from '#shared/types/voice-input.d'
import { getGatewayModelProviderPrefix } from '#shared/utils/gateway-model-id'
import { gatewayIds } from '#shared/utils/gateways'
import type { TransferConsentProviderKey } from '#shared/utils/legal-consent'
import { resolveTransferConsentProviderId } from '#shared/utils/legal-consent'
import { providerMeta } from '#shared/utils/provider-meta'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import {
  GATEWAY_TRANSCRIPTION_MODELS,
  GATEWAY_TRANSCRIPTION_ORDER,
} from '#shared/utils/voice-input-gateway-models'

export const VOICE_INPUT_FEATURE_KEY = 'voice-input'

export const VOICE_INPUT_SAMPLE_RATE = 16_000

export const VOICE_INPUT_MIN_PHRASE_SECONDS = 0.3

export const VOICE_INPUT_MAX_PHRASE_SECONDS = 30

export const VOICE_INPUT_MAX_RECORDING_SECONDS = 300

export const VOICE_INPUT_SILENCE_STOP_SECONDS = 8

export const VOICE_INPUT_MAX_UPLOAD_BYTES = 1_572_864

export const VOICE_INPUT_MAX_CONTEXT_CHARACTERS = 300

export const VOICE_INPUT_MAX_MODELS_PER_MESSAGE = 4

export const VOICE_INPUT_MAX_SECONDS_PER_MESSAGE = 3_600

export const VOICE_INPUT_MAX_REQUESTS_PER_MESSAGE = 600

/**
 * Direct providers whose speech-to-text Besidka offers. DeepSeek and Qwen
 * need a separate voice transfer consent before their first recording
 * (BES-608, owner decision D1 of 2026-12-14). Anthropic and Moonshot AI have
 * no speech-to-text.
 */
export const VOICE_INPUT_DIRECT_PROVIDER_IDS = [
  'openai',
  'google',
  'xai',
  'deepseek',
  'qwen',
] as const

export type VoiceInputDirectProviderId
  = typeof VOICE_INPUT_DIRECT_PROVIDER_IDS[number]

/**
 * Every route a phrase can take: a direct provider key, or a gateway the
 * user brought (BES-608). A gateway route is used only for a model the user
 * picked under that gateway, and a direct key never goes through a gateway
 * (project rule 9).
 */
export const VOICE_INPUT_ROUTE_IDS = [
  ...VOICE_INPUT_DIRECT_PROVIDER_IDS,
  ...gatewayIds,
] as const

export type VoiceInputRouteId = typeof VOICE_INPUT_ROUTE_IDS[number]

/** Joins a gateway id and its model id into one saved voice model id. */
export const VOICE_INPUT_GATEWAY_SEPARATOR = ':'

/**
 * Voice models share the `favoriteModels` list with chat models under this
 * prefix. A chat model id never starts with it, so the chat favorites (which
 * keep only ids in the chat catalog) never show a voice entry, and no new
 * column or migration is needed.
 */
export const VOICE_INPUT_FAVORITE_PREFIX = 'voice:'

export const DEFAULT_VOICE_INPUT_SETTINGS: VoiceInputSettings = {
  model: null,
  language: null,
  holdSpace: null,
  noticeAckProviders: [],
  silenceNoticeSeen: false,
}

const languageCodePattern = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/

export const voiceInputSettingsSchema = z.object({
  model: z.string().min(1).max(100).nullable(),
  language: z.string().regex(languageCodePattern).max(20).nullable(),
  holdSpace: z.boolean().nullable(),
  noticeAckProviders: z.array(z.enum(VOICE_INPUT_ROUTE_IDS))
    .max(VOICE_INPUT_ROUTE_IDS.length),
  silenceNoticeSeen: z.boolean(),
}).strict()

export const voiceInputSettingsPatchSchema = voiceInputSettingsSchema
  .partial()
  .strict()

export const voiceInputMetaSchema = z.object({
  dictationId: z.string().min(8).max(64).regex(/^[\w-]+$/),
  sequence: z.number().int().min(0).max(999),
  language: z.string().regex(languageCodePattern).max(20).nullable()
    .optional(),
  context: z.string().max(VOICE_INPUT_MAX_CONTEXT_CHARACTERS).optional(),
  /** The voice chat that the phrase belongs to: its cost goes there. */
  voiceCallId: z.string().min(1).max(64).optional(),
  /**
   * The page expects this model: the user agreed to no other one. It is used
   * when the user saved none, whatever the default of the site is by now.
   */
  modelId: z.string().min(1).max(100).optional(),
}).strict()

export type VoiceInputMeta = z.infer<typeof voiceInputMetaSchema>

export const messageVoiceInputSchema = z.object({
  model: z.string().min(1).max(100),
  provider: z.string().min(1).max(40),
  seconds: z.number().min(0).max(VOICE_INPUT_MAX_SECONDS_PER_MESSAGE),
  requests: z.number().int().min(1).max(VOICE_INPUT_MAX_REQUESTS_PER_MESSAGE),
  characters: z.number().int().min(0).max(1_000_000),
  cost: z.number().min(0).max(100).optional(),
}).strict()

export const messageVoiceInputListSchema = z
  .array(messageVoiceInputSchema)
  .max(VOICE_INPUT_MAX_MODELS_PER_MESSAGE)

export function resolveVoiceInputSettings(
  value: Partial<VoiceInputSettings> | null | undefined,
): VoiceInputSettings {
  return {
    ...DEFAULT_VOICE_INPUT_SETTINGS,
    ...(value ?? {}),
    noticeAckProviders: value?.noticeAckProviders ?? [],
  }
}

export function isVoiceInputDirectProviderId(
  value: string,
): value is VoiceInputDirectProviderId {
  return (VOICE_INPUT_DIRECT_PROVIDER_IDS as readonly string[]).includes(value)
}

export function isVoiceInputRouteId(value: string): value is VoiceInputRouteId {
  return (VOICE_INPUT_ROUTE_IDS as readonly string[]).includes(value)
}

export function isVoiceInputGatewayRoute(
  route: VoiceInputRouteId,
): route is GatewayId {
  return (gatewayIds as readonly string[]).includes(route)
}

/** The `keys.provider` value whose key a voice route needs. */
export function getVoiceInputRouteKeyProviderId(
  route: VoiceInputRouteId,
): string {
  return providerMeta[route]?.keyProviderId ?? route
}

export function getVoiceInputRouteLabel(route: VoiceInputRouteId): string {
  return providerMeta[route]?.label ?? route
}

export interface TranscriptionModelEntry {
  /**
   * The id saved in `user_settings.voice_input.model`: the model id for a
   * direct provider, `<gateway>:<gateway model id>` for a gateway.
   */
  id: string
  route: VoiceInputRouteId
  gateway: GatewayId | null
  /** The provider whose icon the row shows (the vendor behind a gateway). */
  provider: string
  /** The route's name: the direct provider, or the gateway. */
  providerName: string
  model: TranscriptionModel
}

export function toGatewayVoiceModelId(
  gateway: GatewayId,
  modelId: string,
): string {
  return `${gateway}${VOICE_INPUT_GATEWAY_SEPARATOR}${modelId}`
}

export function listTranscriptionModels(
  providers: Providers,
): TranscriptionModelEntry[] {
  const entries: TranscriptionModelEntry[] = []

  for (const provider of providers) {
    if (!isVoiceInputDirectProviderId(provider.id)) {
      continue
    }

    for (const model of provider.transcriptionModels ?? []) {
      entries.push({
        id: model.id,
        route: provider.id,
        gateway: null,
        provider: provider.id,
        providerName: provider.name,
        model,
      })
    }
  }

  for (const gateway of GATEWAY_TRANSCRIPTION_ORDER) {
    for (const model of GATEWAY_TRANSCRIPTION_MODELS[gateway]) {
      entries.push({
        id: toGatewayVoiceModelId(gateway, model.id),
        route: gateway,
        gateway,
        provider: getGatewayModelProviderPrefix(model.id),
        providerName: getVoiceInputRouteLabel(gateway),
        model,
      })
    }
  }

  return entries
}

export function findTranscriptionModel(
  providers: Providers,
  entryId: string,
): TranscriptionModelEntry | undefined {
  return listTranscriptionModels(providers).find((entry) => {
    return entry.id === entryId
  })
}

/**
 * The provider whose voice transfer consent (Art. 49(1)(a)) a recording to
 * this entry needs: DeepSeek or Qwen directly, or the vendor a gateway
 * passes the request to (`qwen/` on OpenRouter), by the same mapping as the
 * chat consent. Models a gateway runs itself, such as `@cf/` ones, need none.
 */
export function getVoiceInputTransferProviderId(
  entry: Pick<TranscriptionModelEntry, 'route' | 'gateway' | 'model'>,
): TransferConsentProviderKey | null {
  return resolveTransferConsentProviderId({
    providerId: entry.route,
    gatewayId: entry.gateway,
    modelId: entry.model.id,
  })
}

/**
 * Finds a model by the route and model id a message record stores. A record
 * saved before gateways existed has a direct provider and a model id, which
 * this resolves the same way.
 */
export function findTranscriptionModelByRoute(
  providers: Providers,
  route: string,
  modelId: string,
): TranscriptionModelEntry | undefined {
  return listTranscriptionModels(providers).find((entry) => {
    return entry.route === route && entry.model.id === modelId
  })
}

/**
 * The model that takes over a voice model: `replacedBy` on the same route, so
 * never another provider's key. `null` when none is named or it is legacy
 * too.
 */
export function getVoiceInputReplacement(
  providers: Providers,
  entry: Pick<TranscriptionModelEntry, 'route' | 'model'>,
): TranscriptionModelEntry | null {
  if (!entry.model.replacedBy) {
    return null
  }

  const replacement = findTranscriptionModelByRoute(
    providers,
    entry.route,
    entry.model.replacedBy,
  )

  if (!replacement || isModelLegacy(replacement.model)) {
    return null
  }

  return replacement
}

/**
 * The retired model that `resolved` stands in for: the saved one, or, with
 * nothing saved, the former default of the same route. `null` when the user
 * chose `resolved` or nothing was replaced.
 */
export function getReplacedVoiceInputModel(
  providers: Providers,
  savedModelId: string | null | undefined,
  resolved: TranscriptionModelEntry,
): TranscriptionModelEntry | null {
  const replaced = listTranscriptionModels(providers).find((entry) => {
    return savedModelId
      ? entry.id === savedModelId
      : entry.route === resolved.route && !!entry.model.default
  })

  if (
    !replaced
    || replaced.id === resolved.id
    || !isModelLegacy(replaced.model)
    || replaced.model.replacedBy !== resolved.model.id
  ) {
    return null
  }

  return replaced
}

/**
 * The voice model a dictation uses (BES-629: no "Automatic"). A saved model
 * is used while it is active and its route has a key; once it is legacy, the
 * model its catalog entry names as the replacement is used, on the same route
 * (BES-626). With nothing saved it is the default model of the site, when one
 * is set and its provider is keyed (BES-797), else the default model of the
 * only direct provider with a key, as there is nothing to choose. Otherwise
 * the answer is `null` and the user picks a model: a saved model that lost
 * its key or was retired without a replacement is never swapped for another
 * provider's, and a gateway model is used only when the user saved it. The
 * client (tooltip, picker) and the server (the transcription route) call the
 * same function, so they never disagree.
 */
export function resolveVoiceInputModel(
  providers: Providers,
  savedModelId: string | null | undefined,
  hasRouteKey: (route: VoiceInputRouteId) => boolean,
  defaultModelId?: string | null,
): TranscriptionModelEntry | null {
  const entries = listTranscriptionModels(providers)

  if (savedModelId) {
    const saved = entries.find((entry) => {
      return entry.id === savedModelId
    })

    if (!saved || !hasRouteKey(saved.route)) {
      return null
    }

    return isModelLegacy(saved.model)
      ? getVoiceInputReplacement(providers, saved)
      : saved
  }

  const siteDefault = entries.find((entry) => {
    return entry.id === defaultModelId
      && !entry.gateway
      && !isModelLegacy(entry.model)
      && hasRouteKey(entry.route)
  })

  if (siteDefault) {
    return siteDefault
  }

  const keyedDirectProviders = VOICE_INPUT_DIRECT_PROVIDER_IDS.filter(
    (providerId) => {
      return hasRouteKey(providerId)
    },
  )

  if (keyedDirectProviders.length !== 1) {
    return null
  }

  const providerEntries = entries.filter((entry) => {
    return entry.route === keyedDirectProviders[0]
      && !isModelLegacy(entry.model)
  })

  return providerEntries.find((entry) => {
    return entry.model.default
  }) ?? providerEntries[0] ?? null
}

/**
 * Smallest language counts of the picker's language icon tiers (Serhii,
 * BES-608): no icon for one language (English only), yellow from `few`,
 * green from `many`.
 */
export const VOICE_INPUT_LANGUAGE_TIER_MIN = {
  few: 2,
  many: 15,
} as const

/**
 * Whether a model covers a dictation language. Only a model with a published
 * list can miss one; a broad or unknown list counts as covering it.
 */
export function coversVoiceInputLanguage(
  languages: VoiceInputLanguages,
  language: string,
): boolean {
  if (languages.coverage !== 'listed') {
    return true
  }

  const baseLanguage = language.split('-')[0]!.toLowerCase()

  return languages.codes?.some((code) => {
    return code.split('-')[0]!.toLowerCase() === baseLanguage
  }) ?? false
}

/**
 * Languages the user can lose when `replacement` takes over from `replaced`:
 * the set language when it is not listed, or, with Auto-detect, the ones the
 * catalog names.
 */
export function getReplacementUnlistedLanguages(
  replaced: TranscriptionModel,
  replacement: TranscriptionModel,
  language: string | null,
): string[] {
  if (!language) {
    return replaced.replacementUnlisted ?? []
  }

  return coversVoiceInputLanguage(replacement.languages, language)
    ? []
    : [language]
}

export type VoiceInputLanguageTier = 'single' | 'few' | 'many' | 'unknown'

export function countVoiceInputLanguages(
  languages: VoiceInputLanguages,
): number | null {
  if (languages.coverage === 'listed') {
    return languages.codes?.length ?? 0
  }

  return languages.count ?? null
}

export function getVoiceInputLanguageTier(
  languages: VoiceInputLanguages,
): VoiceInputLanguageTier {
  if (languages.coverage === 'unknown') {
    return 'unknown'
  }

  const count = countVoiceInputLanguages(languages)

  if (count === null || count >= VOICE_INPUT_LANGUAGE_TIER_MIN.many) {
    return 'many'
  }

  return count >= VOICE_INPUT_LANGUAGE_TIER_MIN.few ? 'few' : 'single'
}

export function computeVoiceInputCost(
  model: TranscriptionModel,
  seconds: number,
  characters: number,
): number {
  const price = model.price

  if (price.unit === 'minute') {
    return (seconds / 60) * price.perMinute
  }

  const audioTokens = seconds * price.audioTokensPerSecond
  const textTokens = characters / 4

  return (audioTokens * price.audioInputPerMillion
    + textTokens * price.textOutputPerMillion) / 1_000_000
}

/**
 * Rebuilds a message's voice input record from what the browser reported:
 * unknown models are dropped, the provider comes from the catalog and the
 * cost is computed again from the catalog price, so a forged cost never
 * reaches the database.
 */
export function normalizeMessageVoiceInput(
  providers: Providers,
  entries: MessageVoiceInput[] | null | undefined,
): MessageVoiceInput[] | null {
  if (!entries?.length) {
    return null
  }

  const normalized: MessageVoiceInput[] = []

  for (const entry of entries.slice(0, VOICE_INPUT_MAX_MODELS_PER_MESSAGE)) {
    const catalogEntry = findTranscriptionModelByRoute(
      providers,
      entry.provider,
      entry.model,
    )

    if (!catalogEntry) {
      continue
    }

    const seconds = Math.min(
      Math.max(entry.seconds, 0),
      VOICE_INPUT_MAX_SECONDS_PER_MESSAGE,
    )
    const characters = Math.max(Math.round(entry.characters), 0)

    normalized.push({
      model: catalogEntry.model.id,
      provider: catalogEntry.route,
      seconds: Math.round(seconds * 100) / 100,
      requests: Math.min(
        Math.max(Math.round(entry.requests), 1),
        VOICE_INPUT_MAX_REQUESTS_PER_MESSAGE,
      ),
      characters,
      cost: computeVoiceInputCost(catalogEntry.model, seconds, characters),
    })
  }

  return normalized.length ? normalized : null
}

export function sumMessageVoiceInputCost(
  entries: MessageVoiceInput[] | null | undefined,
): number {
  return (entries ?? []).reduce((total, entry) => {
    return total + (entry.cost ?? 0)
  }, 0)
}

export function sumMessageVoiceInputSeconds(
  entries: MessageVoiceInput[] | null | undefined,
): number {
  return (entries ?? []).reduce((total, entry) => {
    return total + entry.seconds
  }, 0)
}

export function formatVoiceInputDuration(seconds: number): string {
  const rounded = Math.max(Math.round(seconds), 0)

  if (rounded < 60) {
    return `${rounded} s`
  }

  const minutes = Math.floor(rounded / 60)
  const rest = rounded % 60

  return rest ? `${minutes} min ${rest} s` : `${minutes} min`
}

/**
 * Adds one transcription's usage into a draft's running totals, one entry
 * per model. Used by the composer between phrases; the server repeats the
 * cost computation when the message is saved.
 */
export function addVoiceInputUsage(
  totals: MessageVoiceInput[],
  usage: {
    model: string
    provider: string
    seconds: number
    characters: number
    cost?: number
  },
  requests = 1,
): MessageVoiceInput[] {
  const existing = totals.find((entry) => {
    return entry.model === usage.model && entry.provider === usage.provider
  })

  if (!existing) {
    return [
      ...totals,
      {
        model: usage.model,
        provider: usage.provider,
        seconds: usage.seconds,
        requests,
        characters: usage.characters,
        cost: usage.cost,
      },
    ].slice(0, VOICE_INPUT_MAX_MODELS_PER_MESSAGE)
  }

  return totals.map((entry) => {
    if (entry !== existing) {
      return entry
    }

    return {
      ...entry,
      seconds: entry.seconds + usage.seconds,
      requests: entry.requests + requests,
      characters: entry.characters + usage.characters,
      cost: (entry.cost ?? 0) + (usage.cost ?? 0),
    }
  })
}
