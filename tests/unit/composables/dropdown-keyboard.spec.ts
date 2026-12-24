import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { useDropdownKeyboard } from '../../../app/composables/dropdown-keyboard'

enableAutoUnmount(afterEach)

const Menu = defineComponent({
  setup() {
    const dropdown = useTemplateRef<HTMLDetailsElement>('dropdown')

    useDropdownKeyboard(dropdown)
  },
  template: `
    <div>
      <details ref="dropdown" class="dropdown">
        <summary data-testid="trigger">Open</summary>
        <div class="dropdown-content">
          <button type="button" data-testid="first">First</button>
          <button type="button" data-testid="second">Second</button>
        </div>
      </details>
      <button type="button" data-testid="outside">Outside</button>
    </div>
  `,
})

async function openMenu() {
  const wrapper = await mountSuspended(Menu, { attachTo: document.body })
  const details = wrapper.get('details').element as HTMLDetailsElement

  function get(id: string): HTMLElement {
    return wrapper.get<HTMLElement>(`[data-testid="${id}"]`).element
  }

  details.open = true

  return { details, get }
}

function press(element: HTMLElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  })

  element.dispatchEvent(event)

  return event
}

function loseFocus(element: HTMLElement, relatedTarget: HTMLElement | null) {
  element.dispatchEvent(
    new FocusEvent('focusout', { bubbles: true, relatedTarget }),
  )
}

function pressPointer(element: HTMLElement): MouseEvent {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })

  element.dispatchEvent(event)

  return event
}

function waitForFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

describe('useDropdownKeyboard', () => {
  it('closes on Esc and puts focus back on the trigger', async () => {
    const { details, get } = await openMenu()

    get('second').focus()

    const event = press(get('second'), 'Escape')

    expect(details.open).toBe(false)
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(get('trigger'))
  })

  it('leaves Esc to others while the menu is closed', async () => {
    const { details, get } = await openMenu()

    details.open = false

    expect(press(get('trigger'), 'Escape').defaultPrevented).toBe(false)
  })

  it('leaves Esc to an item that already used it', async () => {
    const { details, get } = await openMenu()

    get('first').addEventListener('keydown', (event) => {
      event.preventDefault()
    })
    press(get('first'), 'Escape')

    expect(details.open).toBe(true)
  })

  it('closes when Tab ends outside and the browser names no target',
    async () => {
      const { details, get } = await openMenu()

      get('second').focus()
      press(get('second'), 'Tab')
      get('second').blur()
      await waitForFrame()

      expect(details.open).toBe(false)
    })

  it('stays open when Tab ends on another item', async () => {
    const { details, get } = await openMenu()

    get('first').focus()
    press(get('first'), 'Tab')
    get('second').focus()
    await waitForFrame()

    expect(details.open).toBe(true)
  })

  it('closes when focus moves to an element outside', async () => {
    const { details, get } = await openMenu()

    loseFocus(get('first'), get('outside'))

    expect(details.open).toBe(false)
  })

  it('stays open when focus moves inside or to another window', async () => {
    const { details, get } = await openMenu()

    loseFocus(get('trigger'), get('first'))
    loseFocus(get('first'), null)

    expect(details.open).toBe(true)
  })

  it('keeps focus in place when an item is pressed', async () => {
    const { get } = await openMenu()

    expect(pressPointer(get('first')).defaultPrevented).toBe(true)
    expect(pressPointer(get('trigger')).defaultPrevented).toBe(false)
  })
})
