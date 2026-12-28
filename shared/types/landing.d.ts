export type StatMetric
  = | 'users'
    | 'chats'
    | 'messages'
    | 'files'
    | 'uploadedFiles'
    | 'generatedImages'
    | 'sharedChats'
    | 'researches'
    | 'projects'
    | 'documents'
    | 'artifacts'
    | 'connectors'
    | 'skills'
    | 'organizations'

export interface StatChange {
  recent: number
  previous: number
}

export interface ComparisonRow {
  label: string
  group?: string
  values: string[]
}

export interface ComparisonSource {
  label: string
  url: string
}

export interface ComparisonData {
  caption?: string
  columns: string[]
  rows: ComparisonRow[]
  moreLabel?: string
  note?: string
  method?: string
  priceDate?: string
  sources?: ComparisonSource[]
}
