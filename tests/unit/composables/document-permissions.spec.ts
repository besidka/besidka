import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  error: vi.fn(),
}))

interface Row {
  name: 'native__write_documents' | 'native__write_artifacts'
  title: string
  mode: 'blocked' | 'ask' | 'allow'
  isDefault: boolean
}

const data = ref<{ tools: Row[] } | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('useLazyFetch', () => {
  return () => ({
    data,
    status: ref('success'),
    error: ref(null),
    refresh: vi.fn(),
  })
})

function seed() {
  data.value = {
    tools: [
      {
        name: 'native__write_documents',
        title: 'Create and edit documents',
        mode: 'ask',
        isDefault: false,
      },
      {
        name: 'native__write_artifacts',
        title: 'Create and edit artifacts',
        mode: 'ask',
        isDefault: false,
      },
    ],
  }
}

describe('useDocumentPermissions', () => {
  beforeEach(() => {
    mocks.fetch.mockReset()
    mocks.error.mockReset()
    seed()
  })

  it('counts a change as the user\'s own choice at once', async () => {
    data.value!.tools[0] = {
      name: 'native__write_documents',
      title: 'Create and edit documents',
      mode: 'allow',
      isDefault: true,
    }
    mocks.fetch.mockReturnValue(new Promise(() => {}))

    const { tools, save } = useDocumentPermissions()

    save('native__write_documents', 'ask')

    expect(tools.value[0]).toMatchObject({ mode: 'ask', isDefault: false })
    expect(tools.value[1]).toMatchObject({ mode: 'ask', isDefault: false })
  })

  it('exposes the stored modes', () => {
    const { tools, isSaving } = useDocumentPermissions()

    expect(tools.value.map(tool => [tool.name, tool.mode])).toEqual([
      ['native__write_documents', 'ask'],
      ['native__write_artifacts', 'ask'],
    ])
    expect(isSaving.value).toBe(false)
  })

  it('applies the mode at once and then takes the stored list', async () => {
    let finish: (value: unknown) => void = () => {}

    mocks.fetch.mockReturnValue(new Promise((resolve) => {
      finish = resolve
    }))

    const { tools, isSaving, save } = useDocumentPermissions()
    const saving = save('native__write_documents', 'allow')

    expect(tools.value[0]!.mode).toBe('allow')
    expect(isSaving.value).toBe(true)

    finish({
      tools: [
        {
          name: 'native__write_documents',
          title: 'Create and edit documents',
          mode: 'allow',
          isDefault: false,
        },
        {
          name: 'native__write_artifacts',
          title: 'Create and edit artifacts',
          mode: 'blocked',
          isDefault: false,
        },
      ],
    })
    await saving

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/document-permissions',
      { method: 'PUT', body: { tool: 'native__write_documents', mode: 'allow' } },
    )
    expect(tools.value.map(tool => tool.mode)).toEqual(['allow', 'blocked'])
    expect(isSaving.value).toBe(false)
  })

  it('drops the optimistic mode and reports the error on a failure',
    async () => {
      mocks.fetch.mockRejectedValue(Object.assign(new Error('nope'), {
        data: { message: 'Too many permission changes', why: 'Slow down' },
      }))

      const { tools, save } = useDocumentPermissions()

      await save('native__write_artifacts', 'blocked')

      expect(tools.value[1]!.mode).toBe('ask')
      expect(mocks.error).toHaveBeenCalledWith(
        'Too many permission changes',
        'Slow down',
      )
    })

  it('runs saves one after another, so an older answer never replaces a '
    + 'newer one', async () => {
    const finishers: Array<(value: unknown) => void> = []

    mocks.fetch.mockImplementation(() => {
      return new Promise((resolve) => {
        finishers.push(resolve)
      })
    })

    const { tools, isSaving, save } = useDocumentPermissions()
    const first = save('native__write_documents', 'allow')
    const second = save('native__write_documents', 'blocked')

    expect(tools.value[0]!.mode).toBe('blocked')

    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1))
    await Promise.resolve()

    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    expect(isSaving.value).toBe(true)

    finishers[0]!({
      tools: [
        {
          name: 'native__write_documents',
          title: 'Create and edit documents',
          mode: 'allow',
          isDefault: false,
        },
        {
          name: 'native__write_artifacts',
          title: 'Create and edit artifacts',
          mode: 'ask',
          isDefault: false,
        },
      ],
    })
    await first
    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2))

    expect(mocks.fetch).toHaveBeenLastCalledWith(
      '/api/v1/document-permissions',
      { method: 'PUT', body: { tool: 'native__write_documents', mode: 'blocked' } },
    )
    expect(tools.value[0]!.mode).toBe('blocked')

    finishers[1]!({
      tools: [
        {
          name: 'native__write_documents',
          title: 'Create and edit documents',
          mode: 'blocked',
          isDefault: false,
        },
        {
          name: 'native__write_artifacts',
          title: 'Create and edit artifacts',
          mode: 'ask',
          isDefault: false,
        },
      ],
    })
    await second

    expect(tools.value[0]!.mode).toBe('blocked')
    expect(isSaving.value).toBe(false)
  })

  it('keeps going after a failed save', async () => {
    mocks.fetch
      .mockRejectedValueOnce(new Error('nope'))
      .mockResolvedValueOnce({
        tools: [
          {
            name: 'native__write_documents',
            title: 'Create and edit documents',
            mode: 'ask',
            isDefault: false,
          },
          {
            name: 'native__write_artifacts',
            title: 'Create and edit artifacts',
            mode: 'blocked',
            isDefault: false,
          },
        ],
      })

    const { tools, save } = useDocumentPermissions()

    await Promise.all([
      save('native__write_documents', 'allow'),
      save('native__write_artifacts', 'blocked'),
    ])

    expect(mocks.error).toHaveBeenCalledTimes(1)
    expect(tools.value.map(tool => tool.mode)).toEqual(['ask', 'blocked'])
  })
})
