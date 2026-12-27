import type { OrganizationRole } from '#shared/types/organizations.d'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { computed, ref } from 'vue'
import { useKeyAccess } from '../../../app/composables/key-access'

const spaceId = ref<string | null>(null)
const role = ref<OrganizationRole>('member')
const isMemberKeyAllowed = ref<boolean>(false)
const paidByOrganization = ref<string[]>([])
const paidByPerson = ref<string[]>([])

mockNuxtImport('useSpaceId', () => () => spaceId)
mockNuxtImport('useFeatures', () => () => ({
  features: computed(() => ({
    spaces: [{ id: '3', slug: 'acme', name: 'Acme', role: role.value }],
  })),
}))
mockNuxtImport('useUserKeys', () => () => ({
  isMemberKeyAllowed,
  getSpaceKeyOwner: (id: string) => {
    if (paidByOrganization.value.includes(id)) {
      return 'organization'
    }

    return paidByPerson.value.includes(id) ? 'you' : null
  },
  isPaidByOrganization: (id: string) => paidByOrganization.value.includes(id),
}))

describe('useKeyAccess', () => {
  beforeEach(() => {
    spaceId.value = null
    role.value = 'member'
    isMemberKeyAllowed.value = false
    paidByOrganization.value = []
    paidByPerson.value = []
  })

  it('sends a person to their own keys in the personal space', () => {
    paidByOrganization.value = ['openai']

    const access = useKeyAccess()

    expect(access.getKeyAdder('openai')).toBe('own')
    expect(access.isOrganizationKey('openai')).toBe(false)
    expect(access.getKeysPath()).toBe('/profile/keys')
    expect(access.getKeysPath({ provider: 'openai' }))
      .toBe('/profile/keys?provider=openai')
    expect(access.getKeysPath({ tab: 'search' }))
      .toBe('/profile/keys?tab=search')
    expect(access.describeMissingKey('OpenAI key', 'to use it'))
      .toBe('Add your OpenAI key to use it')
    expect(access.describeKeyOwner('openai')).toBe('your own key')
  })

  it.each<[OrganizationRole]>([['owner'], ['admin']])(
    'sends an %s to the keys of the organization',
    (managerRole) => {
      spaceId.value = '3'
      role.value = managerRole
      isMemberKeyAllowed.value = true

      const access = useKeyAccess()

      expect(access.getKeyAdder('openai')).toBe('organization')
      expect(access.getKeysPath({ provider: 'openai' }))
        .toBe('/organizations/acme/keys?provider=openai')
      expect(access.describeMissingKey('OpenAI key', 'to use it'))
        .toBe('Add the organization\'s OpenAI key to use it')
    },
  )

  it('gives a member no link to a page they cannot open', () => {
    spaceId.value = '3'
    paidByOrganization.value = ['openai', 'vercel-gateway']

    const access = useKeyAccess()

    expect(access.getKeyAdder()).toBe('nobody')
    expect(access.getKeysPath({ provider: 'openai' })).toBeNull()
    expect(access.describeMissingKey('Anthropic key', 'to use it'))
      .toBe('Ask an owner or admin of Acme to add the Anthropic key to use it')
    expect(access.describeKeyOwner('openai', 'credits'))
      .toBe('the organization\'s credits')
    expect(access.isOrganizationKey('vercel')).toBe(true)
  })

  it('lets a member add their own key only next to the organization\'s', () => {
    spaceId.value = '3'
    isMemberKeyAllowed.value = true
    paidByOrganization.value = ['openai']

    const access = useKeyAccess()

    expect(access.getKeyAdder('openai')).toBe('nobody')
    expect(access.getKeyAdder('anthropic')).toBe('own')
    expect(access.getKeysPath({ provider: 'anthropic' }))
      .toBe('/profile/keys?provider=anthropic')
  })

  it('names who pays in an organization, and nobody in the personal space', () => {
    paidByOrganization.value = ['openai', 'vercel-gateway']
    paidByPerson.value = ['deepseek']

    const access = useKeyAccess()

    expect(access.getPayer('openai')).toBeNull()
    expect(access.getPayer('deepseek')).toBeNull()
    expect(access.isOwnKeyInOrganization('deepseek')).toBe(false)

    spaceId.value = '3'

    expect(access.getPayer('openai')).toBe('Acme')
    expect(access.getPayer('vercel')).toBe('Acme')
    expect(access.getPayer('deepseek')).toBe('You, on your own key')
    expect(access.isOwnKeyInOrganization('deepseek')).toBe(true)
    expect(access.isOwnKeyInOrganization('openai')).toBe(false)
    expect(access.getPayer('xai')).toBeNull()
    expect(access.getPayer(null)).toBeNull()
  })
})
