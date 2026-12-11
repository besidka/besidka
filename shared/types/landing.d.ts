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
    | 'projectKnowledge'
    | 'memories'
    | 'documents'
    | 'artifacts'
    | 'connectors'
    | 'googleConnections'
    | 'skills'

export interface StatChange {
  recent: number
  previous: number
}

export interface ComparisonRow {
  label: string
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
  note?: string
  priceDate?: string
  sources?: ComparisonSource[]
}
