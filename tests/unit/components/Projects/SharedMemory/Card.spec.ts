import type { MemoryEntry } from '#shared/types/memory.d'
import type {
  SharedMemoryEntry,
  SharedMemoryPayload,
} from '#shared/types/project-shared-memory.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import Card from '../../../../../app/components/Projects/SharedMemory/Card.vue'

const mocks = vi.hoisted(() => ({
  deleteEntry: vi.fn(),
  refresh: vi.fn(),
  errorMessage: vi.fn(),
  successMessage: vi.fn(),
}))
const payload = shallowRef<SharedMemoryPayload | null>(null)
const status = shallowRef<string>('success')

mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('useSuccessMessage', () => mocks.successMessage)
mockNuxtImport('useProjectSharedMemory', () => () => ({
  sharedMemory: payload,
  status,
  isPending: shallowRef(false),
  refresh: mocks.refresh,
  deleteEntry: mocks.deleteEntry,
}))

enableAutoUnmount(afterEach)

const CountdownStub = {
  props: ['text', 'actionText', 'disabled'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

function modalStub(testId: string) {
  return {
    props: ['open', 'entry', 'initialValues', 'notes'],
    template: `<div data-testid="${testId}" :data-open="String(open)"
      :data-entry="entry ? entry.id : ''"
      :data-title="initialValues ? initialValues.title : ''"
      :data-notes="notes ? notes.length : ''" />`,
  }
}

const EditorStub = modalStub('editor')
const PickerStub = modalStub('picker')

function entryOf(overrides: Partial<SharedMemoryEntry> = {}) {
  return {
    id: 'one',
    title: 'Release day',
    body: 'We release on Thursdays.',
    addedByName: 'Bob',
    isAddedByYou: false,
    addedAt: '2026-12-01T10:00:00.000Z',
    editedByName: null,
    editedAt: null,
    canDelete: false,
    ...overrides,
  }
}

function payloadOf(
  overrides: Partial<SharedMemoryPayload> = {},
): SharedMemoryPayload {
  return {
    entries: [entryOf()],
    usedChars: 1035,
    canAdd: true,
    canEdit: true,
    isShared: true,
    isOff: false,
    ...overrides,
  }
}

const note = { id: 'note', title: 'My note', body: 'Text' } as MemoryEntry

async function mountCard(
  value: SharedMemoryPayload | null,
  props: { isShared?: boolean, notes?: MemoryEntry[] } = {},
) {
  payload.value = value

  return await mountSuspended(Card, {
    props: {
      projectId: 'project-1',
      projectName: 'Launch',
      isShared: true,
      notes: [],
      ...props,
    },
    global: {
      stubs: {
        UiCountdownButton: CountdownStub,
        LazyProjectsSharedMemoryEditor: EditorStub,
        ProjectsSharedMemoryEditor: EditorStub,
        LazyProjectsSharedMemoryPicker: PickerStub,
        ProjectsSharedMemoryPicker: PickerStub,
      },
    },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Projects/SharedMemory/Card', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    status.value = 'success'
  })

  it('shows who added an entry and who changed it', async () => {
    const wrapper = await mountCard(payloadOf({
      entries: [
        entryOf(),
        entryOf({ id: 'two', isAddedByYou: true, canDelete: true }),
        entryOf({
          id: 'three',
          addedByName: null,
          editedByName: 'Carol',
          editedAt: '2026-12-02T10:00:00.000Z',
        }),
      ],
    }))
    const authors = wrapper.findAll(byId('shared-memory-entry-author'))
      .map(author => author.text().replace(/\s+/g, ' '))

    expect(authors[0]).toContain('Added by Bob,')
    expect(authors[0]).not.toContain('Edited')
    expect(authors[1]).toContain('Added by you,')
    expect(authors[2]).toContain('Added by a former member,')
    expect(authors[2]).toContain('Edited by Carol,')
    expect(wrapper.get(byId('shared-memory-usage')).text())
      .toBe('3 of 100 entries, 1,035 of 20,000 characters')
  })

  it('offers a person with Can use only to delete what they added',
    async () => {
      const wrapper = await mountCard(payloadOf({
        canAdd: false,
        canEdit: false,
        entries: [entryOf(), entryOf({ id: 'two', canDelete: true })],
      }), { notes: [note] })

      expect(wrapper.find(byId('shared-memory-add')).exists()).toBe(false)
      expect(wrapper.find(byId('shared-memory-add-notes')).exists())
        .toBe(false)
      expect(wrapper.find(byId('shared-memory-entry-edit')).exists())
        .toBe(false)
      expect(wrapper.findAll(byId('shared-memory-entry-delete')))
        .toHaveLength(1)
    })

  it('deletes an entry and says when it failed', async () => {
    const wrapper = await mountCard(payloadOf({
      entries: [entryOf({ canDelete: true })],
    }))

    mocks.deleteEntry.mockResolvedValueOnce(null)
    await wrapper.get(byId('shared-memory-entry-delete')).trigger('click')
    await flushPromises()
    expect(mocks.deleteEntry).toHaveBeenCalledWith('one')
    expect(mocks.successMessage).toHaveBeenCalledTimes(1)

    mocks.deleteEntry.mockResolvedValueOnce({ message: 'No', why: 'Because' })
    await wrapper.get(byId('shared-memory-entry-delete')).trigger('click')
    await flushPromises()
    expect(mocks.errorMessage).toHaveBeenCalledWith('No', 'Because')
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('opens the form empty, with an entry and with a note', async () => {
    const wrapper = await mountCard(payloadOf(), { notes: [note] })
    const editor = () => wrapper.get(byId('editor')).attributes()

    await wrapper.get(byId('shared-memory-add')).trigger('click')
    expect(editor()).toMatchObject({
      'data-open': 'true', 'data-entry': '', 'data-title': '',
    })
    await wrapper.get(byId('shared-memory-entry-edit')).trigger('click')
    expect(editor()).toMatchObject({ 'data-entry': 'one', 'data-title': '' })

    const exposed = wrapper.vm as unknown as {
      addNote: (note: MemoryEntry) => void
      openPicker: () => void
    }

    exposed.addNote(note)
    await flushPromises()
    expect(editor()).toMatchObject({
      'data-entry': '', 'data-title': 'My note',
    })
    await wrapper.get(byId('shared-memory-add-notes')).trigger('click')
    expect(wrapper.get(byId('picker')).attributes())
      .toMatchObject({ 'data-open': 'true', 'data-notes': '1' })
  })

  it('takes nothing new while the organization has memory off', async () => {
    const wrapper = await mountCard(payloadOf({
      isOff: true, entries: [entryOf({ canDelete: true })],
    }), { notes: [note] })

    expect(wrapper.get(byId('shared-memory-hint')).text())
      .toMatch(/turned off in this organization.*You can still delete them/)
    expect(wrapper.find(byId('shared-memory-add')).exists()).toBe(false)
    expect(wrapper.find(byId('shared-memory-entry-edit')).exists()).toBe(false)
    expect(wrapper.find(byId('shared-memory-entry-delete')).exists())
      .toBe(true)
  })

  it('does not promise a delete to a person who cannot delete', async () => {
    const wrapper = await mountCard(payloadOf({
      isOff: true, canEdit: false, entries: [entryOf({ canDelete: false })],
    }))

    expect(wrapper.get(byId('shared-memory-hint')).text())
      .not.toContain('delete')
  })

  it('is not there for a private project, unless something is left in it',
    async () => {
      const empty = await mountCard(
        payloadOf({ entries: [], isShared: false, canAdd: false }),
        { isShared: false },
      )

      expect(empty.find(byId('shared-memory-card')).exists()).toBe(false)

      const left = await mountCard(
        payloadOf({ isShared: false, canAdd: false }),
        { isShared: false },
      )

      expect(left.get(byId('shared-memory-hint')).text())
        .toContain('while the project was shared')
      expect(left.find(byId('shared-memory-add')).exists()).toBe(false)
    })

  it('loads the list again when the project becomes shared', async () => {
    const wrapper = await mountCard(payloadOf(), { isShared: false })

    await wrapper.setProps({ isShared: true })
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('offers to try again after a failure', async () => {
    status.value = 'error'

    const wrapper = await mountCard(null)

    expect(wrapper.find(byId('shared-memory-skeleton')).exists()).toBe(false)
    await wrapper.get('[role="alert"] button').trigger('click')
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })
})
