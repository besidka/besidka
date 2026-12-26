import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import Permissions from '../../../../../app/components/Profile/ChatTools/Permissions.vue'

type Mode = 'blocked' | 'ask' | 'allow'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  error: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  navigateTo: vi.fn(),
}))

const memoryData = ref<{
  tools: Array<{ name: string, title: string, mode: Mode }>
} | null>(null)
const runCodeData = ref<{ mode: Mode } | null>(null)
const webSearchData = ref<{ mode: Mode } | null>(null)
const webSearchError = ref<Error | null>(null)
const documentsData = ref<{
  tools: Array<{ name: string, title: string, mode: Mode, isDefault: boolean }>
} | null>(null)
const documentsError = ref<Error | null>(null)
const activeFeatures = ref<Set<string>>(new Set())

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('useSidePanel', () => {
  return () => ({ push: mocks.push, open: vi.fn() })
})
mockNuxtImport('useFeature', () => {
  return (key: string) => computed(() => {
    const isActive = activeFeatures.value.has(key)

    return { enabled: isActive, active: isActive, variant: null }
  })
})
mockNuxtImport('useLazyFetch', () => {
  return (url: string) => {
    const source = [
      { key: 'run-code', data: runCodeData, error: ref(null) },
      { key: 'web-search', data: webSearchData, error: webSearchError },
      {
        key: 'document-permissions',
        data: documentsData,
        error: documentsError,
      },
    ].find(entry => url.includes(entry.key))

    return {
      data: source?.data ?? memoryData,
      status: ref('success'),
      error: source?.error ?? ref(null),
      refresh: mocks.refresh,
    }
  }
})

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>

function seed(
  memory: { write?: Mode, forget?: Mode } = {},
  runCode: Mode = 'ask',
  webSearch: Mode = 'ask',
) {
  memoryData.value = {
    tools: [
      { name: 'memory_write', title: 'Save to memory', mode: memory.write ?? 'ask' },
      {
        name: 'memory_forget',
        title: 'Forget from memory',
        mode: memory.forget ?? 'ask',
      },
    ],
  }
  runCodeData.value = { mode: runCode }
  webSearchData.value = { mode: webSearch }
}

function seedDocuments(
  modes: Partial<Record<'read' | 'documents' | 'artifacts', Mode>> = {},
) {
  documentsData.value = {
    tools: [
      {
        name: 'native__read_documents',
        title: 'Read documents',
        mode: modes.read ?? 'allow',
        isDefault: !modes.read,
      },
      {
        name: 'native__write_documents',
        title: 'Create and edit documents',
        mode: modes.documents ?? 'allow',
        isDefault: !modes.documents,
      },
      {
        name: 'native__write_artifacts',
        title: 'Create and edit artifacts',
        mode: modes.artifacts ?? 'allow',
        isDefault: !modes.artifacts,
      },
    ],
  }
}

function toolRow(wrapper: Wrapper, name: string) {
  return wrapper.get(
    `[data-testid="tool-permissions-row"][data-tool-name="${name}"]`,
  )
}

enableAutoUnmount(afterEach)

