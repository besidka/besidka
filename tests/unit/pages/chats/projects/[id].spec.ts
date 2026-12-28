import { defineComponent, h, shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectMemoryCardResponse } from '#shared/types/project-memory.d'
import * as messagesComposable from '../../../../../app/composables/messages'
import ProjectPage from '../../../../../app/pages/chats/projects/[id].vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refreshMemoryCard: vi.fn(),
  confirm: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)

mockNuxtImport('useConfirm', () => mocks.confirm)

mockNuxtImport('useIntersectionObserver', () => vi.fn())

enableAutoUnmount(afterEach)

const memoryCard = shallowRef<ProjectMemoryCardResponse | null>(null)

mockNuxtImport('useFetch', () => {
  return vi.fn(async (url: unknown) => {
    if (typeof url === 'function' || String(url).includes('/memory')) {
      return { data: memoryCard, refresh: mocks.refreshMemoryCard }
    }

    return {
      data: shallowRef({
        memoryEnabled: true,
        memoryExtractionEnabled: true,
      }),
      refresh: vi.fn(),
    }
  })
})

const projectChats = vi.hoisted(() => ({
  pinnedAt: null as string | null,
  archivedAt: null as string | null,
  extra: {} as Record<string, unknown>,
  pinned: [] as Array<{ id: string, pinnedAt: string | null }>,
  chats: [] as Array<{ id: string, pinnedAt: string | null }>,
}))

function projectOfPage() {
  return {
    id: 'project-1',
    name: 'Project',
    memoryStatus: 'ready',
    pinnedAt: projectChats.pinnedAt,
    archivedAt: projectChats.archivedAt,
    instructions: null,
    ...projectChats.extra,
  }
}

const pageProject = shallowRef<ReturnType<typeof projectOfPage>>(
  projectOfPage(),
)

/** The page learns only from here that the project is shared. */
const hydrateAndRefresh = vi.fn(async () => {
  await Promise.resolve()
  pageProject.value = projectOfPage()
})

mockNuxtImport('useProjectChats', () => {
  return vi.fn(() => ({
    project: pageProject,
    pinned: shallowRef(projectChats.pinned),
    chats: shallowRef(projectChats.chats),
    hasMore: shallowRef(false),
    hasCachedData: shallowRef(true),
    isLoadingInitial: shallowRef(false),
    isLoadingMore: shallowRef(false),
    prime: vi.fn(),
    hydrateAndRefresh,
    loadMore: vi.fn(),
    removeChat: vi.fn(),
    renameChat: vi.fn(),
    moveChat: vi.fn(),
    setChatShared: vi.fn(),
    togglePin: vi.fn(),
    updateProject: vi.fn(),
  }))
})

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve
    reject = promiseReject
  })

  return { promise, resolve, reject }
}

function createCard(
  overrides: Partial<ProjectMemoryCardResponse> = {},
): ProjectMemoryCardResponse {
  return {
    projectId: 'project-1',
    memoryStatus: 'ready',
    memoryUpdatedAt: null,
    memoryDirtyAt: null,
    memoryProvider: null,
    memoryModel: null,
    memoryError: null,
    usesEntries: true,
    useAccountMemory: true,
    legacyMemory: null,
    autoUpdate: 'inherit',
    effectiveAutoUpdate: false,
    autoUpdateSource: 'account',
    total: 1,
    limits: {} as ProjectMemoryCardResponse['limits'],
    groups: [],
    ...overrides,
  }
}

