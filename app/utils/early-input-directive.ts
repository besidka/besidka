import type { ObjectDirective } from 'vue'

type FieldState = string | boolean

interface TrackedField {
  initial: FieldState
  current: FieldState
  track: () => void
}

const trackedFields = new WeakMap<HTMLInputElement, TrackedField>()

function isToggle(element: HTMLInputElement): boolean {
  return element.type === 'checkbox'
}

function readState(element: HTMLInputElement): FieldState {
  return isToggle(element) ? element.checked : element.value
}

function readInitialState(element: HTMLInputElement): FieldState {
  return isToggle(element) ? element.defaultChecked : element.defaultValue
}

function writeState(element: HTMLInputElement, state: FieldState) {
  if (readState(element) === state) {
    return
  }

  if (typeof state === 'boolean') {
    element.checked = state

    return
  }

  element.value = state
}

/**
 * Keeps what a person, the browser or a password manager put into a
 * server-rendered field before Vue took it over (BES-688).
 *
 * On hydration Vue writes the empty model over the field, except for
 * `v-model` on `type="text"`. This directive remembers the state of the field
 * until Vue has mounted it, puts it back one tick later and calls the bound
 * function, which copies the field into the model. The function is not called
 * for an untouched field or a field that was created in the browser.
 *
 * Only a hydrated element has a parent in the `created` hook. The wait for the
 * next tick makes the result independent of the order of the directives on the
 * element.
 */
export const vEarlyInput: ObjectDirective<HTMLInputElement, () => unknown> = {
  created(element) {
    if (!element.parentNode) {
      return
    }

    const field: TrackedField = {
      initial: readInitialState(element),
      current: readState(element),
      track: () => {
        field.current = readState(element)
      },
    }

    element.addEventListener('input', field.track)
    trackedFields.set(element, field)
  },
  async mounted(element, { value: syncModel }) {
    const field = trackedFields.get(element)

    if (!field) {
      return
    }

    element.removeEventListener('input', field.track)
    trackedFields.delete(element)

    if (field.current === field.initial) {
      return
    }

    await nextTick()
    writeState(element, field.current)
    syncModel()
  },
}
