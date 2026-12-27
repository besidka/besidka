# Worker startup time

Everything a Worker evaluates in its global scope runs before the first
request: the Nitro entry, every plugin in `server/plugins/` and every module
they import. Cloudflare validates that work at deploy time, so a slow startup
does not make requests slow, it makes a deploy fail. This document holds the
rules, the measured numbers and the measuring recipe. Ticket: BES-469.

## 1. The `import()` rule

A dynamic `import()` defers nothing while the target module sits in the entry
chunk. Measured fact: in this build all `server/utils` modules (665 at the time)
are in `chunks/nitro/nitro.mjs`, which the entry runs at startup. An `import()`
into the same chunk compiles to `Promise.resolve().then(() => namespace)`, so
the module body still runs at startup. A lazy `import()` only helps for a
module that lives in its own chunk.

PR #1089 added lazy imports to the Google sweep and the account purge modules,
and the measured startup did not move (260 ms before, 248 to 285 ms after).
The opposite also holds: once nothing that runs at startup imports a module
statically, Rollup puts it in its own chunk, and then an `import()` does defer
it. BES-633 used this for the cron sweeps (section 7).

`tests/unit/server/plugins/startup-imports.spec.ts` scans the explicit static
import graph from every file in `server/plugins/` and `server/middleware/` and
fails when it reaches the heavy Google modules, the workbook map or the cron
sweep modules. It does not
see imports that Nitro injects for auto-imported `server/utils` names, so it
guards against one regression and is not proof of a small startup.

## 2. Measured numbers

Local `wrangler check startup`, three runs each, on one developer machine (not
Cloudflare hardware):

| Build | Active at startup | Bundle |
| --- | --- | --- |
| `main` fdfdffca | 274, 279, 409 ms | 16,917.8 KiB, gzip 3,770.5 KiB |
| Google umbrella b7d642b8 | 253, 254, 258 ms | 17,673.5 KiB, gzip 3,951.9 KiB |
| BES-469 before (b7d642b8) | 268.3, 270.0, 273.3 ms (median 270.0) | 17,673.5 KiB |
| BES-469 after | 225.6, 233.0, 240.8 ms (median 233.0) | 17,676.4 KiB, gzip 3,951.3 KiB |

The Google umbrella adds 0.4 MB to `nitro.mjs` and 90 modules over `main`, with
no measurable startup cost.

Top self time before BES-469: `compileSensitiveTextExpression` about 53 ms (the
memory sensitive-topic rule tables), esbuild `__init` wrappers about 51 ms, the
`nitro.mjs` body 36 to 46 ms, garbage collection 20 to 40 ms.

BES-469 made the memory rule compilation lazy (`server/utils/memory/sensitivity.ts`
and `server/utils/memory/topical-never-store.ts` compile on the first
classification and keep the result). The median dropped by about 37 ms (14%),
and `compileSensitiveTextExpression` no longer appears in the top self-time
list. The first classification in a fresh isolate now pays the compile cost
once.

## 3. How to measure

```bash
NODE_OPTIONS=--max-old-space-size=6144 env -u NUXT_PUBLIC_BASE_URL pnpm run build
env -u NUXT_PUBLIC_BASE_URL pnpm exec wrangler check startup \
  --outfile /tmp/worker-startup.json
```

The command bundles `.output/server/index.mjs`, runs the startup phase in a
local workerd and prints the bundle size and the active time. The output file
is a V8 CPU profile (`nodes`, `samples`, `timeDeltas`). Sum `timeDeltas` per
`callFrame.functionName` for the self time per function, and read the top of
that list; the same file opens in the Chrome DevTools profiler. Run it three
times and compare the median. Use the same machine with no other load, and the
same build command for both sides of a comparison.

## 4. The rule

No heavy work at module top level: regex compiles over rule tables, schema
construction, big table merges, JSON parsing, model catalog merges. Compute on
first use and cache the settled value in a module-level `let` that holds a plain
value, never a promise. CLAUDE.md: a promise that waits on I/O belongs to the
request that started it, so a promise cached across requests never settles on
Workers. A top-level constant that is a literal is fine.

