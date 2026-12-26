# Chat input: the "+" tools menu and setting tiles

The chat input toolbar holds only the model picker, one "+" button and send.
Everything else (files, web search, reasoning, image creation, project,
memory) lives in one menu behind "+", and any setting that differs from its
default shows as a tile at the start of the attachments row.

## Components

| Piece | File |
|---|---|
| Shell, state and all mutation logic | `app/components/ChatInput.client.vue` |
| "+" button, desktop popover, mobile bottom sheet | `app/components/ChatInput/ToolsMenu.client.vue` |
| The one section list used by both shells | `app/components/ChatInput/ToolsMenu/Content.vue` |
| Rows and controls | `ToolsMenu/Section.vue`, `ActionRow.vue`, `ActionRowWithInfo.vue` (an action row with an info button, used by Google Drive), `ToggleRow.vue`, `Segmented.vue`, `InfoButton.vue`, `InfoNote.vue`, `InlineButton.vue` |
| Animated show/hide wrapper | `ToolsMenu/Reveal.vue` |
| Reveal guard and focus rescue | `app/composables/reveal-guard.ts`, `app/composables/tools-menu-focus-rescue.ts` |
| Web search, reasoning and steps sections | `ToolsMenu/WebSearchSection.vue` (renders its own `Section`, so the price badge can sit in the section header), `ToolsMenu/ReasoningSection.vue` (the level control and its default caption only), `ToolsMenu/StepsSection.vue` (Show steps expanded and Auto-hide when done) |
| A setting tile | `app/components/ChatInput/SettingTile.vue` |
| The row that holds tiles, files and Detach all | `app/components/ChatInput/Files/Attached/Preview.client.vue` |
| Which tiles show, and their copy | `app/utils/chat-input-tiles.ts` (`buildChatInputTiles`) |
| "Add artifact" row and its picker | `ToolsMenu/Content.vue`, `app/components/ChatInput/ArtifactPicker.client.vue` (below, `docs/artifacts/attach.md`) |
| "Add skill" row and its picker | `ToolsMenu/Content.vue`, `app/components/ChatInput/SkillPicker.client.vue` (below, `docs/skills.md` section 10.5) |
| "Google Drive" row | `ToolsMenu/Content.vue`, `app/composables/chat-drive-files.ts`, `app/composables/google-picker.ts` (below, `docs/google.md` section 11) |
| Types | `app/types/chat-input-tools.d.ts` |
| Reasoning and steps icon names, shared with `/profile/preferences` | `app/utils/reasoning-icons.ts` (`getReasoningLevelIconComponent`, `REASONING_SECTION_ICON_COMPONENT`, `STEPS_SECTION_ICON`, `STEPS_EXPANDED_ICON`, `STEPS_AUTO_HIDE_ICON`) |

`ChatInput.client.vue` builds one `ChatInputToolsState` object. The menu and
the tile builder only read it; every change goes back through ChatInput's
existing handlers (`selectWebSearchProvider`, `toggleImageGeneration`, the
clamp and restore watchers), so capability gating has one owner.

## Bottom space in the sheet

Below md the sheet is docked to the screen edge, so its last row ("Project")
sits next to the rounded screen corners and the home indicator. The scroll
container pads its bottom with the shared `--sheet-bottom-padding` from
`app/assets/css/main.css` (`pb-[var(--sheet-bottom-padding)]`): the safe-area
inset plus `1.5rem`, and the inset plus `2rem` in the installed PWA
(`@media (display-mode: standalone)`), where the home indicator and the
corners eat the most. The old `max(1rem + --sab, env(safe-area-inset-bottom))`
came to about 50 px on an iPhone and left the row short of room to tap.
`--sab` is declared on `:root`, so it did resolve inside the `showModal()`
dialog (custom properties inherit from the DOM parent, not the top layer);
the value was just too small. The sheet box keeps `p-0`, so there is one
padding only, and the action rows stay `pointer-coarse:min-h-12` (48 px). The padding
lives inside the `max-h-[85dvh]` box and scrolls with the content, so the
height cap is unchanged. The popover at md+ is untouched. Every composer
sheet takes the same value: the model picker, the skill, connector, artifact
and project pickers (`sheet-safe-padding`) and the text file sheet.

## Row order: the most used rows nearest the "+"

The menu opens above the composer (a popover above "+", a bottom sheet below
md), so the rows nearest the trigger are the cheapest to reach. The order is
therefore, top to bottom: the deep-research note (research models only),
**Use memory**, Create image and Run code (the rarely used toggles), then
**Reasoning**, **Web search**, and the **Add** section last (Attach files,
Google Drive, Add artifact, Add skill, Project). It used to
run the other way, with Add on top and memory at the bottom, which put the
rows people use on every message farthest from the thumb.

**Owner rule (repeated 2026-12-06, BES-530): Add is always the last section.**
Nothing goes below it. Settings a user changes rarely go higher, next to the
picker-style sections, or out of the menu into Quick settings (below). Steps
and Image uploads moved there because the menu no longer fit a phone screen.

**The menu opens scrolled to the bottom.** With no section to show (a tap on
"+"), `focusSection(null)` sets the scroll area's `scrollTop` to its
`scrollHeight` in both shells, so Add sits under the thumb even when the list
is taller than the screen (most accounts see 500 to 620 px of rows against 330
to 390 px of room on a small phone). A keyboard open focuses the first Add row
(Attach files), which is then in view, so focus is never hidden (WCAG 2.4.11).

Dividers separate
the groups (memory/image/code, Reasoning, Web search, Add) and render only
when something visible sits on the other side, so a missing group never
leaves a double divider.

**Use memory is one compact line.** The label and the toggle, with no
description line. The description sits behind an info button next to the label
(`new-chat-memory-info`), the same pattern as the Auto row of web search: it
toggles an `InfoNote` (`new-chat-memory-note`) and pressing it never flips the
toggle. The note says "Learns from this chat and finds it in chat search.", and
when the chat is excluded from memory it says the excluded-memory helper
instead ("Besidka won't learn from this chat or find it in chat search..."), so
that text is still one tap away. Info buttons carry `aria-controls`, which the
focus logic uses to skip them, so a keyboard open on a section never lands on
an info icon.

