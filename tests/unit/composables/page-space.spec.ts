import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { usePageSpace } from '../../../app/composables/page-space'

const features = ref<unknown>(null)
const spaceId = ref<string | null>(null)
const currentRoute = ref({ path: '/' })

mockNuxtImport('useFeatures', () => () => ({ features }))
mockNuxtImport('useSpaceId', () => () => spaceId)
mockNuxtImport('useRouter', () => () => ({
  currentRoute,
  afterEach: () => {},
  beforeResolve: () => {},
}))

function getPageSlug(path: string): string | null {
  currentRoute.value = { path }

  return usePageSpace().value?.slug ?? null
}

describe('usePageSpace', () => {
  beforeEach(() => {
    features.value = {
      spaces: [{ id: '1', slug: 'acme' }, { id: '2', slug: 'other' }],
    }
    spaceId.value = '1'
  })

  it.each([
    '/chats/new',
    '/profile/preferences',
    '/profile/organizations',
    '/organizations/acme/settings',
    '/organizations/join',
    '/admin',
  ])('has the look of the open organization on %s', (path) => {
    expect(getPageSlug(path)).toBe('acme')
  })

  it.each([
    '/',
    '/guides/openai',
    '/help',
    '/shared/chat',
    '/chatsomething',
    '/signin',
  ])('has the look of the person on the public page %s', (path) => {
    expect(getPageSlug(path)).toBeNull()
  })

  it('has the look of the organization that the page manages', () => {
    expect(getPageSlug('/organizations/other')).toBe('other')

    spaceId.value = null
    expect(getPageSlug('/organizations/other/settings')).toBe('other')
    expect(getPageSlug('/chats/new')).toBeNull()
  })

  it.each([null, '1'])(
    'keeps the organization while its address changes, open space %s',
    (openSpaceId) => {
      spaceId.value = openSpaceId
      currentRoute.value = { path: '/organizations/other/settings' }

      const pageSpace = usePageSpace()

      expect(pageSpace.value?.id).toBe('2')

      const renamed = [{ id: '1', slug: 'acme' }, { id: '2', slug: 'renamed' }]

      features.value = { spaces: renamed }
      expect(pageSpace.value?.id).toBe('2')

      features.value = { spaces: [...renamed] }
      expect(pageSpace.value?.id).toBe('2')

      currentRoute.value = { path: '/organizations/renamed/settings' }
      expect(pageSpace.value?.id).toBe('2')

      currentRoute.value = { path: '/chats/new' }
      expect(pageSpace.value?.id ?? null).toBe(openSpaceId)
    },
  )

  it('leaves an organization that is gone', () => {
    currentRoute.value = { path: '/organizations/other/settings' }

    const pageSpace = usePageSpace()

    expect(pageSpace.value?.id).toBe('2')

    features.value = { spaces: [{ id: '1', slug: 'acme' }] }
    expect(pageSpace.value?.id).toBe('1')
  })

  it('goes back to the person when they are no longer a member', () => {
    features.value = { spaces: [] }
    expect(getPageSlug('/chats/new')).toBeNull()

    features.value = null
    expect(getPageSlug('/chats/new')).toBeNull()
  })
})
