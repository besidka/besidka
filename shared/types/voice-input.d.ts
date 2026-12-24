import type { ModelPriceTier } from './providers.d'

export type VoiceInputPrice
  = {
    unit: 'minute'
    perMinute: number
    display: string
  }
  | {
    unit: 'tokens'
    audioInputPerMillion: number
    textOutputPerMillion: number
    audioTokensPerSecond: number
    estimatedPerMinute: number
    display: string
  }

export interface VoiceInputLanguages {
  /**
   * `broad`: many languages, `count` when the provider states one. `listed`:
   * exactly `codes`. `unknown`: the provider publishes no language list.
   */
  coverage: 'broad' | 'listed' | 'unknown'
  count?: number
  codes?: string[]
  autoDetect: boolean
  hint: 'none' | 'single' | 'multiple'
}

export interface TranscriptionModel {
  id: string
  name: string
  description: string
  default?: boolean
  status?: 'deprecated' | 'beta' | 'alpha'
  retiredAt?: string
  /**
   * The model of the same provider or gateway that takes over once this one
   * is legacy. A saved choice moves to it (`resolveVoiceInputModel`).
   */
  replacedBy?: string
  /**
   * Languages this model handles that the model in `replacedBy` does not
   * list, so the user can be told before the switch.
   */
  replacementUnlisted?: string[]
  releaseDate?: string
  price: VoiceInputPrice
  priceTier: ModelPriceTier
  languages: VoiceInputLanguages
  returnsLanguage: boolean
  dataNote?: string
  priceSource: string
  priceCheckedAt: string
}

export interface VoiceInputSettings {
  model: string | null
  language: string | null
  holdSpace: boolean | null
  noticeAckProviders: string[]
  /** The "stopped after silence" notice was shown once; never again. */
  silenceNoticeSeen: boolean
}

export interface MessageVoiceInput {
  /** The model id on its route (a gateway model id for a gateway route). */
  model: string
  /** The route: a direct provider id, or a gateway id. */
  provider: string
  seconds: number
  requests: number
  characters: number
  cost?: number
}

export interface VoiceInputTranscriptionUsage {
  model: string
  provider: string
  seconds: number
  characters: number
  cost?: number
}

export interface VoiceInputTranscriptionResponse {
  text: string
  usage: VoiceInputTranscriptionUsage
}