## Shells

- At `min-width: 48rem` (`useMediaQuery`, so a narrowed desktop window gets
  the sheet too) the menu is a popover above "+": `role="dialog"`,
  `aria-modal="false"`, Escape and an outside click close it, focus returns
  to the element that opened it, and tabbing out closes it. Its max height is
  the space above "+" minus a 12 px margin, so the full menu fits a normal
  window; when it cannot, the scroll area fades at whichever edge hides rows
  (`useScrollEdgeFade`), so no row is ever cut without a fade.
- Below that it is a `<dialog class="modal modal-bottom">` opened with
  `showModal()`, which traps focus and makes the page inert. Its header
  repeats the active tiles as small chips with full text and a remove button,
  on one line that fades at the right when it overflows; with no tiles the
  chip row is not rendered, and when it appears or goes the scroll offset
  absorbs its height so the tapped control stays put. The scroll area pads
  its bottom by at least the iOS safe area.
- Clicking "+" while the popover is open closes it and focus stays on "+". The
  popover also closes when focus leaves it, but a pointer press on "+" is
  excluded from that rule: Safari does not focus a button on mouse down, so it
  hands focus to a focusable ancestor outside the menu root. Without the
  exclusion the focus-out closed the popover on pointer down and the click then
  reopened it. `tools-menu.spec.ts` runs in the opt-in WebKit project
  (`E2E_WEBKIT=1`) to cover this; Chromium never showed it. Below md the sheet
  is modal, so "+" is inert behind it and the sheet closes through its close
  button, the backdrop or Escape.
- Radios and toggles keep the menu open. Rows that open a modal (attach,
  library, generated images, project) close it first.
- The menu and the model picker share `useState('chat-input:open-popover')`,
  so opening one closes the other.
- Clicking a tile opens the menu at that tile's section, scrolls it into
  view and highlights it briefly.
- Focus depends on how the menu was opened. From the keyboard it goes to the
  first Add row (Attach files), or to the section's checked radio when a tile
  opened it. From a pointer or touch it
  goes to the panel or sheet container (`tabindex="-1"`, no outline), so no
  item looks focused after a tap.

## Tiles

Tile geometry depends on what the row holds (`variant` prop on
`ChatInput/SettingTile.vue`, computed in `Files/Attached/Preview.client.vue`
from `isSquareRow`):

- **Pill** (no file in the row and no Google link being checked): a compact
  horizontal tile, `h-10 max-w-40`, icon on the left, the caption (small) and
  value (bold) stacked to its right and truncated to one line each. A
  removable tile reserves `pr-7` and the 16 px remove button sits at the
  right, vertically centered (`right-2 top-3`), so it never covers the text.
- **Square** (any file or image attachment, completed or uploading, or the
  skeleton of a Google link that is being checked, which has the size of the
  file chip that replaces it): the file tile geometry (`size-16 rounded-box`,
  the 16 px remove button at `top-1 right-1`), so every item in the row shares
  one size.

Why: the 64 px square tiles made the chat input tall even with nothing
attached. The switch happens only when a file or a Google link is added or the
last one is removed (never while other text is typed), and the tile height
animates briefly
(`transition-[height] duration-150 motion-reduce:transition-none`). Detach all
only shows with more than one file, so a pill never sits beside it. Both
variants keep `gap-1.5`; with no tiles and no files the row is not rendered.
The row scrolls sideways (a vertical mouse wheel scrolls it too), and when
more is hidden on the right it fades out there, unless the sticky Detach all
button already marks that edge. Order and rules:

| Tile | Shown when | Remove (x) |
|---|---|---|
| Google Drive (always first; the official Drive logo, caption "Google Drive", value "Attach file" or "Attach 3 files", built by `buildGoogleLinkTile`, not a setting and not repeated in the tools menu) | a pasted or typed Google link needs the Picker; one tile for all such links, tapping opens the Picker on all of them (`docs/google.md` 12.15) | dismisses the offer for this message |
| Project | a project is attached, tapping opens the Add section | clears the project |
| Memory off (neutral gray, `lucide:book-x`) | a new chat excludes memory | turns memory back on |
| Deep research | the model is a deep research model | none |
| Image (caption "Mode", value "Image generation", like Deep research) | image generation is on or required | turns it off, none when required; a required tile (image-only models) shows a small lock badge (`isLocked`, `chat-input-tile-lock-badge`) on the icon and the title "Image generation is always on for this model", never the word "Required" |
| Web search | a provider is selected; the icon is the provider, "Auto search" plus a sparkle badge while Auto is active | turns search off (and saves Off as the new-chat default, as before) |
| Reasoning | the level differs from the effective default (below) | none, tapping opens the Reasoning section |
| Attached artifact (one per artifact, up to 3, after the settings; the kind icon, the kind as caption, the title as value, id `artifact-<id>`) | the user attached it from "Add artifact" | detaches it, tapping opens the Add section |

No tile renders until `isModelCapabilityResolved` is true, and the search and
reasoning tiles follow their sections' visibility (hidden for deep research
models and while image creation is on or required). Custom deep research on a chat
model hides only the search tile: its run uses the reasoning level (BES-733). This keeps the race-sampler
guarantee in `tests/e2e/chat/gateway-image-generation.spec.ts`.

## Attach files is the one row for files (BES-450)

"Add from library" and "Generated images" were removed from the Add section.
"Attach files" (`tools-action-attach`, hint "Upload or pick from your files",
a badge with the number of files already attached) emits `open-files-upload`,
which opens the file manager modal on its upload tab (`openFilesModal('upload')`
in `ChatInput.client.vue`; it never opened the operating system's file dialog
directly). Nothing became unreachable, but the other sources are one tab
further than before, two clicks from the row: "Select existing files" is the
modal's other top tab, and inside it the source tabs are Uploaded (the old
library), Generated by AI (the old Generated images), Projects and, with the
`google.drive` flag, Google Drive. Drag and drop and paste do not go through
the menu and are unchanged. The `open-files-select` and `open-files-generated`
events and the `tools-action-library` and `tools-action-generated` test ids no
longer exist.

