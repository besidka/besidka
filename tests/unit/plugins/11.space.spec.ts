import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { SPACE_HEADER, SPACE_UNAVAILABLE_CODE } from '#shared/utils/spaces'

const mocks = vi.hoisted(() => ({
  dropSpace: vi.fn(),
  saveSpace: vi.fn(),
  request: vi.fn(),
}))
const spaceId = ref<string | null | undefined>()
const features = ref<{ activeSpaceId: string | null } | null>(null)
const spaces = ref([{ id: '3' }])

mockNuxtImport('useFeatures', () => () => ({ features }))
mockNuxtImport('useSpace', () => () => ({
  spaceId,
  spaces,
  dropSpace: mocks.dropSpace,
  saveSpace: mocks.saveSpace,
}))

describe('space plugin', () => {
  const originalFetch = globalThis.fetch
  let hooks: Record<string, (payload?: unknown) => unknown>

  async function runPlugin(): Promise<void> {
    const { default: plugin } = await import('../../../app/plugins/11.space')
    const { setup } = plugin as unknown as {
      setup: (nuxtApp: unknown) => void
    }

    setup({
      hook: (name: string, handler: (payload?: unknown) => unknown) => {
        hooks[name] = handler
      },
    })
  }

  function sentSpace(): string | null {
    const init = mocks.request.mock.lastCall?.[1] as RequestInit | undefined

    return new Headers(init?.headers).get(SPACE_HEADER)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    hooks = {}
    spaceId.value = undefined
    features.value = { activeSpaceId: '3' }
    mocks.request.mockImplementation(async () => Response.json({}))
    globalThis.fetch = mocks.request
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('starts in the saved space and names it on each request', async () => {
    await runPlugin()

    expect(spaceId.value).toBe('3')

    await fetch('/api/v1/chats/history')

    expect(sentSpace()).toBe('3')

    spaceId.value = null
    await fetch('/api/v1/chats/history')

    expect(sentSpace()).toBeNull()
  })

  it('leaves the space once when the server closes it', async () => {
    mocks.request.mockImplementation(async () => Response.json(
      { data: { code: SPACE_UNAVAILABLE_CODE } },
      { status: 404 },
    ))
    await runPlugin()

    await fetch('/api/v1/files')
    await fetch('/api/v1/chats/history')

    expect(mocks.dropSpace).toHaveBeenCalledOnce()
  })

  it('keeps the space after any other failure', async () => {
    mocks.request.mockRejectedValue(new Error('offline'))
    await runPlugin()

    await expect(fetch('/api/v1/files')).rejects.toThrow('offline')

    expect(mocks.dropSpace).not.toHaveBeenCalled()
  })

  it('leaves the space when it is gone from the features', async () => {
    await runPlugin()
    await hooks['features:changed']!({ spaces: [{ id: '3' }] })

    expect(mocks.dropSpace).not.toHaveBeenCalled()

    await hooks['features:changed']!({ spaces: [] })

    expect(mocks.dropSpace).toHaveBeenCalledOnce()
  })

  it('saves the space that the page followed on the server', async () => {
    spaceId.value = null
    await runPlugin()
    await hooks['app:mounted']!()

    expect(mocks.saveSpace).toHaveBeenCalledOnce()

    spaceId.value = '3'
    await hooks['app:mounted']!()

    expect(mocks.saveSpace).toHaveBeenCalledOnce()
  })
})
