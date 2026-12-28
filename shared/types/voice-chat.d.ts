import type {
  VoiceCallProviderId,
  VoiceChatEndReason,
  VoiceChatGatewayId,
  VoiceChatNoticeId,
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
  /** USD for each text that the app sends to the voice model. */
  perTextInput?: number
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

/**
 * How the sound travels. Both ways connect the browser with the provider or
 * the gateway, never with Besidka.
 */
export type VoiceChatTransportType = 'webrtc' | 'websocket'

export interface VoiceChatModel {
  /** `<gateway>:<gateway model id>` for a model under a gateway. */
  id: string
  /** The model id for the API of the provider or the gateway. */
  apiId: string
  /** Whose voice model it is. */
  provider: VoiceChatProviderId
  /** Only for a model that the user's own gateway account runs. */
  gateway?: VoiceChatGatewayId
  /** Whose key the model needs: the provider's name, or the gateway's. */
  providerName: string
  transport: VoiceChatTransportType
  name: string
  description: string
  default?: boolean
  price: VoiceChatPrice
  priceSource: string
  priceCheckedAt: string
  voices: VoiceChatVoice[]
  voicesSource: string
  /** The folder with the recorded samples of these voices. */
  samplesFolder: string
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
  /** Whose "your voice goes to ..." notice the user accepted. */
  noticeAckProviders: VoiceChatNoticeId[]
}

export type VoiceChatSettingsPatch = Partial<VoiceChatSettings>

/** Seconds of a call, cumulative since its start. */
export interface VoiceCallSeconds {
  activeSeconds: number
  standbySeconds: number
}

/**
 * What a voice provider bills besides the time, cumulative since the start
 * of the call. Input counts leave out the cached tokens.
 */
export interface VoiceCallTokenUsage {
  inputAudioTokens?: number
  cachedInputAudioTokens?: number
  outputAudioTokens?: number
  inputTextTokens?: number
  cachedInputTextTokens?: number
  outputTextTokens?: number
  /** Texts sent to a voice model that costs money for each of them. */
  textInputs?: number
}

export interface VoiceCallUsage extends VoiceCallSeconds {
  /** Only from a provider that bills more than the time. */
  tokens?: VoiceCallTokenUsage
}

/** The two halves of a chained call, as the page shows them. */
export interface ChainedVoiceModels {
  dictationModel?: string
  /** A read aloud model, or the voice of the device. */
  readAloudModel?: string
}

/** What the browser sends to open the connection of a call. */
export type VoiceCallOffer
  = | { type: 'webrtc', sdp: string }
    | { type: 'websocket' }
    /** No session with a voice provider: see `voice-chat-chained.ts`. */
    | { type: 'chained' } & ChainedVoiceModels

/**
 * What the browser needs to finish the connection. The subprotocols of a
 * socket hold a token of the provider that opens one session and expires in
 * minutes, never the user's key.
 */
export type VoiceCallAnswer
  = | { type: 'webrtc', sdp: string }
    | { type: 'chained' }
    | {
      type: 'websocket'
      url: string
      protocols: string[]
      /** The settings of the session. The browser sends them as they are. */
      openingEvents: Record<string, unknown>[]
    }

export interface VoiceCallStartResponse {
  call: {
    id: string
    provider: VoiceCallProviderId
    model: string
    modelName: string
    voice: string
    voiceName: string
  }
  transport: VoiceCallAnswer
  /** Null when each request of the call has its own price. */
  price: VoiceChatPrice | null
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
