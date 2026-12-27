# @nuxt/icon collections: why they're pinned to four prefixes

`nuxt.config.ts` sets:

```ts
const iconCollections = ['lucide', 'simple-icons', 'bxl', 'streamline-logos']

icon: {
  collections: iconCollections,
  serverBundle: {
    remote: 'jsdelivr',
    collections: iconCollections,
  },
},
```

This pins both `icon.collections` (the client-side `appConfig.icon.collections`
array) and `icon.serverBundle.collections` to the four Iconify collection
prefixes this app names directly (`lucide:`, `simple-icons:`, `bxl:`,
`streamline-logos:`). Left at the module's default, `serverBundle.collections`
falls back to every collection its remote can serve — with `remote: 'jsdelivr'`
and `fallbackToApi`, that's effectively the whole Iconify catalog, about 220
entries in the generated `.nuxt/app.config.mjs`.

## What actually got slow

`@nuxt/icon`'s `useResolvedName`
(`node_modules/@nuxt/icon/dist/runtime/components/shared.js`) sorts
`appConfig.icon.collections` on **every single `<Icon>` setup**, to resolve
ambiguous colon-less icon names. `useAppConfig()` is `reactive()` on the
client, and Vue 3.5 instruments `Array.prototype.sort` on a reactive array by
reading, `has`-checking and writing back every element through proxy traps —
there's no fast path for "this array never changes at runtime". With ~220
entries, that per-`<Icon>` sort dominates the cost of mounting anything that
renders a lot of icons at once, and the model picker was the worst offender
(100+ rows per open, each carrying several icons; 400+ rows on some gateway
catalogs).

Node micro-benchmarks (V8, no DOM/style/layout — a no-op Vue renderer mounting
a picker-shaped component tree), from before this fix landed:

| Scenario | 220 collections | 4 collections |
|---|---|---|
| Provider mode, 116 rows | 100 ms | 7 ms |
| OpenRouter mode, 400 rows | 340 ms | 28 ms |

A single `sort()` call on the reactive 220-entry array measured ~124 µs versus
~2.6 µs for the same sort on a plain array.

**Measured impact (real browser).** Headless Chromium, production `wrangler
dev` build, warm-open medians (before = 220 collections, attribution = this
pin alone, no other changes):

| Mode | CPU | firstFrame before → attribution | longTaskMs before → attribution |
|---|---|---|---|
| Provider | 1× | 182 ms → 96 ms (−48%) | 206 ms → 73 ms (−65%) |
| Provider | 4× | 848 ms → 348 ms (−59%) | 1145 ms → 616 ms (−46%) |
| OpenRouter | 1× | 525 ms → 257 ms (−51%) | 621 ms → 344 ms (−45%) |
| OpenRouter | 4× | 2518 ms → 1112 ms (−56%) | 3129 ms → 1810 ms (−42%) |

A CPU trace of a warm provider-mode open confirmed the mechanism directly:
`useResolvedName`'s sort plus the reactive-proxy `set` trap it triggers went
from ~9% of sampled time to ~0.4% once the collections list shrank from 220 to
4.

## The rule

