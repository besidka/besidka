import type { InjectionKey } from 'vue'
import type { KeyList } from '~/composables/user-keys'

/** Whose keys the cards of a key page show and change. */
export type KeyPlaceOwner = 'person' | 'organization' | 'site'

export interface KeyPlace {
  owner: KeyPlaceOwner
  /** The base of the key endpoints, which are the same in each place. */
  apiPath: `/api/${string}`
  /** "your", "the organization's" or "the site's", before a key. */
  ownerText: string
  keys: KeyList
  /** Runs a change of a key, with what the server asks for on the way. */
  change: <Result>(change: () => Promise<Result>) => Promise<Result>
}

const KEY_PLACE: InjectionKey<KeyPlace> = Symbol('key-place')

/** The keys of the person, unless a page above names another owner. */
export function useKeyPlace(): KeyPlace {
  const providedPlace = inject(KEY_PLACE, null)

  if (providedPlace) {
    return providedPlace
  }

  return {
    owner: 'person',
    apiPath: '/api/v1/profiles/keys',
    ownerText: 'your',
    keys: usePersonalKeys(),
    change: change => change(),
  }
}

/** Every change of a key adds a line to the history. */
export function getOrganizationKeyHistoryKey(slug: string): string {
  return `organization-key-history:${slug}`
}

/**
 * Makes the key cards below this page work on the keys of an organization.
 * Each change asks for a fresh authenticator code when the server wants one.
 */
export function provideOrganizationKeyPlace(slug: string): KeyPlace {
  const apiPath: KeyPlace['apiPath']
    = `/api/v1/organizations/${slug}/keys`
  const place: KeyPlace = {
    owner: 'organization',
    apiPath,
    ownerText: 'the organization\'s',
    keys: useKeyList(() => apiPath, () => `organization-keys:${slug}`),
    async change(change) {
      const result = await withAdminStepUp(change)

      await refreshNuxtData(getOrganizationKeyHistoryKey(slug))

      return result
    },
  }

  provide(KEY_PLACE, place)

  return place
}

/** Makes the key cards below this page work on the keys of the whole site. */
export function provideSiteKeyPlace(): KeyPlace {
  const apiPath: KeyPlace['apiPath'] = '/api/v1/admin/site-keys'
  const place: KeyPlace = {
    owner: 'site',
    apiPath,
    ownerText: 'the site\'s',
    keys: useKeyList(() => apiPath, () => 'site-keys'),
    async change(change) {
      const result = await withAdminStepUp(change)

      await refreshNuxtData(ADMIN_SITE_KEYS_HISTORY_KEY)

      return result
    },
  }

  provide(KEY_PLACE, place)

  return place
}
