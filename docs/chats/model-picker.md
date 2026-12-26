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

`Panel.vue` also runs inside a modal, `ModelsTrigger/PickerModal.vue`, for a
model that is not the model of the chat: the memory settings
(`Profile/Memory/ModelPicker.client.vue`) and the reading of scans
(`Projects/Knowledge/ReadingModelButton.vue`). Every sheet difference sits behind
its `layout` prop (`'popover' | 'sheet'`, default `'popover'`), so that modal
and the desktop dropdown render exactly as before.

## Which model is selected

`useUserModel()` (`app/composables/model.ts`) is the only source. The model is
one global preference (`model` in the preference storage), and an open chat can
override it:

- `app/pages/chats/[slug].vue` calls `useOpenChatModel()`. The chat opens with
  the model of its last reply, read from the usage saved with that reply
  (`app/utils/last-reply-model.ts`). The global preference is not written, so
  `/chats/new` still starts with the user's own last pick (BES-636).
- A pick in an open chat writes the preference and is kept for that chat until
  the page reloads.
- A retired model gives its successor (`replacedBy`), if there is one.
- No override: a chat whose newest message is an unanswered question or a
  stopped reply without usage, a retired model without a successor, a model
  that left the catalog, a deep research model (a follow-up must not start a
  paid research), and a model whose provider or gateway has no saved key.
- An older reply never decides. An unanswered question is sent again on load,
  so the model of an older reply would charge a model the user has left.
- A pick that was not sent is lost for that chat on a reload, but stays in the
  global preference. Keeping picks for each chat on the device needs a new
  storage key, and every key is listed in the cookie policy.
- A chat that was answered through a gateway opens with that gateway and
  model, because the user chose them for that chat.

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
  is therefore hidden (`display: none`, see "Opening fast" below) while
  `showModal()` runs, so the dialog holds only the header and the skeleton,
  and the box is focused explicitly right after it. The sheet spec emulates
  the iOS behavior with a `showModal` stub that focuses the first visible,
  non-inert link or field. (Until BES-613 the panel was made `inert` and
  released in the same call, which restyled the whole list twice.)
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

The scroll fades of the results list, the provider rail and the gateway's
provider rail are installed only for the sheet layout: each passes
`useScrollEdgeFade` a getter that returns `null` in the popover, so the popover never gets the
scroll listener, the per-child `ResizeObserver` or the subtree
`MutationObserver` (the model list is large and churns on every search
keystroke). The bottom gateway rail holds three buttons and does not change
while searching, so it fades in both layouts: at 1440 px its last gateway
does not fit either.

### Low windows (popover)

The popover is at most `60dvh` high. In the chat a window lower than 40rem gets
more: `ModelsTrigger.vue` sets `--models-popover-height`, up to 24rem or the
room above the trigger, so a phone held sideways still shows at least one model
under the voice tabs. The panel and the skeleton read the variable; the memory
settings dialog does not set it and keeps `60dvh`.

The list and its vertical rail shrink and scroll, so neither runs under the
gateway row in a low window (BES-745). The 14rem minimum for a short list is a
zero-width strut on the row that holds them (`POPOVER_BODY_CLASS` in
`Panel.vue`). Do not put a `min-height` on the list itself: it cannot shrink
then. Both rails scroll, so their hints are `v-tooltip`, because a scroll
container cuts the daisyUI CSS tooltip.

### Voice filter

The Voice chip at the start of the gateway row (only with a voice key, see
`docs/chats/voice-input.md`) is a filter over the views the picker already
has, not a view of its own (owner, BES-609). It replaces chat models with
voice input models and keeps everything else:

- In the provider view the provider rail stays, with only the providers that
  have voice models and their voice counts (`modelCounts` on
  `ProviderRail.vue`). There is no "Automatic" row (removed in BES-629):
  the chosen model is marked, or no row while none can be used.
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