const MemoryCardStub = defineComponent({
  name: 'ProjectsMemoryCard',
  props: [
    'card',
    'isSavingAccountMemory',
    'isSavingAutoUpdate',
    'projectId',
    'isShared',
    'canAddToProject',
  ],
  emits: [
    'add-to-project',
    'update-account-memory',
    'update-auto-update',
    'toggle',
    'refresh',
    'changed',
  ],
  setup(props, { emit }) {
    return () => h('div', {
      'data-testid': 'memory-card-stub',
      'data-use-account-memory': String(props.card?.useAccountMemory),
      'data-total': String(props.card?.total),
      'data-saving': String(props.isSavingAccountMemory),
      'data-auto-update': String(props.card?.autoUpdate),
      'data-saving-auto-update': String(props.isSavingAutoUpdate),
    }, [
      h('button', {
        'data-testid': 'emit-auto-update-on',
        'onClick': () => emit('update-auto-update', 'on'),
      }),
      h('button', {
        'data-testid': 'emit-account-off',
        'onClick': () => emit('update-account-memory', false),
      }),
      h('button', {
        'data-testid': 'emit-toggle',
        'onClick': () => emit('toggle'),
      }),
    ])
  },
})

const sharedMemory = {
  addNote: vi.fn(),
  openPicker: vi.fn(),
}

const SharedMemoryCardStub = defineComponent({
  name: 'ProjectsSharedMemoryCard',
  props: ['projectId', 'projectName', 'isShared', 'notes'],
  setup(_props, { expose }) {
    expose(sharedMemory)

    return () => h('div', { 'data-testid': 'shared-memory-card-stub' })
  },
})

async function mountPage() {
  pageProject.value = projectOfPage()

  const wrapper = await mountSuspended(ProjectPage, {
    route: '/chats/projects/project-1',
    global: {
      stubs: {
        HistoryPageShell: {
          template: '<div><slot name="toolbar" /><slot /></div>',
        },
        ProjectsMemoryCard: MemoryCardStub,
        ProjectsSharedMemoryCard: SharedMemoryCardStub,
        ProjectsInstructionsCard: true,
        ProjectsKnowledgePanel: true,
        ProjectsSharingCard: true,
        HistoryChatSections: true,
        HistoryRenameModal: true,
        ProjectsNameModal: true,
        LazyProjectsProjectPicker: true,
        ProjectsActionsDropdown: true,
        NuxtLink: true,
        Icon: true,
      },
    },
  })

  await flushPromises()

  return wrapper
}

function readCard(wrapper: Awaited<ReturnType<typeof mountPage>>) {
  const stub = wrapper.get('[data-testid="memory-card-stub"]')

  return {
    useAccountMemory: stub.attributes('data-use-account-memory'),
    total: stub.attributes('data-total'),
    saving: stub.attributes('data-saving'),
  }
}

