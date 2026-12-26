export type ModelContextOmissionReason
  = | 'unsupported-by-model'
    | 'outside-window'
    | 'over-limit'
    | 'gateway-no-carry'

export interface ModelContextOmittedFile {
  filename?: string
  mediaType: string
  reason: ModelContextOmissionReason
}

export interface OmittedContextFilesData {
  modelName?: string
  files: ModelContextOmittedFile[]
  /** Oldest messages left out, because the chat exceeds the model's window. */
  omittedMessages?: number
}

export type KnowledgeNotice
  = | 'full-does-not-fit'
    | 'included-does-not-fit'
    | 'media-omitted'
    | 'unavailable'

export interface KnowledgeNoticeData {
  modelName?: string
  notice: KnowledgeNotice
}