```ts
let compiledRules: readonly CompiledRule[] | null = null

function getCompiledRules(): readonly CompiledRule[] {
  if (compiledRules) {
    return compiledRules
  }

  compiledRules = ruleDefinitions.map(compileRule)

  return compiledRules
}
```

## 5. Error 10021 and what Cloudflare says

Cloudflare error 10021 "Script startup exceeded CPU time limit" happened twice
on the PR preview deploy of the Google umbrella (once on 0fea513c, once on
c0328479). Both passed on a re-run without a code change. The local startup was
about 250 ms at the time. The first failures were not found in the workflow
history: the Preview Deploy workflow log has one failure in 200 runs, `Preview
not found [code: 10025]`, so their text is only in the session notes.

What Cloudflare says (checked 2026-11-25):

- A Worker must parse and execute its global scope within 1 second, the same on
  Free and Paid. The limit was raised from 400 ms on 2025-10-10.
  - https://developers.cloudflare.com/workers/platform/limits/
  - https://developers.cloudflare.com/changelog/ (entry 2025-10-10-increased-startup-time)
- Error 10021 is a deploy-time validation error: Cloudflare loads and runs the
  top-level scope when you deploy.
  - https://developers.cloudflare.com/workers/observability/errors/
- The docs call the limit CPU time. Whether the runtime counts CPU or wall time
  is not stated. Whether `wrangler preview` validates with the same limit is
  not stated.
- `wrangler deploy` and `wrangler versions upload` print `Worker Startup Time:
  N ms`, the authoritative number. `wrangler check startup` is local, and the
  docs say its profile will not match the platform number (different CPU, it can
  vary widely). On a failed deploy wrangler writes a `.cpuprofile`
  automatically.
- Guidance: avoid expensive work in global scope, move initialization into the
  handler or to build time (large schema generation is the common cause).
  Larger bundles and expensive global-scope initialization increase startup. A
  lazy `import()` is normally bundled into the entrypoint, which reduces the
  effect. With `find_additional_modules: true` plus a matching `rules` entry the
  file stays a separate module that is loaded and executed only when imported.
  - https://developers.cloudflare.com/workers/wrangler/bundling/

Our platform numbers: production `wrangler deploy` runs printed `Worker Startup
Time: 360 ms` (run 44980959764) and `467 ms` (run 44971976005) for the same
bundle (16,917 KiB, gzip 3,770 KiB), so the platform varies about 30% from run
to run. The satellite Workers print 112 to 184 ms. Local `check startup` of the
same code is about 250 to 280 ms, so the platform number is about 1.4 to 1.9
times the local one, and the 1 second limit corresponds to roughly 550 to 700 ms
locally. PR preview deploys (`wrangler preview --json > file`) print no startup
time.

## 6. What is deliberately not done

These are larger decisions that belong to the owner.

- **Nitro chunking change.** Move route-only code out of `nitro.mjs` so that
  `import()` really defers; Workers evaluate a separately bundled module lazily
  on a dynamic import. Cost: a whole-build change, with the risk that routes
  load code at a different time than the tests assume. BES-633 did the cheap
  part of this without a build change (section 7).
- **Split a heavy surface into its own Worker** behind a service binding, like
  `DOC_RENDERER`. Cost: a new deploy unit, an RPC contract and per-PR preview
  gaps, with test risk on every call that crosses the binding.
- **`find_additional_modules: true` plus a `rules` entry**, with Nitro's chunk
  files as the additional modules, so each chunk stays a separate module that
  loads only when imported. Cost: a whole-build change to how Wrangler bundles
  the Nitro output, with the same test risk, and it needs a measured spike
  first. BES-633 measured it on 2026-12-15 (before its own fix):
  `base_dir: .output/server` plus an `ESModule` rule for `chunks/**/*.mjs`
  uploads 637 modules and lowered the local median from 347 to 318 ms (mostly
  less garbage collection), because the eager `nitro.mjs` stayed the same. Not
  worth the change on its own.

## 7. BES-633: what ran at startup, and the budget

The long-lived preview deploy failed with error 10021 on 2026-12-11 (run
48830509527) and 2026-12-15 (run 49607982743), while production deploys of the
same bundles passed (255 ms). Production `Worker Startup Time` over the 80
deploys from 2026-11-29 to 2026-12-15 ranged from 217 to 659 ms (median about
340 ms) with no upward trend, so the failures are the platform's measurement
tail crossing 1000 ms, not a regression. The fix is to make the tail smaller.