## A second message while the new chat is created (BES-402)

`/chats/new` clears the composer at once and then waits for the server to
create the chat, up to 15 seconds for a deep research. What the user writes in
that time belongs to the next message, and the page must not lose it:

- A second send is refused with a notice (`isSending` of `ChatInput`), because
  the page drops a submit while the first one runs.
- When the chat opens, the text is already there (both pages read the same
  preference) and `useComposerAttachmentsHandOff()`
  (`app/composables/composer-draft.ts`) gives the new composer the files, the
  artifacts, the skill and the built-in command. `new.vue` hands over in
  `onBeforeUnmount`, so what was added during the navigation counts too.
  `[slug].vue` takes it in `onMounted` and sets the skill and the command one
  tick later: the old composer clears both in `onUnmounted`, which Vue runs
  after the mount hooks of the new page.
- When the send fails, `restoreFailedMessage()` puts the failed message in
  front of the second one: both texts, and the files and artifacts of both.
  A message carries one skill, so the skill of the failed one wins.
- An upload that still runs when the chat opens is not carried over.

## Add artifact (BES-350)

The Add section has a row, **Add artifact** ("Artifacts from your
chats", `lucide:app-window`, `tools-action-artifacts`), after "Attach files"
and "Google Drive". It shows the number of attached artifacts as a badge and opens
`ChatInput/ArtifactPicker.client.vue`, closing the menu first like the other
rows that open a modal.

- **Access gate.** The row, the tiles and the picker exist only when
  `useFeature('artifacts').active` is true and the model is not a deep
  research model. `ChatInput.client.vue` puts that single boolean into
  `ChatInputToolsState.artifacts.visible`; `Content.vue` hides the row on it
  and `buildChatInputTiles` builds no artifact tile without it. Without
  access the menu is byte for byte what it was: no row, no divider, no empty
  section, no picker component (it mounts on the first open, behind
  `v-if`) and so no request to `/api/v1/artifacts`. Losing access, or picking
  a deep research model, clears the attached artifacts. The server is the
  real gate (`docs/artifacts/attach.md`); this only hides UI.
- **Picker.** A `<dialog class="modal modal-bottom sm:modal-middle">` with
  the History → Artifacts behavior: search (300 ms debounce, 2 characters
  minimum), kind filter buttons (All, HTML, React, SVG, Mermaid, Markdown),
  rows from `HistoryArtifactRow` in `mode="picker"` (title, kind, version,
  updated date, origin chat or "Chat deleted", no actions menu, the whole row
  is the button, a taken-down artifact cannot be picked), skeletons, empty and
  no-results states, an error with Retry, and lazy loading from the same
  `GET /api/v1/artifacts` through `useArtifactLibrary` (its own fetch key
  `artifact-picker`, so the picker never shares data with the History page;
  an intersection sentinel loads the next page and a Load more button stays
  for keyboards). Filters live in memory (`useArtifactPickerFilters`), never
  in the URL, and reset each time the picker opens.
- **iOS.** Like the model picker, the dialog box is focused on open, never the
  search field (the search wrapper is `inert` for the `showModal()` call, then
  released, because iOS WebKit would focus the first text field). Desktop
  devices focus the search. The box carries `sheet-safe-padding` and a fixed
  `85dvh` height below `sm`, so the list does not jump while a search
  narrows it.
- **Pick** attaches the artifact at its current version (a second pick of the
  same artifact does nothing, a fourth shows a warning) and closes the
  picker. A sent message clears the tiles. A failed send on `/chats/new`
  restores them, like files.

## Default reasoning level

Picking a level in the menu changes only the current chat and does not
write `settings_reasoning_level`. The effective default is
`resolveInitialReasoningLevel(useUserSetting().defaultReasoningLevel,
legacy localStorage value)`, the same helper `chats/new.vue`,
`composables/chat.ts` and the Preferences page use. When nothing is saved it
resolves to the product default, Off.

- The Reasoning tile compares the level the model will actually use against
  that effective default. A model that cannot honor the default (for
  example one that cannot stop reasoning while the default is Off) therefore
  shows the tile. That is intended: it is the case where the tile tells the
  user something.
- Settings load asynchronously, so on a full page load the page seeds the
  level before the saved default is known. A brand-new chat (no messages)
  follows the default until the user picks a level for it, whether the
  default arrives before or after ChatInput mounts (the watcher is
  `immediate`; the first run only acts while the live level is still the
  unsettled seed, so a deliberate seed such as a test chat `?effort=` or an
  already-applied clamp is kept).
- The capability clamp watcher acts only on a real capability change
  (`isSameReasoningCapability`). `reasoningCapability` is rebuilt as a new
  but equal object on every preference-storage write, because the model
  selection re-reads `localStorage` through the shared `storageVersion`,
  and the settings sync writes favorites to preference storage in the same
  tick that delivers the saved default. A `defineModel` ref also reads its
  old value until the parent re-renders, so a clamp that re-ran in that
  flush clamped the stale Off and overwrote the default that had just been
  applied. The unit tests missed it because their capability ref never
  changed identity; `tests/e2e/chat/reasoning-default.spec.ts` covers the
  full load against a real build, and the matching ChatInput unit case
  swaps in an equal capability object in the same tick as the default.
- A chat that already has messages never follows the default. `useChat()`
  seeds the level from the last user message's stored `reasoning`
  (`findLastUserMessageReasoning`), falling back to the effective default
  only when there is no user message. This keeps the new-chat handoff and a
  reopened chat on the level that was actually used, since picking a level
  no longer writes `settings_reasoning_level`. Turning image generation off
  restores the level that was live when it was turned on for such a chat
  (and for a new chat once the user picked a level); only a new chat with no
  pick goes back to the default.
- `messages.reasoning` is NOT NULL DEFAULT 'off', so a chat from before the
  column existed, or one started on a model without reasoning, reopens at
  Off.
- The Reasoning section offers "Save X as default" as an inline link in a
  fixed-height caption under the level segments (see "Reasoning caption").
  Saving calls `setDefaultReasoningLevel(level)` and the tile disappears.
- "Auto-hide when done" is hidden until it can act (see "Hidden rows and
  animated reveals"). "Show steps expanded" is not in the Reasoning section any
  more (see "Steps section").
- The web search selection does not need the same guard (checked
  2026-10-27). `webSearchProviderOptions` is rebuilt as a new but equal array
  on every preference-storage write, and the tools watcher re-filters
  `tools` each time, but it only writes back an equal list, and no other
  writer to `tools` runs ahead of it in the same post flush (the page seeds
  the saved default synchronously, the restore after image generation runs
  later, and the keys lookup fails open, so an unloaded key never prunes a
  saved Brave or Exa choice). The ChatInput unit tests rebuild equal options
  in the same flush as a preference write and as a provider pick, and both
  keep the selection.

## Quick settings (BES-530)

The user's rarely changed chat settings live in a modal, not in the "+" menu:
`QuickSettings/Modal.client.vue`, opened through `useQuickSettingsModal()`
(`app/composables/quick-settings-modal.ts`) and mounted once in `app.vue`
next to the search modal.

- **Entry points.** A **Settings** button (`lucide:sliders-horizontal`,
  `chat-input-tools-quick-settings`) in the title row of the sheet and of the
  popover, so it adds no height, and a "Quick settings" row in the search
  modal's Interface group (signed in only; the Settings group stays exactly
  the `/profile` pages).
- **Opening.** The menu closes first, then one `requestAnimationFrame`
  later the modal calls `showModal()`, so the two dialogs never animate at
  once. `open({ returnFocusTo })` takes the element that gets focus back on
  close ("+" from the menu), because the dialog would otherwise return focus
  to the closed menu and drop it on the body.
- **Shell.** `modal modal-bottom md:modal-middle`: a bottom sheet below md,
  like the tools sheet, centered above. The body carries `js-tools-content`
  and calls `provideRevealGuardRoot()`, so the Steps reveal and its focus
  rescue work exactly as they did in the menu.
- **Content.** Steps (below), then Image uploads (only with image
  transforms in the plan), then an "All preferences" link to
  `/profile/preferences`. Every change saves at once, like any setting.
- **Policy.** The modal calls `useImageUploadFormat().loadPolicy()` on every
  open, so Image uploads is right on any page, not only the chat page.

### Image uploads (BES-525, BES-530)

`Settings/ImageUploads.vue`, shared by Quick settings and the Storage page
(`Profile/Storage/PolicySection.vue`), so the two never drift.

- **Presets first:** Small (800 px, WebP 80%), Balanced (1600 px, WebP 85%,
  the built-in default) and Sharp (2400 px, WebP 90%), plus Custom. A preset
  is only a name for three saved values (`getImageUploadPreset`); nothing new
  is stored, and values that match no preset show as Custom. One line says
  what the next upload becomes, for example "Up to 1600 px wide, WebP at 85%
  quality. Good for most screenshots."
- **Custom** reveals the raw controls, each with a line on what it does, so
  resizing and compression are never confused (the owner found "Maximum
  width" next to "Quality: Lossless" contradictory):
  - **File type**: WebP, PNG, JPEG or Original. PNG says "PNG adds no
    compression loss. Scaling down still removes detail."; JPEG says
    transparent areas turn white; Original keeps the file as uploaded and
    hides the other two controls.
  - **Size**: 800, 1600 or 2400 px. "Wider images are scaled down to this
    width. Smaller images are never enlarged." (`fit: 'scale-down'`).
  - **Quality** (WebP and JPEG only): 10 to 100%, step 5, saved when the
    slider is released. "Lower quality saves space but blurs small text."
- There is no per-session choice, no "Save as default" and no tile any more:
  the composer sends no `X-Image-*` headers, and the server applies the
  saved settings. The headers still work for API clients (`docs/files.md`).
- With no transform slots left, a warning line says new images are kept as
  uploaded.
- MCP is unchanged: `get_settings` and `update_settings` keep the three raw
  values; presets are UI only.

## Steps section

The collapsible block in an assistant message started as "reasoning steps" and
now lists every progress step: reasoning, web searches, skills, connector calls
and Besidka tools. It shows even when reasoning is Off, so its two settings no
longer live in the Reasoning section, where they were hidden with reasoning
Off. They have their own **Steps** section (`ToolsMenu/StepsSection.vue`),
first in Quick settings (it sat at the top of the "+" menu until BES-530):

- **Show steps expanded** is always visible.
- **Auto-hide when done** reveals (the same `Reveal` animation) only while
  Show steps expanded is on, because collapsing a block that was never opened
  does nothing.
- `/profile/preferences` has a matching **Steps** card, apart from the
  Reasoning card. There Auto-hide is always enabled, and its description says
  it applies when steps are shown expanded.

Naming: the code calls these `stepsExpanded` and `stepsAutoHide`
(`useUserSetting()`, `setStepsExpanded`, `setStepsAutoHide`, the Drizzle
properties of `user_settings`). The SQL columns are still `reasoning_expanded`
and `reasoning_auto_hide`: the schema names them explicitly, `db:generate`
produces nothing for the rename, and renaming a column would rebuild
`user_settings` (see `.claude/rules/database.md`). The
public HTTP fields (`reasoningExpanded`, `reasoningAutoHide` on
`/api/v1/profiles/settings`), the MCP `get_settings` and `update_settings`
fields and the local storage keys (`settings_reasoning_expanded`,
`settings_reasoning_auto_hide`, listed in the Cookie Policy) keep their names
for compatibility; the server and `useUserSetting` map between them.

## Design: controls appear only when they can act

A control is revealed only when it can act. Nothing in the menu is shown
disabled to explain itself, and nothing is inserted or removed instantly.
The one exception is the Run code row while Run code is Blocked (below).

### Decision (owner, 2026-10-27)

Hiding what cannot act was chosen over showing every row at all times,
because the always-visible design (disabled rows, an always-rendered "Save as
default" toggle and web search caption) was oversaturated. The remaining known
movement is the web search segments lifting when the Exa depth row or Auto
reveals on desktop, because the popover grows upward from "+". It is
mitigated by the 160 ms animation and the 400 ms reveal guard.

#### Rejected mitigations

- **Locking the panel height.** It leaves a large empty gap in the common Off
  state and still scrolls on small screens.
- **Anchoring the panel at the top instead of the bottom.** The popover opens
  upward from "+", so a top anchor would detach it from the trigger or need
  re-positioning on every reveal.
- **Inserting revealed rows above the control.** It breaks the reading order
  and the group's visual hierarchy.

### Hidden rows

| Row | Revealed when |
|---|---|
| Exa depth | Exa is the selected provider |
| Web search Auto | Auto is available and a provider is selected (search is not Off) |
| Auto-hide when done | steps are expanded (the reasoning level does not matter) |

The popover (above "+") and the mobile sheet are bottom-anchored, so any row
that is inserted pushes everything above it, including the control just
clicked, upward. The design therefore keeps the layout still where it can and
animates where it cannot.

### Run code blocked: the one disabled row (BES-639)

The owner chose an exception to the rule above for Run code (2026-12-16,
option A): when Run code is set to Blocked in Chat tool permissions, the Run
code row stays in the menu, off and disabled, instead of disappearing. A
hidden row would leave the user looking for a feature they turned on in Labs.

| Piece | What it shows |
|---|---|
| Switch | off and `disabled`, so neither a click nor the keyboard turns it on |
| Hint | "Blocked in Chat tool permissions" (`tools-code-execution-hint`) |
| Tooltip | `v-tooltip` on the row: "Run code is blocked in Chat tool permissions" (`RUN_CODE_BLOCKED_HINT`) |
| Link | an inline accent button "Open Chat tool permissions" (`code-execution-open-permissions`, `ToolsMenu/InlineButton.vue`, like the reasoning caption), which closes the menu and opens the Chat tool permissions panel |

The info button and its price note stay usable. ChatInput reads the mode
with `useRunCodePermission` (only while `code-execution` and
`tool-approvals` are active), strips `code_execution` from its tools, and the
tile builder adds no Run code tile. The server drops the tool too, so a stale
client cannot run it (`docs/chats/code-execution.md`, "Blocked turns Run code
off in chats").

### Reasoning caption

Under the reasoning segments one muted line is always rendered
(`reasoning-default-caption`, `text-xs leading-4`, `min-h-4`):

| State | Caption |
|---|---|
| level is the default | "High is your default" |
| level differs | "Your default is High · " + an inline accent button "Save Medium as default" (`reasoning-save-default-button`) |
| save in flight | "Your default is High · Saving…" (the button stays focusable but is `aria-disabled` and ignores clicks) |
| after it lands | "Medium is your default" |

Labels come from `getReasoningLevelLabel(level, isToggleMode)`, so a
toggle-mode model reads "Save On as default". The button is a real `<button>`
(`ToolsMenu/InlineButton.vue`). `setDefaultReasoningLevel` updates the server
default optimistically, so "Saving…" normally lasts a tick; a failed save
reverts the default and the offer comes back. Because the caption has a fixed height, picking
a level never inserts a row under the pointer. The line is one line at `w-80`; a very long label in a
narrow font could wrap, which would grow the caption by one line.

### Animated reveals (`Reveal`)

`ToolsMenu/Reveal.vue` wraps the rows that still come and go. It is a CSS grid
whose single row animates `0fr` to `1fr` in 160 ms (`ease-out`, off under
`motion-reduce`), with the content in a `min-h-0 overflow-hidden` child. While
closed the wrapper is `inert` and `invisible` (`visibility` is transitioned
only on close, so it stays visible for the whole collapse and flips at the
end; on open it changes at once, because a control that is still hidden can't
take focus, and the Run code confirmation focuses "Turn on"), which removes the content from the tab order and the accessibility tree.
The content stays mounted, so tests assert `data-open` / `inert` rather than
absence.

- **Focus.** `useToolsMenuFocusRescue` (`app/composables/tools-menu-focus-rescue.ts`)
  is the shared helper: when an element that holds focus is unmounted it moves
  focus to the nearest stable control, only if focus was really lost. That is
  the first checked, non-inert radio of the `[data-section]` the vanishing
  element sits in and outside it (the web search provider group when the Exa
  depth row collapses), then the switch of that section (the Run code switch
  after "Turn on" or "Not now"), then the checked radio of `.js-reasoning-level-group`
  (any checked radio as a last fallback). `ToggleRow` and the inline
  save button use it on unmount. `Reveal` calls `restoreToolsMenuFocus` with
  `force` when it closes around the focused control, because the control stays
  mounted but becomes inert.
- **Scroll fades.** `useScrollEdgeFade` observes the scroll element and its
  direct children with `ResizeObserver`. The content root changes size on
  every frame of a reveal, so the observer re-measures through the transition
  and catches the final size; no `transitionend` handler is needed.
- **Popover height.** The cap is still the space above "+" measured on open;
  revealed rows scroll inside the scroll area instead of growing the panel.

### Reveal guard

The popover grows upward from "+", so a row that appears under the segmented
control could still land under a fast second click (double-click, impatient
tap) and, for example, flip the Auto toggle.

`app/composables/reveal-guard.ts` closes that. `Content.vue` calls
`provideRevealGuardRoot()`; `ToggleRow.vue` and `Segmented.vue` call
`useRevealGuard()`. A control is guarded for `REVEAL_GUARD_DURATION_MS`
(400 ms) when either it mounts after the menu content first rendered, or the
`Reveal` it sits in opens (`provideRevealScope`, a watcher on `isOpen`, so it
keys off the reveal moment rather than the mount). Controls present and open
in the first render, which is what opening the menu renders, are never
guarded, and neither is anything rendered outside a guard root (the section
specs mount rows alone). Closing a `Reveal` drops its guard at once.

The guard exists for the pointer only, so keyboard activation is exempt: a
keyboard user cannot hit a control that moved under the pointer, and Space or
an arrow key on a just-revealed row must work at once. `useRevealGuard` returns
`shouldIgnoreActivation`, true only while guarded and when the activation is a
pointer one: a `pointerdown` was seen on the control's label since the last
`keydown`, or the click carries `detail > 0`. A guarded pointer click is
canceled with `preventDefault()` on the input, so a checkbox or radio does
not flip and no `change` follows. A stray pointer `change` is also ignored and
the DOM state is put back to the model value. `InlineButton` has no guard (it
only ignores clicks while pending), so nothing changed there.
The menu content stays mounted after the first open, so rows present on a
later open are not guarded either.

## Icons

- Memory uses `lucide:book-user` everywhere (`CHAT_MEMORY_ICON`) and
  `lucide:book-x` for memory off (`CHAT_MEMORY_EXCLUSION_ICON`). `lucide:brain`
  stays reserved for reasoning.
- Exa has no icon in the pinned collections (`docs/nuxt-icon-collections.md`
  excludes `thesvg`, and neither `simple-icons` nor `streamline-logos` has
  it), so its mark ships as `app/assets/icons/exa.svg` (`SvgoExa`) and
  `ProviderIcon` renders it for `exa`.

## Section title icons, web search icons, the price badge and segment hover

- The web search segments carry an icon before the label: `lucide:globe` for
  Built-in, the provider logo (`ProviderIcon`, Brave and Exa) for the two
  external providers, none for Off. `SegmentedOption` takes `icon` (an Iconify
  name), `providerId` or `iconComponent` (a component name such as
  `SvgoThinkLow`); the icon inherits the segment's text color, so it follows
  the checked, hover and disabled states with no extra rules.
- Every titled section header has an icon left of the title: Steps
  `lucide:list-checks` (in Quick settings), Add `lucide:plus`, Web search `lucide:search`, Reasoning `SvgoThinkHigh` (the
  icon the High level uses; it is an SVGO component, so `Section` takes both
  `icon` for an Iconify name and `iconComponent`). Only the allowed icon
  prefixes of `docs/nuxt-icon-collections.md` are used. The header is one
  `h-7 items-center` row with a right-aligned `#title-end` slot, so a
  `badge-sm` appearing in the slot never changes the row height or the menu
  height.
- The provider segments show no price and carry only a plain `title` (the
  full provider name, plus the reason when disabled). The price lives in a small
  badge in the "Web search" header (`web-search-price-badge`, a
  `badge badge-sm badge-soft badge-info` `<button>` with a `lucide:info`
  icon at size 12), shown only while a provider is selected:

  | Selected | Badge text |
  |---|---|
  | Off | no badge, no note |
  | Built-in, known rate | "$14 / 1k searches" or "$35 / 1k prompts" (unit from `resolveBuiltInSearchPrice`) |
  | Built-in, no rate | "Billed by xAI" (the billing provider, a gateway selection names the gateway); with no provider "Model's own search" |
  | Brave | "$5 / 1k searches" |
  | Exa | the rate of the selected depth, e.g. "$7 / 1k searches" |

  A missing Brave or Exa rate shows "Price info". The badge toggles
  (`aria-expanded`, `aria-controls`) an explanation note
  (`web-search-price-note`) directly under the provider segments. The note
  holds the long description ("The model's own search from Google. Your Google key pays $14 per 1,000
  searches.", "Brave Search on your Brave key. $5 per 1,000 searches.", "Exa
  on your Exa key, Auto depth. $7 per 1,000 searches."; a missing rate drops
  the price sentence). The note only renders while a provider is selected,
  and the open state survives switching between providers. The badge costs no
  height and the note only appears on request.
- `InfoButton.vue` is the info button of a row. Its tap area is 48 px wide and as
  high as the row (48 px on touch), not a plain `hitslop`: in a row with a hint
  the icon sits above the middle, so a centered area would reach into the row
  above. The row must be `relative` and the button must not be (BES-684).
- `ToggleRow.vue` names its switch in `for`. Without it a label activates the
  first button or input inside, so a press on "Use memory" opened the note and
  did not turn the switch (BES-684).
- `InfoNote.vue` is the one gray note style (`rounded-box bg-base-200 text-xs
  px-2 py-1.5`), used by the Auto explanation and the web search price note.
  The row hover background of the Auto toggle is gray too and used to merge
  with the note and with the divider below, so both notes are spaced
  (`mt-1` above the Auto note, `mb-2` below each note).
- Built-in is priced for `google`, `anthropic`, `openai` and `deepseek` only
  (`resolveBuiltInSearchPrice` in `app/utils/web-search-price.ts`). Google
  picks its rate from the model id with the same helper the server bills with
  (`shared/utils/google-search-billing-unit.ts`): Gemini 3 and later per query,
  older Gemini per grounded prompt. Any other provider, any gateway or a blank
  rate shows no price; a price is never guessed. The provider comes from
  `useChatInput().selectedModelBillingProviderId`, which is the gateway id for
  a gateway send, not the vendor behind it.
- The Exa depth segments (Lite, Auto, Deep) keep their price sub-line.
- Reasoning level segments carry the per-level think icons
  (`SvgoThinkOff|Low|Medium|High`; a toggle-mode model gets Off and the one
  level's icon on "On").
- The groups are separated by one divider each (memory and the other
  toggles, Reasoning, Web search, then Add; see "Row order"). A divider renders only
  when something above it and something below it is visible, so a missing
  group never leaves a double divider.

### Why the segments had hover dead zones

The radio input is `absolute inset-0 opacity-0` and owns the click, the cursor
and the `:hover` that paints the segment (`peer-[:hover]`). Absolutely
positioned content paints above non-positioned content, so it normally sits on
top of the visual span. But any descendant that creates a stacking context is
painted in the same layer in tree order, and the visual span comes after the
input, so it wins the hit test. The Iconify `<Icon>` (a CSS `mask-image`,
Built-in's globe and Brave's logo) and the price `<small class="opacity-80">`
both create one; Exa's inline `<svg>` does not, which is why only Exa worked.
Over those children the pointer was no longer over the input: default cursor
and no hover. The visual span and every icon and sub line are now
`pointer-events-none`, so hit testing always falls through to the input, and
the `<label>` carries `cursor-pointer` (`cursor-not-allowed` when disabled).

## Not done yet

- Keyboard shortcuts (`/` to open the menu from an empty textarea, Cmd/Ctrl+U
  to attach) are a follow-up.

## Add skill row (skills layer S-3)

The Add section ends with one row, "Add skill" (`tools-action-skills`, after
"Add artifact"), shown only when the `skills` flag is on, the user has an
enabled skill and the model is not a deep-research model. The Add section
renders for this row alone when files are not visible, so the row order is:
Attach files, Google Drive, Add artifact, Add skill, Project. The row (badge 1 while a skill is attached) emits `open-skills-picker`, which opens
`ChatInput/SkillPicker.client.vue` (a searchable dialog from eight skills,
with a "Manage skills" link) and attaches the chosen skill as the one composer
invocation. A "Skill" tile (sparkles icon) shows it; tapping the tile opens the
read-only skill preview instead of the menu. The earlier inline Skills section
was dropped. See `docs/skills.md` section 5.7 and 10.5.

### The `/` picker and the Skill tile (skills layer S-12)

The tile and the "+" menu row are the same invocation state as a typed
`/command` (`source: 'menu'` or `'text'`, `docs/skills.md` section 10.5). A
typed command that matches an enabled command puts the "Skill" tile in the
attachments row at once; its remove button deletes the token from the text when
the tile came from the text and only clears the invocation when it came from the
menu. One skill per message: a typed command replaces a menu pick, and a menu
pick replaces the tile of a typed one (that token then stays plain text). The
`/` picker itself is not part of this menu: it is `ChatInput/CommandPicker.vue`,
anchored above the composer, never a dialog or a bottom sheet (focus and the iOS
keyboard), gated on `skills.commands`, and it does not use
`chat-input:open-popover`. The "+" menu keeps listing every enabled skill, with
or without a command.

## Connectors row (connectors layer C-5)

The Add section has one more row, "Connectors" (`tools-action-connectors`,
after "Add skill"), shown whenever the `connectors` flag is on, the model can
call tools, and the send is not a deep research or image generation send. It
does not need an existing connector, so an account with none can still reach
it to add one (BES-249). The badge is the number of Manual connectors turned on
in this chat, the same number as the "Connectors" tile
(`countSelectedConnectors` in `app/utils/chat-input-tiles.ts`, one helper for
both). Besidka, Auto and Always on connectors never count, and with zero there
is no badge. It emits `open-connectors-picker`, which
opens `ChatInput/ConnectorPicker.client.vue`: a dialog with, from the top,
"Browse connectors" (only with the `connectors.registry` flag, opens the
Discover tab of `/chats/connectors?tab=discover`) and
"Manage connectors" (`/chats/connectors`), the Besidka row when that feature
is active, up to three Google rows (`ConnectorPickerGoogleRow.vue`: Google
Drive, Gmail and Google Calendar, one switch per service per chat, with the
"Off for now" state (an unchecked, plainly disabled switch, and one notice
over the group, `ConnectorPickerGoogleNotice.vue`, worded for the model's
provider: "Open API
Keys" and the paid-tier confirmation only for Gemini (and "Open API Keys" for
a gateway), and only "Choose another model" for DeepSeek, Moonshot AI and Qwen,
because their refusal is not something the API Keys page can lift. "Choose
another model" closes this dialog
and opens the model picker through the `chat-input:open-model-picker` hook;
`docs/google.md` section 18.6); outside the limit,
not in the bulk buttons, `docs/google.md` section 18; the Drive "+" hint names
this list), a toggle per connector (title, host as plain text, a `badge
badge-soft` when it is `drifted`), at most five on, and the limit hint ("A
message can use up to 5 connectors, Auto ones included": that is
`CONNECTORS_PER_SEND`. Manual connectors that are on in the chat and Always on
connectors fill it first, and the Auto connectors the model opens during the
send (`use_connector`) share what is left, `docs/connectors.md` section 6.3).
With no
connector it shows "No connectors yet" and a primary "Add a connector" link
(`/chats/connectors?add=presets`); a skeleton shows until the list has
loaded. Connectors are never listed inline in the menu.

**Connected connectors that are off (BES-249).** The picker lists every
connected (`ready` or `drifted`) connector, also one whose "Use in chats" is
off on `/chats/connectors`; without that the user had to leave the chat to
turn a new connector on. Those rows sit in a "Not turned on" group under the
enabled ones (`connector-picker-disabled-group`, `useComposerConnectors().
disabledItems`; `items` is unchanged, so the tile, the cap, the suggestion
chip and the bulk buttons only ever see enabled connectors). Each shows the
host and the mode (`connector-picker-mode-<slug>`); the heading says it is off.
The row has a toggle when the connector can be enabled under the same rules
as the detail panel and the `PATCH /api/v1/connectors/[id]` route: status
`ready`, a current consent and a reviewed tool list (`getConnectorEnableBlock`,
`tools.isBaselined`). Otherwise it has a link to
`/chats/connectors?connector=<id>` that closes the picker: "Review tools" for
a changed or never reviewed list, "Connect" for a consent or sign-in that is
not current. Turning the toggle on enables the connector for the account (not
only this chat), awaits the list refresh, and then, for a Manual connector
with room under the five-per-send cap, also selects it for this chat; Auto
and Always on connectors are available as soon as they are enabled. A
refusal from the route is shown as an error toast and the list is reloaded.
Switching it off afterwards in the picker is per chat only; turning the
connector off for the account stays on the Connectors page. The list is
reloaded every time the picker opens (`openConnectorPicker` in
`ChatInput.client.vue`), keeping the cached rows on screen, so a connector
added or changed in another tab shows up without a page reload.

The choice is per chat. On an existing chat each toggle saves at once through
`PUT /api/v1/chats/[slug]/connectors` and rolls back on failure; on
`/chats/new` it is held in client state and handed to the new chat's slug
before navigation. The send body carries `connectorIds` (only while the flag
is on and the choice is known), which the server stores as the chat's choice.
The tile "Connectors" shows while any is on: with exactly one on its value is
that connector's title (cut by the tile's own truncation), with two or more it
is the count; Besidka tools never count toward it. Its remove button turns
them all off. With two or more selectable connectors the picker also has
"Turn all on" and "Turn all off" (`planTurnAllOn` in
`app/composables/composer-connectors.ts`): all on keeps what is already on,
then adds the rest in list order up to the five-per-send cap, and a notice
("5 of 7 are on. At most 5 can be on at once.") says so when some stayed off;
each button is disabled when it cannot change anything or while a save is
running. Hiding the row (image mode, a model without tool calling) does
not clear the choice. See `docs/connectors.md` section 6.1.

### Tool mode and the "Turn it on?" chip (C-15)

Each connector row in the picker shows its tool mode after the host
("mcp.notion.com · Auto" or "· Always on", `connector-picker-mode-<slug>`).
The mode is set on `/chats/connectors`, never in the picker: Auto lists the
connector's tools in the tool index for the model to load, Always on sends
them with every message as far as they fit (`docs/connectors.md` section
6.2).

Above the composer, next to the approval chip, `ChatInput/ConnectorSuggestion`
asks "Notion is off in this chat. Turn it on?" with Turn on and Not now when
the text the user is typing, or the message they just sent, names a connector
that is on in the app but off in this chat (`findMentionedConnector` in
`app/utils/connector-mention.ts`: whole words, the title of at least 3
characters, the host or its main label). It waits until the library and the
chat's stored choice have loaded, and shows only while the Connectors row
could show. Turn on calls the picker's own toggle, so the per-chat save and
the five-connector cap apply (at the cap the button is disabled with a hint).
Not now hides it for the page in component state; there is no storage key and
no Cookie Policy row. Model output and tool results never trigger it, and
neither does prefilled text: while the message holds a `chat-input:prefill`
text (an artifact error, an earlier prompt), the chip stays hidden, even
after edits, until the message is cleared or sent.

## Google Drive row (Picker child, G-4)

The Add section has one more row, "Google Drive" (`tools-action-google-drive`,
the Google Drive logo, `GOOGLE_DRIVE_ICON` (a `google-brand:` icon, unfaded
through `isMulticolorBrandIcon`), unfaded because a brand mark
takes no opacity, right after "Attach files" and before "Add artifact"),
shown while
the `google.drive` flag is active for the user (enabled and opted in, so
granted and switched on; `useFeature('google.drive').active`) and the model
takes files (`state.googleDrive.visible`, which needs `state.files.visible`;
a deep-research model takes no files and so has no row). It shows whether or
not Google is connected yet: pressing it then offers the connection (below).
Nobody else sees it. The hint is
the attach-time label "Saves a copy in your Besidka files", and a
badge shows how many files are being copied. The row is one line that opens
Google's Picker through `attachFromDrive` in `ChatInput.client.vue`; picked
files are never listed inline. It emits `open-google-drive` and closes the menu
first, like every other row.

The row is `ToolsMenu/ActionRowWithInfo.vue`: the same one-row height as its
neighbors (`min-h-9`, `pointer-coarse:min-h-12`) with a click-to-open info button
after the title (`tools-action-google-drive-info`, the `lucide:info` icon at
size 14, `aria-label` "About Google Drive in chats", `aria-expanded`,
`aria-controls`) that toggles an `InfoNote` under the row
(`tools-action-google-drive-note`, `GOOGLE_DRIVE_TOOLS_HINT`), exactly the
pattern of Use memory. Opening the note scrolls it into view (`block:
'nearest'`, smooth unless `prefers-reduced-motion`), because at about
1280x860 the popover is as tall as the viewport and the note otherwise opens
below its bottom fade; the Use memory, Web search and Run code notes keep
their own open state and do not scroll yet. There is no always-visible
paragraph: it was three
lines of text that pushed the menu out of the viewport. `ActionRow` is a
`<button>`, so the info control cannot nest in it. The row button holds only
the title and stretches over the whole row (`after:absolute after:inset-0`),
while the info button sits above the stretch (`relative z-10`) and pressing
it never starts the Picker or closes the menu (the stock `ActionRow` stays as
it was for every other row). The row button is `tools-action-google-drive-open`;
`tools-action-google-drive` is the wrapper. A small spinner shows on the row
(`tools-action-google-drive-pending`, `state.googleDrive.checking`) when the
status check of the Picker takes over 300 ms.

Not connected, or needing re-authorization: one confirm dialog with one
sentence and a button to the Google tab of API Keys, shown at once after
Besidka's own status route (`GET /api/v1/google/connections`) answered, with
no request to Google and no token request. The Google script loads only when
the row is pressed and that route says the connection is active, and the
token is requested after the script (`docs/google.md` section 12.1). Picked copies
appear as chips with the Drive icon, with progress while copying and a reason
when a file fails (`ChatInput/Files/Attached/Preview.client.vue`). While a
pick or a copy runs the send button is disabled with the reason "Google Drive
files are still being copied". Details in `docs/google.md`, section 12.

## Add key links in Web search

When Brave or Exa has no key, the Web search section lists one "Add a Brave
key" / "Add an Exa key" link per missing key under the provider control
(`web-search-add-key-list`, only rendered when at least one link exists, so
the section spacing is unchanged otherwise). The list starts `mt-2` below the
control, and each link is a full-row tap target with the same minimum height
as an action row (`min-h-9`, `pointer-coarse:min-h-12`), the same text size, icon and
arrow, and a hover background.

## Project row

The Project row ("Project" in a new chat, "Move to project" in an existing
one, the project name or "None" as the value, a chevron, `tools-project`) is
the last row of the Add section, after "Add skill". It no longer has a section
of its own, so there is no `project` entry in `ToolsSection`. The Add section
renders for this row alone (`state.project.visible`), the same way it does for
the skill row, and the Project tile opens the menu at the Add section. The row
emits `open-project-picker` and closes the menu first.
