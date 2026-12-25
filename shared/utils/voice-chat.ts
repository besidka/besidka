import { z } from 'zod'
import type {
  VoiceCallSeconds,
  VoiceCallTokenUsage,
  VoiceCallUsage,
  VoiceChatModel,
  VoiceChatPrice,
  VoiceChatSettings,
  VoiceChatSettingsPatch,
  VoiceChatVoice,
} from '#shared/types/voice-chat.d'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'

export const VOICE_CHAT_FEATURE_KEY = 'voice-chat'

/** Direct providers with a two-way voice model. Always the user's own key. */
export const VOICE_CHAT_PROVIDER_IDS = ['openai', 'google'] as const

export type VoiceChatProviderId = typeof VOICE_CHAT_PROVIDER_IDS[number]

/** For a sentence about the keys that voice chats can use. */
export const VOICE_CHAT_PROVIDER_NAMES = 'OpenAI or Google'

export const VOICE_CHAT_PRESENTATIONS = ['feminine', 'masculine'] as const

export type VoiceChatPresentation = typeof VOICE_CHAT_PRESENTATIONS[number]

/** Why a call ended, as the browser reports it. */
export const VOICE_CHAT_CLIENT_END_REASONS = [
  'hangup',
  'idle',
  'limit',
  'provider',
  'connection-lost',
  'page-closed',
  'error',
] as const

/** `replaced`: the user started another call while this one was open. */
export const VOICE_CHAT_END_REASONS = [
  ...VOICE_CHAT_CLIENT_END_REASONS,
  'replaced',
] as const

export type VoiceChatClientEndReason
  = typeof VOICE_CHAT_CLIENT_END_REASONS[number]

export type VoiceChatEndReason = typeof VOICE_CHAT_END_REASONS[number]

export const VOICE_CHAT_MAX_CALL_SECONDS = 1_800

export const VOICE_CHAT_MAX_STANDBY_SECONDS = 300

export const VOICE_CHAT_MAX_SDP_CHARACTERS = 32_768

export const VOICE_CHAT_MAX_TURN_CHARACTERS = 8_000

export const VOICE_CHAT_MAX_TURNS_PER_REQUEST = 10

/**
 * A text turn from the app to a voice model that has no other channel for
 * it: a part of the answer to read out, or something to tell the user.
 */
export const VOICE_CHAT_ANSWER_MARK = '[ANSWER]'

export const VOICE_CHAT_NOTE_MARK = '[APP NOTE]'

export const DEFAULT_VOICE_CHAT_SETTINGS: VoiceChatSettings = {
  model: null,
  presentation: 'feminine',
  voices: {},
  noticeAckProviders: [],
}

const providerVoicesSchema = z.object({
  feminine: z.string().min(1).max(64).optional(),
  masculine: z.string().min(1).max(64).optional(),
}).strict()

export const voiceChatSettingsPatchSchema = z.object({
  model: z.string().min(1).max(100).nullable(),
  presentation: z.enum(VOICE_CHAT_PRESENTATIONS),
  voices: z.object({
    openai: providerVoicesSchema.optional(),
    google: providerVoicesSchema.optional(),
  }).strict(),
  noticeAckProviders: z.array(z.enum(VOICE_CHAT_PROVIDER_IDS))
    .max(VOICE_CHAT_PROVIDER_IDS.length),
}).partial().strict()

const secondsSchema = z.number().finite().min(0).max(86_400)

export const voiceCallStartSchema = z.object({
  chatSlug: z.ulid().nullable(),
  transport: z.object({
    type: z.literal('webrtc'),
    sdp: z.string()
      .max(VOICE_CHAT_MAX_SDP_CHARACTERS)
      .regex(/^v=0\r?\n/),
  }).strict(),
}).strict()

const tokensSchema = z.number().int().min(0).max(100_000_000).optional()

export const voiceCallUsageSchema = z.object({
  activeSeconds: secondsSchema,
  standbySeconds: secondsSchema,
  tokens: z.object({
    inputAudioTokens: tokensSchema,
    cachedInputAudioTokens: tokensSchema,
    outputAudioTokens: tokensSchema,
    inputTextTokens: tokensSchema,
    cachedInputTextTokens: tokensSchema,
    outputTextTokens: tokensSchema,
  }).strict().optional(),
}).strict()

export const voiceCallEndSchema = voiceCallUsageSchema.extend({
  reason: z.enum(VOICE_CHAT_CLIENT_END_REASONS),
}).strict()

const turnTextSchema = z.string()
  .trim()
  .min(1)
  .max(VOICE_CHAT_MAX_TURN_CHARACTERS)

export const voiceCallTurnsSchema = z.object({
  chatSlug: z.ulid(),
  turns: z.array(z.object({
    userMessageId: z.ulid(),
    assistantMessageId: z.ulid(),
    userText: turnTextSchema,
    assistantText: turnTextSchema,
  }).strict()).min(1).max(VOICE_CHAT_MAX_TURNS_PER_REQUEST),
}).strict()

export type VoiceCallTurn
  = z.infer<typeof voiceCallTurnsSchema>['turns'][number]

export function resolveVoiceChatSettings(
  value: Partial<VoiceChatSettings> | null | undefined,
): VoiceChatSettings {
  return {
    ...DEFAULT_VOICE_CHAT_SETTINGS,
    ...(value ?? {}),
    voices: value?.voices ?? {},
    noticeAckProviders: value?.noticeAckProviders ?? [],
  }
}

/**
 * Merges a patch into the saved settings. Voices merge per provider and
 * presentation, so a switch between female and male, or between providers,
 * keeps the voice picked under each.
 */
