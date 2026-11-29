import type { InjectionKey } from 'vue'

export type GoogleDrivePickSource = 'composer' | 'library'

/**
 * What the redirect Picker needs from the chat composer (BES-495): whether
 * a reply is streaming, and a way to save the draft before the page leaves
 * for Google. Provided by `ChatInput` for the file manager's Drive tab.
 */
export interface GoogleDrivePickContext {
  isReplyStreaming: () => boolean
  saveDraft: (source: GoogleDrivePickSource) => void
}

export const GOOGLE_DRIVE_PICK_CONTEXT_KEY: InjectionKey<
  GoogleDrivePickContext
> = Symbol('google-drive-pick-context')

export const noopGoogleDrivePickContext: GoogleDrivePickContext = {
  isReplyStreaming: () => false,
  saveDraft: () => {},
}
