import type { UIMessage } from 'ai'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type {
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

/** A shared chat as its readers see it. */
export interface SharedSpaceChat {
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
  title: string
  authorName: string
  audience: SpaceShareAudience
  sharedAt: string
  /** The chat itself, only for its author. */
  chatSlug: string | null
}
