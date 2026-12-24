import { defineComponent, shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '#shared/types/projects.d'
import ProjectsPage from '../../../app/pages/chats/projects/index.vue'

const { useProjectsMock } = vi.hoisted(() => ({ useProjectsMock: vi.fn() }))

// The page reads the composable as an auto-import, so a global stub misses it.
mockNuxtImport('useProjects', () => useProjectsMock)

describe('projects index page', () => {
  const showArchived = shallowRef<boolean>(false)
  const search = shallowRef<string>('')
  const sortBy = shallowRef<'activity' | 'name'>('activity')
  const hydrateAndRefresh = vi.fn(async () => undefined)
  const projects = shallowRef<Project[]>([])
  const pinned = shallowRef<Project[]>([])
  const togglePin = vi.fn()
  const toggleArchive = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useSeoMeta', vi.fn())
    vi.stubGlobal('navigateTo', vi.fn())
    vi.stubGlobal('useConfirm', vi.fn(async () => false))
    useProjectsMock.mockImplementation(() => ({
      projects,
      pinned,
      search,
      sortBy,
      showArchived,
      isLoadingInitial: shallowRef(false),
      isSearching: shallowRef(false),
      isCreating: shallowRef(false),
      hasCachedData: shallowRef(true),
      prime: vi.fn(),
      hydrateAndRefresh,
      createProject: vi.fn(),
      renameProject: vi.fn(),
      togglePin,
      toggleArchive,
      deleteProject: vi.fn(),
    }))
  })

  afterEach(() => {
    showArchived.value = false
    search.value = ''
    sortBy.value = 'activity'
    projects.value = []
    pinned.value = []
    togglePin.mockReset()
    toggleArchive.mockReset()
    vi.unstubAllGlobals()
  })

  it('uses radio tabs for active and archived project views', async () => {
    const projectNameModalStub = defineComponent({
      name: 'ProjectsNameModal',
      methods: {
        openCreate() {},
        openRename() {},
        close() {},
      },
      template: '<div />',
    })
    const wrapper = await mountSuspended(ProjectsPage, {
      global: {
        stubs: {
          HistoryPageShell: {
            template: `
              <div>
                <slot name="toolbar" />
                <slot name="secondary-tabs" />
                <slot />
              </div>
            `,
          },
          ProjectsNameModal: projectNameModalStub,
          UiSearchInput: {
            template: '<input />',
          },
          ProjectsActionsDropdown: true,
          Icon: true,
        },
      },
    })

    const radios = wrapper.findAll('input[type="radio"][name="project_visibility"]')

    expect(radios).toHaveLength(2)
    expect(radios[0]?.attributes('aria-label')).toBe('Active')
    expect(radios[0]?.element.checked).toBe(true)
    expect(radios[1]?.attributes('aria-label')).toBe('Archived')
    expect(radios[1]?.element.checked).toBe(false)

    expect(wrapper.get('[role="radiogroup"]')
      .attributes('aria-label')).toBe('Project visibility')
  })

  it('asks for the state of the pressed row when a project is listed twice',
    async () => {
      const project = {
        id: 'project-1',
        name: 'Inbox',
        pinnedAt: null,
        archivedAt: null,
      } as Project

      pinned.value = [{ ...project, pinnedAt: '2026-03-10T10:00:00.000Z' }]
      projects.value = [project]

      const wrapper = await mountSuspended(ProjectsPage, {
        global: {
          stubs: {
            HistoryPageShell: { template: '<div><slot /></div>' },
            ProjectsNameModal: true,
            UiSearchInput: true,
            ProjectsActionsDropdown: true,
            Icon: true,
          },
        },
      })
      const menus = wrapper.findAllComponents({
        name: 'ProjectsActionsDropdown',
      })

      expect(menus).toHaveLength(2)

      menus[0]!.vm.$emit('pin')
      menus[1]!.vm.$emit('pin')
      menus[1]!.vm.$emit('archive')

      expect(togglePin.mock.calls).toEqual([
        ['project-1', false],
        ['project-1', true],
      ])
      expect(toggleArchive.mock.calls).toEqual([['project-1', true]])
    })
})
