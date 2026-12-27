import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { SPACE_HEADER } from '#shared/utils/spaces'
import {
  getSpaceHeaders,
  useSpace,
  useSpaceId,
} from '../../../app/composables/space'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  reload: vi.fn(),
  errorMessage: vi.fn(),
  route: { path: '/chats/new', fullPath: '/chats/new' },
}))

const spaces = [
  { id: '3', name: 'Acme', slug: 'acme', logoUrl: null, role: 'member' },
]

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('reloadNuxtApp', () => mocks.reload)
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('useRoute', () => () => mocks.route)
mockNuxtImport('useFeatures', () => () => ({
  features: ref({ spaces, activeSpaceId: null }),
}))

function openPage(fullPath: string): void {
  mocks.route.fullPath = fullPath
  mocks.route.path = fullPath.split('?')[0]!
}

describe('useSpace', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue(null)
    openPage('/chats/new')
    useSpaceId().value = null
    useSpace().isSwitching.value = false
  })

  it('names the personal space and an organization', () => {
    const { hasSpaces, organization, spaceId, spaceName } = useSpace()

    expect(hasSpaces.value).toBe(true)
    expect(spaceName.value).toBe('Personal')
    expect(organization.value).toBeNull()
    expect(getSpaceHeaders()).toEqual({})

    spaceId.value = '3'

    expect(spaceName.value).toBe('Acme')
    expect(getSpaceHeaders()).toEqual({ [SPACE_HEADER]: '3' })
  })

  it.each([
    ['/chats/history?tab=pinned', '/chats/history?tab=pinned'],
    ['/profile/organizations', '/profile/organizations'],
    ['/chats/some-chat', '/chats/new'],
    ['/chats/projects/abc', '/chats/new'],
  ])('saves the space and loads the page again on %s', async (from, to) => {
    openPage(from)

    const { spaceId, switchSpace } = useSpace()

    await switchSpace('3')

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/auth/organization/set-active',
      { method: 'POST', body: { organizationId: '3' } },
    )
    expect(spaceId.value).toBe('3')
    expect(mocks.reload).toHaveBeenCalledWith({ path: to, force: true })
  })

  it('stays in the space when the server refuses the change', async () => {
    mocks.fetch.mockRejectedValueOnce(new Error('offline'))

    const { isSwitching, spaceId, switchSpace } = useSpace()

    await switchSpace('3')

    expect(spaceId.value).toBeNull()
    expect(isSwitching.value).toBe(false)
    expect(mocks.errorMessage).toHaveBeenCalledOnce()
    expect(mocks.reload).not.toHaveBeenCalled()
  })

  it('does nothing for the current space or during a change', async () => {
    const { isSwitching, switchSpace } = useSpace()

    await switchSpace(null)
    isSwitching.value = true
    await switchSpace('3')

    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('follows a chat of another space to that space', async () => {
    openPage('/chats/some-chat')

    const { followSpace, spaceId } = useSpace()

    await followSpace(3)

    expect(spaceId.value).toBe('3')
    expect(mocks.reload)
      .toHaveBeenCalledWith({ path: '/chats/some-chat', force: true })
  })

  it.each([undefined, null, 99])('does not follow to %s', async (id) => {
    const { followSpace, spaceId } = useSpace()

    await followSpace(id)

    expect(spaceId.value).toBeNull()
    expect(mocks.reload).not.toHaveBeenCalled()
  })

  it('goes to the personal space after the membership ended', () => {
    openPage('/chats/some-chat')
    useSpaceId().value = '3'
    useSpace().dropSpace()

    expect(useSpaceId().value).toBeNull()
    expect(mocks.reload)
      .toHaveBeenCalledWith({ path: '/chats/new', force: true })
  })
})
