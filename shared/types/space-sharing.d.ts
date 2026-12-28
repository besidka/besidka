import type { UIMessage } from 'ai'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { ArtifactKind } from '#shared/utils/artifacts'
import type { DocumentFormat } from '#shared/utils/documents'
import type {
  SpaceItemKind,
  SpaceShareAudience,
  SpaceShareKind,
} from '#shared/utils/space-sharing'

export interface SpaceSharePerson {
  id: string
  name: string
  email: string
}

/** What the author sees in the window of a chat. */
export interface ChatSpaceSharing {
  organizationName: string
  /** The project that the chat is in, if it can be shared with its people. */
  project: { id: string, name: string } | null
  /** The organization or the site turned sharing off. */
  isOff: boolean
  hasFiles: boolean
  usedConnector: boolean
  holdsGoogleData: boolean
  googleItems: string[]
  share: {
    slug: string
    audience: SpaceShareAudience
    showFiles: boolean
    sharedAt: string
    /** Messages that nobody else sees before "Update". */
    newMessagesCount: number
    /** Something else changed too, such as the title or a reply. */
    hasChanges: boolean
    holdsGoogleData: boolean
    people: SpaceSharePerson[]
  } | null
}

export interface SpaceShareMessage {
  id: string
  role: UIMessage['role']
  parts: UIMessage['parts']
  reasoning: ReasoningLevel
}

/** A project that the author of an artifact or a document can open. */
export interface SpaceItemProject {
  id: string
  name: string
  /** Other people can open it too. */
  isShared: boolean
  /** The person may change it, and it can hold what people add. */
  canAdd: boolean
}

/** What the author sees in the windows of an artifact or a document. */
export interface SpaceItemSharing {
  kind: SpaceItemKind
  title: string
  organizationName: string
  /** The organization or the site turned sharing off. */
  isOff: boolean
  holdsGoogleData: boolean
  /** The newest version, which is the one that is shared or added. */
  version: number
  projects: SpaceItemProject[]
  /** The project of the chat where it was made. */
  suggestedProjectId: string | null
  /** Items of these projects that were made from it before. */
  addedItems: { projectId: string, itemId: string }[]
  share: {
    slug: string
    audience: SpaceShareAudience
    projectId: string | null
    sharedAt: string
    version: number
    /** There is a newer version, or another title. */
    hasChanges: boolean
    /** False when the shared version was deleted. */
    isOpen: boolean
    holdsGoogleData: boolean
    people: SpaceSharePerson[]
  } | null
}

export type SpaceItemContent
  = | {
    kind: 'artifact'
    artifactId: string
    artifactKind: ArtifactKind
    version: number
  }
  | {
    kind: 'document'
    format: DocumentFormat
    version: number
    file: { storageKey: string, name: string, size: number }
    /** Null when the source is gone, and for a PDF, which shows its file. */
    spec: unknown
  }

/** A shared artifact or document as its readers see it. */
export interface SharedSpaceItem {
  kind: SpaceItemKind
  slug: string
  title: string
  organizationId: number
  authorName: string
  isOwn: boolean
  audience: SpaceShareAudience
  sharedAt: string
  content: SpaceItemContent
}

export type SharedSpacePage = SharedSpaceChat | SharedSpaceItem

/** An artifact or a document that belongs to a shared project. */
export interface ProjectItem {
  id: string
  kind: SpaceItemKind
  format: ArtifactKind | DocumentFormat
  title: string
  revision: number
  size: number
  addedByName: string | null
  changedByName: string | null
  updatedAt: string
  /** The site took it down after a report, so nobody can open it. */
  isTakenDown: boolean
}

export interface ProjectItemPage {
  id: string
  title: string
  projectId: string
  projectName: string
  organizationId: number
  addedByName: string | null
  updatedAt: string
  content: SpaceItemContent
}

export interface ProjectItemList {
  items: ProjectItem[]
  canChange: boolean
}

/** Where a private copy of an artifact or a document is. */
export interface SpaceItemCopy {
  kind: SpaceItemKind
  id: string
}

/** A shared chat as its readers see it. */
export interface SharedSpaceChat {
  kind: 'chat'
  slug: string
  title: string
  organizationId: number
  authorName: string
  /** The chat itself, only for its author. */
  chatSlug: string | null
  audience: SpaceShareAudience
  showFiles: boolean
  sharedAt: string
  messages: SpaceShareMessage[]
}

export interface SpaceShareSummary {
  slug: string
  kind: SpaceShareKind
  /** The kind of an artifact or the format of a document. */
  format: ArtifactKind | DocumentFormat | null
  title: string
  authorName: string
  audience: SpaceShareAudience
  sharedAt: string
  /** The chat itself, only for its author. */
  chatSlug: string | null
  /** The artifact or the document itself, only for its author. */
  itemId: string | null
}