describe('chats/projects/[id] page account memory', () => {
  beforeEach(() => {
    mocks.fetch.mockReset()
    mocks.refreshMemoryCard.mockReset()
    memoryCard.value = createCard()
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === '/api/v1/projects/project-1') {
        return { id: 'project-1', name: 'Project', instructions: null }
      }

      return createCard()
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('updates the toggle optimistically and sends the PATCH', async () => {
    const pending = createDeferred<ProjectMemoryCardResponse>()

    mocks.fetch.mockImplementation(async (url: string) => {
      return url.endsWith('/memory') ? await pending.promise : {}
    })

    const wrapper = await mountPage()

    await wrapper.get('[data-testid="emit-account-off"]').trigger('click')

    expect(readCard(wrapper)).toMatchObject({
      useAccountMemory: 'false',
      saving: 'true',
    })
    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/projects/project-1/memory',
      { method: 'PATCH', body: { useAccountMemory: false } },
    )

    pending.resolve(createCard({ useAccountMemory: false }))
    await flushPromises()

    expect(readCard(wrapper).saving).toBe('false')
  })

  it('sends the automatic update choice and shows the returned card',
    async () => {
      const pending = createDeferred<ProjectMemoryCardResponse>()

      mocks.fetch.mockImplementation(async (url: string) => {
        return url.endsWith('/memory') ? await pending.promise : {}
      })

      const wrapper = await mountPage()
      const stub = () => wrapper.get('[data-testid="memory-card-stub"]')

      await wrapper.get('[data-testid="emit-auto-update-on"]').trigger('click')

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/projects/project-1/memory',
        { method: 'PATCH', body: { autoUpdate: 'on' } },
      )
      expect(stub().attributes('data-saving-auto-update')).toBe('true')

      pending.resolve(createCard({
        autoUpdate: 'on',
        effectiveAutoUpdate: true,
        autoUpdateSource: 'project',
      }))
      await flushPromises()

      expect(stub().attributes('data-saving-auto-update')).toBe('false')
      expect(stub().attributes('data-auto-update')).toBe('on')
    })

  it('keeps the card and shows an error toast when the automatic update '
    + 'choice fails', async () => {
    const useErrorMessage = vi.spyOn(messagesComposable, 'useErrorMessage')

    mocks.fetch.mockImplementation(async (url: string) => {
      if (url.endsWith('/memory')) {
        throw new Error('Network down')
      }

      return {}
    })

    const wrapper = await mountPage()

    await wrapper.get('[data-testid="emit-auto-update-on"]').trigger('click')
    await flushPromises()

    const stub = wrapper.get('[data-testid="memory-card-stub"]')

    expect(stub.attributes('data-auto-update')).toBe('inherit')
    expect(stub.attributes('data-saving-auto-update')).toBe('false')
    expect(useErrorMessage).toHaveBeenCalledTimes(1)
  })

  it('replaces the card with the server response on success', async () => {
    mocks.fetch.mockImplementation(async (url: string) => {
      return url.endsWith('/memory')
        ? createCard({ useAccountMemory: false, total: 7 })
        : {}
    })

    const wrapper = await mountPage()

    await wrapper.get('[data-testid="emit-account-off"]').trigger('click')
    await flushPromises()

    expect(readCard(wrapper)).toMatchObject({
      useAccountMemory: 'false',
      total: '7',
      saving: 'false',
    })
  })

  it('reverts the toggle and shows an error toast on failure', async () => {
    const useErrorMessage = vi.spyOn(messagesComposable, 'useErrorMessage')

    mocks.fetch.mockImplementation(async (url: string) => {
      if (url.endsWith('/memory')) {
        throw new Error('Network down')
      }

      return {}
    })

    const wrapper = await mountPage()

    await wrapper.get('[data-testid="emit-account-off"]').trigger('click')
    await flushPromises()

    expect(readCard(wrapper)).toMatchObject({
      useAccountMemory: 'true',
      saving: 'false',
    })
    expect(useErrorMessage).toHaveBeenCalledTimes(1)
  })

  it('ignores an earlier response that lands after a newer request',
    async () => {
      const accountSave = createDeferred<ProjectMemoryCardResponse>()
      const toggle = createDeferred<ProjectMemoryCardResponse>()

      mocks.fetch.mockImplementation(
        async (url: string, options?: { body?: Record<string, unknown> }) => {
          if (!url.endsWith('/memory')) {
            return {}
          }

          return 'useAccountMemory' in (options?.body ?? {})
            ? await accountSave.promise
            : await toggle.promise
        },
      )

      const wrapper = await mountPage()

      await wrapper.get('[data-testid="emit-account-off"]').trigger('click')
      await wrapper.get('[data-testid="emit-toggle"]').trigger('click')

      toggle.resolve(createCard({
        memoryStatus: 'disabled',
        useAccountMemory: true,
        total: 9,
      }))
      await flushPromises()

      expect(readCard(wrapper)).toMatchObject({ total: '9' })

      accountSave.resolve(createCard({ useAccountMemory: false, total: 1 }))
      await flushPromises()

      expect(readCard(wrapper)).toMatchObject({
        total: '9',
        useAccountMemory: 'true',
        saving: 'false',
      })
    })

  it('does not revert over a newer card when an earlier save fails',
    async () => {
      const useErrorMessage = vi.spyOn(messagesComposable, 'useErrorMessage')
      const accountSave = createDeferred<ProjectMemoryCardResponse>()
      const toggle = createDeferred<ProjectMemoryCardResponse>()

      mocks.fetch.mockImplementation(
        async (url: string, options?: { body?: Record<string, unknown> }) => {
          if (!url.endsWith('/memory')) {
            return {}
          }

          return 'useAccountMemory' in (options?.body ?? {})
            ? await accountSave.promise
            : await toggle.promise
        },
      )

      const wrapper = await mountPage()

      await wrapper.get('[data-testid="emit-account-off"]').trigger('click')
      await wrapper.get('[data-testid="emit-toggle"]').trigger('click')

      toggle.resolve(createCard({
        memoryStatus: 'disabled',
        useAccountMemory: false,
        total: 4,
      }))
      await flushPromises()

      accountSave.reject(new Error('Network down'))
      await flushPromises()

      expect(readCard(wrapper)).toMatchObject({
        total: '4',
        useAccountMemory: 'false',
      })
      expect(useErrorMessage).toHaveBeenCalledTimes(1)
    })
})

