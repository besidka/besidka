import { z } from 'zod'
import type { Providers } from '#shared/types/providers.d'
import type {
  MessageVoiceInput,
  TranscriptionModel,
  VoiceInputSettings,
} from '#shared/types/voice-input.d'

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
 * Providers whose speech-to-text Besidka offers. DeepSeek and Qwen stay out
 * until the voice step of the transfer consent exists (BES-23, decision D3),
 * and a gateway key never reaches voice input.
 */
export const VOICE_INPUT_PROVIDER_IDS = ['openai', 'google'] as const

export type VoiceInputProviderId = typeof VOICE_INPUT_PROVIDER_IDS[number]

export const VOICE_INPUT_AUTOMATIC_ORDER: VoiceInputProviderId[] = [
  'openai',
  'google',
]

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
  noticeAckProviders: z.array(z.enum(VOICE_INPUT_PROVIDER_IDS))
    .max(VOICE_INPUT_PROVIDER_IDS.length),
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

export function isVoiceInputProviderId(
  value: string,
): value is VoiceInputProviderId {
  return (VOICE_INPUT_PROVIDER_IDS as readonly string[]).includes(value)
}

export interface TranscriptionModelEntry {
  provider: VoiceInputProviderId
  providerName: string
  model: TranscriptionModel
}

export function listTranscriptionModels(
  providers: Providers,
): TranscriptionModelEntry[] {
  const entries: TranscriptionModelEntry[] = []

  for (const provider of providers) {
    if (!isVoiceInputProviderId(provider.id)) {
      continue
    }

    for (const model of provider.transcriptionModels ?? []) {
      entries.push({
        provider: provider.id,
        providerName: provider.name,
        model,
      })
    }
  }

  return entries
}

export function findTranscriptionModel(
  providers: Providers,
  modelId: string,
): TranscriptionModelEntry | undefined {
  return listTranscriptionModels(providers).find((entry) => {
    return entry.model.id === modelId
  })
}

/**
 * The voice model a dictation uses. A saved model wins while it is active
 * and its provider has a key; otherwise "Automatic" walks the fixed provider
 * order (OpenAI, then Google) and takes that provider's default model. The
 * client (tooltip, picker) and the server (the transcription route) call
 * the same function, so they never disagree.
 */
export function resolveVoiceInputModel(
  providers: Providers,
  savedModelId: string | null | undefined,
  hasProviderKey: (providerId: VoiceInputProviderId) => boolean,
): TranscriptionModelEntry | null {
  if (savedModelId) {
    const saved = findTranscriptionModel(providers, savedModelId)

    if (
      saved
      && saved.model.status !== 'deprecated'
      && hasProviderKey(saved.provider)
    ) {
      return saved
    }
  }

  const entries = listTranscriptionModels(providers).filter((entry) => {
    return entry.model.status !== 'deprecated'
  })

  for (const providerId of VOICE_INPUT_AUTOMATIC_ORDER) {
    if (!hasProviderKey(providerId)) {
      continue
    }

    const providerEntries = entries.filter((entry) => {
      return entry.provider === providerId
    })
    const preferred = providerEntries.find((entry) => {
      return entry.model.default
    }) ?? providerEntries[0]

    if (preferred) {
      return preferred
    }
  }

  return null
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
    const catalogEntry = findTranscriptionModel(providers, entry.model)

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
      provider: catalogEntry.provider,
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
    return entry.model === usage.model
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
