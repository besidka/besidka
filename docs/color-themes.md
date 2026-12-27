# Color themes: plan

A stage of `docs/stable-version-plan.md`. The owner asked for it on 2026-12-27
with low priority, to be done before the first stable version. Nothing here is
built yet. The tickets are BES-835 to BES-841 in the Linear project "First
stable version" (P-BES-5), milestone "2a. Color themes".

Besidka is pink in light mode and dark cherry in dark mode. The plan lets a
person choose other colors, and lets an organization set its own.

## 1. Decisions

- **Ready-made themes first, own colors second.** Own colors come only from the
  Tailwind palette: 16 accent colors and 9 grays. There is no field for a hex
  value.
- **A person picks a color, not a shade.** Besidka picks the shade for each
  role, so text and buttons stay readable in light and dark.
- **Red is not an accent.** It would look like the delete button and the error
  color. Status colors never change with the theme.
- **Today's look stays the default** and does not change by a pixel.
- **The account holds the choice.** The browser keeps only a copy for the first
  paint of public pages.
- **An organization's theme works in its space and its admin area.** The
  personal space and public pages keep the person's own theme.
- **Members may use their own colors by default.** The organization can switch
  that off.
- **An organization can allow only light or only dark.** Then the switcher is
  hidden everywhere in that space.

## 2. What does not follow the theme today

Most of the app already reads variables such as `--color-accent` and
`--color-base-100`. The rest:

| Place | Today | Work |
|---|---|---|
| Page background and gradient, `main.css` | Fixed pink values, light and dark | Small, BES-835 |
| Table head and stripes, raised tooltip, `main.css` | `pink-100`, `pink-950`, `stone-600` | Small, BES-835 |
| Glow behind the cursor, `CursorGlow.client.vue` | Three pink values | Small, BES-835 |
| Skeletons | Already variables, with fixed gray values | Small, BES-835 |
| First chart series in dark mode, `diagram-theme.css` | `pink-300` | Small, BES-835 and BES-836 |
| Browser bar color, `app.config.ts`, `theme-toggle.ts` | Repeats the page color | Small, BES-838. The installed iPhone app needs a reload |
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

## 3. Test, 2026-12-27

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
is close to another series, so two slices of a pie look the same. BES-836 moves
the other series.

**Not checked:** an iPhone, artifacts with other colors, the contrast measured
in a browser. The calculation does not know about the blur of glass cards.

## 4. How it works

A theme is two names, an accent and a gray. A script writes one static CSS file
from the Tailwind palette, and two attributes choose the block:

```html
<html data-theme="dark" data-accent="sky" data-neutral="slate">
```

No color value comes from user input, so nothing can be injected and every
result can be tested in advance. The page gradient keeps the lightness and
strength of today's pink and takes only the hue.

### 4.1 Where the choice is stored

- `user_settings` and `organizations` each get one additive JSON column.
- The choice travels in the answer of `GET /api/v1/features`, which app pages
  already load on the server together with the person's organizations. There is
  no extra request.

### 4.2 No flash of the wrong color

- **App pages** are made for each person, so the server writes the attributes.
- **Public pages** (`config/static-page-cache.ts`) are one cached HTML for
  everyone. A script in the head reads the copy in the browser before the first
  paint, the way light and dark work today.
- The copy belongs to the "preferences" cookie category. It needs a line in the
  Cookie Policy and in `docs/cookie-consent.md`. Without that consent, public
  pages keep the Besidka colors and app pages still follow the account.

### 4.3 Which theme wins

1. The member's own colors, if the organization allows them.
2. The organization's theme, in its space.
3. The person's own theme, in the personal space and on public pages.
4. The Besidka theme.

For light and dark, a mode that the organization forces wins in its space. The
person's own choice is kept and comes back in the personal space.

## 5. Order

| Order | Ticket | What |
|---|---|---|
| 1 | BES-835 | Variables instead of hardcoded pink, no visual change |
| 2 | BES-836 | Theme generator, ready-made themes, contrast test |
| 3 | BES-837 | The choice in Preferences, storage, first paint |
| 4 | BES-838 | Tab icon, status bar, artifacts |
| 5 | BES-839 | Organization theme, may members use their own colors |
| 6 | BES-840 | Only light or only dark, switcher hidden |
| 7 | BES-841 | Own colors from the Tailwind palette |

The stage comes after site keys and default models and before the split into
layers, so the layers split finished code. It blocks nothing and can move.
BES-835 is independent and can be done at any time. The feature opens to
everyone after step 4, because half of a theme looks like a bug.

The installer (BES-784) can later ask for the default theme of a self-hosted
site.

## 6. Risks

| Risk | Answer |
|---|---|
| A combination that nobody can read | The shade is picked by the script, a test checks all combinations |
| New code brings a fixed pink back | A test that fails on fixed colors outside the theme file (BES-835) |
| Public pages flash pink first | The head script, checked with recorded frames (BES-837) |
| A switcher stays visible where one mode is forced | One function answers if the mode can change, a test opens every place (BES-840) |
