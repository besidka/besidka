import type { ReasoningCapability } from './reasoning.d'
import type { ModelResearchConfig } from './research.d'
import type { TranscriptionModel } from './voice-input.d'

export type SupportedProviderId
  = 'openai'
    | 'google'
    | 'anthropic'
    | 'xai'
    | 'deepseek'
    | 'moonshotai'
    | 'qwen'

export type ModelTool
  = 'web_search'
    | 'web_search_brave'
    | 'web_search_exa'
    | 'image_generation'
    | 'code_execution'

export interface ModelImageGenerationCapability {
  controllerModel: string
  costEstimate?: string
}

export type ModelPriceTier = '$' | '$$' | '$$$' | '$$$+'

export interface Model {
  id: string
  name: string
  default?: boolean
  forProjectMemory?: boolean
  description: string
  contextLength: number
  maxOutputTokens: number
  releaseDate?: string
  status?: 'deprecated' | 'beta' | 'alpha'
  retiredAt?: string
  replacedBy?: string
  price: {
    tokens: number
    input: string
    output: string
    display?: string
    cacheRead?: number
    cacheWrite?: number
  }
  priceTier: ModelPriceTier
  modalities: {
    input: string[]
    output: string[]
  }
  tools: ModelTool[]
  toolCall: boolean
  imageGeneration?: ModelImageGenerationCapability
  reasoning?: ReasoningCapability
  reasoningAlwaysOn?: true
  research?: ModelResearchConfig
}

export interface Provider {
  id: string
  name: string
  models: Model[]
  transcriptionModels?: TranscriptionModel[]
}

export type Providers = Provider[]
