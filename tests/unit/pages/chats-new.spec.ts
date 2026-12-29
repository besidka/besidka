import {
  computed,
  defineComponent,
  nextTick,
  reactive,
  shallowRef,
} from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as messagesComposable from '../../../app/composables/messages'
import { usePreferenceStorage } from '../../../app/composables/preference-storage'
import { useUserModel } from '../../../app/composables/model'
import { useUserSetting } from '../../../app/composables/user-setting'
import { useGatewayCatalogCache } from '../../../app/composables/gateway-catalog'
import ChatsNewPage from '../../../app/pages/chats/new.vue'
import {
  installMockNuxtState,
  resetMockNuxtState,
} from '../../setup/helpers/nuxt-state'

const {
  navigateToMock,
  fetchMock,
  useUserKeysMock,
  useChatFilesMock,
  useDeviceMock,
} = vi.hoisted(() => ({
  navigateToMock: vi.fn(),
  fetchMock: vi.fn(),
  useUserKeysMock: vi.fn((): Record<string, unknown> => ({
    hasKeyForProvider: () => false,
    isPaidByOrganization: () => false,
    savedKeyProviderIds: { value: [] },
  })),
  useChatFilesMock: vi.fn(),
  useDeviceMock: vi.fn(),
}))

mockNuxtImport('navigateTo', () => navigateToMock)
mockNuxtImport('$fetch', () => fetchMock)
mockNuxtImport('useUserKeys', () => useUserKeysMock)
mockNuxtImport('useChatFiles', () => useChatFilesMock)
mockNuxtImport('useDevice', () => useDeviceMock)
mockNuxtImport('useAutoWebSearch', () => () => ({
  isAvailable: { value: false },
  isPreferred: { value: false },
  setPreferred: () => {},
  resolveWebSearchMode: () => 'always',
}))
const isCustomResearchOn = shallowRef<boolean>(false)

mockNuxtImport('useComposerDeepResearch', () => () => ({
  isOffered: computed(() => false),
  hasSearch: computed(() => true),
  blockedReason: computed(() => ''),
  isOn: isCustomResearchOn,
  modelRequest: computed(() => ({ model: 'deepseek-flash' })),
  set: vi.fn(),
  clear: () => {
    isCustomResearchOn.value = false
  },
}))
mockNuxtImport('useMediaQuery', () => () => computed(() => true))
mockNuxtImport('useLegalConsent', () => () => ({
  ensureSendConsent: async () => true,
  handleConsentError: async () => false,
}))

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void

  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return {
    promise,
    resolve,
    reject,
  }
}

function createStorageShim() {
  const entries = new Map<string, string>()

  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, String(value))
    },
    removeItem: (key: string) => {
      entries.delete(key)
    },
    clear: () => {
      entries.clear()
    },
  }
}

function createSendStubs() {
  const chatInputStub = defineComponent({
    name: 'ChatInputStub',
    props: {
      message: {
        type: String,
        default: '',
      },
      files: {
        type: Array,
        default: () => [],
      },
    },
    emits: ['submit', 'update:message', 'update:files'],
    template: '<div data-testid="chat-input-message">{{ message }}</div>',
  })
  const projectPickerStub = defineComponent({
    name: 'ChatInputProjectPicker',
    emits: ['submit'],
    methods: {
      open() {},
      close() {},
    },
    template: '<div />',
  })

  const stubs = {
    ChatContainer: {
      template: '<div><slot /></div>',
    },
    ChatProjectInstructions: {
      props: ['instructions', 'memory'],
      template: '<div />',
    },
    ChatMessage: {
      template: '<div><slot /></div>',
    },
    LazyBackgroundLogo: true,
    ChatInput: chatInputStub,
    ChatInputProjectPicker: projectPickerStub,
    LazyChatInputProjectPicker: projectPickerStub,
  }

  return {
    chatInputStub,
    stubs,
  }
}

function createResearchStubs() {
  const { chatInputStub, stubs } = createSendStubs()
  const clarifyStub = defineComponent({
    name: 'ChatDeepResearchClarify',
    props: ['clarification', 'loading'],
    emits: ['submit', 'skip'],
    template: '<div data-testid="clarify-stub" />',
  })
  const pendingStub = defineComponent({
    name: 'ChatDeepResearchPending',
    props: ['job', 'elapsedMs'],
    template: `
      <div data-testid="pending-stub">{{ job?.status }}|{{ job?.modelId }}</div>
    `,
  })

  return {
    chatInputStub,
    clarifyStub,
    pendingStub,
    stubs: {
      ...stubs,
      ChatDeepResearchClarify: clarifyStub,
      ChatDeepResearchPending: pendingStub,
    },
  }
}

