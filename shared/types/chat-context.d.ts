import type { ArtifactKind } from '#shared/utils/artifacts'
import type { DocumentFormat } from '#shared/utils/documents'
import type { GoogleCreatedFileKind } from '#shared/utils/google-created-file'

export type ChatContextGroup = 'outputs' | 'inputs' | 'used'

export type ChatContextItemKind
  = | 'image'
    | 'research'
    | 'file'
    | 'drive-file'
    | 'knowledge'
    | 'memory'
    | 'chat-search'
    | 'web-source'
    | 'web-search'
    | 'artifact'
    | 'code-execution'
    | 'document'
    | 'google-file'
    | 'skill'
    | 'connector'

export type ChatContextConnectorOutcome = 'ok' | 'error' | 'denied' | 'limited'

export interface ChatContextItemMeta {
  url?: string
  downloadUrl?: string
  mediaType?: string
  action?: string
  provider?: string
  count?: number
  domain?: string
  artifactId?: string
  artifactKind?: ArtifactKind
  version?: number
  latestVersion?: number
  documentId?: string
  documentFormat?: DocumentFormat
  fileKind?: GoogleCreatedFileKind
  tool?: string
  outcome?: ChatContextConnectorOutcome
  connectorId?: string
}

export interface ChatContextItem {
  id: string
  sectionId: string
  kind: ChatContextItemKind
  title: string
  messageId: string
  href?: string
  meta?: ChatContextItemMeta
}

export interface ChatContextShare {
  active: boolean
  url?: string
  expiresAt?: string | null
}

export interface ChatContextCost {
  amount: number
  isEstimated: boolean
}

/**
 * What dictating into this chat cost: the voice input entries on its user
 * messages, already included in `cost`. Shown as its own badge with a mic.
 */
export interface ChatContextVoiceInput {
  amount: number
  seconds: number
}

/** The two-way voice calls of this chat, already included in `cost`. */
export interface ChatContextVoiceChat {
  amount: number
  seconds: number
}

/** What reading replies aloud cost, already included in `cost`. */
export interface ChatContextReadAloud {
  amount: number
  seconds: number
}

export interface ChatContextChat {
  id: string
  slug: string
  title: string
  pinnedAt: string | null
  project: { id: string, name: string } | null
  memoryExcluded: boolean
  share: ChatContextShare | null
  cost: ChatContextCost | null
  voiceInput: ChatContextVoiceInput | null
  voiceChat: ChatContextVoiceChat | null
  readAloud: ChatContextReadAloud | null
  models: string[]
}

export interface ChatContextCounts {
  outputs: number
  inputs: number
  used: number
}

export interface ChatContextResponse {
  chat: ChatContextChat
  outputs: ChatContextItem[]
  inputs: ChatContextItem[]
  used: ChatContextItem[]
  counts: ChatContextCounts
  kindCounts: Partial<Record<ChatContextItemKind, number>>
  truncated: boolean
}

export interface SharedChatContextResponse {
  chat: {
    slug: string
    title: string
    cost: ChatContextCost | null
    models: string[]
    allowBranch: boolean
  }
  outputs: ChatContextItem[]
  inputs: ChatContextItem[]
  used: ChatContextItem[]
  counts: ChatContextCounts
  kindCounts: Partial<Record<ChatContextItemKind, number>>
  truncated: boolean
}
