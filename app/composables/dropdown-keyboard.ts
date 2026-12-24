import type { ShallowRef } from 'vue'

const DROPDOWN_CONTENT_SELECTOR = '.dropdown-content'

/**
 * Closes a `<details class="dropdown">` menu for people who use a keyboard or
 * a screen reader: on Esc, with focus back on the trigger, and when focus
 * leaves the menu.
 *
 * `focusout` alone can't tell that focus left. It names no `relatedTarget` when
 * the user switches to another window, where the menu must stay open, and also
 * when full Chrome passes focus through a sandboxed frame, where it must
 * close. So Tab also checks where focus ended up (BES-356).
 *
 * A press on an item must not move focus: Safari doesn't focus a pressed
 * button, so focus would leave the menu and close it before the click.
 */
export function useDropdownKeyboard(
  dropdownRef: Readonly<ShallowRef<HTMLDetailsElement | null>>,
) {
  function closeDropdown() {
    if (dropdownRef.value?.open) {
      dropdownRef.value.open = false
    }
  }

  function onEscape(event: KeyboardEvent) {
    event.preventDefault()
    event.stopPropagation()
    closeDropdown()
    dropdownRef.value?.querySelector('summary')?.focus()
  }

  function onTab() {
    requestAnimationFrame(() => {
      if (dropdownRef.value?.contains(document.activeElement)) {
        return
      }

      closeDropdown()
    })
  }

  useEventListener(dropdownRef, 'keydown', (event: KeyboardEvent) => {
    if (!dropdownRef.value?.open || event.defaultPrevented) {
      return
    }

    if (event.key === 'Escape') {
      onEscape(event)
    } else if (event.key === 'Tab') {
      onTab()
    }
  })

  useEventListener(dropdownRef, 'focusout', (event: FocusEvent) => {
    const nextTarget = event.relatedTarget

    if (
      !(nextTarget instanceof Node)
      || dropdownRef.value?.contains(nextTarget)
    ) {
      return
    }

    closeDropdown()
  })

  useEventListener(dropdownRef, 'mousedown', (event: MouseEvent) => {
    const isOnContent = event.target instanceof Element
      && !!event.target.closest(DROPDOWN_CONTENT_SELECTOR)

    if (isOnContent) {
      event.preventDefault()
    }
  })
}
