# Chat input: the model picker

The model button in the chat input toolbar opens the picker. At
`min-width: 48rem` it is a dropdown above the button. Below that it is a
bottom sheet that matches the "+" tools sheet
(`docs/chats/chat-input-tools-menu.md`).

## Components

| Piece | File |
|---|---|
| Trigger, dropdown shell, bottom sheet shell | `app/components/ChatInput/ModelsTrigger.vue` |
| Search, filters, rails, list, gateway row (both shells) | `app/components/ChatInput/ModelsTrigger/Panel.vue` |
| Desktop filter dropdown | `ModelsTrigger/FilterDropdown.vue` |
| Sheet filter chips | `ModelsTrigger/FilterSection.vue` |
| Provider rail (vertical) or chip row (sheet) | `ModelsTrigger/ProviderRail.vue`, `ModelsTrigger/GatewayProviderRail.vue` |
| Gateway row | `ModelsTrigger/GatewayRail.vue` |
| Keyboard height | `app/composables/visual-viewport-inset.ts` |

`Panel.vue` also runs inside the memory settings model modal
(`Profile/Memory/ModelPicker.client.vue`). Every sheet difference sits behind
its `layout` prop (`'popover' | 'sheet'`, default `'popover'`), so that modal
and the desktop dropdown render exactly as before.

## Layout switch

Both menus call `useMediaQuery('(min-width: 48rem)')`. The query is written
out in `ModelsTrigger.vue` and `ToolsMenu.client.vue` rather than shared,
because the tools menu was being changed in parallel. Change both together,
or extract one composable, so the two menus never flip at different widths.
Crossing the breakpoint while the picker is open (rotation, a resized
window) closes it.

## The sheet

The footer's safe-area padding is the shared `--sheet-bottom-padding`
(`app/assets/css/main.css`): the safe-area inset plus `1.5rem`, plus `2rem` in
the installed PWA. The box sets `--models-sheet-bottom-padding` to it, the
gateway rail reads that property, and the keyboard lift overrides it with
`0.375rem` inline. The same value pads the tools sheet; see "Bottom space in
the sheet" in `docs/chats/chat-input-tools-menu.md`.

- A `<dialog class="modal modal-bottom">` opened with `showModal()`: focus is
  trapped, the page is inert and scroll-locked (daisyUI). The box has the
  tools sheet chrome: grab handle, a "Models" title that labels the dialog,
  a close button, `rounded-t-box rounded-b-none`.
- Its height is fixed at `85dvh`, not a max height. With a max height the
  sheet shrank from the top while a search narrowed the list, so the search
  field moved down under the finger.
- The box itself is focused on open (`autofocus` + `tabindex="-1"`), never
  the search field. Focusing the field would open the iOS keyboard over most
  of the list before the user has seen it. The dropdown keeps focusing search
  on desktop devices.
- `autofocus` alone is not enough on iOS. iOS WebKit's `showModal()` ignores
  the box's `autofocus` and focuses the first link or text field in the
  dialog (buttons are skipped), which was the search field for any user with
  keys and the "Add a key" link for a user without. Chromium and macOS
  WebKit (Playwright) honor the box, so only a real iPhone or the iOS
  Simulator shows it (reproduced on iOS 18.5 Safari, 2026-10-28). The panel
  is therefore `inert` during the render before `showModal()`, the box is
  focused explicitly right after it, and the panel is released in the same
  call. The sheet spec emulates the iOS behavior with a `showModal` stub that
  focuses the first non-inert link or field.
- Fixed header: search with the filter toggle, the inline filter chips when
  open, and the provider chip row. Only the model list scrolls
  (`overscroll-contain`, edge fades from `useScrollEdgeFade`). The gateway
  row is a fixed footer, padded for the iOS safe area, so it is always
  reachable; at 375 px its buttons scroll sideways and fade at the hidden
  edge.
- The keyboard highlight (the gray row that arrow keys and Enter act on)
  shows only while the search field has focus. Without it, a gray row next
  to the accent-colored selected row read as a second selection on touch.
  The dropdown keeps showing it.
- `dvh` follows the browser toolbars but not the on-screen keyboard. While
  the visual viewport is at least 120 px shorter than the window
  (`useVisualViewportInset`), the box is lifted by the covered height, sized
  to 85% of what stays visible, and the footer drops its safe-area padding.
  The viewport meta was not changed to `interactive-widget=resizes-content`:
  it is global and `ChatInput.client.vue` already moves itself for the
  keyboard. This lift has not been tried on a real iOS device yet.
- A pinch-zoomed page also shrinks the visual viewport, which would read as a
  keyboard of the same height. `useVisualViewportInset` therefore reports no
  inset while `visualViewport.scale` is above 1 (with a 0.01 tolerance), so
  zooming in never lifts the sheet. The cost is that a keyboard opened while
  the page is zoomed does not lift it either.
- `useVisualViewportInset` is one shared instance and reports an inset only
  while a text field (here the search input) has focus, so the sheet is
  lifted only once the search is tapped. Its internals (settle re-reads,
  WebKit bugs) are in `docs/chats/ios-keyboard.md`.

### Filters

