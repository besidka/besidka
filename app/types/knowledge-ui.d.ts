import type { GatewayId } from '#shared/types/gateways.d'
import type { KnowledgeReadingKind } from '#shared/utils/project-knowledge-reading'
import type { ProjectKnowledgeError } from '~/types/project-knowledge.d'
import type {
  KnowledgeExtractStatus,
  KnowledgeItem,
  KnowledgeTokenFamily,
} from '#shared/types/project-knowledge.d'

export type KnowledgeItemTypeLabel
  = | 'PDF'
    | 'DOCX'
    | 'Sheet'
    | 'Slides'
    | 'Note'
    | 'Text'
    | 'Image'

export type KnowledgeRowStatus = KnowledgeExtractStatus | 'preparing'

export interface KnowledgeItemGroup {
  folderId: string
  name: string
  items: KnowledgeItem[]
}

export type KnowledgeFolderNames = Record<string, string>

export interface KnowledgePreparingRow {
  key: string
  name: string
}

export interface KnowledgeModelContext {
  name: string
  family: KnowledgeTokenFamily
  contextWindow: number | null
  maxOutputTokens: number | null
  acceptsImages: boolean
  acceptsPdf: boolean
  inputPrice: number | null
  cacheReadPrice: number | null
  isCachingAvailable: boolean
}

export interface KnowledgeMeterCopy {
  headline: string
  barLabel: string
  summary: string
  costLine: string | null
  warning: string | null
}

export interface KnowledgeLibraryFile {
  id: string
  storageKey: string
  name: string
  size: number
  type: string
}

export interface KnowledgeReadingModel {
  modelId: string
  gatewayId: GatewayId | null
  name: string
  recipientName: string
  seesImages: boolean
  inputPrice: number | null
  outputPrice: number | null
}

export type KnowledgeReadingPhase
  = | 'opening'
    | 'reading'
    | 'paused'
    | 'saving'

export interface KnowledgeReadingRun {
  itemId: string
  itemName: string
  kind: KnowledgeReadingKind
  phase: KnowledgeReadingPhase
  /** `null` until the file is open. */
  totalPages: number | null
  readPages: number
  /** At least one page that was read has text to save. */
  hasText: boolean
  /** Spent so far, or `null` when a price is unknown. */
  costUsd: number | null
  error: ProjectKnowledgeError | null
}
