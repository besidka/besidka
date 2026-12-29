export const messagesStateName = 'messages'

export type MessageType = 'error' | 'success' | 'info' | 'warning'

export interface MessageLink {
  to: string
  text: string
}

export interface MessageCopy {
  value: string
  text: string
}

export interface Message {
  type?: MessageType
  title: string
  description?: string
  /**
   * A button that opens a page. Such a message can come on its own, not as an
   * answer to a click, so it stays until it is closed and never takes focus
   * from the field the user is typing in.
   */
  link?: MessageLink
  /**
   * A button that copies a value the user needs somewhere else, for example an
   * address that a page may not open. The message stays until it is closed.
   */
  copy?: MessageCopy
  // Legacy support for old text-only messages
  text?: string
}

export interface MessageWithId extends Message {
  id: number
}