describe('chats/projects/[id] page pin', () => {
  afterEach(() => {
    projectChats.pinned = []
    projectChats.chats = []
  })

  it.each([
    { label: 'pins an unpinned chat', id: 'chat-plain', pinned: true },
    { label: 'unpins a pinned chat', id: 'chat-pinned', pinned: false },
  ])('$label with the state it wants', async ({ id, pinned }) => {
    projectChats.pinned = [
      { id: 'chat-pinned', pinnedAt: '2026-03-11T10:00:00.000Z' },
    ]
    projectChats.chats = [{ id: 'chat-plain', pinnedAt: null }]
    memoryCard.value = createCard()
    mocks.fetch.mockReset()
    mocks.fetch.mockResolvedValue({ pinnedAt: null })

    const wrapper = await mountPage()

    wrapper
      .findComponent({ name: 'HistoryChatSections' })
      .vm.$emit('pin', id, pinned)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/chats/history/pin', {
      method: 'POST',
      body: { chatId: id, pinned },
    })
  })
})

describe('chats/projects/[id] page project actions', () => {
  afterEach(() => {
    projectChats.pinnedAt = null
    projectChats.archivedAt = null
  })

  it.each([
    { event: 'pin', column: 'pinnedAt', field: 'pinned', storedAt: null },
    {
      event: 'pin',
      column: 'pinnedAt',
      field: 'pinned',
      storedAt: '2026-03-11T10:00:00.000Z',
    },
    {
      event: 'archive',
      column: 'archivedAt',
      field: 'archived',
      storedAt: null,
    },
    {
      event: 'archive',
      column: 'archivedAt',
      field: 'archived',
      storedAt: '2026-03-11T10:00:00.000Z',
    },
  ] as const)('sends the $field state it wants when $column is $storedAt', async ({
    event,
    column,
    field,
    storedAt,
  }) => {
    projectChats[column] = storedAt
    memoryCard.value = createCard()
    mocks.fetch.mockReset()
    mocks.fetch.mockResolvedValue({ [column]: null })

    const wrapper = await mountPage()

    wrapper
      .findComponent({ name: 'ProjectsActionsDropdown' })
      .vm.$emit(event)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      `/api/v1/projects/project-1/${event}`,
      { method: 'POST', body: { [field]: !storedAt } },
    )
  })
})

