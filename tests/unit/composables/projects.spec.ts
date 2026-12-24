import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { effectScope, type EffectScope } from 'vue'
import { useProjects } from '../../../app/composables/projects'
import {
  createProject,
  createProjectsResponse,
} from '../../setup/helpers/history-fixtures'
import {
  installMockNuxtState,
  resetMockNuxtState,
} from '../../setup/helpers/nuxt-state'

function flushPromises() {
  return Promise.resolve()
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })

  return {
    promise,
    resolve,
  }
}

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
}))

mockNuxtImport('$fetch', () => fetchMock)

const scopes: EffectScope[] = []

function createProjectsComposable() {
  const scope = effectScope()
  const projects = scope.run(() => useProjects())

  scopes.push(scope)

  if (!projects) {
    throw new Error('Failed to create projects composable')
  }

  return projects
}

describe('useProjects', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    vi.setSystemTime(new Date('2026-03-11T10:00:00.000Z'))
    resetMockNuxtState()
    installMockNuxtState()
    fetchMock.mockReset()
  })

  afterEach(() => {
    scopes.splice(0).forEach((scope) => {
      scope.stop()
    })
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('hydrates cached projects immediately and refreshes in the background', async () => {
    const cachedProject = createProject({
      id: 'project-cached',
      name: 'Cached project',
    })
    const freshProject = createProject({
      id: 'project-fresh',
      name: 'Fresh project',
    })
    const deferred = createDeferred<ReturnType<typeof createProjectsResponse>>()
    fetchMock.mockImplementation(() => deferred.promise)

    const firstProjects = createProjectsComposable()
    firstProjects.prime(createProjectsResponse({ projects: [cachedProject] }))

    const secondProjects = createProjectsComposable()
    const refreshPromise = secondProjects.hydrateAndRefresh()

    expect(secondProjects.projects.value).toEqual([cachedProject])
    expect(secondProjects.isRefreshing.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/projects', {
      query: { sortBy: 'activity' },
    })

    deferred.resolve(createProjectsResponse({ projects: [freshProject] }))
    await refreshPromise

    expect(secondProjects.projects.value).toEqual([freshProject])
  })

  it('creates, renames, pins, archives, and deletes projects', async () => {
    const project = createProject({ id: 'project-1', name: 'Inbox' })
    const createdProject = createProject({ id: 'project-2', name: 'Projects' })
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/v1/projects') {
        return Promise.resolve(createdProject)
      }

      if (url.endsWith('/pin')) {
        return Promise.resolve({ pinnedAt: '2026-03-11T10:00:00.000Z' })
      }

      if (url.endsWith('/archive')) {
        return Promise.resolve({ archivedAt: '2026-03-11T11:00:00.000Z' })
      }

      return Promise.resolve({ success: true })
    })

    const projects = createProjectsComposable()
    projects.prime(createProjectsResponse({ projects: [project] }))

    const result = await projects.createProject('Projects')

    expect(result).toEqual(createdProject)
    expect(projects.projects.value[0]?.id).toBe('project-2')

    await projects.renameProject('project-1', 'Inbox renamed')
    expect(projects.projects.value.find(project => project.id === 'project-1'))
      .toMatchObject({ name: 'Inbox renamed' })

    await projects.togglePin('project-1', true)
    expect(projects.pinned.value[0]?.id).toBe('project-1')

    await projects.toggleArchive('project-1', true)
    expect(projects.pinned.value).toHaveLength(0)

    await projects.deleteProject('project-2')
    expect(projects.projects.value.map(project => project.id)).toEqual([])
  })

  it.each([
    { label: 'pins an unpinned project', id: 'plain', pinned: true },
    { label: 'unpins a pinned project', id: 'pinned', pinned: false },
  ])('$label with the state it wants', async ({ id, pinned }) => {
    fetchMock.mockResolvedValue({ pinnedAt: null })

    const projects = createProjectsComposable()
    projects.prime(createProjectsResponse({
      projects: [createProject({ id: 'plain' })],
      pinned: [
        createProject({ id: 'pinned', pinnedAt: '2026-03-10T10:00:00.000Z' }),
      ],
    }))

    await projects.togglePin(id, pinned)

    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/projects/${id}/pin`, {
      method: 'POST',
      body: { pinned },
    })
  })

  it.each([
    { label: 'archives an active project', archivedAt: null, archived: true },
    {
      label: 'restores an archived project',
      archivedAt: '2026-03-10T10:00:00.000Z',
      archived: false,
    },
  ])('$label with the state it wants', async ({ archivedAt, archived }) => {
    fetchMock.mockResolvedValue({ archivedAt: null })

    const projects = createProjectsComposable()
    projects.prime(createProjectsResponse({
      projects: [createProject({ id: 'project-1', archivedAt })],
    }))

    await projects.toggleArchive('project-1', archived)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/projects/project-1/archive',
      { method: 'POST', body: { archived } },
    )
  })

  it('re-sorts pinned projects when pinning while sorting by name', async () => {
    const alphaProject = createProject({ id: 'project-1', name: 'Alpha' })
    const zuluProject = createProject({
      id: 'project-2',
      name: 'Zulu',
      pinnedAt: '2026-03-10T10:00:00.000Z',
    })
    fetchMock.mockImplementation((url: string, options?: {
      method?: string
    }) => {
      if (url === '/api/v1/projects' && !options?.method) {
        return Promise.resolve(createProjectsResponse({
          projects: [alphaProject],
          pinned: [zuluProject],
        }))
      }

      return Promise.resolve({ pinnedAt: '2026-03-11T10:00:00.000Z' })
    })

    const projects = createProjectsComposable()
    projects.sortBy.value = 'name'
    await flushPromises()
    await flushPromises()

    await projects.togglePin('project-1', true)

    expect(projects.projects.value).toEqual([])
    expect(projects.pinned.value.map(project => project.name)).toEqual([
      'Alpha',
      'Zulu',
    ])
  })

  it('re-sorts projects when unpinning while sorting by activity', async () => {
    const newestProject = createProject({
      id: 'project-1',
      name: 'Newest',
      activityAt: '2026-03-11T09:00:00.000Z',
    })
    const middleProject = createProject({
      id: 'project-2',
      name: 'Middle',
      activityAt: '2026-03-10T09:00:00.000Z',
    })
    const oldestPinnedProject = createProject({
      id: 'project-3',
      name: 'Oldest',
      activityAt: '2026-03-09T09:00:00.000Z',
      pinnedAt: '2026-03-11T08:00:00.000Z',
    })
    fetchMock.mockImplementation((url: string, options?: {
      method?: string
    }) => {
      if (url === '/api/v1/projects' && !options?.method) {
        return Promise.resolve(createProjectsResponse({
          projects: [newestProject, middleProject],
          pinned: [oldestPinnedProject],
        }))
      }

      return Promise.resolve({ pinnedAt: null })
    })

    const projects = createProjectsComposable()
    projects.sortBy.value = 'activity'
    await flushPromises()
    await flushPromises()

    await projects.togglePin('project-3', false)

    expect(projects.pinned.value).toEqual([])
    expect(projects.projects.value.map(project => project.id)).toEqual([
      'project-1',
      'project-2',
      'project-3',
    ])
  })

  it('does not insert a created project into a filtered view when it does not match', async () => {
    vi.useFakeTimers()

    const visibleProject = createProject({ id: 'project-1', name: 'Alpha' })
    const createdProject = createProject({ id: 'project-2', name: 'Projects' })
    fetchMock.mockImplementation((url: string, options?: {
      method?: string
    }) => {
      if (url === '/api/v1/projects' && options?.method === 'PUT') {
        return Promise.resolve(createdProject)
      }

      return Promise.resolve(createProjectsResponse({
        projects: [visibleProject],
      }))
    })

    const projects = createProjectsComposable()
    projects.search.value = 'Alpha'
    projects.prime(createProjectsResponse({ projects: [visibleProject] }))

    const result = await projects.createProject('Projects')

    expect(result).toEqual(createdProject)
    expect(projects.projects.value).toEqual([visibleProject])
  })

  it('debounces search and includes sort and archive filters in requests', async () => {
    vi.useFakeTimers()

    const activeProject = createProject({ id: 'project-active', name: 'Alpha' })
    const archivedProject = createProject({
      id: 'project-archived',
      name: 'Archive',
      archivedAt: '2026-03-01T10:00:00.000Z',
    })
    fetchMock.mockImplementation((url: string, options?: {
      query?: {
        archived?: string
        search?: string
        sortBy?: string
      }
    }) => {
      if (options?.query?.archived === 'true') {
        return Promise.resolve(createProjectsResponse({
          projects: [archivedProject],
        }))
      }

      if (options?.query?.search === 'Alpha') {
        return Promise.resolve(createProjectsResponse({
          projects: [activeProject],
        }))
      }

      return Promise.resolve(createProjectsResponse({
        projects: [activeProject],
      }))
    })

    const projects = createProjectsComposable()
    projects.sortBy.value = 'activity'
    await flushPromises()
    await flushPromises()
    await projects.hydrateAndRefresh()

    projects.search.value = 'Alpha'
    await flushPromises()
    vi.advanceTimersByTime(180)
    await flushPromises()

    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/projects', {
      query: {
        search: 'Alpha',
        sortBy: 'activity',
      },
    })

    projects.sortBy.value = 'name'
    await flushPromises()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/projects', {
      query: {
        search: 'Alpha',
        sortBy: 'name',
      },
    })

    projects.showArchived.value = true
    await projects.hydrateAndRefresh()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/projects', {
      query: {
        search: 'Alpha',
        sortBy: 'name',
        archived: 'true',
      },
    })
    expect(projects.projects.value).toEqual([archivedProject])
  })

  it('loads more projects when loadMore is called with a cursor', async () => {
    const firstProject = createProject({ id: 'project-1', name: 'First' })
    const secondProject = createProject({ id: 'project-2', name: 'Second' })
    fetchMock.mockImplementation((url: string, options?: {
      query?: { cursor?: string }
    }) => {
      if (options?.query?.cursor === 'cursor-page-2') {
        return Promise.resolve(createProjectsResponse({
          projects: [secondProject],
          nextCursor: null,
        }))
      }

      return Promise.resolve(createProjectsResponse({
        projects: [firstProject],
        nextCursor: 'cursor-page-2',
      }))
    })

    const projects = createProjectsComposable()
    projects.search.value = ''
    projects.sortBy.value = 'activity'
    projects.showArchived.value = false

    await projects.hydrateAndRefresh()

    expect(projects.projects.value).toEqual([firstProject])
    expect(projects.hasMore.value).toBe(true)

    await projects.loadMore()

    expect(projects.projects.value).toEqual([firstProject, secondProject])
    expect(projects.hasMore.value).toBe(false)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/projects', {
      query: { sortBy: 'activity', cursor: 'cursor-page-2' },
    })
  })

  it('resets cursor when filters change', async () => {
    const project = createProject({ id: 'project-1', name: 'First' })
    fetchMock.mockImplementation(() => {
      return Promise.resolve(createProjectsResponse({
        projects: [project],
        nextCursor: 'cursor-page-2',
      }))
    })

    const projects = createProjectsComposable()
    projects.search.value = ''
    projects.sortBy.value = 'activity'
    projects.showArchived.value = false

    await projects.hydrateAndRefresh()

    expect(projects.hasMore.value).toBe(true)

    projects.sortBy.value = 'name'
    await projects.hydrateAndRefresh()

    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/projects', {
      query: { sortBy: 'name' },
    })
  })
})
