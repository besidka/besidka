import { defineComponent, shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProjectsPage from '../../../app/pages/chats/projects/index.vue'

const state = {
  showArchived: shallowRef<boolean>(false),
  search: shallowRef<string>(''),
  sortBy: shallowRef<'activity' | 'name'>('activity'),
  projects: shallowRef<Record<string, unknown>[]>([]),
  pinned: shallowRef<Record<string, unknown>[]>([]),
  togglePin: vi.fn(),
  toggleArchive: vi.fn(),
}

mockNuxtImport('useProjects', () => {
  return () => ({
    projects: state.projects,
    pinned: state.pinned,
    search: state.search,
    sortBy: state.sortBy,
    showArchived: state.showArchived,
    isLoadingInitial: shallowRef(false),
    isSearching: shallowRef(false),
    isCreating: shallowRef(false),
    hasCachedData: shallowRef(true),
    prime: vi.fn(),
    hydrateAndRefresh: vi.fn(async () => undefined),
    createProject: vi.fn(),
    renameProject: vi.fn(),
    togglePin: state.togglePin,
    toggleArchive: state.toggleArchive,
    deleteProject: vi.fn(),
  })
})

describe('projects index page', () => {
  beforeEach(() => {
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useSeoMeta', vi.fn())
    vi.stubGlobal('navigateTo', vi.fn())
    vi.stubGlobal('useConfirm', vi.fn(async () => false))
  })

  afterEach(() => {
    state.showArchived.value = false
    state.search.value = ''
    state.sortBy.value = 'activity'
    state.projects.value = []
    state.pinned.value = []
    state.togglePin.mockReset()
    state.toggleArchive.mockReset()
    vi.unstubAllGlobals()
  })

  async function mountPage() {
    const projectNameModalStub = defineComponent({
      name: 'ProjectsNameModal',
      methods: {
        openCreate() {},
        openRename() {},
        close() {},
      },
      template: '<div />',
    })

    return await mountSuspended(ProjectsPage, {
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
  }

  it('uses radio tabs for active and archived project views', async () => {
    const wrapper = await mountPage()
    const radios = wrapper.findAll('input[type="radio"][name="project_visibility"]')

    expect(radios).toHaveLength(2)
    expect(radios[0]?.attributes('aria-label')).toBe('Active')
    expect(radios[0]?.element.checked).toBe(true)
    expect(radios[1]?.attributes('aria-label')).toBe('Archived')
    expect(radios[1]?.element.checked).toBe(false)

    expect(wrapper.get('[role="radiogroup"]')
      .attributes('aria-label')).toBe('Project visibility')
  })

  it('opens a project with Enter on its card, not on its menu', async () => {
    state.projects.value = [{
      id: 'project-1',
      name: 'Project 1',
      pinnedAt: null,
      archivedAt: null,
      activityAt: '2026-12-01T08:00:00.000Z',
      createdAt: '2026-12-01T08:00:00.000Z',
    }]

    const wrapper = await mountPage()
    const card = wrapper.get('[aria-label="Open project Project 1"]')
    const menu = wrapper.get('projects-actions-dropdown-stub')

    function pressEnter(element: Element): KeyboardEvent {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      })

      element.dispatchEvent(event)

      return event
    }

    expect(pressEnter(menu.element).defaultPrevented).toBe(false)
    expect(pressEnter(card.element).defaultPrevented).toBe(true)
  })

  it('asks for the state of the pressed row when a project is listed twice',
    async () => {
      const project = {
        id: 'project-1',
        name: 'Inbox',
        pinnedAt: null,
        archivedAt: null,
        activityAt: '2026-12-01T08:00:00.000Z',
        createdAt: '2026-12-01T08:00:00.000Z',
      }

      state.pinned.value = [
        { ...project, pinnedAt: '2026-12-02T08:00:00.000Z' },
      ]
      state.projects.value = [project]

      const wrapper = await mountPage()
      const menus = wrapper.findAllComponents({
        name: 'ProjectsActionsDropdown',
      })

      expect(menus).toHaveLength(2)

      menus[0]!.vm.$emit('pin')
      menus[1]!.vm.$emit('pin')
      menus[1]!.vm.$emit('archive')

      expect(state.togglePin.mock.calls).toEqual([
        ['project-1', false],
        ['project-1', true],
      ])
      expect(state.toggleArchive.mock.calls).toEqual([['project-1', true]])
    })
})
