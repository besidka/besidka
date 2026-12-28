import type {
  OrganizationKeyAction,
  OrganizationKeyProviderId,
} from '#shared/utils/organization-keys'

/** Whether a key is saved. Never a key or a part of one. */
export interface OrganizationKeyItem {
  provider: OrganizationKeyProviderId
  hasKey: boolean
  /** Only for `google`. */
  paidTierConfirmed?: boolean
}

export interface OrganizationKeysPayload {
  keys: OrganizationKeyItem[]
  isMemberKeyAllowed: boolean
  /**
   * Whether chats here may run on a key of the site (BES-800). Null while the
   * site offers this to nobody that the viewer may know of.
   */
  isSiteKeyAllowed: boolean | null
}

export interface OrganizationKeyEventItem {
  id: string
  action: OrganizationKeyAction
  /** Null for the switches of the member keys and of the site's keys. */
  provider: OrganizationKeyProviderId | null
  /** Null after that person deleted their account. */
  actorName: string | null
  createdAt: string
}

export interface OrganizationKeyHistoryPayload {
  events: OrganizationKeyEventItem[]
}

/**
 * Who can add or change a key in the current space: the person for
 * themselves (`own`), the person for the whole organization
 * (`organization`), or only an owner or admin (`nobody`).
 */
export type KeyAdder = 'own' | 'organization' | 'nobody'

/** Who pays for a request that uses the key. */
export type SpaceKeyOwner = 'organization' | 'you'

export interface SpaceKeyItem {
  provider: OrganizationKeyProviderId
  hasKey: boolean
  owner: SpaceKeyOwner | null
  paidTierConfirmed?: boolean
}

/** What a member may know about the keys of the space they are in. */
export interface SpaceKeysPayload {
  keys: SpaceKeyItem[]
  isMemberKeyAllowed: boolean
  /** Keys for a model are saved, but the provider of each one is off. */
  areModelKeysOff: boolean
}