export function mergeVoiceChatSettings(
  current: VoiceChatSettings,
  patch: VoiceChatSettingsPatch,
): VoiceChatSettings {
  const voices = { ...current.voices }

  for (const provider of VOICE_CHAT_PROVIDER_IDS) {
    const patchVoices = patch.voices?.[provider]

    if (patchVoices) {
      voices[provider] = { ...voices[provider], ...patchVoices }
    }
  }

  return {
    ...current,
    ...patch,
    voices,
    noticeAckProviders: [...new Set([
      ...current.noticeAckProviders,
      ...(patch.noticeAckProviders ?? []),
    ])],
  }
}

export function findVoiceChatModel(modelId: string): VoiceChatModel | null {
  return VOICE_CHAT_MODELS.find(model => model.id === modelId) ?? null
}

export function listVoiceChatVoices(
  provider: VoiceChatProviderId,
  presentation: VoiceChatPresentation,
): VoiceChatVoice[] {
  const voices = new Map<string, VoiceChatVoice>()

  for (const model of VOICE_CHAT_MODELS) {
    if (model.provider !== provider) {
      continue
    }

    for (const voice of model.voices) {
      if (voice.presentation === presentation) {
        voices.set(voice.id, voice)
      }
    }
  }

  return [...voices.values()]
}

/**
 * The model of the next call: the saved one while it exists and has a key,
 * else the default model of the first provider with a key. A saved model
 * without a key never moves to another provider on its own.
 */
export function resolveVoiceChatModel(
  savedModelId: string | null,
  hasKey: (provider: VoiceChatProviderId) => boolean,
): VoiceChatModel | null {
  const savedModel = savedModelId ? findVoiceChatModel(savedModelId) : null

  if (savedModel) {
    return hasKey(savedModel.provider) ? savedModel : null
  }

  return VOICE_CHAT_MODELS.find((model) => {
    return model.default && hasKey(model.provider)
  }) ?? null
}

/**
 * The voice of the next call. A saved voice counts only while the model
 * offers it under the chosen presentation, so a retired voice falls back to
 * the default of the same presentation.
 */
export function resolveVoiceChatVoice(
  model: VoiceChatModel,
  settings: VoiceChatSettings,
): VoiceChatVoice {
  const { presentation } = settings
  const savedVoiceId = settings.voices[model.provider]?.[presentation]
  const candidates = [savedVoiceId, model.defaultVoices[presentation]]

  for (const voiceId of candidates) {
    const voice = model.voices.find((candidate) => {
      return candidate.id === voiceId
        && candidate.presentation === presentation
    })

    if (voice) {
      return voice
    }
  }

  return model.voices[0]!
}

function computeVoiceCallDollars(
  price: VoiceChatPrice,
  usage: VoiceCallUsage,
): number {
  if (price.unit === 'minute') {
    const activeSeconds = Math.max(
      usage.activeSeconds,
      price.minimumActiveSeconds,
    )

    return activeSeconds / 60 * price.activePerMinute
      + usage.standbySeconds / 60 * price.standbyPerMinute
  }

  const tokens = usage.tokens ?? {}
  const priced = (tokens.inputAudioTokens ?? 0) * price.inputAudio
    + (tokens.cachedInputAudioTokens ?? 0) * price.cachedInputAudio
    + (tokens.outputAudioTokens ?? 0) * price.outputAudio
    + (tokens.inputTextTokens ?? 0) * price.inputText
    + (tokens.cachedInputTextTokens ?? 0) * price.cachedInputText
    + (tokens.outputTextTokens ?? 0) * price.outputText

  return priced / 1_000_000
}

/** USD for the usage of a call, for display and statistics only. */
export function computeVoiceCallCost(
  price: VoiceChatPrice,
  usage: VoiceCallUsage,
): number {
  const cost = computeVoiceCallDollars(price, usage)

  return Math.round(cost * 1_000_000) / 1_000_000
}

/** The price as a user reads it, such as "$0.05 a minute". */
export function describeVoiceChatPrice(price: VoiceChatPrice): string {
  if (price.unit === 'minute') {
    return `$${price.activePerMinute} a minute`
  }

  const { from, to } = price.typicalPerMinute

  return `about $${from} to $${to} a minute`
}

/**
 * The seconds to store after a report of the browser. They never go down
 * and never pass the time since the start, so a wrong or made-up report
 * cannot invent a longer call.
 */
export function clampVoiceCallSeconds(
  stored: VoiceCallSeconds,
  reported: VoiceCallSeconds,
  elapsedSeconds: number,
): VoiceCallSeconds {
  const limit = Math.max(0, elapsedSeconds)
  const activeSeconds = Math.max(
    stored.activeSeconds,
    Math.min(reported.activeSeconds, limit),
  )
  const standbySeconds = Math.max(
    stored.standbySeconds,
    Math.min(reported.standbySeconds, Math.max(0, limit - activeSeconds)),
  )

  return { activeSeconds, standbySeconds }
}

/** The token counts to store after a report. They never go down. */
export function mergeVoiceCallTokens(
  stored: VoiceCallTokenUsage | null,
  reported: VoiceCallTokenUsage | undefined,
): VoiceCallTokenUsage | null {
  if (!reported) {
    return stored
  }

  const merged: VoiceCallTokenUsage = { ...stored }

  for (const [name, count] of Object.entries(reported)) {
    const key = name as keyof VoiceCallTokenUsage

    merged[key] = Math.max(merged[key] ?? 0, count ?? 0)
  }

  return merged
}
