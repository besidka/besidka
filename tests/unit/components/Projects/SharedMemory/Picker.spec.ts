import type { MemoryEntry } from '#shared/types/memory.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import Picker from '../../../../../app/components/Projects/SharedMemory/Picker.client.vue'

const mocks = vi.hoisted(() => ({ addEntries: vi.fn() }))

mockNuxtImport('useSuccessMessage', () => vi.fn())
mockNuxtImport('useProjectSharedMemory', () => () => ({
  sharedMemory: shallowRef({
    entries: [{ id: 'shared', title: 'Third', body: 'Text of third' }],
  }),
  isPending: shallowRef(false),
  addEntries: mocks.addEntries,
}))

enableAutoUnmount(afterEach)

const notes = ['First', 'Second', 'Third'].map((title) => {
  return {
    id: title.toLowerCase(),
    title,
    body: `Text of ${title.toLowerCase()}\n`,
    description: 'Private description',
  }
}) as MemoryEntry[]

async function mountPicker() {
  const wrapper = await mountSuspended(Picker, {
    props: {
      projectId: 'project-1', projectName: 'Launch', notes, open: false,
    },
    global: { stubs: { Teleport: true } },
  })

  await wrapper.setProps({ open: true })
  await flushPromises()

  return wrapper
}

describe('Projects/SharedMemory/Picker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.addEntries.mockResolvedValue(null)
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

  it('shows the whole text and chooses nothing by itself', async () => {
    const wrapper = await mountPicker()
    const boxes = wrapper.findAll<HTMLInputElement>('input[type="checkbox"]')

    expect(wrapper.text()).toContain('Text of first')
    expect(boxes.map(box => box.element.checked))
      .toEqual([false, false, false])
    expect(wrapper.get('[data-testid="shared-memory-picker-add"]').classes())
      .toContain('btn-disabled')
  })

  it('adds a copy of what the person chose', async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="shared-memory-picker-note-second"]')
      .setValue(true)
    await wrapper.get('[data-testid="shared-memory-picker-add"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.addEntries)
      .toHaveBeenCalledWith([{ title: 'Second', body: 'Text of second' }])
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])
  })

  it('does not offer a note that is there already', async () => {
    const wrapper = await mountPicker()

    expect(wrapper.get('[data-testid="shared-memory-picker-note-third"]')
      .attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Already in project memory')
  })

  it('adds nothing when the person keeps the notes private', async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="shared-memory-picker-note-first"]')
      .setValue(true)
    await wrapper.get('[data-testid="shared-memory-picker-skip"]')
      .trigger('click')

    expect(mocks.addEntries).not.toHaveBeenCalled()
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])
  })
})