describe('Profile/ChatTools/Permissions', () => {
  beforeEach(() => {
    mocks.fetch.mockReset()
    mocks.error.mockReset()
    mocks.push.mockReset()
    mocks.navigateTo.mockReset()
    mocks.refresh.mockReset()
    activeFeatures.value = new Set(['tool-approvals', 'code-execution'])
    webSearchError.value = null
    documentsError.value = null
    seed()
    seedDocuments()
  })

  it('shows a web search load error inside its own group only', async () => {
    webSearchData.value = null
    webSearchError.value = new Error('Web search permission failed')

    const wrapper = await mountSuspended(Permissions)
    const group = wrapper.get(
      '[data-testid="tool-permissions-group-web-search"]',
    )

    expect(wrapper.find('[data-testid="chat-tool-permissions-error"]')
      .exists()).toBe(false)
    expect(toolRow(wrapper, 'memory_write').exists()).toBe(true)
    expect(toolRow(wrapper, 'request_run_code').exists()).toBe(true)
    expect(group.get('[data-testid="tool-permissions-group-error-web-search"]')
      .text()).toContain('Web search permission failed')
    expect(group.find(
      '[data-testid="tool-permissions-group-select-web-search"]',
    ).exists()).toBe(false)

    await group.get('[data-testid="tool-permissions-group-retry-web-search"]')
      .trigger('click')

    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('shows the memory and Run code groups with their tools', async () => {
    const wrapper = await mountSuspended(Permissions)

    expect(wrapper.find('[data-testid="tool-permissions-group-memory"]')
      .exists()).toBe(true)
    expect(wrapper.find('[data-testid="tool-permissions-group-run-code"]')
      .exists()).toBe(true)
    expect(toolRow(wrapper, 'memory_write').text()).toContain('Save to memory')
    expect(toolRow(wrapper, 'request_run_code').exists()).toBe(true)
    expect(toolRow(wrapper, 'memory_forget')
      .get('[data-testid="tool-permission-option-allow"]')
      .attributes('aria-disabled')).toBe('true')
  })

  it('shows the web search group and saves it through its own route',
    async () => {
      mocks.fetch.mockResolvedValue({ mode: 'allow' })

      const wrapper = await mountSuspended(Permissions)
      const group = wrapper.get(
        '[data-testid="tool-permissions-group-web-search"]',
      )

      expect(group.text()).toContain('Web search')
      expect(toolRow(wrapper, 'web_search_after_private_read').text())
        .toContain('Search after reading your data')
      expect(wrapper.find(
        '[data-testid="tool-permissions-group-warning-web-search"]',
      ).exists()).toBe(false)

      await toolRow(wrapper, 'web_search_after_private_read')
        .get('[data-testid="tool-permission-option-allow"]')
        .trigger('click')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/web-search/private-read-permission',
        { method: 'PUT', body: { mode: 'allow' } },
      )
    })

  it('gives the web search modes their own hints', async () => {
    const wrapper = await mountSuspended(Permissions)
    const blocked = toolRow(wrapper, 'web_search_after_private_read')
      .get('[data-testid="tool-permission-option-blocked"]')

    expect(blocked.element.parentElement?.getAttribute('data-tip'))
      .toBe('Blocked: no web search after a read of your data')
  })

  it('warns when web search after a private read is Always allow',
    async () => {
      seed({}, 'ask', 'allow')

      const wrapper = await mountSuspended(Permissions)

      expect(wrapper.get(
        '[data-testid="tool-permissions-group-warning-web-search"]',
      ).text()).toContain('without asking')
    })

  it('hides the Run code group without the Run code feature', async () => {
    activeFeatures.value = new Set(['tool-approvals'])

    const wrapper = await mountSuspended(Permissions)

    expect(wrapper.find('[data-testid="tool-permissions-group-run-code"]')
      .exists()).toBe(false)
  })

  it('sets every memory tool from the group select', async () => {
    mocks.fetch.mockResolvedValue({ tools: memoryData.value?.tools })

    const wrapper = await mountSuspended(Permissions)

    await wrapper
      .get('[data-testid="tool-permissions-group-select-memory"]')
      .setValue('blocked')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/memory/tool-permissions',
      { method: 'PUT', body: { tool: 'memory_write', mode: 'blocked' } },
    )
    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/memory/tool-permissions',
      { method: 'PUT', body: { tool: 'memory_forget', mode: 'blocked' } },
    )
  })

  it('saves the Run code mode through its own route', async () => {
    mocks.fetch.mockResolvedValue({ mode: 'allow' })

    const wrapper = await mountSuspended(Permissions)

    await toolRow(wrapper, 'request_run_code')
      .get('[data-testid="tool-permission-option-allow"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/code-execution/run-code-permission',
      { method: 'PUT', body: { mode: 'allow' } },
    )
  })

  it('warns when saving to memory is set to Always allow', async () => {
    seed({ write: 'allow' })

    const wrapper = await mountSuspended(Permissions)

    expect(wrapper
      .find('[data-testid="tool-permissions-group-warning-memory"]')
      .exists()).toBe(true)
  })

  describe('Documents and artifacts', () => {
    const groupSelector = '[data-testid="tool-permissions-group-documents"]'
    const warningSelector
      = '[data-testid="tool-permissions-group-warning-documents"]'

    function rowNames(wrapper: Wrapper): (string | undefined)[] {
      return wrapper.get(groupSelector)
        .findAll('[data-testid="tool-permissions-row"]')
        .map(row => row.attributes('data-tool-name'))
    }

    beforeEach(() => {
      activeFeatures.value = new Set([
        'tool-approvals',
        'documents',
        'artifacts',
      ])
    })

    it('shows reading, documents and artifacts with the default explained',
      async () => {
        const wrapper = await mountSuspended(Permissions)

        expect(wrapper.get(groupSelector).text())
          .toContain('Documents and artifacts')
        expect(rowNames(wrapper)).toEqual([
          'native__read_documents',
          'native__write_documents',
          'native__write_artifacts',
        ])
        expect(toolRow(wrapper, 'native__write_documents').text())
          .toContain('After connector or skill content it still asks')
        expect(wrapper.find(warningSelector).exists()).toBe(false)
      })

    it('shows only the rows of the features that are on', async () => {
      activeFeatures.value = new Set(['tool-approvals', 'artifacts'])

      const artifactsOnly = await mountSuspended(Permissions)

      expect(rowNames(artifactsOnly)).toEqual(['native__write_artifacts'])

      activeFeatures.value = new Set(['tool-approvals', 'documents'])

      const documentsOnly = await mountSuspended(Permissions)

      expect(rowNames(documentsOnly)).toEqual([
        'native__read_documents',
        'native__write_documents',
      ])

      activeFeatures.value = new Set(['tool-approvals'])

      const none = await mountSuspended(Permissions)

      expect(none.find(groupSelector).exists()).toBe(false)
    })

    it('saves a mode through its own route', async () => {
      mocks.fetch.mockResolvedValue({ tools: documentsData.value?.tools })

      const wrapper = await mountSuspended(Permissions)

      await toolRow(wrapper, 'native__write_artifacts')
        .get('[data-testid="tool-permission-option-blocked"]')
        .trigger('click')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/document-permissions',
        {
          method: 'PUT',
          body: { tool: 'native__write_artifacts', mode: 'blocked' },
        },
      )
    })

    it('warns only for a write the user set to Always allow', async () => {
      seedDocuments({ read: 'allow' })

      const readOnly = await mountSuspended(Permissions)

      expect(readOnly.find(warningSelector).exists()).toBe(false)

      seedDocuments({ documents: 'allow' })

      const write = await mountSuspended(Permissions)

      expect(write.get(warningSelector).text()).toContain('without asking')
    })

    it('shows a load error inside its own group and retries it', async () => {
      documentsData.value = null
      documentsError.value = new Error('Document permissions failed')

      const wrapper = await mountSuspended(Permissions)

      expect(toolRow(wrapper, 'memory_write').exists()).toBe(true)
      expect(wrapper.get(
        '[data-testid="tool-permissions-group-error-documents"]',
      ).text()).toContain('Document permissions failed')

      await wrapper
        .get('[data-testid="tool-permissions-group-retry-documents"]')
        .trigger('click')

      expect(mocks.refresh).toHaveBeenCalledTimes(1)
    })
  })

  it('links to the Besidka tools and the connectors', async () => {
    activeFeatures.value = new Set([
      'tool-approvals',
      'besidka-tools',
      'connectors',
    ])

    const wrapper = await mountSuspended(Permissions)

    await wrapper
      .get('[data-testid="chat-tool-permissions-link-besidka-open"]')
      .trigger('click')
    await wrapper
      .get('[data-testid="chat-tool-permissions-link-connectors-open"]')
      .trigger('click')

    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({
      viewKey: 'besidka-tool-permissions',
      title: 'Besidka tool permissions',
    }))
    expect(mocks.navigateTo).toHaveBeenCalledWith('/chats/connectors')
  })

  it('shows no links when neither feature is on', async () => {
    const wrapper = await mountSuspended(Permissions)

    expect(wrapper.find('[data-testid="chat-tool-permissions-more"]').exists())
      .toBe(false)
  })
})
