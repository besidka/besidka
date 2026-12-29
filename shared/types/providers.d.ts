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

export interface ModelPrice {
  tokens: number
  input: string
  output: string
  display?: string
  cacheRead?: number
  cacheWrite?: number
  /** A longer prompt has a higher price, for all of its tokens. */
  longPrompt?: ModelLongPromptPrice[]
}

export interface ModelLongPromptPrice {
  /** The number of tokens in the prompt that this price starts from. */
  from: number
  inputFactor: number
  outputFactor: number
}

export interface ModelPriceChange {
  /** First day, `YYYY-MM-DD` in UTC, on which this price applies. */
  from: string
  price: ModelPrice
  priceTier: ModelPriceTier
}

export interface Model {
  id: string
  name: string
  default?: boolean
  forProjectMemory?: boolean
  description: string
  contextLength: number
  /**
   * The provider's own limit for the input, when it is lower than
   * `contextLength`, which counts the output too (OpenAI).
   */
  maxInputTokens?: number
  maxOutputTokens: number
  releaseDate?: string
  /**
   * Release date of the newest checkpoint behind an alias the provider moves
   * in place (same id, new model). Set only when it is later than
   * `releaseDate`, which then stays the date the model family launched.
   */
  updatedOn?: string
  status?: 'deprecated' | 'beta' | 'alpha'
  retiredAt?: string
  replacedBy?: string
  price: ModelPrice
  priceTier: ModelPriceTier
  /**
   * Prices the provider has announced for later dates, oldest first. The
   * merged `price` is the price before the first change; read the price
   * that applies today through `withActivePrice()`, because the catalog is
   * built ahead of the date and must change without a deploy.
   */
  priceChanges?: ModelPriceChange[]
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
