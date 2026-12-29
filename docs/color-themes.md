# Color themes: plan

A stage of `docs/stable-version-plan.md`. The owner asked for it on 2026-12-27
with low priority, to be done before the first stable version. The build started
early, on the same day and in parallel with the organizations stage, because it
depends on nothing. The state of each step is in section 6. The tickets are BES-835 to BES-841 in the Linear project "First
stable version" (P-BES-5), milestone "2a. Color themes".

Besidka is pink in light mode and dark cherry in dark mode. The plan lets a
person choose other colors, and lets an organization set its own.

## 1. Decisions

- **Ready-made themes first, own colors second.** There are fourteen
  ready-made themes with today's look among them (section 4). The owner asked for
  at least ten on 2026-12-27.
- **Own colors come only from the Tailwind palette:** all 17 accent colors and
  9 grays. There is no field for a hex value.
- **A person picks a color, not a shade.** Besidka picks the shade for each
  role, so text and buttons stay readable in light and dark.
- **Red and rose are accents too (BES-872).** They were left out at first,
  because they look like the delete button and the error color. On 2026-12-29 the
  owner decided that people choose for themselves. In light mode both take a
  darker shade than the error color. Status colors never change with the theme.
- **Today's look stays the default** and does not change by a pixel.
- **The account holds the choice.** The browser keeps only a copy for the first
  paint of public pages.
- **An organization's theme works in its space and its admin area.** The
  personal space and public pages keep the person's own theme.
- **Members may use their own colors by default.** The organization can switch
  that off.
- **An organization can allow only light or only dark.** Then the switcher is
  hidden everywhere in that space.

## 2. What did not follow the theme before the build

Most of the app already reads variables such as `--color-accent` and
`--color-base-100`. The rest:

| Place | Today | Work |
|---|---|---|
| Page background and gradient, `main.css` | Fixed pink values, light and dark | Small, BES-835 |
| Table head and stripes, raised tooltip, `main.css` | `pink-100`, `pink-950`, `stone-600` | Small, BES-835 |
| Glow behind the cursor, `CursorGlow.client.vue` | Three pink values | Small, BES-835 |
| Skeletons | Already variables, with fixed gray values | Small, BES-835 |
| Chart series, `diagram-theme.css` | `pink-300` in dark mode, the other series are tied to status colors | Small, BES-835 and BES-836 |
| Loading bar at the top of the page, `app.vue` | The green and blue of Nuxt | Small, BES-836 |
| Browser bar color, `app.config.ts`, `theme-toggle.ts` | Repeats the page color | Small, BES-838 |
| Tab icon, `favicon.svg`, `favicon-dark.svg` | Fixed colors in the file | Small, BES-838 |
| Artifacts, `packages/artifacts-protocol` | Another address, gets only "light" or "dark" | Medium, BES-838 |
| Background of an exported diagram | Fixed | Small, BES-838 |

Follows the theme with no work: the logo in the app, buttons, cards, inputs,
diagrams apart from the first dark series, toasts.

Stays as it is on purpose:

- **Brand:** emails, the share image, home page pictures and videos, and the
  icon of the installed app, which the system copies once.
- **Meaning:** stars, status colors, model capability chips, provider logos.
- **Neutral:** code highlighting, black overlays, the video player.
- **Own colors:** exported PDF, Word and PowerPoint files.

### 2.1 Tokens for the places above

BES-835 gave each of them a token in the two theme blocks of `main.css`, next to
the daisyUI ones. Components read them as `bg-(--color-page)` or
`var(--color-page)`.

| Token | Used for |
|---|---|
| `--color-page`, `--color-page-dimmed` | Page background. The dimmed one is light mode on a system in dark mode, where iOS needs a darker bar color |
| `--color-page-from`, `-via`, `-to` | The page gradient |
| `--color-glow-inner`, `-middle`, `-outer` | The glow behind the cursor |
| `--color-table-head`, `--color-table-stripe` | Tables in chats and guides |
| `--color-tooltip-raised` | Tooltips on dark surfaces, dark mode only |
| `--color-logo-disabled` | The logo button on the new chat page |
| `--color-chart-1` to `--color-chart-8` | Chart series |

`tests/unit/scripts/fixed-colors.spec.ts` fails when a palette shade
(`pink-100`), a hex value or a color function with numbers appears in `app/`
outside these blocks and the generated file (section 4.4). Colors that carry a
meaning are listed with a reason in `scripts/fixed-colors.mjs`. A new token also
needs a line in `workers/artifacts-runtime/scripts/theme.mjs`, which fails on a
token it does not know.

