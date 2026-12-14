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
  coverage: 'broad' | 'listed'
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
  model: string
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
