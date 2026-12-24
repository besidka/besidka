import { createSSRApp, defineComponent, h, nextTick, ref, vModelCheckbox, vModelText, withDirectives } from 'vue'
import { renderToString } from 'vue/server-renderer'
import type { App, ObjectDirective, Ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { vEarlyInput } from '../../../app/utils/early-input-directive'

type Order = 'model-first' | 'early-first'

interface FieldOptions {
  type: string
  model: Ref<string | boolean>
  sync: (element: HTMLInputElement) => void
  order?: Order
  duringHydration?: (element: HTMLInputElement) => void
}

let app: App | null = null

function createField({
  type,
  model,
  sync,
  order = 'model-first',
  duringHydration,
}: FieldOptions) {
  const vDuringHydration: ObjectDirective<HTMLInputElement> = {
    beforeMount: element => duringHydration?.(element),
  }

  return defineComponent({
    setup() {
      const element = ref<HTMLInputElement | null>(null)
      const restore = () => sync(element.value!)

      return () => {
        const isCheckbox = type === 'checkbox'
        const input = h('input', {
          'ref': element,
          type,
          'checked': isCheckbox ? model.value : undefined,
          'onUpdate:modelValue': (value: string | boolean) => {
            model.value = value
          },
        })
        const modelDirective = isCheckbox
          ? [vModelCheckbox, model.value] as const
          : [vModelText, model.value] as const
        const earlyDirective = [vEarlyInput, restore] as const

        return withDirectives(input, order === 'model-first'
          ? [[...modelDirective], [...earlyDirective], [vDuringHydration]]
          : [[...earlyDirective], [...modelDirective], [vDuringHydration]])
      }
    },
  })
}

async function renderOnServer(options: FieldOptions) {
  const root = document.createElement('div')

  root.innerHTML = await renderToString(createSSRApp(createField(options)))
  document.body.append(root)

  return { root, input: root.querySelector('input')! }
}

async function hydrate(root: HTMLElement, options: FieldOptions) {
  app = createSSRApp(createField(options))
  app.mount(root)
  await nextTick()
  await nextTick()
}

function dispatchInput(element: HTMLInputElement) {
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

function dispatchChange(element: HTMLInputElement) {
  element.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('vEarlyInput', () => {
  afterEach(() => {
    app?.unmount()
    app = null
    document.body.innerHTML = ''
  })

  for (const order of ['model-first', 'early-first'] as const) {
    for (const type of ['email', 'password', 'text']) {
      it(`keeps early text in a ${type} field (${order})`, async () => {
        const model = ref<string | boolean>('')
        const options = { type, model, order, sync: dispatchInput }
        const { root, input } = await renderOnServer(options)

        input.value = 'person@example.com'
        await hydrate(root, options)

        expect(root.querySelector('input')).toBe(input)
        expect(input.value).toBe('person@example.com')
        expect(model.value).toBe('person@example.com')
      })
    }

    it(`keeps an early checkbox change (${order})`, async () => {
      const model = ref<string | boolean>(true)
      const options = {
        type: 'checkbox',
        model,
        order,
        sync: dispatchChange,
      }
      const { root, input } = await renderOnServer(options)

      expect(input.defaultChecked).toBe(true)

      input.checked = false
      await hydrate(root, options)

      expect(input.checked).toBe(false)
      expect(model.value).toBe(false)
    })
  }

  it('keeps a character typed while Vue takes the field over', async () => {
    const model = ref<string | boolean>('')
    const options = {
      type: 'email',
      model,
      sync: dispatchInput,
      duringHydration: (element: HTMLInputElement) => {
        element.value = 'early text'
        dispatchInput(element)
      },
    }
    const { root, input } = await renderOnServer(options)

    input.value = 'early tex'
    await hydrate(root, options)

    expect(input.value).toBe('early text')
    expect(model.value).toBe('early text')
  })

  for (const order of ['model-first', 'early-first'] as const) {
    it(`puts the text back after v-model has run (${order})`, async () => {
      const sync = vi.fn()
      const model = ref<string | boolean>('')
      const options = { type: 'email', model, order, sync }
      const { root, input } = await renderOnServer(options)

      input.value = 'early'
      await hydrate(root, options)

      expect(sync).toHaveBeenCalledOnce()
      expect(input.value).toBe('early')
    })
  }

  it('leaves an untouched server-rendered field alone', async () => {
    const sync = vi.fn()
    const model = ref<string | boolean>('')
    const options = { type: 'email', model, sync }
    const { root, input } = await renderOnServer(options)

    await hydrate(root, options)

    expect(sync).not.toHaveBeenCalled()
    expect(input.value).toBe('')
  })

  it('does nothing for a field created in the browser', async () => {
    const sync = vi.fn()
    const model = ref<string | boolean>('from the model')
    const root = document.createElement('div')

    document.body.append(root)
    await hydrate(root, { type: 'email', model, sync })

    expect(sync).not.toHaveBeenCalled()
    expect(root.querySelector('input')!.value).toBe('from the model')
  })

  it('follows later model changes after it kept early text', async () => {
    const model = ref<string | boolean>('')
    const options = { type: 'email', model, sync: dispatchInput }
    const { root, input } = await renderOnServer(options)

    input.value = 'early'
    await hydrate(root, options)
    model.value = ''
    await nextTick()

    expect(input.value).toBe('')
  })
})