describe('chats new page', () => {
  const route = reactive({
    query: reactive({} as Record<string, unknown>),
  })
  const replace = vi.fn()
  let wrapper: Awaited<ReturnType<typeof mountSuspended>> | null = null

  beforeEach(() => {
    resetMockNuxtState()
    installMockNuxtState()
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useSeoMeta', vi.fn())
    vi.stubGlobal('useRoute', () => route)
    vi.stubGlobal('useRouter', () => ({
      replace,
    }))
    vi.stubGlobal('navigateTo', vi.fn())
    vi.stubGlobal('useLocalStorage', <T>(_: string, value: T) => {
      return shallowRef<T>(value)
    })
    vi.stubGlobal('normalizeReasoningLevel', (value: string) => value)
    vi.stubGlobal('getFileUrl', vi.fn())

    const prefStorage = usePreferenceStorage()

    prefStorage.removeItem('settings_web_search_tool')
    prefStorage.removeItem('settings_reasoning_level')
  })

  afterEach(async () => {
    wrapper?.unmount()
    wrapper = null

    await nextTick()
    await flushPromises()

    route.query = reactive({} as Record<string, unknown>)

    replace.mockReset()
    resetMockNuxtState()
    vi.unstubAllGlobals()

    const prefStorage = usePreferenceStorage()

    prefStorage.removeItem('settings_web_search_tool')
    prefStorage.removeItem('settings_reasoning_level')
  })

  describe('initial reasoning level', () => {
    function mountWithReasoningProbe() {
      const { stubs } = createSendStubs()

      return mountSuspended(ChatsNewPage, {
        global: {
          stubs: {
            ...stubs,
            ChatInput: {
              props: ['reasoning'],
              template: '<div data-testid="reasoning-probe">{{ reasoning }}</div>',
            },
          },
        },
      })
    }

    async function loadServerDefault(defaultReasoningLevel: string | null) {
      fetchMock.mockResolvedValue({
        reasoningExpanded: false,
        reasoningAutoHide: true,
        defaultReasoningLevel,
      })

      await useUserSetting().syncForUser('user-1')
    }

    afterEach(() => {
      useUserSetting().clearUserContext()
    })

    it('starts from the server default instead of the saved local level', async () => {
      usePreferenceStorage().setItem('settings_reasoning_level', 'low')
      await loadServerDefault('high')

      wrapper = await mountWithReasoningProbe()

      expect(wrapper.get('[data-testid="reasoning-probe"]').text())
        .toBe('high')
    })

    it('treats a server default of off as set and ignores the local level', async () => {
      usePreferenceStorage().setItem('settings_reasoning_level', 'low')
      await loadServerDefault('off')

      wrapper = await mountWithReasoningProbe()

      expect(wrapper.get('[data-testid="reasoning-probe"]').text())
        .toBe('off')
    })

    it('falls back to the saved local level when no server default exists', async () => {
      await loadServerDefault(null)
      usePreferenceStorage().setItem('settings_reasoning_level', 'low')

      wrapper = await mountWithReasoningProbe()

      expect(wrapper.get('[data-testid="reasoning-probe"]').text())
        .toBe('low')
    })
  })

  it('ignores stale project lookups after the user selects another project', async () => {
    const projectPickerStub = defineComponent({
      name: 'ChatInputProjectPicker',
      emits: ['submit'],
      methods: {
        open() {},
        close() {},
      },
      template: '<div />',
    })
    const projectARequest = createDeferred<{ id: string, name: string }>()
    const projectBRequest = createDeferred<{ id: string, name: string }>()
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/projects/project-a') {
        return projectARequest.promise
      }

      if (url === '/api/v1/projects/project-b') {
        return projectBRequest.promise
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    wrapper = await mountSuspended(ChatsNewPage, {
      global: {
        stubs: {
          ChatContainer: {
            template: '<div><slot /></div>',
          },
          ChatProjectInstructions: {
            props: ['instructions', 'memory'],
            template: `
              <div data-testid="project-instructions">
                {{ instructions || '' }}|{{ memory || '' }}
              </div>
            `,
          },
          ChatMessage: {
            template: '<div><slot /></div>',
          },
          LazyBackgroundLogo: true,
          ChatInput: {
            props: ['projectContext'],
            template: `
              <div data-testid="project-context">
                {{ projectContext?.id }}|{{ projectContext?.name }}
              </div>
            `,
          },
          ChatInputProjectPicker: projectPickerStub,
          LazyChatInputProjectPicker: projectPickerStub,
        },
      },
    })

    wrapper.findComponent({ name: 'ChatInputProjectPicker' }).vm.$emit(
      'submit',
      {
        projectId: 'project-a',
        projectName: 'Project A',
      },
    )
    await nextTick()

    expect(wrapper.get('[data-testid="project-context"]').text()).toBe(
      'project-a|Project A',
    )

    wrapper.findComponent({ name: 'ChatInputProjectPicker' }).vm.$emit(
      'submit',
      {
        projectId: 'project-b',
        projectName: 'Project B',
      },
    )
    await nextTick()

    expect(wrapper.get('[data-testid="project-context"]').text()).toBe(
      'project-b|Project B',
    )

    projectARequest.resolve({
      id: 'project-a',
      name: 'Project A',
    })
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(wrapper.get('[data-testid="project-context"]').text()).toBe(
      'project-b|Project B',
    )

    projectBRequest.resolve({
      id: 'project-b',
      name: 'Project B',
    })
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(wrapper.get('[data-testid="project-context"]').text()).toBe(
      'project-b|Project B',
    )
  })

  it('shows project instructions and memory after selecting a project', async () => {
    const projectPickerStub = defineComponent({
      name: 'ChatInputProjectPicker',
      emits: ['submit'],
      methods: {
        open() {},
        close() {},
      },
      template: '<div />',
    })

    fetchMock.mockImplementation(async () => ({
      id: 'project-a',
      name: 'Project A',
      instructions: 'Stay focused on milestones',
      memory: 'User prefers concise updates.',
      memoryStatus: 'ready',
    }))

    wrapper = await mountSuspended(ChatsNewPage, {
      global: {
        stubs: {
          ChatContainer: {
            template: '<div><slot /></div>',
          },
          ChatProjectInstructions: {
            props: ['instructions', 'memory'],
            template: `
              <div data-testid="project-instructions">
                {{ instructions || '' }}|{{ memory || '' }}
              </div>
            `,
          },
          ChatMessage: {
            template: '<div><slot /></div>',
          },
          LazyBackgroundLogo: true,
          ChatInput: {
            props: ['projectContext'],
            template: `
              <div data-testid="project-context">
                {{ projectContext?.id }}|{{ projectContext?.name }}
              </div>
            `,
          },
          ChatInputProjectPicker: projectPickerStub,
          LazyChatInputProjectPicker: projectPickerStub,
        },
      },
    })

    expect(
      wrapper.find('[data-testid="project-instructions"]').exists(),
    ).toBe(false)

    wrapper.findComponent({ name: 'ChatInputProjectPicker' }).vm.$emit(
      'submit',
      {
        projectId: 'project-a',
        projectName: 'Project A',
      },
    )
    await nextTick()
    await flushPromises()
    await nextTick()

    expect(wrapper.get('[data-testid="project-context"]').text()).toBe(
      'project-a|Project A',
    )
    expect(wrapper.get('[data-testid="project-instructions"]').text()).toBe(
      'Stay focused on milestones|User prefers concise updates.',
    )
  })

  it.each([
    ['stale', 'User prefers concise updates.'],
    ['refreshing', 'User prefers concise updates.'],
    ['failed', 'User prefers concise updates.'],
    ['unavailable', 'User prefers concise updates.'],
    ['disabled', ''],
  ])('shows last-known-good memory while the status is %s', async (
    memoryStatus,
    expectedMemory,
  ) => {
    const projectPickerStub = defineComponent({
      name: 'ChatInputProjectPicker',
      emits: ['submit'],
      methods: {
        open() {},
        close() {},
      },
      template: '<div />',
    })

    fetchMock.mockImplementation(async () => ({
      id: 'project-a',
      name: 'Project A',
      instructions: 'Stay focused on milestones',
      memory: 'User prefers concise updates.',
      memoryStatus,
    }))

    wrapper = await mountSuspended(ChatsNewPage, {
      global: {
        stubs: {
          ChatContainer: {
            template: '<div><slot /></div>',
          },
          ChatProjectInstructions: {
            props: ['instructions', 'memory'],
            template: `
              <div data-testid="project-instructions">
                {{ instructions || '' }}|{{ memory || '' }}
              </div>
            `,
          },
          ChatMessage: {
            template: '<div><slot /></div>',
          },
          LazyBackgroundLogo: true,
          ChatInput: {
            props: ['projectContext'],
            template: '<div />',
          },
          ChatInputProjectPicker: projectPickerStub,
          LazyChatInputProjectPicker: projectPickerStub,
        },
      },
    })

    wrapper.findComponent({ name: 'ChatInputProjectPicker' }).vm.$emit(
      'submit',
      {
        projectId: 'project-a',
        projectName: 'Project A',
      },
    )
    await nextTick()
    await flushPromises()
    await nextTick()

    expect(wrapper.get('[data-testid="project-instructions"]').text()).toBe(
      `Stay focused on milestones|${expectedMemory}`,
    )
  })

  it('backs up the draft and redirects to /signin on a dead-session 401', async () => {
    // createAuthClient is mocked so getSession() resolves { data: null }; the
    // cache-bypassing recovery therefore finds no session and must redirect.
    const storage = createStorageShim()

    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()
    fetchMock.mockImplementation(() => {
      return Promise.reject(
        Object.assign(new Error('No access'), {
          statusCode: 401,
          status: 401,
        }),
      )
    })

    const { chatInputStub, stubs } = createSendStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'unsent message')
    await nextTick()

    chatInput.vm.$emit('submit')
    // ChatInput clears the textarea optimistically right after emitting submit.
    chatInput.vm.$emit('update:message', '')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const storedBackup = storage.getItem('chat_input_backup')

    expect(storedBackup).not.toBeNull()
    expect(JSON.parse(storedBackup as string).text).toBe('unsent message')
    expect(navigateToMock).toHaveBeenCalledWith('/signin')
    expect(chatInput.props('message')).toBe('unsent message')
  })

  it('restores attached files on a failed send', async () => {
    const storage = createStorageShim()

    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()
    fetchMock.mockImplementation(() => {
      return Promise.reject(
        Object.assign(new Error('Server error'), {
          statusCode: 500,
          status: 500,
        }),
      )
    })

    const { chatInputStub, stubs } = createSendStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)
    const attached = [
      { name: 'report.pdf', type: 'application/pdf', storageKey: 'k1' },
    ]

    chatInput.vm.$emit('update:message', 'see attached')
    chatInput.vm.$emit('update:files', attached)
    await nextTick()

    chatInput.vm.$emit('submit')
    // ChatInput clears BOTH the textarea and the files optimistically.
    chatInput.vm.$emit('update:message', '')
    chatInput.vm.$emit('update:files', [])
    await flushPromises()
    await nextTick()
    await flushPromises()

    // The outgoing request carries the snapshot, not the optimistically
    // cleared live files.
    const sentBody = fetchMock.mock.calls[0]?.[1]?.body as {
      parts: { type: string }[]
    }

    expect(sentBody.parts.some(part => part.type === 'file')).toBe(true)
    // The input and its attachments are restored after the failed send.
    expect(chatInput.props('message')).toBe('see attached')
    expect(chatInput.props('files')).toEqual(attached)
  })

  it('clears the draft backup after a successful send', async () => {
    const storage = createStorageShim()

    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()
    fetchMock.mockImplementation(() => {
      return Promise.resolve({ slug: 'created-chat' })
    })

    const { chatInputStub, stubs } = createSendStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'hello there')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    expect(navigateToMock).toHaveBeenCalledWith('/chats/created-chat')
    expect(storage.getItem('chat_input_backup')).toBeNull()
  })

  it('restores a saved web-search tool as the new-chat default', async () => {
    const storage = createStorageShim()

    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()
    fetchMock.mockImplementation(() => {
      return Promise.resolve({ slug: 'created-chat' })
    })

    usePreferenceStorage().setItem(
      'settings_web_search_tool',
      'web_search_brave',
    )

    const { chatInputStub, stubs } = createSendStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'hello there')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const sentBody = fetchMock.mock.calls[0]?.[1]?.body as {
      tools: string[]
    }

    expect(sentBody.tools).toEqual(['web_search_brave'])
  })

  it('does not restore an unrecognized saved web-search value', async () => {
    const storage = createStorageShim()

    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()
    fetchMock.mockImplementation(() => {
      return Promise.resolve({ slug: 'created-chat' })
    })

    usePreferenceStorage().setItem('settings_web_search_tool', 'off')

    const { chatInputStub, stubs } = createSendStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'hello there')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const sentBody = fetchMock.mock.calls[0]?.[1]?.body as {
      tools: string[]
    }

    expect(sentBody.tools).toEqual([])
  })

  it('restores a backed-up draft on mount', async () => {
    const storage = createStorageShim()

    storage.setItem('chat_input', '')
    storage.setItem(
      'chat_input_backup',
      JSON.stringify({
        text: 'recovered after relaunch',
        savedAt: Date.now(),
      }),
    )

    vi.stubGlobal('localStorage', storage)

    const { chatInputStub, stubs } = createSendStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })
    await nextTick()

    expect(
      wrapper.findComponent(chatInputStub).props('message'),
    ).toBe('recovered after relaunch')
  })

  describe('custom deep research', () => {
    const options = {
      preset: 'quick' as const,
      searchProvider: 'exa' as const,
      costCapUsd: 0.4,
    }

    async function openStartCard(create: () => Promise<unknown>) {
      fetchMock.mockReset().mockImplementation((url: string) => {
        if (url === '/api/v1/chats/research/clarify') {
          return Promise.resolve({ questions: [] })
        }

        if (url === '/api/v1/chats/new') {
          return create()
        }

        throw new Error(`Unexpected request: ${url}`)
      })
      navigateToMock.mockClear()
      isCustomResearchOn.value = true

      const { chatInputStub, stubs } = createResearchStubs()
      const startStub = defineComponent({
        name: 'ChatDeepResearchStart',
        props: ['topic', 'answers', 'reasoning'],
        emits: ['start', 'cancel'],
        template: '<div data-testid="start-stub">{{ topic }}</div>',
      })

      wrapper = await mountSuspended(ChatsNewPage, {
        global: { stubs: { ...stubs, ChatDeepResearchStart: startStub } },
      })

      const chatInput = wrapper.findComponent(chatInputStub)

      chatInput.vm.$emit('update:message', 'Bees in Europe')
      await nextTick()
      chatInput.vm.$emit('submit')
      chatInput.vm.$emit('update:message', '')
      await vi.waitFor(() => {
        expect(wrapper!.findComponent(startStub).exists()).toBe(true)
      })

      return { chatInput, start: wrapper.findComponent(startStub) }
    }

    afterEach(() => {
      isCustomResearchOn.value = false
    })

    it('creates the chat only after the user accepts the price',
      async () => {
        const { chatInput, start } = await openStartCard(async () => {
          return { slug: 'research-chat' }
        })

        expect(start.props('topic')).toBe('Bees in Europe')
        expect(fetchMock.mock.calls.some(([url]) => {
          return url === '/api/v1/chats/new'
        })).toBe(false)

        chatInput.vm.$emit('update:reasoning', 'high')
        await nextTick()

        expect(start.props('reasoning')).toBe('high')

        start.vm.$emit('start', { ...options, reasoning: 'high' })
        await vi.waitFor(() => {
          expect(navigateToMock)
            .toHaveBeenCalledWith('/chats/research-chat')
        })

        const createCall = fetchMock.mock.calls.find(([url]) => {
          return url === '/api/v1/chats/new'
        })

        expect(createCall?.[1].body).toMatchObject({
          model: 'deepseek-flash',
          tools: [],
          reasoning: 'high',
          research: {
            answers: [],
            custom: { ...options, reasoning: 'high' },
          },
        })
        expect(isCustomResearchOn.value).toBe(false)
      },
    )

    it('keeps the card when the start fails', async () => {
      const { start } = await openStartCard(async () => {
        throw new Error('The limit is too low')
      })

      start.vm.$emit('start', options)
      await vi.waitFor(() => {
        expect(wrapper!.find('[data-testid="pending-stub"]').exists())
          .toBe(false)
        expect(wrapper!.find('[data-testid="start-stub"]').exists())
          .toBe(true)
      })

      expect(navigateToMock).not.toHaveBeenCalled()
      expect(isCustomResearchOn.value).toBe(true)
    })

    it('gives the topic back when the card is canceled', async () => {
      const { chatInput, start } = await openStartCard(async () => ({}))

      start.vm.$emit('cancel')
      await nextTick()

      expect(chatInput.props('message')).toBe('Bees in Europe')
      expect(wrapper!.find('[data-testid="start-stub"]').exists())
        .toBe(false)
    })
  })

  it('routes into the clarify flow and starts research with the answers', async () => {
    const storage = createStorageShim()

    storage.setItem('model', 'deep-research-preview-04-2026')
    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/research/clarify') {
        return Promise.resolve({
          questions: [],
          note: 'Scope check',
        })
      }

      if (url === '/api/v1/chats/new') {
        return Promise.resolve({ slug: 'research-chat' })
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    const { chatInputStub, clarifyStub, stubs } = createResearchStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'Research topic')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const clarifyComponent = wrapper.findComponent(clarifyStub)

    expect(clarifyComponent.exists()).toBe(true)
    expect(clarifyComponent.props('clarification')).toEqual({
      questions: [],
      note: 'Scope check',
    })

    clarifyComponent.vm.$emit('submit', [
      { id: 'audience', question: 'Who is this for?', answer: 'Engineers' },
    ])
    await flushPromises()
    await nextTick()
    await flushPromises()

    expect(navigateToMock).toHaveBeenCalledWith('/chats/research-chat')

    const createCall = fetchMock.mock.calls.find(([url]) => {
      return url === '/api/v1/chats/new'
    })
    const createCallOptions = createCall?.[1] as {
      body: { model: string, research: { answers: unknown[] } }
    } | undefined

    expect(createCallOptions?.body.model).toBe('deep-research-preview-04-2026')
    expect(createCallOptions?.body.research).toEqual({
      answers: [
        {
          id: 'audience',
          question: 'Who is this for?',
          answer: 'Engineers',
        },
      ],
    })
  })

  it('shows a synthetic pending research block while the create request is in flight', async () => {
    const storage = createStorageShim()

    storage.setItem('model', 'deep-research-preview-04-2026')
    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()

    const createRequest = createDeferred<{ slug: string }>()

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/research/clarify') {
        return Promise.resolve({ questions: [] })
      }

      if (url === '/api/v1/chats/new') {
        return createRequest.promise
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    const { chatInputStub, clarifyStub, stubs } = createResearchStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'Research topic')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const clarifyComponent = wrapper.findComponent(clarifyStub)

    clarifyComponent.vm.$emit('submit', [])
    await nextTick()

    // The greeting and the clarify form must not reappear while the PUT
    // that creates the chat is still in flight (issue #1: 10-15s dead air).
    expect(wrapper.text()).not.toContain('How can I assist you today?')
    expect(wrapper.find('[data-testid="clarify-stub"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="research-clarify-topic"]').text())
      .toBe('Research topic')

    const pendingStub = wrapper.get('[data-testid="pending-stub"]')

    expect(pendingStub.text()).toBe('pending|deep-research-preview-04-2026')

    createRequest.resolve({ slug: 'research-chat' })
    await flushPromises()
    await nextTick()
    await flushPromises()

    expect(navigateToMock).toHaveBeenCalledWith('/chats/research-chat')
  })

  it('spaces the topic bubble and clarify form using only the container gap', async () => {
    const storage = createStorageShim()

    storage.setItem('model', 'deep-research-preview-04-2026')
    vi.stubGlobal('localStorage', storage)

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/research/clarify') {
        return Promise.resolve({ questions: [] })
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    const { chatInputStub, stubs } = createResearchStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'Research topic')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    // ChatContainer applies a gap between its direct children by default, so
    // the topic bubble and clarify form must not also carry their own mt-3 —
    // that would double the gap between them relative to two normal message
    // bubbles.
    expect(
      wrapper.get('[data-testid="research-clarify-topic"]').classes(),
    ).not.toContain('mt-3')
    expect(
      wrapper.get('[data-testid="clarify-stub"]').classes(),
    ).not.toContain('mt-3')
  })

  it('reserves clarify-input clearance at every breakpoint, sized to the input height plus a margin', async () => {
    const storage = createStorageShim()

    storage.setItem('model', 'deep-research-preview-04-2026')
    vi.stubGlobal('localStorage', storage)

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/research/clarify') {
        return Promise.resolve({ questions: [] })
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    const { chatInputStub, stubs } = createResearchStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'Research topic')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    await useNuxtApp().callHook('chat-input:height', 140)
    await nextTick()

    const spacer = wrapper.get('[data-testid="clarify-input-spacer"]')

    // Reserved height must clear the fixed ChatInput's own height (140) plus
    // a small margin (12, matching INITIAL_SPACER_PADDING) — and, unlike the
    // mobile-only spacer this replaced, it must not be gated to a breakpoint,
    // since a long clarify form can outgrow the viewport on desktop too.
    expect(spacer.attributes('style')).toContain('152px')
    expect(spacer.classes()).not.toContain('hidden')
    expect(spacer.classes()).not.toContain('max-sm:block')
  })

  it('clears the pending research block and restores the draft on a failed create request', async () => {
    const storage = createStorageShim()

    storage.setItem('model', 'deep-research-preview-04-2026')
    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/research/clarify') {
        return Promise.resolve({ questions: [] })
      }

      if (url === '/api/v1/chats/new') {
        return Promise.reject(
          Object.assign(new Error('Server error'), {
            statusCode: 500,
            status: 500,
          }),
        )
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    const { chatInputStub, clarifyStub, stubs } = createResearchStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'Research topic')
    await nextTick()

    chatInput.vm.$emit('submit')
    chatInput.vm.$emit('update:message', '')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const clarifyComponent = wrapper.findComponent(clarifyStub)

    clarifyComponent.vm.$emit('submit', [])
    await flushPromises()
    await nextTick()
    await flushPromises()

    expect(wrapper.find('[data-testid="pending-stub"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="research-clarify-topic"]').exists())
      .toBe(false)
    expect(wrapper.text()).toContain('How can I assist you today?')
    expect(chatInput.props('message')).toBe('Research topic')
  })

  it('falls back to starting research with no answers when the clarify request fails', async () => {
    const storage = createStorageShim()

    storage.setItem('model', 'deep-research-max-preview-04-2026')
    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/research/clarify') {
        return Promise.reject(new Error('clarify unavailable'))
      }

      if (url === '/api/v1/chats/new') {
        return Promise.resolve({ slug: 'fallback-chat' })
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    const { chatInputStub, stubs } = createResearchStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'Research topic')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    expect(navigateToMock).toHaveBeenCalledWith('/chats/fallback-chat')

    const createCall = fetchMock.mock.calls.find(([url]) => {
      return url === '/api/v1/chats/new'
    })
    const createCallOptions = createCall?.[1] as {
      body: { model: string, research: { answers: unknown[] } }
    } | undefined

    expect(createCallOptions?.body.model).toBe('deep-research-max-preview-04-2026')
    expect(createCallOptions?.body.research).toEqual({
      answers: [],
    })
  })

  it('still navigates and shows a toast when starting research returns a soft failure', async () => {
    const storage = createStorageShim()

    storage.setItem('model', 'deep-research-preview-04-2026')
    vi.stubGlobal('localStorage', storage)
    navigateToMock.mockClear()

    const useErrorMessage = vi.spyOn(messagesComposable, 'useErrorMessage')

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/chats/research/clarify') {
        return Promise.resolve({ questions: [] })
      }

      if (url === '/api/v1/chats/new') {
        return Promise.resolve({
          slug: 'research-chat',
          researchError: {
            message: 'Could not start the research job.',
            why: 'The research provider rejected the request.',
          },
        })
      }

      throw new Error(`Unexpected request: ${url}`)
    })

    const { chatInputStub, clarifyStub, stubs } = createResearchStubs()

    wrapper = await mountSuspended(ChatsNewPage, { global: { stubs } })

    const chatInput = wrapper.findComponent(chatInputStub)

    chatInput.vm.$emit('update:message', 'Research topic')
    await nextTick()

    chatInput.vm.$emit('submit')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const clarifyComponent = wrapper.findComponent(clarifyStub)

    clarifyComponent.vm.$emit('submit', [])
    await flushPromises()
    await nextTick()
    await flushPromises()

    expect(navigateToMock).toHaveBeenCalledWith('/chats/research-chat')
    expect(useErrorMessage).toHaveBeenCalledWith(
      'Could not start the research job.',
      'The research provider rejected the request.',
    )
    expect(storage.getItem('chat_input_backup')).toBeNull()
  })
})

