import type {
  ReasoningCapability,
  ReasoningEnabledLevel,
  ReasoningLevel,
} from '#shared/types/reasoning.d'
import type { ModelResearchConfig } from '#shared/types/research.d'
import type { DataArtifactPartData } from '#shared/utils/artifacts'
import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import type { ImageUploadPreferences } from '#shared/utils/image-upload-format'
import type { ChatImageUploadPreferences } from '~/composables/image-upload-format'
import type { ComposerConnectorItem } from '~/composables/composer-connectors'
import type { ComposerSkillInvocation } from '~/composables/composer-skill-invocation'
import type { ComposerSkillItem } from '~/composables/composer-skills'
import type {
  WebSearchOption,
  WebSearchSelection,
} from '~/types/web-search'

export type ToolsSection
  = | 'add'
    | 'steps'
    | 'skills'
    | 'connectors'
    | 'search'
    | 'reasoning'
    | 'code'
    | 'image'
    | 'image-uploads'
    | 'memory'

export type ChatInputArtifactTileId = `artifact-${string}`

export type ChatInputTileId
  = | 'google-file'
    | 'project'
    | 'memory'
    | 'deep-research'
    | 'image'
    | 'search'
    | 'code'
    | 'reasoning'
    | 'image-uploads'
    | 'skill'
    | 'connectors'
    | ChatInputArtifactTileId

export type AttachedArtifact = DataArtifactPartData

export type ChatInputTileIcon
  = | { kind: 'icon', name: string }
    | { kind: 'provider', providerId: string }
    | { kind: 'reasoning', level: ReasoningLevel }

export interface ChatInputTile {
  id: ChatInputTileId
  section: ToolsSection | null
  icon: ChatInputTileIcon
  caption: string
  value: string
  chipLabel: string
  ariaLabel: string
  removeLabel: string | null
  isNeutral: boolean
  isAuto: boolean
  isLocked: boolean
  isDisabled: boolean
}

export interface SegmentedOption<Value extends string = string> {
  value: Value
  label: string
  title?: string
  tooltip?: string
  sub?: string
  icon?: string
  iconComponent?: string
  providerId?: string
  disabled?: boolean
  testId?: string
}

export type ReasoningMode = 'configurable' | 'always-on' | 'none'

export interface ChatInputToolsState {
  isNewChat: boolean
  webSearch: {
    visible: boolean
    selected: WebSearchSelection
    options: WebSearchOption[]
    isToolCallingSupported: boolean
    exaSearchLevel: ExaSearchLevel
    isAutoAvailable: boolean
    isAutoPreferred: boolean
    modelId: string
    billingProviderId: string | null
  }
  reasoning: {
    visible: boolean
    mode: ReasoningMode
    level: ReasoningLevel
    levels: ReasoningEnabledLevel[]
    canDisable: boolean
    capability: ReasoningCapability | null
    defaultLevel: ReasoningLevel
  }
  image: {
    supported: boolean
    enabled: boolean
    required: boolean
  }
  codeExecution?: {
    visible: boolean
    enabled: boolean
    providerId: string | null
  }
  files: {
    visible: boolean
    count: number
  }
  imageUploads?: {
    visible: boolean
    selected: ChatImageUploadPreferences
    defaults: ImageUploadPreferences
  }
  artifacts: {
    visible: boolean
    attached: AttachedArtifact[]
  }
  googleDrive?: {
    visible: boolean
    importing: number
    checking?: boolean
  }
  skills?: {
    visible: boolean
    items: ComposerSkillItem[]
    selected: ComposerSkillInvocation | null
  }
  connectors?: {
    visible: boolean
    items: ComposerConnectorItem[]
    selectedIds: string[]
  }
  project: {
    visible: boolean
    context: { id: string, name: string } | null
  }
  memory: {
    excluded: boolean | null
  }
  research: ModelResearchConfig | null
  isDeepResearchModel: boolean
  isResearchJobActive: boolean
  isCapabilityResolved: boolean
}