## 3. First test, 2026-12-27

Question: do classes with a fixed look, such as `bg-base-100/10`, gradients and
skeletons, follow a color that changes while the page is open?

The hardcoded colors were replaced with variables in a throwaway copy, built
with `pnpm run build` and opened in the local Workers runtime. The colors were
then changed on `<html>` in a real browser. Nothing of it was merged.

| Check | Result |
|---|---|
| `bg-base-100/10`, `bg-accent/10`, `text-base-content/70` in the production CSS | Compiled to `color-mix()` over the variable, so they follow it |
| Home, sign-in, chat, new chat, API keys, Preferences, in light and dark at 1440 px, four themes | Pink elements went from 42 to 303 on a page to 3. All 3 are the cursor glow |
| Skeletons, glass cards, switches, badges, the page gradient | Follow the theme |
| Chat at 390 px | Follows the theme |
| Contrast of 17 accents with 9 grays in both modes, 306 combinations | All reach the target when the shade is picked for each accent |
| The same with one shade for all | Light orange, amber, yellow, lime and green fail |
| Size of the CSS with every combination | 17.5 KB, 2.9 KB after gzip |

**Found on the way:** with a sky, emerald or amber accent the first chart series
is close to another series, so two slices of a pie look the same. Section 4.3
has the answer.

**Not checked:** an iPhone and artifacts with other colors.

## 4. The ready-made themes

| Theme | Accent | Gray | Looks like |
|---|---|---|---|
| Besidka | `pink` | `stone` | Today's look, the default, unchanged |
| Orchid | `fuchsia` | `mauve` | Bright pink-purple |
| Grape | `purple` | `zinc` | Purple |
| Indigo | `indigo` | `slate` | Blue-violet, the darkest page in dark mode |
| Ocean | `blue` | `slate` | Classic blue |
| Sky | `sky` | `gray` | Light blue |
| Lagoon | `cyan` | `mist` | Turquoise |
| Forest | `emerald` | `zinc` | Green |
| Meadow | `lime` | `olive` | Yellow-green |
| Honey | `amber` | `stone` | Brown in light mode, gold in dark mode |
| Orange | `orange` | `neutral` | Red-brown in light mode, orange in dark mode |
| Rose | `rose` | `taupe` | Dark red-pink in light mode, soft pink in dark mode |
| Graphite | `neutral` | `neutral` | No color at all |
| Slate | `slate` | `slate` | Cool blue-gray |

Graphite and Slate use a gray as the accent. They are for people and
organizations that want a calm screen, and need no extra mechanism.

### 4.1 Colors that are not a ready-made theme

| Color | Why | In own colors |
|---|---|---|
| Red | The closest to the delete button, and in dark mode hard to tell from Rose | Yes, with the darker shade |
| Yellow | In light mode the same brown as Honey | Yes |
| Green, teal | Hard to tell from Forest | Yes |
| Violet | Hard to tell from Grape | Yes |

### 4.2 How a theme gets its values

- **Accent:** shade 700 in light mode and 300 in dark mode, the shades of
  today's pink. Amber, yellow, lime and green need 800 in light mode to be
  readable. Orange, red and rose need it because their 700 looks like the delete
  button (`red-700`): the distance must be at least 7, today's pink has 8.9, and
  with 800 they reach 7.1, 7.3 and 7.4. In dark mode the error color is
  `red-200`, and all three are about as far from it as pink.
- **Page:** the hue of the accent with the lightness and strength of today's
  pink. In dark mode the page is then darkened until text on the cards is
  readable, by 0.03 to 0.06 of the OKLCH lightness.
- **Why the page moves and not the accent:** the first test took shade 200 in
  dark mode, and all blue and purple accents turned into nearly the same pale
  color.

The first twelve themes were put on a production build and measured in a
browser: the color of each visible text against the pixels behind it, with the
glass and the blur. Home, sign-in, chat, new chat, API keys and Preferences at
1440 px, home, chat and API keys at 390 px, light and dark, 362 texts for each
theme.

| Check | Result |
|---|---|
| Texts under the WCAG AA contrast (4.5, or 3 for large text) that pass in today's pink | None in any theme |
| Texts under it in every theme, today's pink included | 5: the switched-off push notifications block (3 texts), the "No key" badge at 390 px in light mode (4.46) and one "API Key" field label in dark mode (3.7) |