Add a prefix to `iconCollections` in `nuxt.config.ts` the moment a new Iconify
collection is used directly (`name="<prefix>:...">`, or a vendor icon-name map
like `ProviderIcon.vue`'s `providerIconNames`), and install its
`@iconify-json/<prefix>` package as a dev dependency. The icons themselves need
no list: the build finds them (see "Every interface icon is in the client
bundle").

`thesvg` is deliberately **not** in the list. It backs exactly one icon
(`ProviderIcon.vue`'s Zhipu vendor mark, `thesvg:zhipu`). Adding it to
`serverBundle.collections` would bundle its entire ~3.7k-icon set into the
Worker just to serve that one icon. Instead `@iconify-json/thesvg` is a
dev-only dependency, so the scan puts that single icon (about 0.3 KB) in the
client bundle and it needs no request at all. The scanner of `@nuxt/icon` does
not know the prefix `thesvg`, so `icon.clientBundle.scan.additionalCollections`
names it. Without that entry the icon never appears: the route has no `thesvg`
collection and answers 404.

`logos` is not in the list either. It backs exactly one icon, the
multicolor Google "G" `logos:google-icon`
(`shared/utils/google-brand-icons.ts`), which every installed collection only
offers as a `currentColor` glyph. The Gmail and Calendar marks came from here
too until BES-734 moved them to `google-brand`. `@iconify-json/logos`
(gilbarbara/logos, CC0-1.0, pinned to an exact version) is a dev-only
dependency, so the icon ships in the client bundle and the server renders it
too: the page HTML carries the
`.i-logos\:google-icon` rule with the icon as a `background-image` data URI.
A multicolor body has no `currentColor`, so `@nuxt/icon` picks background
mode, never mask mode, which keeps the colors. A brand mark must not get a
`text-*` color, opacity or a filter. The reasoning step icon box
(`Chat/Reasoning/StepIcon.vue`, `size-full` at 14px, shared with every
iconify step) forces a square, an accepted distortion that is not visible at
that size.

## `google-brand`: Google's official 2026 product icons (BES-468)

`google-brand` is a local custom collection, not an Iconify package. It holds
Google's own artwork for Drive, Docs, Sheets, Slides, Gmail and Calendar, in
`app/assets/google-brand/{drive,docs,sheets,slides,gmail,calendar}.svg`, and
replaces `logos:google-gmail`, `logos:google-calendar` (BES-734),
`logos:google-drive` and the three `thesvg-color` redraws (the 2020-era
Docs, Sheets and Slides shapes, a third-party package that is no longer a
dependency). The names are constants in `shared/utils/google-brand-icons.ts`
(`GOOGLE_DRIVE_ICON`, `GOOGLE_DOCS_ICON`, `GOOGLE_SHEETS_ICON`,
`GOOGLE_SLIDES_ICON`, `GOOGLE_GMAIL_ICON`, `GOOGLE_CALENDAR_ICON`); a component
never writes `google-brand:` itself, and a
spec fails when one does.

How it is wired:

```ts
icon: {
  customCollections: [
    { prefix: 'google-brand', dir: './app/assets/google-brand' },
  ],
  clientBundle: {
    includeCustomCollections: true,
    scan: { globInclude: [...] },
    icons: [...],
  },
}
```

- The folder is outside `app/assets/icons`, which `nuxt-svgo` scans
  (`svgo.autoImportPath`) and optimizes with `multipass` and
  `preset-default`; an optimized copy of a logo must never ship. The loader
  of `@nuxt/icon` reads `*.svg` non-recursively and does not touch the files.
- The collection is read from disk at build time and bundled whole in the
  client bundle (`includeCustomCollections: true`, set explicitly because the
  default depends on the provider) and in the server bundle. No browser
  request goes to `api.iconify.design` or to `/api/_nuxt_icon`, the same as
  for the other client-bundle icons (`fallbackToApi` is `false`).
- The prefix is not in `iconCollections`: a custom collection is added by the
  module itself, and the client `appConfig.icon.collections` array that is
  sorted per `<Icon>` stays at four entries (checked in `.nuxt/app.config.mjs`
  after `nuxt prepare`).
- The marks have no `currentColor`, so `@nuxt/icon` renders them as a
  `background-image`, never a mask. The box is square (192x192), where the
  old `logos:google-drive` was `1.08em x 1em`. Never add a `text-*` color,
  opacity or a filter; `isMulticolorBrandIcon()` in the same file is what the
  tools menu row uses to skip its faded style.
- The files reuse the same ids (`a`, `b`, `c` and so on). In background mode every icon is
  its own image document, so they never meet; with `mode="svg"`, which no
  component uses, two of them on one page would reference each other's
  gradients and masks. Do not switch these icons to `mode="svg"`.
- `@iconify/utils` can only parse a file that has a `viewBox`. Google's Docs,
  Drive and Calendar files have only `width="192" height="192"`, so the loader
  rejected them. The one change to those three files is the attribute
  `viewBox="0 0 192 192"`; the same viewBox is already in the Sheets, Slides and
  Gmail files. `tests/unit/utils/google-brand-icons.spec.ts` removes that
  attribute again and compares the SHA-256 with Google's original, so any
  other change fails the test.

Source, fetched on 2026-11-23 (Gmail and Calendar on 2026-12-25), all from Google (the artwork is not altered; the
files are the `192px.svg` of the 2026 product logos):

| File | URL | SHA-256 of Google's file |
|---|---|---|
| `docs.svg` | `https://www.gstatic.com/images/branding/productlogos/docs_2026/v1/192px.svg` | `2bb529bae5125af70bbb14e1f005756d90af9e7607298a16436683ef728442d0` |
| `sheets.svg` | `https://www.gstatic.com/images/branding/productlogos/sheets_2026/v1/192px.svg` | `359fd2a4237e2d3526fe7a95e44d0505e6321b2356698512bbb8873b786598f5` |
| `slides.svg` | `https://www.gstatic.com/images/branding/productlogos/slides_2026/v1/192px.svg` | `3ad971447ab6fc537eb8bb5eae651a0473b137ee70acbbb073a231b84235c0e6` |
| `drive.svg` | `https://www.gstatic.com/images/branding/productlogos/drive_2026/v1/192px.svg` | `60a6496d705d8bf010ce126469be89889db331622b14d8ae1645a38c2aaa23f5` |
| `gmail.svg` | `https://www.gstatic.com/images/branding/productlogos/gmail_2026/v1/192px.svg` | `0a242131424b796a26247a8edd41d66fa294da6d177897526a19b7e81aedfdb8` |
| `calendar.svg` | `https://www.gstatic.com/images/branding/productlogos/calendar_2026/v1/192px.svg` | `7f55cd877b2261948168db3d2e9468c0cf3f07766789489e853a0f9931dff8ea` |

SHA-256 of the committed `docs.svg` is
`1e236006179b0509fdb13341a0b58ece7bc37b3be5bcd26ad02b76fbe946ac07`, of
`drive.svg` `dcdebf05bef2cece561975e552f5d30d5cb4046a7a884b817799eb61d93c43ac`
and of `calendar.svg`
`3a566c7c429a4dff8d801dd97ab8903a7abf0ca65b47317dec06f863011edc28`
(each is Google's file plus the viewBox attribute).

Why the gstatic files and not the download Google offers: the Workspace page
"Brand your internal communications with Google Workspace" (updated
2026-11-10) links a ZIP
(`https://drive.google.com/file/d/18IjIi_3-1yqMRcBruNHgpSf0qAI0dN7M/view`,
SHA-256 of the ZIP
`3dcd24266a298b2a17f49d96a5a94ccec81974e6ab1852afe13d01a76019955c`), but it
holds PNG files only (1x and 2x at 32, 48, 64 and 96dp, named
`logo_<product>_2026q2_color_...`), no SVG. A raster cannot be bundled as an
Iconify icon without wrapping it. The gstatic SVGs are the same artwork:
rendered at 192 px they differ from the ZIP's 96dp@2x PNGs by about 0.5 percent
RMSE for Docs, Slides and Drive (Google's `drive_2026/v2` PNG, which the Drive
API branding page links, is pixel-identical to the ZIP's Drive PNG; there is
no `drive_2026/v2` SVG, the SVG is `v1`). Docs, Slides and Drive match the ZIP.
The ZIP's Sheets PNG is rotated 180 degrees against the gstatic Sheets SVG,
the gstatic Sheets PNGs and the Sheets icon in Google's May 2026 announcement
(the Sheets folder in the ZIP is dated August, the others May). The announcement
and the SVG agree, so the SVG ships; the mismatch is an open item for the owner
in `docs/legal/prechecks/google.md`, row 9. The `gstatic.com` URLs are not
documented for third parties.

Terms. The ZIP page says: "By downloading the elements, you agree to the
guidelines for using the Google brand", and its guidelines say not to remove,
distort or alter an element, not to display a Google brand feature as the most
prominent element of a page, not to imply a relationship with or endorsement by
Google, and to use only Google-approved artwork. That page offers the elements
for "your organization's internal communications", which is not the same as a
public app. The Drive API branding page does allow the Drive logo in an app
to show that a file is in Drive or on a button that acts on Drive, resized
only, with the full name "Google Drive" and a tooltip on an icon button. Docs,
Sheets and Slides have no such developer page. See `docs/legal/prechecks/google.md`,
row 9, for the status and the owner step.

Cost, measured 2026-11-23: the four SVGs total about 7.0 KB raw (docs 1.6,
drive 1.3, sheets 1.5, slides 2.6), and the collection's entry in the generated
`.nuxt/nuxt-icon-server-bundle.mjs` is about 7.3 KB. The client bundle lost
about 1 KB (`logos:google-drive`) and about 5 KB (the three `thesvg-color`
icons) and gained the collection, so the net change is roughly +1 KB.

Size on screen: the marks sit inside a padded 192 box (the Docs glyph spans
about 66 percent of the width, Drive about 88 percent), so at 10 to 16 px they
look smaller than the old edge-to-edge Drive logo. That is accepted and still
to be checked visually on the preview.

Adding another file: drop the unmodified SVG in the folder, give it a viewBox
only if the loader rejects it (and record both hashes here and in the spec),
add a constant to `shared/utils/google-brand-icons.ts`, and extend the spec.
There is no `THIRD_PARTY_NOTICES` file for application assets (the one under
`workers/artifacts-runtime` covers vendored libraries only), so this section is
the record.

`GOOGLE_SLIDES_ICON` has no component yet because no Slides create kind
exists.

## Every interface icon is in the client bundle (BES-833)

`icon.clientBundle.scan` reads every `.vue` and `.ts` file of `app/`, the
`.ts` files of `shared/` and the content files. Each icon name it finds in an
installed collection goes into the client bundle. A new icon needs no entry
anywhere. The build fails when the bundle is larger than `sizeLimitKb` (160 KB
uncompressed).

Why: until then only a hand-written list of about 40 icons was bundled. Every
other icon that the browser rendered itself (the message input, the sidebar
state, menus, notices, any page opened by a link inside the app) came from
`/api/_nuxt_icon/<set>.json` after the page was ready, and its place stayed
empty until the answer. Two things made that slow:

- The route answers with `s-maxage` only, so a browser asks again on every
  load. No visit was ever "warm".
- `serverBundle.remote: 'jsdelivr'` makes a new Worker instance fetch the whole
  collection from jsDelivr first (1.6 MB compressed for `simple-icons`), and a
  deploy replaces every instance. The fetch has no timeout, and the requests
  for one key share one promise (`pending[key]` in nitropack's `cache.mjs`), so
  one stalled fetch holds all of them. In CI that once left
  `/api/_nuxt_icon/streamline-logos.json` pending through three attempts of
  `theme.spec.ts` (run 43886840471, 2026-11-16).

The bundle is not part of the entry file. It sits in the chunk of the icon
runtime (`css-runtime.js` of `@nuxt/icon`), which the browser imports when the
first icon renders. `preloadIconRuntime` (`config/icon-runtime-preload.ts`)
adds that chunk to the imports of the entry in the client manifest, so every
page carries a `modulepreload` link for it. The build stops with an error when
an update of `@nuxt/icon` moves the file.

Measured 2026-12-27 on a production build in `wrangler dev`, headless Chromium,
signed in, empty cache, 100 ms latency, CPU slowed 2x, 8 pages (new chat,
history, skills, connectors, three profile pages, home):

| | List of 42 icons | All icons | All icons and preload |
|---|---|---|---|
| Icon requests, 8 pages | 29 | 0 | 0 |
| Icons seen empty, 8 pages | 15 | 8 | 4 |
| Longest empty place | 2.3 s | 0.8 s | 0.3 s |
| Icon chunk, Brotli | 17.1 KB | 29.3 KB | 29.3 KB |

What is left is an icon that only the browser renders (the theme switch, for
example): it waits for the end of hydration, not for the network.

Limits of the scan:

- It knows only the sets in `collectionNames` of `@nuxt/icon/utils`. Add any
  other set to `scan.additionalCollections`, as for `thesvg`.
- It reads names as text. A name built from a variable is invisible to it.
  The only such place is `app/utils/mermaid-menu-actions.ts`, and its icons are
  in `icon.clientBundle.icons`. Write full names everywhere else.
- It takes a name from a comment too. Do not write the full name of an unused
  icon in a comment.
- It drops a name that the installed collection does not have, without an
  error.

`tests/unit/config/client-icons.spec.ts` runs the scanner and the resolver of
`@nuxt/icon` with the options from `nuxt.config.ts`. It fails for every icon
name in a source file that does not reach the bundle (a set the scanner does
not know, a name the installed collection does not have, a file outside the
scanned folders) and for a new computed name.

The route and the pinned collections stay as a fallback for a name that the
scan missed.

## `fallbackToApi` is `false`

`icon.fallbackToApi` is pinned to `false`. Two reasons:

- The browser never requests `api.iconify.design`. That host is a third party
  and would receive every visitor's IP address (and the icon names they load)
  without consent. With the fallback off, the browser only ever asks the
  same-origin `/api/_nuxt_icon` route, and anything the bundles cannot serve
  simply does not render.
- The Worker never fetches upstream on `/api/_nuxt_icon`. An attacker-chosen
  collection or icon name there would otherwise turn the route into an
  unauthenticated outbound fetch and KV key generator. Server-side rendering
  still resolves icons from the bundled collections and
  `serverBundle.remote`. See `docs/security-audit-2026-10.md`.

It was `'client-only'` before; that value is what sent browsers to
`api.iconify.design` whenever the same-origin route had no answer. All icons in
source use the four pinned prefixes except `thesvg:zhipu`,
`logos:google-icon` and the `google-brand` collection, and all of them are in
the client bundle (see above).

## Revert criteria

Revisit this pin if `@nuxt/icon` fixes `useResolvedName` upstream — either by
sorting `collections` once instead of per `<Icon>` instance, or by reading
through `toRaw()` before sorting so the reactive-proxy overhead disappears.
Check the module's changelog before reverting; the behavior was unchanged as
of `@nuxt/icon@2.5.1`.