describe('chats/projects/[id] page of a shared project', () => {
  const details = {
    id: 'project-1',
    name: 'Project',
    instructions: 'First',
    instructionsVersion: 3,
    instructionsUpdatedAt: '2026-12-27T10:00:00.000Z',
    instructionsUpdatedByName: 'Alice',
  }

  function shareAs(role: string) {
    projectChats.extra = {
      organizationId: 1,
      audience: 'people',
      role,
      instructions: 'First',
      instructionsVersion: 3,
    }
  }

  beforeEach(() => {
    mocks.fetch.mockReset()
    mocks.fetch.mockResolvedValue(details)
    memoryCard.value = createCard()
  })

  afterEach(() => {
    projectChats.extra = {}
  })

  it('keeps what belongs to the owner away from other people', async () => {
    shareAs('use')

    const wrapper = await mountPage()
    const instructions = wrapper
      .getComponent({ name: 'ProjectsInstructionsCard' })

    expect(wrapper.find('projects-knowledge-panel-stub').exists()).toBe(false)
    expect(wrapper.find('projects-sharing-card-stub').exists()).toBe(true)
    expect(instructions.props()).toMatchObject({
      isReadOnly: true,
      updatedByName: 'Alice',
    })
  })

  it('shows each person their own notes next to the shared memory',
    async () => {
      shareAs('use')

      const wrapper = await mountPage()
      const notes = wrapper.getComponent(MemoryCardStub)

      expect(notes.props())
        .toMatchObject({ isShared: true, canAddToProject: false })
      expect(wrapper.getComponent(SharedMemoryCardStub).props('isShared'))
        .toBe(true)
    })

  it('offers the notes of the owner after the first sharing, and adds none',
    async () => {
      const note = { id: 'note', title: 'Note', body: 'Text' }

      projectChats.extra = { organizationId: 1, audience: null, role: 'owner' }
      memoryCard.value = createCard({
        groups: [{ category: 'topics', entries: [note] }],
      } as unknown as Partial<ProjectMemoryCardResponse>)

      const wrapper = await mountPage()
      const card = wrapper.getComponent(SharedMemoryCardStub)
      const sharing = wrapper.getComponent({ name: 'ProjectsSharingCard' })

      expect(card.props()).toMatchObject({ notes: [note], isShared: false })
      sharedMemory.openPicker.mockReset()
      sharedMemory.openPicker.mockImplementation(() => {
        expect(card.props('isShared')).toBe(true)
      })
      shareAs('owner')
      sharing.vm.$emit('changed', true)
      await flushPromises()
      expect(sharedMemory.openPicker).toHaveBeenCalledTimes(1)
      sharing.vm.$emit('changed', false)
      await flushPromises()
      expect(sharedMemory.openPicker).toHaveBeenCalledTimes(1)
      wrapper.getComponent(MemoryCardStub).vm.$emit('add-to-project', note)
      expect(sharedMemory.addNote).toHaveBeenCalledWith(note)
      expect(mocks.fetch.mock.calls.some(([url]) => {
        return String(url).includes('shared-memory')
      })).toBe(false)
    })

  it('has no shared memory in a personal project', async () => {
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="shared-memory-card-stub"]').exists())
      .toBe(false)
    expect(wrapper.getComponent(MemoryCardStub).props('isShared')).toBe(false)
  })

  it('shows a newer version instead of overwriting it, then saves over it',
    async () => {
      shareAs('edit')

      const wrapper = await mountPage()
      const card = wrapper.getComponent({ name: 'ProjectsInstructionsCard' })
      const saves: unknown[] = []

      mocks.fetch.mockImplementation(async (
        url: string,
        options?: { body?: unknown },
      ) => {
        if (!url.endsWith('/instructions')) {
          return {
            ...details,
            instructions: 'Theirs',
            instructionsVersion: 4,
            instructionsUpdatedByName: 'Bob',
          }
        }

        saves.push(options?.body)

        if (saves.length > 1) {
          return { instructions: 'Mine', instructionsVersion: 5 }
        }

        throw Object.assign(new Error('Changed'), {
          data: {
            message: 'Changed',
            code: 'project-instructions-changed',
            data: { code: 'project-instructions-changed' },
          },
        })
      })

      card.vm.$emit('update:modelValue', 'Mine')
      await flushPromises()
      card.vm.$emit('save')
      await flushPromises()

      expect(card.props('conflict')).toEqual({
        instructions: 'Theirs',
        version: 4,
        updatedByName: 'Bob',
      })
      expect(card.props('modelValue')).toBe('Mine')

      card.vm.$emit('keepMine')
      await flushPromises()

      expect(saves).toEqual([
        { instructions: 'Mine', version: 3 },
        { instructions: 'Mine', version: 4 },
      ])
      expect(card.props('conflict')).toBeNull()
    })
})
