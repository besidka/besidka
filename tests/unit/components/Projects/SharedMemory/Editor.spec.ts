import type { SharedMemoryEntry } from '#shared/types/project-shared-memory.d'
import type { SharedMemoryInput } from '#shared/utils/project-shared-memory'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { SHARED_MEMORY_LIMITS } from '#shared/utils/project-shared-memory'
import Editor from '../../../../../app/components/Projects/SharedMemory/Editor.client.vue'

const mocks = vi.hoisted(() => ({
  addEntries: vi.fn(),
  updateEntry: vi.fn(),
}))

mockNuxtImport('useSuccessMessage', () => vi.fn())
mockNuxtImport('useProjectSharedMemory', () => () => ({
  isPending: shallowRef(false),
  addEntries: mocks.addEntries,
  updateEntry: mocks.updateEntry,
}))

enableAutoUnmount(afterEach)

const entry: SharedMemoryEntry = {
  id: 'one',
  title: 'Release day',
  body: 'We release on Thursdays.',
  addedByName: 'Bob',
  isAddedByYou: false,
  addedAt: '2026-12-01T10:00:00.000Z',
  editedByName: null,
  editedAt: null,
  canDelete: true,
}

async function mountEditor(props: {
  entry?: SharedMemoryEntry
  initialValues?: SharedMemoryInput
  sourceChatId?: string
} = {}) {
  const wrapper = await mountSuspended(Editor, {
    props: {
      projectId: 'project-1', projectName: 'Launch', open: false, ...props,
    },
    global: { stubs: { Teleport: true } },
  })

  await wrapper.setProps({ open: true })
  await flushPromises()

  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountEditor>>

function byId<T extends Element = Element>(wrapper: Wrapper, id: string) {
  return wrapper.get<T>(`[data-testid="shared-memory-${id}"]`)
}

function isSaveDisabled(wrapper: Wrapper): boolean {
  return byId(wrapper, 'save').classes().includes('btn-disabled')
}

describe('Projects/SharedMemory/Editor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.addEntries.mockResolvedValue(null)
    mocks.updateEntry.mockResolvedValue(null)
    vi.spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(function () {
        this.setAttribute('open', '')
      })
    vi.spyOn(HTMLDialogElement.prototype, 'close')
      .mockImplementation(function () {
        this.removeAttribute('open')
        this.dispatchEvent(new Event('close'))
      })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows the text of a chat and saves nothing before the button',
    async () => {
      const wrapper = await mountEditor({
        initialValues: { title: 'From a chat', body: 'The text' },
        sourceChatId: 'chat-1',
      })

      expect(byId(wrapper, 'notice').text().replace(/\s+/g, ' '))
        .toContain('Everybody in Launch sees this text')
      expect(byId<HTMLInputElement>(wrapper, 'title-input').element.value)
        .toBe('From a chat')
      expect(byId<HTMLTextAreaElement>(wrapper, 'body-input').element.value)
        .toBe('The text')
      expect(mocks.addEntries).not.toHaveBeenCalled()

      await byId(wrapper, 'body-input').setValue(' The changed text ')
      await byId(wrapper, 'save').trigger('click')
      await flushPromises()

      expect(mocks.addEntries).toHaveBeenCalledWith(
        [{ title: 'From a chat', body: 'The changed text' }],
        'chat-1',
      )
      expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])
    })

  it('changes an entry, and only when something is different', async () => {
    const wrapper = await mountEditor({ entry })

    expect(byId(wrapper, 'heading').text()).toBe('Edit shared memory')
    expect(isSaveDisabled(wrapper)).toBe(true)

    await byId(wrapper, 'title-input').setValue('Release days')
    expect(isSaveDisabled(wrapper)).toBe(false)
    await byId(wrapper, 'save').trigger('click')
    await flushPromises()

    expect(mocks.updateEntry).toHaveBeenCalledWith('one', {
      title: 'Release days', body: entry.body,
    })
    expect(mocks.addEntries).not.toHaveBeenCalled()
  })

  it('refuses an empty and a too long text', async () => {
    const wrapper = await mountEditor()
    const { maxTitleChars, maxBodyBytes } = SHARED_MEMORY_LIMITS

    expect(isSaveDisabled(wrapper)).toBe(true)
    await byId(wrapper, 'title-input').setValue('a'.repeat(maxTitleChars))
    await byId(wrapper, 'body-input').setValue('b'.repeat(maxBodyBytes))
    expect(isSaveDisabled(wrapper)).toBe(false)
    await byId(wrapper, 'title-input').setValue('a'.repeat(maxTitleChars + 1))
    expect(isSaveDisabled(wrapper)).toBe(true)
    await byId(wrapper, 'title-input').setValue('a')
    await byId(wrapper, 'body-input').setValue('é'.repeat(maxBodyBytes))
    expect(isSaveDisabled(wrapper)).toBe(true)
    expect(byId(wrapper, 'body-input').attributes('aria-invalid'))
      .toBe('true')
  })

  it('stays open with the reason when the server refuses', async () => {
    const wrapper = await mountEditor({
      initialValues: { title: 'A', body: 'B' },
    })

    mocks.addEntries.mockResolvedValue({
      message: 'The project memory is full', why: 'Too many', fix: 'Delete one',
    })
    await byId(wrapper, 'save').trigger('click')
    await flushPromises()

    expect(byId(wrapper, 'error').text())
      .toMatch(/The project memory is full.*Too many.*Delete one/s)
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })
})
