# Dropdown menus

Small menus (row actions, "New", Download, the artifact actions) are a
`<details class="dropdown">` with a `<summary>` as the trigger and a
`.dropdown-content` block. The browser opens and closes `<details>` only from
its trigger, so each menu adds the rest from shared code.

| What closes the menu | Where it comes from |
|---|---|
| A press outside | `onClickOutside()` in the component |
| Esc, with focus back on the trigger | `useDropdownKeyboard()` |
| Tab, Shift+Tab or a screen reader moves focus out | `useDropdownKeyboard()` |
| Choosing an item | The component |

`useDropdownPlacement()` opens the menu upward when there is no room below, and
sets the free height of that side in `--dropdown-free-height`.

## Rules

- A new menu calls `useDropdownKeyboard(dropdownRef)`
  (`app/composables/dropdown-keyboard.ts`). Do not write `@keydown.esc`,
  `@focusout` or `@mousedown.prevent` handlers for it by hand.
- The list has the `menu-touch` utility (`app/assets/css/main.css`) next to
  `menu menu-sm`. On a touch screen each item is 48 px tall and a list that is
  higher than the free height scrolls. With a mouse nothing changes. The
  trigger has `hitslop` (`docs/ui/touch-targets.md`, BES-679).
- Esc that closed a menu is `defaultPrevented`. A page or a panel that also
  listens for Esc (clear the search, leave the selection, close the side
  panel) checks `event.defaultPrevented` first.
- A clickable card around a menu listens with `.self`
  (`@keydown.enter.self`). Without it, Enter on the trigger opens the card and
  the menu can't be opened with a keyboard (project cards, BES-677).
- Keep the trigger of a `dropdown-end` menu at the right end of its row, also
  when the row wraps (`ml-auto`). A container with `overflow: hidden`, such as
  the side panel, cuts off a menu that opens past its left edge (BES-678).

## Checking

Use full Chrome (`chromium.launch({ channel: 'chromium' })`). When focus passes
a sandboxed frame, such as the artifact preview, full Chrome sends `focusout`
without a `relatedTarget` and the headless shell of CI does not. That is why
`useDropdownKeyboard()` also checks after Tab where focus ended up (BES-356).
A `focusout` without a target alone does not close the menu, because a switch
to another window sends the same event.
