import type { InjectionKey } from 'vue'
import type { KeyList } from '~/composables/user-keys'

/** Whose keys the cards of a key page show and change. */
export interface KeyPlace {
  isOrganization: boolean
  /** The base of the key endpoints, which are the same in both places. */
  apiPath: `/api/${string}`
  /** "your" or "the organization's", before the name of a key. */
  ownerText: string
  keys: KeyList
  /** Runs a change of a key, with what the server asks for on the way. */
  change: <Result>(change: () => Promise<Result>) => Promise<Result>
}

const KEY_PLACE: InjectionKey<KeyPlace> = Symbol('key-place')

/** The keys of the person, unless a page above names an organization. */
export function useKeyPlace(): KeyPlace {
  const organizationPlace = inject(KEY_PLACE, null)

  if (organizationPlace) {
    return organizationPlace
  }

  return {
    isOrganization: false,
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
    isOrganization: true,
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