What ran at startup: the eager chunk `chunks/nitro/nitro.mjs` held 7.8 MiB of
the 19 MiB bundle. Two causes, found with a Rollup graph dump (shortest static
import path from the entry to every module of the chunk):

1. **Module routes were eager.** `addServerHandler()` without `lazy: true`
   makes Nitro import the handler statically. 29 routes from modules (Nuxt
   Studio, `@nuxtjs/mcp-toolkit`, `@nuxt/content`, `@nuxt/icon`, sitemap,
   robots, `nuxt-llms`, `nuxt-agent-discovery`, i18n, `nuxt-component-meta`,
   evlog ingest, the island renderer) and everything they import ran at
   startup. The `lazyLoadModuleServerHandlers` module in `nuxt.config.ts` sets
   `lazy: true` on every handler that is not middleware, in
   `nitro:build:before`. Middleware stays eager. A route now loads on its first
   request, like the app's own `server/api` routes always did.
2. **Cron sweeps imported their work statically.** `memory-extraction-sweep`,
   `memory-backfill-sweep`, `project-knowledge-sweep` and `research-job-sweep`
   pulled in the AI SDK and every provider (about 3 MiB before minification);
   `mcp-registry-sync`, `skills-update-sweep` and `feedback-retention-sweep`
   added about 250 KiB more. These plugins now keep a type-only import and load
   the sweep with `import()` inside the job's `try`, so a failed load is
   reported like a failed sweep.

| Build | Eager server code | Local active startup, 7 runs |
| --- | --- | --- |
| `main` db63e644 | 7,794 KiB (`nitro.mjs` 7,794, entry 0.4) | median 314 ms (297 to 354) |
| Module routes lazy | 5,501 KiB | not measured separately |
| Both fixes | 3,512 KiB | median 195 ms (174 to 213) |

Measured with `wrangler deploy --dry-run --env production --outfile`, then
`wrangler check startup --worker <bundle>`, alternating the two bundles on the
same machine. Active time is the profile total minus `(idle)`. If the platform
keeps its ratio, the 659 ms worst case becomes roughly 410 ms.

**The budget.** `scripts/ci/eager-server-code-budget.mjs` starts at
`.output/server/index.mjs`, follows static `import` and `export ... from`
between chunks (never `import()`), sums the bytes and fails above 4,608 KiB
(override with `--budget-kib` or `EAGER_SERVER_CODE_BUDGET_KIB`). It runs in
the Build job of `preview-build.yml` before the timed "Check Worker startup"
step, and writes the total and the largest files to the step summary. Unlike a
timed run it is deterministic, so it can fail a pull request. When it fails,
something heavy is again imported statically from a plugin, a middleware or an
eager route: find it with the graph dump below and load it with `import()`
where it is used. Raise the budget only for code that must run at startup.
The script also fails when a static import points to no file in the build,
because then its import patterns no longer read the Rollup output and the
total would be too low. The sweep modules are also in the heavy list of
`startup-imports.spec.ts`, so a static sweep import in a cron plugin fails the
unit tests and the pre-push hook before any build.

Graph dump: a temporary Nuxt module that adds a Rollup plugin in
`nitro:config` and, in `generateBundle`, writes `this.getModuleInfo(id)`
(`importedIds`, `dynamicallyImportedIds`) for every module plus the modules of
`chunks/nitro/nitro.mjs`. A breadth-first walk over `importedIds` from the
entry gives the path that makes each module eager, and removing one root and
walking again gives what that root alone costs.

**A Better Auth plugin that is rarely used.** `@better-auth/sso` (BES-767)
brings SAML, XML and domain list libraries and took the total from under the
budget to 4,694 KiB. `server/utils/organizations/sso-plugin.ts` declares only
its two routes and their fields, and loads the package when somebody uses one.

What still runs at startup (3.5 MiB): Better Auth with Kysely and its plugins
(the session middleware), the Vue SSR runtime, zod, drizzle and the schema,
evlog, `@nuxtjs/i18n`'s server plugin (about 300 KiB before minification), the
public asset manifest, and the small plugins. These are the next candidates if
the budget gets tight.
