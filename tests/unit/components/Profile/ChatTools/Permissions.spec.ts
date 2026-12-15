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
  return (url: string) => ({
    data: url.includes('run-code')
      ? runCodeData
      : url.includes('web-search') ? webSearchData : memoryData,
    status: ref('success'),
    error: url.includes('web-search') ? webSearchError : ref(null),
    refresh: mocks.refresh,
  })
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
    seed()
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
      title: 'Besidka tools',
    }))
    expect(mocks.navigateTo).toHaveBeenCalledWith('/chats/connectors')
  })

  it('shows no links when neither feature is on', async () => {
    const wrapper = await mountSuspended(Permissions)

    expect(wrapper.find('[data-testid="chat-tool-permissions-more"]').exists())
      .toBe(false)
  })
})