**Dictation and Voice chat (BES-712).** The two jobs need different models, so
the voice filter has a switch under its banner (`models-picker-voice-kind`).
It shows only while the `voice-chat` feature is active for the user; without
it the filter lists dictation models as before.

- Dictation lists the speech-to-text models. Voice chat lists the live models
  of `VOICE_CHAT_MODELS` (`VoiceChatModelList.vue`). Both use the same rails,
  counts, gateways and search, which read `VoicePickerEntry`.
- Each kind keeps its own choice: `voiceInput.model` and `voiceChat.model`.
  Changing one never changes the other.
- Choosing a live model does not close the picker. Its row opens the voice
  choice: Female or Male, then the voices of that provider with a sample. The
  same component is in Preferences (`Settings/VoiceChatVoice.vue`).
- Live models have no favorites, because the list is short.
- The switch keeps its last position until the page is loaded again. It starts
  on Dictation when the picker opens directly on voice models. When only voice
  chats can be used, the filter starts there and shows no switch.
- The highlight follows the model in use, because the list stays open after a
  choice, and Enter in the search field chooses the highlighted row.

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

## Opening fast (BES-613)

The model list is the expensive part of the picker: about 85 rows with their
badges and icons, close to 3,000 elements. In December 2026 a phone needed
seconds to open it, and the tap felt lost, so people tapped again and closed
it. No request runs on open in provider mode (the direct catalog is in the
page; a gateway catalog loads only when its tab is open), so the time went to
style and layout. Measured on the long-lived preview with a 390 px phone
viewport and the CPU slowed four times, the browser restyled every row three
times per open: in `showModal()`, again when the old `inert` was removed, and
again when the edge fade read `scrollTop` in a scroll event while styles were
dirty. Reopening was as slow as the first open.

What keeps it fast now:

- **Skeleton first.** `ModelsTrigger.vue` shows the popover or the sheet at
  once with `ModelsTrigger/Skeleton.vue` (search field, provider rail, rows
  and the gateway footer in the same places as the real panel), waits until
  that frame has painted (two animation frames), and only then mounts or
  shows the panel. The sheet hides its mounted panel (`v-show`) on every
  open until `showModal()` has run; the popover keeps its panel mounted after
  the first open and shows it straight away.
- **One restyle per open.** No `inert` round trip, and `useScrollEdgeFade`
  measures scroll events and DOM mutations in the next animation frame
  instead of forcing a layout from inside them. Resize observer callbacks
  still measure at once, because they run after layout.
- **Rows outside the viewport are skipped on touch screens.** Every model
  row (`ModelItem.vue`, `GatewayModelItem.vue`) carries `models-picker-row`,
  which sets `content-visibility: auto` under `@media (hover: none)`. Paint
  containment clips a row to its box, for painting and for hit testing, so
  it would cut the CSS tooltips under the badges and the 48x48 tap area
  (`hitslop`) of the Info button at the row edge. Two guards keep that off
  the rows a user can see or tap:
  - `useNearViewportRows` (`app/composables/near-viewport-rows.ts`, used by
    `Panel.vue`) watches the rows with an intersection observer on the
    results list (half a list height of margin above and below) and marks
    the rows inside that area with `data-near-viewport`; marked rows get
    `content-visibility: visible`. Only rows far out of view stay skipped.
  - `contain-intrinsic-size` is the real row height on touch screens
    (3.75rem for the two-line phone rows, 3rem from the `xs` breakpoint,
    where rows are `pointer-coarse:min-h-12`), so the list height and
    `scrollIntoView()` of the selected model are right before the far rows
    have rendered. `Panel.vue` also scrolls to the selected model once more
    in the next animation frame after it opens. On open the selected row is
    centered in the list (only the list scrolls), clear of the bottom edge
    fade.
