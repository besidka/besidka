import type { DefaultModelTask } from '#shared/utils/default-models'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatInputModelsTriggerPickerModal } from '#components'
import Card from '../../../../../app/components/Admin/DefaultModel/Card.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('withAdminStepUp', () => (change: () => unknown) => change())

async function mountCard(task: DefaultModelTask, modelId: string | null) {
  return await mountSuspended(Card, {
    props: { task, modelId },
    global: { stubs: { ChatInputModelsTriggerPickerModal: true } },
  })
}

function read(wrapper: VueWrapper, task: DefaultModelTask, part: string) {
  return wrapper.find(`[data-testid="admin-default-model-${task}-${part}"]`)
}

describe('AdminDefaultModelCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({ isChanged: true })
  })

  it('names the built-in default and has nothing to reset', async () => {
    const wrapper = await mountCard('chat', null)

    expect(read(wrapper, 'chat', 'trigger').text())
      .toMatch(/^Built-in default: .+/)
    expect(read(wrapper, 'chat', 'reset').exists()).toBe(false)
    expect(read(wrapper, 'chat', 'warning').exists()).toBe(false)
  })

  it('saves the model that the picker returns', async () => {
    const wrapper = await mountCard('chat', null)
    const picker = wrapper.getComponent(ChatInputModelsTriggerPickerModal)

    expect(picker.props('isCatalogOnly')).toBe(true)

    picker.vm.$emit('select', { modelId: 'claude-haiku-5-5', gatewayId: null })
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/default-models/chat',
      { method: 'PUT', body: { modelId: 'claude-haiku-5-5' } },
    )
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('says what people without a key for the provider get', async () => {
    const wrapper = await mountCard('chat', 'claude-haiku-5-5')

    expect(read(wrapper, 'chat', 'hint').text())
      .toContain('People without a key for Anthropic')
  })

  it('resets a task to the built-in default', async () => {
    const wrapper = await mountCard('background', 'claude-haiku-5-5')

    await read(wrapper, 'background', 'reset').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/default-models/background',
      { method: 'PUT', body: { modelId: null } },
    )
  })

  it.each(['dictation', 'voice-chat', 'read-aloud'] as const)(
    'picks a %s model from a list by provider',
    async (task) => {
      const wrapper = await mountCard(task, null)
      const select = read(wrapper, task, 'select')
      const option = select.get<HTMLOptionElement>('optgroup option')
      const modelId = option.element.value

      await (select as ReturnType<typeof wrapper.find<HTMLSelectElement>>)
        .setValue(modelId)
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        `/api/v1/admin/default-models/${task}`,
        { method: 'PUT', body: { modelId } },
      )
    },
  )

  it('keeps the saved model on the screen when saving fails', async () => {
    mocks.fetch.mockRejectedValue(new Error('No'))

    const wrapper = await mountCard('voice-chat', null)
    const select = wrapper.get<HTMLSelectElement>('select')

    await select.setValue(
      wrapper.get<HTMLOptionElement>('optgroup option').element.value,
    )
    await flushPromises()

    expect(select.element.value).toBe('')
    expect(mocks.error).toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('warns about a model that left the catalog', async () => {
    const wrapper = await mountCard('dictation', 'gone-model')

    expect(read(wrapper, 'dictation', 'warning').text())
      .toContain('gone-model is not in the catalog any more')
    expect(read(wrapper, 'dictation', 'reset').exists()).toBe(true)
  })
})
