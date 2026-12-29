# Sidebar, its two cards and the search popup

Owner decision of 2026-12-29 (BES-869), after three mockups. Each place has one
job: the sidebar and its cards open pages, the search popup searches.

## The pill

`app/components/Sidebar.client.vue`. On a phone it is the bar at the bottom.

| Page | Buttons |
| --- | --- |
| Open chat (own or shared, `useChatRoute()`) | Chat panel, User, logo, Search, ⋯ |
| Every other page, signed in | Home, User, logo, Search, ⋯ |
| Signed out | Home, Sign in, theme |

- **Always symmetric (owner rule).** The logo is in the center with one or two
  buttons on each side. Three on a side are too many, and ⋯ is always last. A
  new place goes into a card, never into the pill.
- In an open chat the Chat button takes the place of Home, and Home moves to
  the ⋯ card.

## The two cards

`Sidebar/Submenu.client.vue` is the card for both, `Sidebar/MenuItem.vue` is a
row with an icon and a name. It opens on hover with a mouse and on a tap on a
phone. The rows are drawn after the first opening.

| Card | Rows | Last line |
| --- | --- | --- |
| User (`Sidebar/AuthCta.vue`) | Space (for people who have spaces), Preferences, Security, API keys, Memory, Storage, Connected apps, Organization, Labs | Theme, Push, Sign out |
| ⋯ (`Sidebar/Development.vue`) | Chat history, Projects, Artifacts, Documents, Skills, Connectors, Shared, Admin | Home (in an open chat), Pin (desktop), Cookie settings, Feedback |

- `useAppPages()` (`app/composables/app-pages.ts`) is the one list of pages for
  the cards and the search popup. A row of the ⋯ card follows the feature of
  its history tab.
- **Organization** is for owners and admins of an organization, not for plain
  members. It opens the organization of the current space or the only one the
  person manages. With several and none of them open it opens the list.
- The theme row is not there in a space that is only light or only dark.
- **Cookie settings** keeps that name, because the Cookie Policy names it, and
  it stays a visible button (`docs/cookie-consent.md`).
- A click on a row closes the card. A switch (theme, push, pin) has `keep-open`
  and leaves it open.
- The card closes 200 ms after the mouse leaves it (`HOVER_CLOSE_DELAY_MS`), so
  the mouse can cross the pill on a slant to reach the card.
- Only a mouse opens a card by hover, and a mouse click on the button keeps it
  open. A tap opens and closes it, also on a tablet with a desktop browser: a
  tap sends a hover just before its click, so hover must ignore touch there.
- The desktop pill hides behind a `clip-path` circle. The circle must reach the
  far corner of a card: see `.sidebar-clip` in `main.css` before you make a
  card wider or much higher.

## The search popup

`Search/Modal.client.vue`, opened by the Search button or ⌘K.

- With an empty field it shows the five most recent chats and no pages.
- The rows and the search field are 48 px high on a touch screen
  (`docs/ui/touch-targets.md`).
- From two letters on it shows **Pages**, **Actions**, **Chats** and
  `Find "x" in all chats`. Pages and actions appear at once, the chats come
  from the server after them, and a row the person already chose with the arrow
  keys stays chosen.
- `useSearchCommands()` (`app/composables/search-commands.ts`) holds the pages
  and actions. Every typed word must start a word of the name or of the
  `keywords`. A match in the name comes first.
- Rare actions live only here: chat tool permissions, Besidka tool permissions,
  quick settings, uploaded attachments and the inner admin pages.

## A new page

Add it to `useAppPages()`. It is then in its card and in the search popup. The
tabs of the profile (`app/layouts/profile.vue`) and of the history pages
(`History/PageShell.vue`) have their own lists: use the same name and icon.

## Tests

`tests/unit/components/Sidebar.spec.ts`, `tests/unit/components/Sidebar/`,
`tests/unit/components/Search/Modal.spec.ts`,
`tests/unit/composables/search-commands.spec.ts`,
`tests/e2e/sidebar-menus.spec.ts`.