- **Every open shows the selected model.** Before BES-613 only the first open
  did: the reset on each later open assigned a new empty capability filter
  list, which fired the filter watcher and moved the highlight (and the
  scroll) to the first model. The reset now leaves an empty list alone. A
  selected model whose provider has no key cannot take the highlight, so the
  highlight starts at the first model a user can pick, but the list still
  scrolls to the selected row.

  Devices that can hover keep plain rows; they were fast anyway. A new row
  component in the picker should carry the class too, and a change to the
  row height must change `contain-intrinsic-size` in `main.css`.
- **Both row buttons have a 48x48 tap area.** Info and the favorite star
  (`ModelItem.vue`, `GatewayModelItem.vue`) both carry `hitslop` and sit side
  by side. On touch screens (`pointer-coarse`) they are 33.6 px with `gap-4`,
  so the two areas never overlap, and rows are at least 48 px tall, so the
  areas of neighboring rows do not overlap either. With a mouse they keep
  `btn-xs` and `gap-1`: a wider gap cut twice as many model names at
  1440 px, and `docs/ui/touch-targets.md` asks for the extra room on touch.
  There the slop keeps its 48 px height but only the button's width
  (`pointer-fine:before:min-w-0`), so a click on the edge of Info never
  lands on the star.
  The star's hint is a `v-tooltip`, because the daisyUI `tooltip` class uses
  the same `::before` as `hitslop`.
- **Fewer icon requests on the first open.** The picker's `lucide` icons
  (capability chips, rail, filter and legacy toggles) are in the
  `icon.clientBundle` list in `nuxt.config.ts`, so the list does not fetch
  them from `/api/_nuxt_icon` after it renders. Add a new picker icon there.
  The logos of the providers with a key guide are in the list too, because
  the landing footer shows them (BES-735). The other vendor logos
  (`simple-icons`) still load in one parallel request. A client bundle entry
  from a set that is not installed breaks the whole bundle template
  (`NUXT_B1001`), so install its `@iconify-json/<prefix>` package first.
- **Gateway catalogs stay lazy.** `/api/v1/gateways/<id>/models` (1.4 to 2.1 s,
  200 to 270 KB) is fetched only when the user opens that gateway, and shows
  skeleton rows (`ModelsTrigger/SkeletonRows.vue`) while it loads.
- **The skeleton has the real sizes.** Its field, buttons and row actions
  use the same `--size-field` multiples as daisyUI's `input-sm`, `btn-sm`
  and `btn-xs` (and `*7` for the row actions on touch screens), and its
  rows copy the layout of `ModelItem.vue` (two lines on phones, the action
  gaps and `pointer-coarse:min-h-12`), so nothing jumps when the
  list replaces it. Change both when a row or the header changes.

Result with the same settings, on a local production build: the sheet with
the skeleton is on screen 150 to 190 ms after the tap (before: 600 to
1,180 ms to anything at all); the list follows at 580 to 700 ms on the first
open and 240 to 340 ms on later opens, and a reopen restyles 150 to 550
elements instead of about 2,300 to 2,950.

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

Voice rows (`VoiceModelList.vue`) use the same row and action classes as the
chat and gateway rows above, so all three lists have one row height. The
provider and vendor chips in the sheet (`btn-sm`, 38 px) carry `hitslop`.
Their class is computed, so `scripts/small-button-hitslop.mjs` does not see
them; the rail specs assert it.

## Tests

- `tests/unit/components/ChatInput/ModelsTrigger.sheet.spec.ts`: sheet
  chrome, no search focus, inline filters, every close path, the cancel
  unwinding, the breakpoint flip, the keyboard lift.
- `tests/unit/components/ChatInput/ModelsTrigger/FilterSection.spec.ts` and
  the `sheet layout` blocks in the Panel and rail specs.
- `tests/unit/composables/open-chat-model.spec.ts` and
  `tests/unit/utils/last-reply-model.spec.ts`: the model an open chat starts
  with.
- `tests/e2e/chat/models-picker.spec.ts`: dropdown at 1280 px, sheet at
  375 px (filters, search, Escape, close button, backdrop, model pick).