The last two are small faults of today's look, fixed in BES-836: a form label
keeps its full text color in dark mode, and the text of a soft amber badge is a
little darker in light mode.

Orange, Rose and own colors with red (BES-872) were looked at on a production
build only in Preferences, at 1440 and 390 px, light and dark. The contrast test
covers them like every other accent.

### 4.3 Charts

The first chart series is the accent. Any other series that is too close to it,
or to a series before it, moves to another Tailwind color, most often pink. The
limit is about what the pink charts reach, for normal vision and for the two
common kinds of red-green color blindness (a simulation). All 19 accents stay
within that limit in both modes, for all eight series. A theme moves only the
series that it must, and the status colors never move.

### 4.4 The generator

`pnpm run themes` writes `app/assets/css/color-themes.css`. Run it after a change
of one of its sources and commit the result:

| File | What |
|---|---|
| `shared/utils/color-themes.ts` | The lists of accents, grays and ready-made themes |
| `scripts/color-themes/values.mjs` | Which shade each token gets, the page color, the contrast that is required |
| `scripts/color-themes/series.mjs` | The chart series and how far apart they must be |
| `scripts/color-themes/colors.mjs` | Color math |
| `node_modules/tailwindcss/theme.css` | The palette. An upgrade of Tailwind can change it |

`tests/unit/scripts/color-themes.spec.ts` fails when the file is out of date. It
also reads the finished CSS, with its own color math, and checks the contrast of
every accent with every gray in both modes and the distance between all chart
series.

The Besidka accent and gray have no block in the file. Their values are in
`main.css`, so today's look needs neither the file nor the attributes. For the
same reason a new token goes into `main.css` first, and into the generator only
when it must follow the accent or the gray.

## 5. How it works

A theme is two names, an accent and a gray. A script writes one static CSS file
from the Tailwind palette (section 4.4), and two attributes choose the block. With
the charts and all own colors it is 31 KB in the built CSS, 3.7 KB of it after
Brotli:

```html
<html data-theme="dark" data-accent="sky" data-neutral="slate">
```

No color value comes from user input, so nothing can be injected and every
result can be tested in advance. The account stores the two names, not the name
of the theme, so a ready-made theme and own colors are the same thing.

### 5.1 Where the choice is stored

- `user_settings.color_theme` is a nullable JSON column with the two names.
  `PATCH /api/v1/profiles/settings` saves it, only for a person who has the
  feature `ui.color-themes`. Null takes the choice back.
- `organizations.color_theme` is the same for an organization, and
  `organizations.member_colors_off` is null while members can use their own
  colors (section 5.5). `organizations.color_mode` is `light` or `dark`, null
  for both (section 5.6).
- The choice travels as `colorTheme` in the answer of `GET /api/v1/features`,
  which app pages already load on the server together with the person's
  organizations. A visitor gets `null`. A signed-in person always gets two
  names, the Besidka pair when nothing is saved or the feature is off.
  `hasOwnColorTheme` tells a saved Besidka theme from no choice at all. Each
  organization in `spaces` has its `colorTheme`, `areMemberColorsAllowed` and
  `colorMode`.
- Preferences shows the card "Appearance" with light, dark or system (this
  browser only, as before), the ready-made themes and own colors (section 5.7). A
  click changes the page at once. Saves go one after another, so the account
  ends with the last choice. When saving fails, the page goes back to the last
  saved colors with an error message.

### 5.2 No flash of the wrong color

The colors of a page never change while it loads. `useColorTheme()` and
`app/plugins/12.color-theme.ts` keep to these rules:

- **App pages** are made for each person, so the server writes the attributes.
  It writes them for the Besidka theme too (`pink`, `stone`), which tells the
  script below that this page is already right.
- **Public pages** (`config/static-page-cache.ts`) are one cached HTML for
  everyone, without attributes. A script in the head
  (`app/utils/color-theme-script.ts`) reads the copy in the browser before the
  first paint, the way light and dark work.
- The copy is `besidka:color-theme` in localStorage, for example `sky gray`. It
  is written when the account answers and when a person picks a theme, never
  for the Besidka colors and never for the colors of an organization. It is
  removed on sign-out, and on the next page load
  when the session ended in another way (the account answers `null`).
- When the account answers with other colors than the copy (picked on another
  device), a public page updates only the copy. The page follows with the next
  navigation, so nothing jumps under the reader.
- The copy belongs to the "preferences" cookie category (Cookie Policy,
  `nuxt.config.ts`). Without that consent, public pages keep the Besidka colors
  and app pages still follow the account.

