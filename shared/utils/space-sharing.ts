/**
 * Who can open what its author shares inside an organization: a chat
 * (BES-825), an artifact or a document (BES-826). See "Shared chats" and
 * "Shared documents and artifacts" in `docs/organizations.md`.
 */
export const SPACE_SHARE_AUDIENCES = [
  'people',
  'project',
  'organization',
] as const

export type SpaceShareAudience = typeof SPACE_SHARE_AUDIENCES[number]

export const SPACE_SHARE_AUDIENCE_LABELS: Record<SpaceShareAudience, string> = {
  people: 'Chosen people',
  project: 'People of the project',
  organization: 'Everyone',
}

export const SPACE_SHARE_KINDS = ['chat', 'artifact', 'document'] as const

export type SpaceShareKind = typeof SPACE_SHARE_KINDS[number]

/** What can be shared on its own and be added to a project. */
export type SpaceItemKind = Exclude<SpaceShareKind, 'chat'>

export const SPACE_ITEM_KINDS = [
  'artifact',
  'document',
] as const satisfies readonly SpaceItemKind[]

export const PROJECT_ITEMS_LIMIT = 200

export const SPACE_SHARE_PEOPLE_LIMIT = 200
export const SPACE_SHARES_PAGE_SIZE = 20

export const SPACE_SHARE_LISTS = ['with-me', 'by-me'] as const

export type SpaceShareList = typeof SPACE_SHARE_LISTS[number]

export interface SpaceShareSettings {
  audience: SpaceShareAudience
  showFiles: boolean
}

/**
 * The change can show the chat, or more of it, to somebody new. Google data
 * then needs a confirmation again. Everybody who can open the chat is in the
 * organization, so nothing is wider than all of it.
 */
export function widensSpaceShare(
  current: SpaceShareSettings | null,
  next: SpaceShareSettings & { email?: string },
): boolean {
  return current === null
    || (next.audience !== current.audience
      && current.audience !== 'organization')
    || Boolean(next.email)
    || (next.showFiles && !current.showFiles)
}