The desktop filter is a nested `<details>` dropdown. In the sheet it would be
clipped by the scroll area, depend on hover and close on outside clicks, so
the sheet shows a toggle button instead. It opens an inline row of chips
under the search (categories, Vision only, gateway capabilities, Clear) that
pushes the list down. Chips toggle in place and the row stays open until the
toggle is tapped again, so several filters can be combined. The test ids
match the dropdown items.

### Provider rail

The vertical rail with count badges becomes one horizontal, scrollable row of
`btn-sm` chips (icon plus count, a dot for a missing key, a star for
favorites), faded at the edge that hides chips. As on desktop, it hides while
a search is active.

The sheet's scroll fades (the results list, the provider rail and the gateway
rails) are installed only for the sheet layout: each passes `useScrollEdgeFade`
a getter that returns `null` in the popover, so the popover never gets the
scroll listener, the per-child `ResizeObserver` or the subtree
`MutationObserver` (the model list is large and churns on every search
keystroke).

### Voice filter

The Voice chip at the start of the gateway row (only with a voice key, see
`docs/chats/voice-input.md`) is a filter over the views the picker already
has, not a view of its own (owner, BES-609). It replaces chat models with
voice input models and keeps everything else:

- In the provider view the provider rail stays, with only the providers that
  have voice models and their voice counts (`modelCounts` on
  `ProviderRail.vue`). "Automatic" leads the list while no rail filter or
  search is on.
- A gateway chip shows that gateway's voice models with its vendor rail,
  built from the curated voice catalog, so the gateway chat catalog is not
  fetched.
- Search, favorites and the rail work as for chat models. The category and
  capability filters hide, because they describe chat models.
- When a search in the provider view finds no voice model, the empty state
  lists the gateways that have a match, with their counts ("Found in
  gateways"). A button opens that gateway and keeps the search, so a
  gateway-only model such as Whisper is one tap away.
- Turning the filter on or off clears every other filter, like switching
  between providers and a gateway. "Chat models" in the voice banner turns
  it off and keeps the gateway. Every open starts on chat models.

Voice models are not in the chat catalog (`provider.models`): direct ones are
`transcriptionModels` and gateway ones are the static list in
`shared/utils/voice-input-gateway-models.ts`. Voice favorites are stored in
`favoriteModels` as `voice:<entry id>` (`VOICE_INPUT_FAVORITE_PREFIX`), which
the chat favorites never show, so no column or migration was needed. The rows
in `VoiceModelList.vue` match the chat rows: the price badge shows the price
per minute in a soft tooltip of its own color, and the language icon is a
capability chip with a soft tooltip.

### What closes it

Only the backdrop, the close button, Escape (or the Android back gesture) and
picking a model. All of them return focus to the model button.

- Escape and back both arrive as the dialog's `cancel` event. The panel first
  unwinds an open model detail, then the filter chips, then the search
  (`Panel.handleEscape()`), and calls `preventDefault()` only when it did
  something. Chrome makes a repeated `cancel` without new user activation
  uncancelable, so the back gesture can never be trapped.
- The window-level Escape handler and the outside-click handler only act in
  dropdown mode. Filter changes, the keyboard opening and resizes do not
  close the sheet.
- The picker and the tools menu share `useState('chat-input:open-popover')`,
  so opening one closes the other.

### Opening it from elsewhere

`ModelsTrigger.vue` listens to the `chat-input:open-model-picker` Nuxt hook
and runs the same `toggle()` as the button (nothing when it is already open),
so the dropdown or the sheet opens exactly as from a click. The connector
picker's "Choose another model" action (`docs/google.md` section 18.6) calls
it: `ChatInput.client.vue` first closes the connector dialog and waits one
tick, so that dialog's `close()` (and its focus restore) has finished before
the models sheet calls `showModal()`; the two sheets never overlap. This has
been unit tested only (no browser or iOS check).

Model details (the info button) render inline under their row, so they
scroll with the list and are never clipped.

## Tap areas on touch

Every small button in the picker carries `hitslop` (48x48), and no two slops
overlap (`docs/ui/touch-targets.md`):

- Row actions (info and star, on chat, gateway and voice rows) stay side by
  side on touch with `pointer-coarse:gap-5`: two 33.6 px buttons need at least
  14.4 px between them, and 28.8 px buttons above `xs` need 19.2 px. They
  stack only below `xs` with a fine pointer (`max-xs:pointer-fine:flex-col`).
  Stacking them on touch made every row about 110 px tall on a phone.
- Rows get `pointer-coarse:py-2`, so two rows' buttons sit at least 48 px
  apart. A chat row is about 68 px tall at 390 px.
- The provider and vendor chips in the sheet (`btn-sm`, 38 px) carry
  `hitslop`. Their class is computed, so `scripts/small-button-hitslop.mjs`
  does not see them; the rail specs assert it.

## Tests

- `tests/unit/components/ChatInput/ModelsTrigger.sheet.spec.ts`: sheet
  chrome, no search focus, inline filters, every close path, the cancel
  unwinding, the breakpoint flip, the keyboard lift.
- `tests/unit/components/ChatInput/ModelsTrigger/FilterSection.spec.ts` and
  the `sheet layout` blocks in the Panel and rail specs.
- `tests/e2e/chat/models-picker.spec.ts`: dropdown at 1280 px, sheet at
  375 px (filters, search, Escape, close button, backdrop, model pick).