### 5.3 Outside the page

- **Bar of the browser and of the installed app.**
  `app/plugins/13.browser-theme.client.ts` watches the attributes of `<html>`
  and writes the current `--color-page` into `<meta name="theme-color">`. A
  light page on a dark system gets `--color-page-dimmed`, because iOS replaces a
  bright bar with black there. Since iOS 26 Safari and the installed app ignore
  that meta and take the color of the page, but only when a fixed element at the
  same edge comes or goes. So `app/composables/ios-browser-bar.ts` shows a strip
  12 px high in the page color for 100 ms at the top and at the bottom. With the
  top strip alone the toolbar at the bottom of Safari keeps the old color. Tried
  in the iPhone Simulator with iOS 26.5, not on a real iPhone: 2 frames are
  enough, 4 px, a transparent strip and `replaceState` are not. Older iOS keeps
  the reload after a change of light or dark, and its installed app shows a new
  accent in the bar at the next start. The cached home page has the Besidka
  color in its HTML (`app/app.config.ts`) until the plugin runs.
- **Tab icon.** The Besidka accent keeps the two files. Another accent replaces
  the color of the body in `favicon-dark.svg` and shows the result as a data URI
  (`app/composables/favicon.ts`). The icon of an installed app stays.
- **Artifacts** get the two names, never color values
  (`docs/artifacts-runtime.md`, "Theme sync").
- **An exported diagram** reads `--color-base-100` of the page, so it follows
  the gray.

### 5.4 Which theme wins

1. The member's own colors, if the organization allows them.
2. The organization's theme, in its space.
3. The person's own theme, in the personal space and on public pages.
4. The Besidka theme.

For light and dark, a mode that the organization forces wins in its space. The
person's own choice is kept and comes back in the personal space.

`resolveColorTheme` (`shared/utils/color-themes.ts`) is this order, and
`usePageSpace()` (`app/composables/page-space.ts`) says which organization a
page belongs to:

| Page | Colors |
|---|---|
| `/organizations/<slug>` | The organization in the address, also while another space is open |
| Chats, profile, site admin | The open space of the tab. The profile counts too, so the colors do not change on the way from a chat to the settings |
| Every other page | The person's own |

When an admin changes the address of an organization, the features have the new
address before the route does. `usePageSpace()` keeps the organization by its id
until then, so the page does not flash in the colors of the open space.

A person without the feature `ui.color-themes` sees the Besidka colors in an
organization too.

### 5.5 The colors of an organization

The card "Appearance" on `/organizations/<slug>/settings` has the same picker as
Preferences and the switch "Members can use their own colors". Owners and admins
with the feature see it. `PUT /api/v1/organizations/<slug>/appearance` takes one
change at a time, asks for a fresh authenticator code and writes a row to
`organization_policy_events`. `GET .../appearance/history` lists the rows.

- A theme that an organization never picked is the Besidka one. With the switch
  off, everybody then sees the Besidka colors there.
- An admin who has an own theme keeps seeing it while the switch is on. The card
  says so.
- In Preferences a note says whose colors are on the screen. With the switch off
  a pick is saved, but shows only in the personal space. With it on, "Use the
  organization's colors" takes the own choice back, which also brings the
  Besidka colors back to the personal space.
- A switch of the space changes the colors at once, before the page loads again.

### 5.6 Only light or only dark

The same card has "Light or dark": both, only light or only dark. It is saved,
recorded and guarded like the colors. A space with one mode shows it to
everybody, on the pages of the table in section 5.4.

- `app/plugins/12.color-mode.ts` sets the forced mode of the module
  `@nuxtjs/color-mode`, which the module itself takes only from a route. The
  server writes `data-color-mode-forced` on `<html>`, and the script of the
  module in the head reads it before the first paint, so a dark system shows no
  dark frame in a space that is only light.
- The person's own choice is not touched. It is on again in the personal space
  and on public pages, for example the home page, which keeps its switcher.
- The page that is left keeps its mode and its colors until the next page shows
  (`page:shown`, `app/plugins/11.page-shown.client.ts`). `page:finish` is too
  early: a new layout can wait for a lazy component after its page is ready.
- A switch of the space changes the mode at once, and
  `app/plugins/12.color-theme.ts` writes the colors in the same frame, because
  `useHead` alone would be a frame behind.
