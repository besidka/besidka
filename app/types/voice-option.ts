/** One voice model in the model picker, ready to show. */
export interface VoiceOptionRow {
  id: string
  name: string
  /** Whose model it is, for the logo. Empty when `iconName` is set. */
  vendorId: string
  /** For a choice that is not the model of one provider. */
  iconName?: string
  /** Whose key it needs. */
  providerName: string
  isGateway: boolean
  isSelected: boolean
  isMissingKey: boolean
  priceSummary: string
  price: string
  /** Without a source, the price is that of other models. */
  priceSource?: string
  priceCheckedAt?: string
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
