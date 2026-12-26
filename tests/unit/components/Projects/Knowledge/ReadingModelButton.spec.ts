import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import ReadingModelButton from '../../../../../app/components/Projects/Knowledge/ReadingModelButton.vue'
import { createKnowledgeReadingModel } from '../../../../setup/helpers/knowledge-ui-fixtures'

const mocks = vi.hoisted(() => ({
  prepareOpen: vi.fn(),
  emitSelect: null as null | ((payload: unknown) => void),
  panelProps: null as null | Record<string, unknown>,
}))

const PanelStub = defineComponent({
  props: {
    selectedModelId: { type: String, default: null },
    selectedGatewayId: { type: String, default: null },
  },
  emits: ['select', 'close'],
  setup(props, { emit, expose }) {
    mocks.panelProps = props
    mocks.emitSelect = payload => emit('select', payload)
    expose({ prepareOpen: mocks.prepareOpen })

    return () => h('div', { 'data-testid': 'panel-stub' })
  },
})

enableAutoUnmount(afterEach)

async function mountButton() {
  return await mountSuspended(ReadingModelButton, {
    props: { model: createKnowledgeReadingModel() },
    global: {
      stubs: { Teleport: true, ChatInputModelsTriggerPanel: PanelStub },
    },
  })
}

describe('Projects/Knowledge/ReadingModelButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.setAttribute('open', '')
    })
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    })
  })

  it('opens the picker with the current model and hands over the choice',
    async () => {
      const wrapper = await mountButton()

      expect(wrapper.find('[data-testid="panel-stub"]').exists()).toBe(false)

      await wrapper.get('[data-testid="knowledge-reading-model"]')
        .trigger('click')
      await flushPromises()

      expect(mocks.prepareOpen).toHaveBeenCalledOnce()
      expect(mocks.panelProps).toMatchObject({
        selectedModelId: 'vision-model',
      })

      mocks.emitSelect?.({ modelId: 'other', gatewayId: null })
      mocks.emitSelect?.({ modelId: 'v/m', gatewayId: 'openrouter' })
      await flushPromises()

      expect(wrapper.emitted('select')).toEqual([
        [{ source: 'provider', modelId: 'other' }],
        [{ source: 'gateway', gatewayId: 'openrouter', modelId: 'v/m' }],
      ])
      expect(HTMLDialogElement.prototype.close).toHaveBeenCalled()
    })
})
