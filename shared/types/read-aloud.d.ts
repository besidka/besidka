import type { VoiceChatPresentation } from '#shared/utils/voice-chat'
import type {
  ReadAloudRouteId,
  ReadAloudVoiceSetId,
} from '#shared/utils/read-aloud'

export interface ReadAloudVoice {
  /** The voice id of the provider's API. */
  id: string
  name: string
  /**
   * How the provider describes the voice, never a guess of ours. `null` when
   * the provider says nothing about it.
   */
  presentation: VoiceChatPresentation | null
  /** The language or accent the voice was made for. */
  language?: string
  /** The provider's word for the manner of the voice, such as "Warm". */
  style?: string
}

/** USD per one million characters of the text. */
export interface ReadAloudCharacterPrice {
  unit: 'character'
  perMillion: number
  /** Billed characters of one Chinese character. */
  charactersPerHan?: number
}

/** USD per one million tokens. */
export interface ReadAloudTokenPrice {
  unit: 'token'
  inputText: number
  outputAudio: number
  audioTokensPerSecond: number
}

export type ReadAloudPrice = ReadAloudCharacterPrice | ReadAloudTokenPrice

export interface ReadAloudPricePeriod {
  /** The first day (UTC) of this price, `YYYY-MM-DD`. */
  from: string
  price: ReadAloudPrice
}

export interface ReadAloudModel {
  /** `<gateway>:<gateway model id>` for a model under a gateway. */
  id: string
  /** The model id for the API of the provider or the gateway. */
  apiId: string
  route: ReadAloudRouteId
  /** Whose key the model needs: the provider's name, or the gateway's. */
  providerName: string
  /** Whose model it is. */
  vendorName: string
  name: string
  description: string
  /**
   * The model of a route when the user picked none. Only a model that speaks
   * nearly every language has it: without a choice, the voice of the device
   * reads better than a model that does not know the language.
   */
  default?: boolean
  price: ReadAloudPrice
  /** Announced prices of later dates. */
  laterPrices?: ReadAloudPricePeriod[]
  priceSource: string
  priceCheckedAt: string
  voiceSet: ReadAloudVoiceSetId
  voices: ReadAloudVoice[]
  defaultVoiceIds: string[]
  /** What the user must know about the languages of this model. */
  languagesNote: string
  /** What the provider may do with the text, when it needs saying. */
  dataNote?: string
}

/** The picked voice id of each presentation; `any` when there is none. */
export type ReadAloudSetVoices
  = Partial<Record<VoiceChatPresentation | 'any', string>>

export interface ReadAloudSettings {
  /** A model id, `device` for the voice of the device, or no choice yet. */
  model: string | null
  presentation: VoiceChatPresentation
  voices: Partial<Record<ReadAloudVoiceSetId, ReadAloudSetVoices>>
  /**
   * Who may get the text, from the notices that the user accepted: see
   * `getReadAloudRecipientId`.
   */
  noticeAckRecipients: string[]
}

export type ReadAloudSettingsPatch = Partial<ReadAloudSettings>

/** What reading a reply aloud cost, one entry for each model. */
export interface MessageReadAloudEntry {
  route: string
  characters: number
  seconds: number
  requests: number
  cost: number
}

/** `messages.read_aloud`, by model id. */
export type MessageReadAloud = Record<string, MessageReadAloudEntry>

export interface ReadAloudUsage extends MessageReadAloudEntry {
  model: string
}
