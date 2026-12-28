export interface SharedMemoryEntry {
  id: string
  title: string
  body: string
  /** Null once the account is deleted. */
  addedByName: string | null
  addedAt: string
  isAddedByYou: boolean
  /** Null while nobody has changed the entry. */
  editedAt: string | null
  /** Null while nobody has changed it, or once the account is deleted. */
  editedByName: string | null
  canDelete: boolean
}

export interface SharedMemoryPayload {
  entries: SharedMemoryEntry[]
  /** With "Can edit", and only while the project is shared. */
  canAdd: boolean
  /** With "Can edit". */
  canEdit: boolean
  /** The project is shared now. */
  isShared: boolean
  /** The organization turned memory off: chats do not read the entries. */
  isOff: boolean
  usedChars: number
}
