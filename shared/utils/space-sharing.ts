/**
 * Who can open a chat that its author shares inside an organization
 * (BES-825). See "Shared chats" in `docs/organizations.md`.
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

export const SPACE_SHARE_KINDS = ['chat'] as const

export type SpaceShareKind = typeof SPACE_SHARE_KINDS[number]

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
