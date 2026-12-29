export interface ConfirmOptions {
  text?: string
  subtitle?: string
  /** One more paragraph, which ends with a link that opens in a new tab. */
  note?: { text: string, linkText: string, to: string }
  alert?: boolean
  actions: string[]
  labelDecline?: string
}

export interface ConfirmResult {
  label: string
  index: number
}
