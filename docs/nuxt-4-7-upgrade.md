# Nuxt 4.7 upgrade: decision log

Branch: the Dependabot `request-layer` group (#1160). Read
`docs/nuxt-4-6-upgrade.md` first: the Vue release candidate pin, the Vapor
rules and the release-age gate described there all still apply.

## Summary

| Package | Before | After |
|---|---|---|
| `nuxt` / `@nuxt/kit` | 4.6.4 | 4.7.0 |
| `@nuxt/nitro-server` | 4.6.4 | 4.7.0 |
| `nitropack` (transitive) | 2.13.6 | 2.14.0 |
| `wrangler` | 4.166.0 | 4.169.0 |
| `vue` | unchanged | unchanged (moved separately, see #1192) |

Nuxt 4.7.0 was published on 2026-11-23, so a plain `pnpm install` passes the
1440 minute release-age gate. No bypass and no `minimumReleaseAgeExclude`
entry was needed. There is no 4.7.1 yet.

`nuxt`, `@nuxt/kit`, `nitropack` and `wrangler` are sign-in critical
(`docs/auth-dependency-policy.md`), so this PR carries only the request-layer
group and the fixes the upgrade forces.

## Typed runtime config crashed the Worker at startup

**Symptom.** Every e2e shard failed before the first test: `wrangler dev`
logged `Uncaught TypeError: a61.trim is not a function at coerce ->
applyObject -> applyRuntimeConfigSchema` and the Workers runtime did not
start. A production deploy would most likely have been rejected by
Cloudflare's startup validation (error 10021, as the first #1160 preview
was), leaving the previous version live. Whether that validation runs with
the production secrets in place was not verified.

**Cause.** Nuxt 4.7 validates and coerces runtime config at runtime
([nuxt/nuxt#36905](https://github.com/nuxt/nuxt/pull/36905)). With
`compatibilityVersion: 5`, which this project uses, every key is typed by its
default in `nuxt.config.ts` (string, number, boolean, array, object), and the
server replaces Nitro's `useRuntimeConfig` with one that reads environment
variables through that schema. The coercion assumes each environment value is
a string and calls `raw.trim()` for number and boolean keys.

That assumption does not hold here. `wrangler.jsonc` declared 62 vars as JSON
booleans and numbers (`NUXT_*_SWEEP_ENABLED: true`, `..._BATCH_SIZE: 100`,
`NUXT_TURNSTILE_ENFORCED: true`). With `no_nodejs_compat_v2`, unenv's
`process.env` reads the raw Cloudflare `env` object, so those vars arrive as
real booleans and numbers. Reproduced locally: an instrumented build logged
a boolean `true` reaching `coerce` for a boolean key, then the same crash.

**Fix.** Every var in `wrangler.jsonc` (top level, `env.production` and
`env.production.previews`) is now a string: `"true"`, `"100"`. Nuxt 4.6's
`destr` turned `"true"` into `true` as well, so the values the app sees do
not change. `tests/unit/config/wrangler-vars.spec.ts` fails on any non-string
var. The legal notice sweep stays off: `"false"` resolves to `false` against
its `false` default.

PR previews always deploy with main's `wrangler.jsonc`
(`preview-deploy.yml`), so the first #1160 preview failed Cloudflare's
startup validation (error 10021, the same `trim` crash) although its own
file was already fixed. The quoting therefore landed on main first, in its
own PR (#1196), which changes nothing on 4.6.4: Nitro 2.13.6 reads env
values through `destr`, which turns `"true"` and `"100"` into the same
boolean and number the JSON vars gave.

The upstream coercion has no `typeof` guard for non-string values. If Nuxt
adds one, keep the vars as strings anyway: it is the form wrangler secrets,
`.dev.vars` and preview base-config vars already use.

**Behavior changes to keep in mind.**

- A key with a string default now stays a string. Before, `destr` turned
  `NUXT_PUBLIC_GOOGLE_SEARCH_COST_PER_THOUSAND_QUERIES_USD="14"` into the
  number `14`; now it stays `"14"`. Every consumer of the cost rates,
  `featuresRolloutEnabled` and `googleCloudProjectNumber` already parses with
  `Number()`, `String()` or `parseFeatureRolloutOverride`, so nothing broke.
  Read a runtime config value as its default's type, never as whatever the
  environment string looks like.
- A value that does not match its default's type now throws at startup
  (`must be boolean, but received ...`) instead of passing through. Production
  secrets that differ from preview's can therefore stop the production Worker
  even when the preview starts. When adding a secret or var for a number or
  boolean key, set a value that parses as that type.
- The runtime config is resolved again for every request that calls
  `useRuntimeConfig(event)` (a clone plus the schema pass). The per-request
  cost was not measured; keep it in mind for hot paths.
- Worker startup is unaffected: `wrangler check startup` on the final build
  (Nuxt 4.7.0 with Vue rc.17) gave 297, 238 and 215 ms of active time
  (median 238 ms; total minus idle), in line with the 225 to 279 ms in
  `docs/worker-startup.md`. The schema functions do not show up in the
  profile.

## Template `NuxtLink` renders without a component instance

Nuxt 4.7 rewrites template `<NuxtLink>` calls into `createNuxtLinkVNode` in
every non-dev client build (`NuxtLinkClientPlugin`, no flag to turn it off).
A link with a static internal `to` becomes a plain `<a>` with no NuxtLink
instance, and its active state is read from the page route
(`PageRouteSymbol`).

Production and the e2e build use this path. `pnpm run dev` does not. Vitest's
Nuxt environment is a non-dev build, so unit tests do.

What broke and how it was fixed (tests only, no app code changed):

- `@nuxt/test-utils` provides `PageRouteSymbol` from `useRoute()`, and many
  specs mocked `useRoute()` with partial objects. The inline link reads
  `route.matched` and `route.params`, so they threw `matched is not iterable`.
  Mocked routes now carry the full route shape through
  `tests/setup/helpers/mock-route.ts`.
- Specs that looked up the `NuxtLink` component to read its `to` prop found
  nothing. They now assert the rendered anchor's `href`.

Do not stub the plugin out in tests: inline anchors are what users get.

`@nuxt/test-utils` 4.5.0 changed this again: an inline link now respects a
`NuxtLink` stub. Our global stub in `tests/setup/vitest.setup.dom.ts` therefore
applies to static links too, so it renders `href` from `to`. A spec that needs
the real link (active state, `RouterLink`, a named route) mounts with
`global: { stubs: { NuxtLink: false } }`.

## TS7006 in `.nuxt/content/components.ts`

`nuxt typecheck` failed with `Parameter 'mod' implicitly has an 'any' type`
in the file `@nuxt/content` 3.17.0 and 3.17.1 generate. The file was always
untyped.
Nuxt 4.6.4 built the type-check include path of `@nuxt/content`'s runtime
wrongly (`node_modules/runtime`), so `ContentRenderer.vue` and the file it
imports were never checked. Nuxt 4.7 computes the path correctly.

The local `typeNuxtContentComponentsTemplate` module in `nuxt.config.ts`
wraps the template and adds parameter types to the one generated line. If
`@nuxt/content` changes that line, the replacement does nothing and typecheck
reports the error again. Remove the module once `@nuxt/content` types its
template.

## Request URL and sign-in

`@nuxt/nitro-server`'s `runtime/utils/event.ts` is byte-identical between
4.6.4 and 4.7.0, and Nuxt still calls `getRequestURL(event, {
xForwardedProto: false })`. The BES-489 fix, `resolveAuthRequest` taking the
scheme from `event.context.cloudflare.url`, is unchanged and still needed.
`baseURL.protocol` stays `auto` (an `https` pin renames every cookie to
`__Secure-`).

That covers Nuxt's own code only. `nitropack` 2.14, `srvx` and `wrangler`
also moved, so the evidence is the auth suite
(`tests/integration/api/auth-social-sign-in.spec.ts`, `tests/unit/server/auth`,
`tests/unit/utils/auth*.spec.ts`: 14 files, 321 tests green on this branch),
the e2e auth specs, the `location: https://...` check on the PR preview's
OAuth callback, and the manual Google, GitHub and email sign-in that
`docs/auth-dependency-policy.md` requires from the owner.

## Experimental and compat flags

No existing default flipped. New in 4.7, all left at their defaults:

| Flag | Default here | Decision |
|---|---|---|
| `templateDiagnostics` | on | Kept. New NUXT_B4025 build warnings are expected. |
| `compileHints` | on | Kept. |
| `deferPrefetchHints` | on | Kept. |
| `layoutChunk` | on | Kept. |
| `compilerComponentResolution` | on | Kept. |
| `parallelBuild` | on (needs `viteEnvironmentApi`, which compat 5 enables) | Kept. Client and server build at the same time, which raises peak memory: a local build ran out of heap at Node's 4 GB default, CI's `--max-old-space-size=6144` is enough. Build locally with the same setting. |
| `ssrErrorBoundary` | on under compat 5 | Kept. `<NuxtErrorBoundary>` in `app/app.vue` now also catches SSR errors. |
| `defaults.navigateTo.noopener` | on under compat 5 | Kept. |
| `staticRoutes` | off | Skipped. |
| `webmcp` | off | Skipped. WebMCP here is our own (`docs/agent-readiness.md`). |
| `globalFetch` | off | Skipped. |

`experimental.entryImportMap` is still `true` upstream, so the `false` pin
from `docs/nuxt-entry-import-map.md` stays. `nitroLegacy` only triggers when
`nitro` is a direct dependency; it is not.

## Security fixes in 4.7.0

4.7.0 fixes three advisories: route rules not applied to `_payload.json`,
encoded slashes on catch-all routes, and runtime config exposed by the dev
server. The first mentions purging CDN caches for `swr`, `isr` or `cache`
route rules. The static page cache here is keyed by build and revalidates on
every deploy (`docs/static-page-cache.md`), so the deploy of this upgrade
replaces those entries.

## Local build and test notes

- Nuxt 4 builds production into `node_modules/.cache/nuxt/.nuxt`, the same
  directory the Vitest Nuxt environment uses. Do not run unit tests while a
  production build runs in the same checkout: the test environment rewrites
  shared templates such as `nuxt-icon-server-bundle.mjs` (empty in tests)
  and the build bundles that version.
- Build with `NODE_OPTIONS=--max-old-space-size=6144`, as CI does.

## Update to 4.7.1 (2026-12-24)

| Package | Before | After |
|---|---|---|
| `nuxt`, `@nuxt/kit`, `@nuxt/schema` | 4.7.0 | 4.7.1 |
| `unhead`, `@unhead/vue`, `@unhead/bundler` (overrides) | 3.4.3 | 3.5.5 |
| `vite` (transitive) | 8.3.8 | 8.4.5 |
| `rolldown` (transitive) | 1.2.19 | 1.5.1 |
| `wrangler`, also in the three satellite Workers | 4.169.1 | 4.177.0 |
| `h3`, `nitropack`, `srvx` | unchanged | unchanged |

- Nuxt 4.7.1 asks for `vue-router` ^5.5.3, `unhead` ^3.5.4 and `vite` ^8.4.0,
  so the `vue-router` update (BES-441) had to come first and the three
  `unhead` overrides move with Nuxt.
- `@nuxt/nitro-server`'s `runtime/utils/event.mjs` builds the request URL as
  before: the only difference to 4.7.0 is the name of one internal function.
- The islands handler now answers 400 for a page URL with `.` or `..`
  segments. The one island here, `ChatSkeleton`, is only on
  `/chats/[slug]`, whose URL has none.
- wrangler 4.177.0 pins `undici` 8.13.1, where 4.169.1 pinned 7.30.2. The
  security overrides in `pnpm-workspace.yaml` had to move from 7 to 8 as well:
  the old ones forced the older major on wrangler and miniflare. See
  `docs/dependency-holds.md`.
- `pnpm install` alone leaves a second copy of `vite` and `@nuxt/kit` for our
  own modules in the lockfile. This removes it:
  `pnpm update -r --depth 10 --no-save vite rolldown @nuxt/kit`.
  `rolldown` 1.3.4 stays beside 1.5.1: only `@nuxt/nitro-v3-server` asks for
  it, and this app does not use that server.
- `useCookie` outside a component now shares one ref for each cookie name. The
  consent plugins and the Studio plugin use it that way.
- The production workflow deployed the satellite Workers with its own
  `wranglerVersion` (4.151.1), so the versions in `workers/*/package.json`
  counted for local work and tests only. Fixed later in BES-693, see
  `docs/auth-dependency-policy.md`. A pull request preview installs wrangler
  from `main`, so the production deploy is the first upload with a new version.

## 2026-12-24: Vue rc.17 to rc.20

As with rc.17 (`docs/nuxt-4-6-upgrade.md`, "Vue rc.16 to rc.17"), the Dependabot
PR (#1240) moved only the two `vue` pins and changed nothing. This change moves
them with the twelve overrides in `pnpm-workspace.yaml`. The lockfile diff is
exactly the twelve `vue` and `@vue/*` packages.

The changelogs of rc.18, rc.19 and rc.20 (published 2026-12-04, 12-11 and
12-18) list no breaking change. Most of it is in Vapor, which 20 of our small
components use (`grep -rl vapor app --include=*.vue`):

- rc.20 rewrites many Vapor hot paths for speed (event delegation, `v-for`,
  `v-if` chains, props, `EffectScope`), so the whole e2e suite is the check that
  counts, not only the unit tests.
- Vapor hydration keeps text that was typed before hydration in a `v-model`,
  and matching `v-html` content.
- Vapor KeepAlive fixes for the cache key and for slot outlets. Our only
  KeepAlives are in the file manager of the chat input.
- Several select, Teleport and TransitionGroup fixes in Vapor.

## Revert criteria

Revert to 4.6.4 if sign-in breaks on the preview or in production, or if the
Worker fails to start with a runtime config error that a var or secret type
fix does not solve. The string vars and the content template module work on
4.6.4 too and can stay. The unit specs that now assert anchor `href` values
were only run on 4.7; `landing/CtaButtons.spec.ts` in particular relies on the
inline anchor, so re-run the unit suite after a revert.
