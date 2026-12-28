import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  handleConsentError: vi.fn(async () => false),
}))
const data = shallowRef<unknown>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLegalConsent', () => () => ({
  handleConsentError: mocks.handleConsentError,
}))
mockNuxtImport('useLazyFetch', () => () => ({
  data, status: shallowRef('success'), refresh: vi.fn(),
}))

const PATH = '/api/v1/projects/project-1/shared-memory'

describe('useProjectSharedMemory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    data.value = null
  })

  it('keeps the list that a change answers with', async () => {
    const memory = useProjectSharedMemory('project-1')
    const entry = { title: 'A', body: 'B' }

    mocks.fetch.mockResolvedValue({ entries: ['new'] })

    expect(await memory.addEntries([entry], 'chat-1')).toBeNull()
    expect(await memory.addEntries([entry])).toBeNull()
    expect(await memory.updateEntry('one', entry)).toBeNull()
    expect(await memory.deleteEntry('one')).toBeNull()
    expect(memory.sharedMemory.value).toEqual({ entries: ['new'] })
    expect(mocks.fetch.mock.calls).toEqual([
      [PATH, {
        method: 'POST', body: { entries: [entry], sourceChatId: 'chat-1' },
      }],
      [PATH, { method: 'POST', body: { entries: [entry] } }],
      [`${PATH}/one`, { method: 'PATCH', body: entry }],
      [`${PATH}/one`, { method: 'DELETE' }],
    ])
  })

  it('gives back the reason of a refusal and keeps the list', async () => {
    const memory = useProjectSharedMemory('project-1')

    data.value = { entries: ['old'] }
    mocks.fetch.mockRejectedValue(Object.assign(new Error('Failed'), {
      data: { statusCode: 409, message: 'Full', data: { why: 'Too many' } },
    }))

    expect(await memory.addEntries([]))
      .toMatchObject({ message: 'Full', why: 'Too many' })
    expect(mocks.handleConsentError).toHaveBeenCalledTimes(1)
    expect(memory.sharedMemory.value).toEqual({ entries: ['old'] })
    expect(memory.isPending.value).toBe(false)
  })
})
