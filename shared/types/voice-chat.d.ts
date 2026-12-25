import type {
  VoiceChatEndReason,
  VoiceChatPresentation,
  VoiceChatProviderId,
} from '#shared/utils/voice-chat'

export interface VoiceChatVoice {
  /** The voice id of the provider's API. */
  id: string
  name: string
  /** How the provider describes the voice; never a guess of ours. */
  presentation: VoiceChatPresentation
  /**
   * The language the voice was made for. It can speak others too. Missing
   * for a voice that the provider made for all languages.
   */
  language?: string
  region?: string
  /** The provider's word for the manner of the voice, such as "Warm". */
  style?: string
}

export interface VoiceChatMinutePrice {
  unit: 'minute'
  /** USD per minute while the session listens or speaks. */
  activePerMinute: number
  /** USD per minute while the session waits for speech. */
  standbyPerMinute: number
  /** Seconds the provider bills as active even for a shorter call. */
  minimumActiveSeconds: number
}

/** USD per one million tokens. */
export interface VoiceChatTokenPrice {
  unit: 'token'
  inputAudio: number
  cachedInputAudio: number
  outputAudio: number
  inputText: number
  cachedInputText: number
  outputText: number
  /** What a minute usually costs, from our own test calls. */
  typicalPerMinute: { from: number, to: number }
}

export type VoiceChatPrice = VoiceChatMinutePrice | VoiceChatTokenPrice

export interface VoiceChatModel {
  id: string
  provider: VoiceChatProviderId
  providerName: string
  name: string
  description: string
  default?: boolean
  price: VoiceChatPrice
  priceSource: string
  priceCheckedAt: string
  voices: VoiceChatVoice[]
  voicesSource: string
  /** What the user must know about the voices of this model. */
  voicesNote: string
  /** What the provider may do with the voice, when it needs saying. */
  dataNote?: string
  defaultVoices: Record<VoiceChatPresentation, string>
}

/** The picked voice id of each presentation. */
export type VoiceChatProviderVoices
  = Partial<Record<VoiceChatPresentation, string>>

export interface VoiceChatSettings {
  model: string | null
  presentation: VoiceChatPresentation
  voices: Partial<Record<VoiceChatProviderId, VoiceChatProviderVoices>>
  /** Providers whose "your voice goes to ..." notice the user accepted. */
  noticeAckProviders: VoiceChatProviderId[]
}

export type VoiceChatSettingsPatch = Partial<VoiceChatSettings>

/** Seconds of a call, cumulative since its start. */
export interface VoiceCallSeconds {
  activeSeconds: number
  standbySeconds: number
}

/**
 * Token counts of a voice provider that bills by tokens, cumulative since the
 * start of the call. Input counts leave out the cached tokens.
 */
export interface VoiceCallTokenUsage {
  inputAudioTokens?: number
  cachedInputAudioTokens?: number
  outputAudioTokens?: number
  inputTextTokens?: number
  cachedInputTextTokens?: number
  outputTextTokens?: number
}

export interface VoiceCallUsage extends VoiceCallSeconds {
  /** Only from a provider that bills by tokens. */
  tokens?: VoiceCallTokenUsage
}

export interface VoiceCallStartResponse {
  call: {
    id: string
    provider: VoiceChatProviderId
    model: string
    modelName: string
    voice: string
    voiceName: string
  }
  transport: {
    type: 'webrtc'
    sdp: string
  }
  price: VoiceChatPrice
  limits: {
    maxCallSeconds: number
    maxStandbySeconds: number
  }
}

export interface VoiceCallUsageResponse extends VoiceCallSeconds {
  cost: number
  endReason: VoiceChatEndReason | null
}

export interface VoiceCallEndResponse extends VoiceCallUsageResponse {
  /** What all voice calls of the chat cost, with this one. */
  chatCost: number
}

export interface VoiceCallTurnsResponse {
  saved: number
}
