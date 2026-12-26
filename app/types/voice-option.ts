/** One voice model in the model picker, ready to show. */
export interface VoiceOptionRow {
  id: string
  name: string
  /** Whose model it is, for the logo. */
  vendorId: string
  /** Whose key it needs. */
  providerName: string
  isGateway: boolean
  isSelected: boolean
  isMissingKey: boolean
  priceSummary: string
  price: string
  priceSource: string
  priceCheckedAt: string
  description: string
  voices: string
  dataNote?: string
}

/** What the picker calls on the list for the keyboard. */
export interface VoiceOptionListHandle {
  moveHighlight: (step: number) => void
  highlightFirst: () => void
  highlightLast: () => void
  selectHighlighted: () => void
  resetHighlight: () => void
}