const GATEWAY_MODEL_ID = 'google/gemini-3.1-flash-image'

const uiButtonStub = defineComponent({
  name: 'UiButtonStub',
  props: {
    disabled: { type: Boolean, default: false },
    title: { type: String, default: '' },
  },
  emits: ['click'],
  template: '<button :disabled="disabled" :title="title" '
    + '@click="$emit(\'click\')"><slot /></button>',
})

const filesModalStub = defineComponent({
  name: 'ChatInputFilesModalStub',
  methods: {
    open: vi.fn(),
  },
  template: '<div />',
})

describe('chats new page with a real ChatInput and a gateway image-only '
  + 'model resolved after mount', () => {
  const route = reactive({
    query: reactive({} as Record<string, unknown>),
  })

  beforeEach(() => {
    resetMockNuxtState()
    installMockNuxtState()
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useSeoMeta', vi.fn())
    vi.stubGlobal('useRoute', () => route)
    vi.stubGlobal('useRouter', () => ({ replace: vi.fn() }))
    vi.stubGlobal('navigateTo', vi.fn())
    vi.stubGlobal('getFileUrl', vi.fn())

    useUserKeysMock.mockReturnValue({
      pending: computed(() => false),
      error: computed(() => null),
      hasKey: vi.fn(),
      hasKeyForProvider: (providerId: string) => {
        return ['brave', 'exa', 'vercel'].includes(providerId)
      },
      isPaidByOrganization: () => false,
      savedKeyProviderIds: computed(() => ['brave', 'exa', 'vercel']),
      hasAnyKey: computed(() => true),
      hasModelKey: computed(() => true),
      refresh: vi.fn(),
    })

    useChatFilesMock.mockReturnValue({
      uploadFiles: vi.fn(),
      uploadingFiles: computed(() => new Map()),
      uploadingCount: computed(() => 0),
      cancelUpload: vi.fn(),
      retryUpload: vi.fn(),
      cancelAllUploads: vi.fn(),
      removeAttachedFile: vi.fn(),
      removeAllFiles: vi.fn(),
    })

    useDeviceMock.mockReturnValue({
      isIos: false,
      isAndroid: false,
      isDesktop: true,
    })

    const prefStorage = usePreferenceStorage()

    prefStorage.setItem('settings_web_search_tool', 'web_search_brave')
    prefStorage.setItem('settings_reasoning_level', 'low')

    useGatewayCatalogCache().value = {}

    const { selection } = useUserModel()

    selection.value = {
      source: 'gateway',
      gatewayId: 'vercel',
      modelId: GATEWAY_MODEL_ID,
    }
  })

  afterEach(async () => {
    await nextTick()
    await flushPromises()

    route.query = reactive({} as Record<string, unknown>)
    resetMockNuxtState()
    vi.unstubAllGlobals()

    const prefStorage = usePreferenceStorage()

    prefStorage.removeItem('settings_web_search_tool')
    prefStorage.removeItem('settings_reasoning_level')
  })

  it('forces image_generation, keeps search/reasoning hidden, and sends '
    + 'tools=[image_generation] + reasoning=off once the gateway catalog '
    + 'resolves after mount — even when the saved defaults were Brave '
    + 'search and low reasoning', async () => {
    const catalogDeferred = createDeferred<{
      gateway: string
      models: Array<Record<string, unknown>>
    }>()

    fetchMock.mockImplementation((
      url: string,
      options?: { method?: string },
    ) => {
      if (url.includes('/api/v1/gateways/vercel/models')) {
        return catalogDeferred.promise
      }

      if (
        url === '/api/v1/chats/new'
        && options?.method?.toLowerCase() === 'put'
      ) {
        return Promise.resolve({ slug: 'new-chat-slug' })
      }

      return Promise.resolve({ keys: [] })
    })

    const wrapper = await mountSuspended(ChatsNewPage, {
      global: {
        stubs: {
          ChatContainer: { template: '<div><slot /></div>' },
          ChatProjectInstructions: { template: '<div />' },
          ChatMessage: { template: '<div><slot /></div>' },
          LazyBackgroundLogo: true,
          LazyChatInputProjectPicker: true,
          ChatInputProjectPicker: true,
          LazyChatInputFilesModal: filesModalStub,
          ChatInputFilesModal: filesModalStub,
          LazyChatInputFilesDropZone: true,
          LazyChatScroll: true,
          LazyChatInputModelsTrigger: true,
          UiBubble: { template: '<div><slot /></div>' },
          UiButton: uiButtonStub,
        },
      },
    })

    await nextTick()
    await flushPromises()

    catalogDeferred.resolve({
      gateway: 'vercel',
      models: [{
        id: GATEWAY_MODEL_ID,
        name: 'Nano Banana 2',
        modalities: { input: ['text'], output: ['text', 'image'] },
        supportsImageGeneration: true,
        supportsWebSearch: 'native',
        supportsReasoning: true,
        toolCall: true,
      }],
    })

    await nextTick()
    await flushPromises()
    await nextTick()
    await flushPromises()

    const imageTile = wrapper.get(
      '[data-testid="chat-input-tile-image-body"]',
    )

    expect(imageTile.attributes('aria-label'))
      .toBe('Image generation is always on for this model')
    expect(wrapper.find(
      '[data-testid="chat-input-tile-image-remove"]',
    ).exists()).toBe(false)
    expect(wrapper.find('[data-testid="chat-input-tile-search"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="chat-input-tile-reasoning"]')
      .exists()).toBe(false)

    await wrapper.get('textarea').setValue('draw me a cat')
    await wrapper.get('[data-testid="send-message"]').trigger('click')
    await flushPromises()

    const putCall = fetchMock.mock.calls.find(([url, options]) => {
      return url === '/api/v1/chats/new'
        && options?.method?.toLowerCase() === 'put'
    })

    expect(putCall).toBeDefined()

    const body = putCall?.[1]?.body as {
      tools: string[]
      reasoning: string
    }

    expect(body.tools).toEqual(['image_generation'])
    expect(body.reasoning).toBe('off')
  })
})