- `canChangeMode` of `useThemeToggle()` answers whether the mode can change.
  `SidebarThemeSwitcher` hides itself with it, which covers the sidebar, the
  profile, admin and organization layouts and the error page. The action in the
  search popup and the choice in Preferences ask the same. Preferences says why
  in its place. A new control for the mode must ask it too.
- `tests/e2e/settings/organization-color-mode.spec.ts` opens each of these
  places on a dark system and checks every painted frame.

### 5.7 Own colors

"Your own colors" is under the ready-made themes, in Preferences and in the card
of an organization (`app/components/Settings/OwnColorsPicker.vue`). It has 17
colors and 9 grays, each with its name and in the shade that the mode uses.

- A pick changes one name and keeps the other, and is saved like a theme. When
  the pair is a ready-made theme, that theme is marked too: they are the same
  thing.
- `neutral` and `slate` are accents only of Graphite and Slate, so they are not
  among the 17. A person with one of those themes who picks a gray keeps the
  gray accent.
- The history of an organization names such a pair by its two colors.
- Every pair is in the generated CSS and in the contrast test.

### 5.8 Which themes people use

The hourly cron plugin `server/plugins/color-theme-stats.ts` counts the saved
choices in D1 (`server/utils/analytics/color-theme-stats.ts`) and ships one wide
event to Axiom, like the saved keys by provider (`docs/analytics-utm.md`). It
holds counts only, no user or organization id.

| Field | Value |
|---|---|
| `attributes.colorThemeStats.themes` | JSON string: `[{"theme":"Sky","kind":"ready","users":2,"organizations":1}, ...]`, the most used first. All ready-made themes, also with zero. A pair of own colors has the kind `own` and is there only while somebody uses it |
| `attributes.colorThemeStats.usersWithoutTheme` | Accounts without a saved theme: never picked, or taken back |
| `attributes.colorThemeStats.organizationsWithoutTheme` | The same for organizations |

The row "Besidka" counts only those who picked it. The numbers are saved
choices, not what is on the screen: an organization can switch the colors of its
members off (section 5.5). Light or dark is not counted, because the account
does not store it.

The Axiom dashboard "Besidka" has two charts: the table "Color themes: people
and organizations (now)" and the pie "Color themes: share of people (now)". Both
read the newest snapshot of the last 3 hours, so they go empty when the job
stops:

```kusto
['besidka-prod']
| where _time > ago(3h) and isnotempty(tostring(attributes.colorThemeStats.themes))
| top 1 by _time desc
| extend rows = parse_json(tostring(attributes.colorThemeStats.themes))
| mv-expand rows
| extend theme = tostring(rows.theme), kind = tostring(rows.kind)
| summarize people = sum(toint(rows.users)), organizations = sum(toint(rows.organizations)) by theme, kind
| order by people desc, organizations desc, theme asc
```

A failed run logs `attributes.colorThemeStats.error` with status 500 on the path
`/internal/jobs/color-theme-stats`.

## 6. Order

| Order | Ticket | What | State |
|---|---|---|---|
| 1 | BES-835 | Variables instead of hardcoded pink, no visual change | Built |
| 2 | BES-836 | Theme generator, twelve ready-made themes, chart colors, contrast test | Built |
| 3 | BES-837 | The choice in Preferences, storage, first paint | Built |
| 4 | BES-838 | Tab icon, status bar, artifacts | Built |
| 5 | BES-839 | Organization theme, may members use their own colors | Built |
| 6 | BES-840 | Only light or only dark, switcher hidden | Built |
| 7 | BES-841 | Own colors from the Tailwind palette | Built |
| 8 | BES-871 | How many people and organizations use each theme, in Axiom | Built |
| 9 | BES-872 | Red and rose in own colors, the themes Orange and Rose | Built |

Steps 1 to 4 started on 2026-12-27, before the stages in front of them. The
stage must be done before the split into layers, so the layers split finished
code. Until step 4 is live, only admins see the themes. The feature opens to
everyone after step 4, because half of a theme looks like a bug.

The installer (BES-784) can later ask for the default theme of a self-hosted
site.

## 7. Risks

| Risk | Answer |
|---|---|
| A combination that nobody can read | The script picks the shade and the page, a test checks all combinations |
| Two chart series that look the same | A test checks the distance between all series in every theme (BES-836) |
| New code brings a fixed pink back | A test that fails on fixed colors outside the theme file (BES-835) |
| Public pages flash pink first | The head script, checked with recorded frames (BES-837) |
| A switcher stays visible where one mode is forced | One function answers if the mode can change, a test opens every place (BES-840) |
