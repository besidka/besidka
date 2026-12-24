# Dependency holds

Packages that are deliberately kept below their newest release, why, and what
unblocks each one. Every hold has a matching `ignore` entry in
`.github/dependabot.yml` so Dependabot stops proposing the blocked versions.
The upgrades themselves are tracked in Linear as BES-431.

**Rule: remove the `ignore` entry in the same PR that does the upgrade**, and
delete the row here in that PR too. An ignore entry without a row in this table
is a bug.

Versions that are only younger than the pnpm `minimumReleaseAge` gate
(1440 minutes) are not holds: Dependabot's `cooldown` already waits for them,
so they get no ignore entry.

## Current holds

Recorded on 2026-11-21 during the dependency batch on
`chore/deps-2026-11-21`.

| Package | Held at | Blocked | Why | What unblocks it |
|---|---|---|---|---|
| `nuxt-studio` | 1.7.0 | >1.7.0 | 1.8.0 shipped an empty `studio.client.d.ts` (TS2306 dropped every `$plugin` injection type). 1.8.2 fixes that, but its `dist/module/module.mjs` imports `../../../dist/module/runtime/utils/media.js`, which resolves outside the package and loads only through Nuxt's jiti fallback (`NUXT_B8023`), and nuxt-content/nuxt-studio#597 (1.8.x external media loses its public URL) is open. Studio cannot be verified locally | A release that imports `media.js` from inside the package, #597 closed, and a Studio edit checked on a preview |
| `vue-router` | 5.7.6, patched | >5.7.6 | Not held for a bug: the app runs a patched copy (see [vue-router](#vue-router)), and pnpm refuses a patch made for another version, so a Dependabot bump cannot install | A bump by hand that makes the patch again, or a vue-router option that turns the persistence off |
| `evlog` | 2.40.1 | >=2.41.0 | 2.41.0 sends with `fetch(url, { redirect: 'error' })`. Workers refuse that value and throw before the request leaves, so production sent nothing to Axiom from 2026-12-24 11:52 UTC until the version went back (BES-687). Node accepts the value, so only `tests/unit/utils/evlog-axiom-workers.spec.ts` sees it | A release that sends without `redirect: 'error'`, or the `fetch_redirect_error` compatibility flag turned on and checked. Either way: the spec green, and new events seen in Axiom after the deploy |
| `@nuxtjs/color-mode` | 4.0.1 | >=4.1.0 | 4.1.0 writes `nuxt-color-mode` to localStorage in an idle callback after hydration (`onIdleAfterHydration`). `app/plugins/cookie-consent-gate.client.ts` purges the key once at startup, so the key is written for visitors who have not consented to preferences or rejected them. `tests/e2e/cookies/consent.spec.ts:240` and `:490` fail on a production build | The consent gate handles the deferred write (for example a storage option or hook that suppresses the write until consent), proven by the consent e2e spec on a production build |
| `vitest`, `@vitest/ui`, `@vitest/coverage-v8` | 4.1.12 | major 5 | 436 of 1210 unit spec files fail: projects now inherit the root config and share one Vite server by default, so the Nuxt project transforms every SFC twice (`Identifier '__temp' has already been declared`, empty SFC descriptors). The 5.0 migration guide lists about 35 breaking changes (`clearMocks` on by default, unawaited assertions fail, top-level hoisted mocks, and more) | A dedicated migration PR: project config per the 5.0 guide, then the full unit, integration and cookie-consent suites |
| `@stylistic/eslint-plugin` | 5.10.0 | major 6 | `@nuxt/eslint-config` 1.17.0 (the newest) depends on `@stylistic/eslint-plugin` ^5.10.0, and `eslint.config.js` registers the same `@stylistic` plugin name | A `@nuxt/eslint-config` release on stylistic 6 |
| `nuxt-email-renderer` | 2.11.2 | major 4 | 4.0 changes the return shape of `renderEmailComponent` (always `{ html, text?, subject? }`) and rewrites the build pipeline that the `forceInlineVueI18nForEmailRenderer` module in `nuxt.config.ts` hooks into. Sending cannot be verified locally | A PR that adapts the callers and the vue-i18n inline module, then sends a real email from a preview |
| `@vite-pwa/nuxt` | 1.1.1 | major 2 | `pnpm run dev` disables the PWA module, so nothing local exercises the service worker, and the Safari service worker history (`docs/pwa-safari-dock-app-launch.md`) makes an unverified major risky | A PR with preview checks in Safari and the iOS home-screen PWA |
| `typescript` | 6.x | major 7 | The native compiler port has no stable compiler API: vue-tsc has no TS7 support (vuejs/language-tools#5381) and typescript-eslint's peer range excludes it (typescript-eslint/typescript-eslint#12518). See PR #297 | vue-tsc and typescript-eslint support TS7 |
| `@types/node` | 24.x | major 26 | Must match the Node 24 LTS runtime; `scripts/verify-node-types.mjs` fails the install on another major | The runtime moves to a newer Node LTS |

## Security overrides

`pnpm-workspace.yaml` forces a patched version where the parent package still
asks for a vulnerable range (BES-646). Drop an override once the parent
package asks for the patched version itself.

| Override | Parent asks for | Why the forced version is safe |
|---|---|---|
| `@mapbox/node-pre-gyp>tar` ^8.0.2 | ^7.4.0 | Only the `install`, `package` and `testpackage` commands of node-pre-gyp load `tar`. `@vercel/nft` uses its path helpers during the Nitro build and never runs those commands |
| `@tailwindcss/typography>postcss-selector-parser` ^6.1.6 | 6.0.10 exactly | Same major. Used at build time |
| `ipx@3>sharp` ^0.35.5 | ^0.34.5 | `ipx` 3 comes only from `nuxt-studio` and does not run on Workers |
| `pptxgenjs>image-size` ^2.1.0 | ^1.2.1 | pptxgenjs lists the package but never imports it |
| `wrangler>undici`, `miniflare>undici` and `@cloudflare/workers-utils>undici` ^8.14.1 | 8.13.1 exactly | Same major (BES-648). wrangler 4.177.0 still pins a vulnerable version. Drop these when wrangler pins 8.14.1 or later. Move the major together with the one wrangler pins |

## Open Snyk findings

High findings that stay after BES-646 (2026-12-22), and why. None is ignored
in Snyk.

| Package | Comes from | Status |
|---|---|---|
| `xlsx` 0.20.3 | direct | False positive. SheetJS publishes fixes only on its own CDN: prototype pollution is fixed in 0.19.3 and the ReDoS in 0.20.2. Snyk compares with the npm registry, where the last version is 0.18.5 |
| `domutils` 3 | `html-to-text`, `svgo` | Fixed only in 4.1, a new major that neither parent accepts. It reads the app's own email templates and SVG files, not user input |
| `@nuxtjs/mdc` 0.21.1 | `nuxt-studio` 1.7.0 | Goes away with the `nuxt-studio` hold. The app itself renders with a patched version |
| `ioredis` 5 | `nitropack` | Redis driver of `unstorage`. The app uses Cloudflare bindings |
| `flat` 6 | `remark-mdc` | No fixed version. Chat text reaches it as front matter, and a key such as `a.4294967294` makes a huge sparse array. Measured on 2026-12-22: 3 ms to parse, 40 bytes in the payload, because `devalue` encodes sparse arrays. Do not iterate over the front matter of chat text |
| `uri-js` 4 | `ajv` 6 (ESLint) | No fixed version. Development tooling |
| `diff` 9 | `@nuxt/devtools` | No fixed version. Development tooling |

The `web-haptics` skill in `.agents/skills/` is kept without the example apps,
the website, the manifests and the lockfiles of its source repository. Snyk
scanned them as projects, although nothing installs them. An update of the skill
from `skills-lock.json` brings them back: delete them again in the same pull
request.

## vitest

Covers `vitest`, `@vitest/ui` and `@vitest/coverage-v8`, which move together
in the root and in `modules/cookie-consent`.

- **Held at:** 4.1.12.
- **Blocked:** major 5 (5.1.1 at the time of the batch).
- **Why:** with 5.1.1, 436 of 1210 unit spec files failed. Vitest 5 makes
  inline projects inherit the root config and share one Vite server by
  default. `vitest.config.mts` spreads the Nuxt Vite config into both the
  root and each project, so the Nuxt project transformed every SFC twice:
  `Identifier '__temp' has already been declared`, "At least one `<template>`
  or `<script>` is required" and "Element is missing end tag" from
  `@vue/compiler-sfc`. The migration guide lists about 35 more breaking
  changes, among them `clearMocks` on by default, unawaited asynchronous
  assertions failing the test, hoisted mocks required at the top level,
  `toThrow("")` matching any message, and `pretty-format` test titles.
  `@nuxt/test-utils` 4.4.0 already accepts `vitest` ^5.
- **Unblocks it:** a dedicated migration PR that restructures the project
  config per the 5.0 guide.
- **Verify:** `pnpm run test:unit` (every file, not only affected),
  `pnpm run test:integration`, `pnpm run test:cookie-consent`, the
  `--changed`/`--related` scripts and the pre-push hook, coverage thresholds
  (glob thresholds no longer inherit `perFile`), and that `@vitest/ui` opens
  (it now needs an authenticated URL).

## @stylistic/eslint-plugin

- **Held at:** 5.10.0.
- **Blocked:** major 6 (6.0.1).
- **Why:** `@nuxt/eslint-config` 1.17.0, the newest, depends on
  `@stylistic/eslint-plugin` ^5.10.0. `eslint.config.js` and
  `modules/cookie-consent/eslint.config.js` register the same `@stylistic`
  plugin name, so a second major in the tree would give two plugin objects for
  one name.
- **Unblocks it:** a `@nuxt/eslint-config` release that depends on stylistic 6.
- **Verify:** `pnpm run lint` with zero errors in both configs, the autofix
  diff from `pnpm run format` reviewed, and no rule turned off to get green.

## nuxt-email-renderer

- **Held at:** 2.11.2.
- **Blocked:** major 4 (4.1.0).
- **Why:** 4.0 changes `renderEmailComponent` to always return
  `{ html, text?, subject? }` and rewrites the build pipeline (Nuxt 4.1
  floor). The `forceInlineVueI18nForEmailRenderer` module in `nuxt.config.ts`
  hooks into that pipeline to keep `vue-i18n` inlined into the Worker, and
  `tests/integration/server/email-templates.spec.ts` imports the package's
  internal `dist/runtime/server/utils/render.js`. A broken send only shows on
  a Worker, and sending cannot be verified locally.
- **Unblocks it:** a PR that adapts the callers of `renderEmailComponent`, the
  vue-i18n inline module and the integration spec.
- **Verify:** the integration email specs, a production build whose Worker
  bundle still inlines `vue-i18n`, and one real email (password reset or
  verification) sent from a preview.

## @vite-pwa/nuxt

- **Held at:** 1.1.1.
- **Blocked:** major 2 (2.0.2 at the time of the batch).
- **Why:** `pnpm run dev` disables the PWA module, so no local check exercises
  the manifest or the push-only service worker, and this app has a history of
  Safari service-worker launch bugs (`docs/pwa-safari-dock-app-launch.md`).
- **Unblocks it:** a PR of its own with preview checks.
- **Verify:** on a PR preview, the manifest and service worker registration,
  push subscribe and a test push (`docs/push-notifications.md`), the
  build-freshness reload, Safari and the macOS Dock app, and the iOS
  home-screen PWA (`.claude/rules/frontend.md`, "iOS").

## nuxt-studio

- **Held at:** 1.7.0.
- **Blocked:** everything above 1.7.0.
- **Why:** 1.8.0 shipped a 0-byte `dist/module/runtime/plugins/studio.client.d.ts`,
  which made TS2306 drop every `$plugin` injection type (for example
  `$sanitizeHtml`). 1.8.2 fixes the d.ts, but its `dist/module/module.mjs`
  imports `../../../dist/module/runtime/utils/media.js`, which resolves to a
  path outside the package; Nuxt loads the module only through its jiti
  fallback (`NUXT_B8023`). nuxt-content/nuxt-studio#597 (1.8.x external media
  items lose their public URL) is open.
- **Unblocks it:** a release that imports `media.js` from inside the package
  and fixes #597.
- **Verify:** `pnpm install` prints no `NUXT_B8023` warning for nuxt-studio,
  `ls -la node_modules/nuxt-studio/dist/module/runtime/plugins/` shows
  non-empty d.ts files, `pnpm run typecheck` passes, and a Studio edit with
  a media item works on a preview (`docs/landing-studio.md`).

## typescript

- **Held at:** 6.x (6.0.3).
- **Blocked:** major 7.
- **Why:** the native compiler port has no stable compiler API. vue-tsc, which
  drives `pnpm run typecheck`, has no TS7 support (vuejs/language-tools#5381),
  and typescript-eslint's peer range excludes TS7 and crashes at runtime if
  forced (typescript-eslint/typescript-eslint#12518). See PR #297.
- **Unblocks it:** releases of vue-tsc and typescript-eslint that support TS7.
- **Verify:** `pnpm run typecheck` (including the artifacts, documents and
  mail-alerts `tsc` projects) and `pnpm run lint`, in the root and in
  `modules/cookie-consent`.

## @types/node

- **Held at:** 24.x (24.19.5, also pinned by a workspace override).
- **Blocked:** major 26.
- **Why:** the types must match the Node 24 LTS runtime (`engines.node`, CI and
  the Workers `nodejs_compat` surface). `scripts/verify-node-types.mjs` runs as
  `preinstall` and fails the install on another major.
- **Unblocks it:** moving the runtime to a newer Node LTS.
- **Verify:** update the override, the direct pin and
  `scripts/verify-node-types.mjs` together, then a fresh install and
  `pnpm run typecheck`.

## Video.js workarounds

Not a held version: `@videojs/html` 10.5.0 is installed. Upstream has closed
three of the gaps that `docs/video-player.md` works around, so the
workarounds can go after device checks.

- **Closed upstream:** videojs/v10#1404 (configurable playback rates, closed
  2026-11-01), videojs/v10#1442 (timed metadata, closed 2026-11-11) and
  videojs/v10#1728 (configurable controls auto-hide delay, closed
  2026-10-08). videojs/v10#944 (persisted settings) is still open, so
  `useVideoPlayerPreferences` stays.
- **What can go:** the custom speed radio group in favor of the player's
  `defaultPlaybackRates`; the chapter workaround if timed metadata now covers
  chapter cue points; the `requestControlsLock()` hover lock if the auto-hide
  delay option covers it. Each removal follows "Upgrading" in
  `docs/video-player.md`.
- **Verify:** the player unit tests, the landing and guide e2e specs, and the
  checklist in `docs/video-player.md` on a PR preview in Chromium, Safari
  (including iPhone) and Firefox, with special care for the settings button on
  caption-less pages (the `publishMenuOptionState` seam).

## vue-router

- **Pinned at:** 5.7.6 (direct pin plus a workspace override, so that Nuxt and
  `@nuxtjs/i18n` share one copy), with `patches/vue-router@5.7.6.patch`.
- **Why the patch:** since 5.5, vue-router writes scroll positions to
  `sessionStorage["vue-router:scroll"]`, keyed by history position plus the full
  URL, and has no option to turn it off. UTM parameters would then stay in
  browser storage, which breaks the URL-only attribution rule
  (`docs/analytics-utm.md`), and the Cookie Policy does not list the entry.
- **What the patch does:** it keeps the positions in memory, so nothing is
  written. The app scrolls its own container, and
  `app/composables/hash-anchor-scroll.ts` keeps those positions in memory too.
  After a reload vue-router therefore has no saved position:
  `app/router.options.ts` sends Back from an anchor to the top of the page.
- **To upgrade:** `pnpm patch vue-router@<version>`, make the same change in the
  chunk of `dist/` that holds `vue-router:scroll`, `pnpm patch-commit`, and
  delete the old patch. Drop the patch when vue-router has an option for this.
- **Verify:** `tests/e2e/navigation/scroll-restoration.spec.ts`,
  `tests/e2e/attribution/utm-signup.spec.ts` and the consent specs on a
  production build, no `vue-router:scroll` string in
  `.output/public/_nuxt`, and a single `vue-router` in `pnpm why vue-router`.

## @nuxtjs/color-mode

- **Held at:** 4.0.1.
- **Blocked:** 4.1.0 and later.
- **Why:** 4.1.0 writes `nuxt-color-mode` to localStorage from an idle callback
  after hydration (`onIdleAfterHydration` in `dist/runtime/plugin.client.js`)
  instead of during its plugin. `app/plugins/cookie-consent-gate.client.ts`
  purges the key once, synchronously at startup, so the key now appears for
  undecided visitors and after Reject all. `tests/e2e/cookies/consent.spec.ts`
  fails at lines 240 and 490 on a production build.
- **Unblocks it:** a consent gate that keeps the deferred write out of storage
  until preferences consent (for example by intercepting
  `setPreferenceToStorage`, or an upstream storage option), without a
  write-then-purge race.
- **Verify:** `consent.spec.ts` on a production build in CI mode, theme
  switching with and without preferences consent, and no theme flash on load.
