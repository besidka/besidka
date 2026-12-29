# Cached public pages

Besidka's public pages are server-rendered on every request unless a route rule
caches them. A render costs about 139 ms of Workers CPU and queries
`CONTENT_DB`, so on 2026-11-29 public pages were 40% of production CPU (BES-507).
This page says which pages are cached, why that is safe, and what to check when
you add a page.

## What is cached

One list, `config/static-page-cache.ts`, feeds five places: the route rules in
`nuxt.config.ts` (`$production` only), the cache key plugin, the cached render
plugin, the browser header plugin, and the tests.

| Route | Rule key | Notes |
| --- | --- | --- |
| `/` | `/` | The original cached page |
| `/byok`, `/memory` | exact | Content pages |
| `/privacy-policy`, `/terms-of-use`, `/cookie-policy` | exact | Legal pages |
| `/guides/<slug>` | `/guides/**` | Key guides. `/guides` itself has no page, so it answers 404 and a 404 is never stored |
| `/raw/**` | `/raw/**` | Markdown twins, unchanged |

Every rule is `{ cache: { swr: false, maxAge: 3600, name: buildId } }`.

- `swr` is off because Nitro writes SWR entries to KV with no TTL.
- `name` is the per-build `buildId` (the commit SHA in CI, a UUID locally). A
  render inlines the app manifest id of its build, and a deploy deletes the old
  manifest, so a render from an older build must never be served after a
  deploy. A new `buildId` means a new key, so the cache is empty after every
  release.
- Nitro stores the entry in the `KV` binding with a one hour TTL, so the old
  build's entries expire on their own.

## Four plugins keep it correct

- `server/plugins/cache-key-without-query.ts` drops the query string from the
  cache key. `/byok?x=<random>` would otherwise mint a KV entry per request.
  The incoming request and the logged path keep their query.
- `server/plugins/cached-render-without-query.ts` drops the query string from
  the render itself, because one stored page answers every query. See
  "The query string" below.
- `server/plugins/landing-cache-control.ts` rewrites the browser
  `cache-control` of the cached HTML pages to `no-cache`. Nitro replays
  `max-age=3600` to the browser on every hit, and a browser holding last
  hour's HTML would point at deleted `/_nuxt` chunks after a deploy
  (`docs/nuxt-entry-import-map.md`, `docs/pwa-safari-dock-app-launch.md`). The
  KV cache keeps the body, the browser always revalidates. `/raw/**` keeps
  `max-age`, because markdown twins are not an app shell.
- `server/plugins/ssr-html-no-store.ts` skips cached routes
  (`event.context.cache`), so its `no-cache` and `private, no-store` rules do
  not fight the two above.

## Nothing user-specific is rendered

Nitro's cached handler hands the page a request with every header removed
except the ones in `varies` (none here), and sets `event.context.cache`. Three
things follow:

- The session cookie never reaches the render. `app/plugins/00.auth.server.ts`
  and `prefillServerFeatures` skip their fetches when `isCached` is set, so the
  HTML is always the signed-out page. `00.auth.client.ts` fetches the session
  after mount for a cached page, so the header's "New chat" button appears
  after hydration, with no mismatch.
- A response with `Set-Cookie` or a status of 400 or more is never stored
  (`isCacheableResponse` and `validate` in Nitro).
- The cache key has no host or cookie, so the page must not depend on either.
  Canonical and `og:url` come from `NUXT_PUBLIC_BASE_URL` in production.

What the pages render, checked on 2026-11-29:

| Piece | Server state it reads | Verdict |
| --- | --- | --- |
| `LandingHeader` | `loggedIn` (false in a cached render), route path | Same as `/` |
| `LandingFooter` | `keyGuides` query, year in `useState` | Static |
| Guide page | `keyGuides` collection, `signupLink` from `useUtmAttribution` (state empty on the server) | Static |
| Legal pages, `/byok`, `/memory` | `legal` and `guides` collections, `privacyEmail` from public runtime config | Static |
| `::account-email-list` | build-time registry | Static |
| `::legal-change-history` | the current time | Fixed, see below |
| Banners above the chats (`LegalChangeNotice`, `FreeModelsBanner`) | session, settings, features | Only in the chat layout, client-only, not on these pages |
| Cookie consent UI | `useCookie` reads the consent cookie during SSR, but a cached render gets no `Cookie` header, so it renders the default state and the browser corrects it after mount | Same as `/` |
| `app/app.vue` | `useRequestURL().origin` only when `NUXT_PUBLIC_BASE_URL` is empty (never in production), `route.path` | Static |

### The query string

Nuxt writes the URL of the rendered request into every page
(`payload.path`), and the browser router prefers it over the address bar when
the two differ. A stored page must therefore be rendered from the bare path.
Before BES-674 (December 2026) only the cache key dropped the query, so
campaign numbers from 2026-10-29 until that release can be slightly off.

`cached-render-without-query.ts` runs on Nitro's `render:before` hook and
changes only the event of the cached render. The browser then finds the same
path in the page and in the address bar, and keeps the visitor's own query.
Two rules follow:

- Nothing on these pages may read the query on the server: it is always empty
  there. `?t=` on `/memory` and the guides feeds the video player inside
  `<ClientOnly>`, and UTM values are read in the browser.
- `tests/e2e/attribution/cached-page-query.spec.ts` requests a cached page
  twice with different queries and fails if the page contains either one.

### Date-gated blocks on the legal pages

`::legal-change-history` lists the notices whose `publishedAt` is in the past.
Rendered with `new Date()` inside a cached page, the HTML could be up to one
hour behind the clock, and the browser would compute a different list while
hydrating. `app/components/content/LegalChangeHistory.vue` now keeps the time
of the render in `useState('legal-change-history-rendered-at')`. The state is
part of the cached payload, so the server HTML and the first client render
agree. After mount the component sets it to the browser's current time, so the
visitor sees the right list within a moment even when the cached HTML is an hour
old. A notice published between two renders therefore shows in the HTML after at
most one hour, and in the browser at once. The `/raw/legal/*.md` twins carry the
same one hour delay.

The notice banner and consent state are not rendered on these pages at all.
Consent versions and notice emails are the owner's decision
(`docs/legal.md`); caching does not change them.

## Revalidation when content ships

1. Nuxt Studio publishes through a pull request into `besidka/besidka@main`
   (`docs/landing-studio.md`). A repo edit does the same.
2. `.github/workflows/production.yml` runs on every push to `main`.
   `paths-ignore` skips `docs/**` and similar, but not `content/**`, so a
   content commit builds and deploys.
3. The build takes `GITHUB_SHA` as `buildId`, so the deploy has a new cache key.
   The first request after it renders the page, and Nuxt Content imports the
   new dump into `CONTENT_DB` on the first query in that isolate
   (`docs/legal.md`, "How legal text reaches production").

Searched for another way to change `CONTENT_DB` without a deploy, on
2026-11-29: the repo has no script, route, cron or CI step that writes it
(`grep` for `CONTENT_DB`, `besidka-content` and `_content_` finds only the
Nuxt Content config and the wrangler bindings). Studio's server routes
(sign-in, AI helpers, media, component metadata, image proxy, and file routes
that exist only in dev) have no database access; they never write
`CONTENT_DB`. So no purge is needed. Two cases stay accepted risks and are not new:

- A superseded Worker version with a live URL can re-import its older content
  into `CONTENT_DB` (`docs/security-audit-2026-10.md`). A page rendered by the
  current build after that can show the older text for at most one hour, and an
  isolate that has not checked the checksum yet repairs the database itself.
- All PR previews share `besidka-content-preview`, so a preview can render the
  text of whichever build imported last. The cache keeps that render for an
  hour. Request the page again after the hour when you check legal text on a
  preview.

## Markdown negotiation

`nuxt-agent-discovery` reads the cache rules at build time. For a path that a
cache rule covers, `Accept: text/markdown` gets a `307` to the `/raw/` twin
with `private, no-store`, instead of a negotiated body that the cache could
store under the HTML key. This was already true for `/`; it is now also true
for `/byok`, `/memory`, the legal pages and the guides. The twin is cached
for an hour as well.

## Not cached, on purpose

`/signin`, `/signup`, `/2fa`, `/reset-password`, `/new-password`, `/oauth/**`,
`/chats/**`, `/profile/**`, `/admin/**`, `/files/**`, `/shared/**`,
`/artifacts/**` and every `/api` route. They keep the headers
`ssr-html-no-store.ts` gives them (`private, no-store`, and `no-cache` for
`/shared/**`). `tests/unit/config/static-page-cache.spec.ts` fails if a rule ever
covers one of them.

## Adding a page

1. Decide whether the server renders anything per user, per host or per
   second. If it does, do not cache it, or move that part behind
   `<ClientOnly>` or `onMounted`.
2. Add the path to `config/static-page-cache.ts` (and to the cases in
   `tests/unit/config/static-page-cache.spec.ts`).
3. Check the live headers after a deploy:

```bash
for attempt in 1 2 3; do
  curl -s -D - -o /dev/null -w 'ttfb %{time_starttransfer}s\n' https://besidka.com/byok | grep -i -E 'cache-control|last-modified|ttfb'
done
```

   Every call returns `cache-control: no-cache`. The first one after a deploy
   renders the page. The next ones return the same `last-modified` (Nitro stamps
   it when it stores the entry, so an unchanged value proves the body came from
   the cache) and a shorter `ttfb`. A `last-modified` that changes on every call
   means the entry was refused, because the render set a cookie or a `Vary`
   header. Cloudflare may drop a weak `etag`, so do not rely on it.

## WAF: probe paths (prepared, not applied)

404 probes took about 1.46M ms of CPU in 30 days. In the 30 days to
2026-11-29 the zone answered 55,087 requests with 404 on `besidka.com`, from
at least 4,626 distinct paths. They are scanners that look for source maps, bundle
chunks at the root, dotfiles and cloud keys. A WAF rule answers them before
the Worker starts.

This is a production WAF change, and the owner applies it. The zone is on the
Free plan (no regex operator, 5 custom rules, 4,096 characters per
expression). The existing "URL attackers" rule is 2,447 characters and the new
expression 2,307, so the two together would pass the limit, so the new clauses are a separate custom
rule, "Probe paths", action Block. The expression is:

```
(starts_with(http.request.uri.path, "/_nuxt/") and ends_with(http.request.uri.path, ".map")) or (not starts_with(http.request.uri.path, "/_nuxt/") and not starts_with(http.request.uri.path, "/_studio-app/") and not starts_with(http.request.uri.path, "/files/") and not starts_with(http.request.uri.path, "/cdn-cgi/") and http.request.uri.path ne "/sw.js" and ((http.request.uri.path contains "/." and not starts_with(http.request.uri.path, "/.well-known/")) or ends_with(http.request.uri.path, ".js") or http.request.uri.path.extension in {"toml" "ini" "conf" "plist" "properties" "ppk"} or (lower(http.request.uri.path) contains "service_account" or lower(http.request.uri.path) contains "service-account" or lower(http.request.uri.path) contains "serviceaccount" or lower(http.request.uri.path) contains "private-key" or lower(http.request.uri.path) contains "firebase" or lower(http.request.uri.path) contains "google-services" or lower(http.request.uri.path) contains "googleservice" or lower(http.request.uri.path) contains "railway." or lower(http.request.uri.path) contains "nuxt.config" or lower(http.request.uri.path) contains "actuator" or lower(http.request.uri.path) contains "dovecot" or lower(http.request.uri.path) contains "umbraco" or lower(http.request.uri.path) contains "prisma" or lower(http.request.uri.path) contains "ngsw.json" or lower(http.request.uri.path) contains "rush.json" or lower(http.request.uri.path) contains "packages.config" or lower(http.request.uri.path) contains "composer" or lower(http.request.uri.path) contains "vercel.json" or lower(http.request.uri.path) contains "bower.json" or lower(http.request.uri.path) contains "supabase" or lower(http.request.uri.path) contains "log4j" or lower(http.request.uri.path) contains "sphinx" or lower(http.request.uri.path) contains "_darcs" or lower(http.request.uri.path) contains "nacos") or http.request.uri.path in {"/key.json" "/sa.json" "/settings.json" "/gc-service.json" "/oai_config_list.json" "/env" "/env.old" "/info" "/server-info" "/console" "/_rsc" "/api/fs/read" "/api/system/fileView" "/api/graphql" "/v1/graphql" "/api/openapi.json" "/v2/keys/" "/api/config" "/api/frontend/settings" "/api/session/properties" "/litellm/user/info" "/api/v1/canal/config/1/1" "/admin/api-tokens" "/admin/transfer/tokens"}))
```

How it was checked (read-only, `cf analytics sql` on `events.httpRequests`,
host `besidka.com`, eyeball traffic, 30 days):

| Measure | Result |
| --- | --- |
| 404 answers matched | About 39,900 of 55,087 (72%): source maps 10,280, dotfiles 9,599, `.js` files 12,596, config extensions 2,181, name tokens 7,582, exact paths 3,747 (the groups overlap) |
| Answers with status 200 or 304 matched | 0 |
| Other matches | 22,984 `403` (already blocked by "URL attackers"), 204 `301` (the `/./x.js` redirect), 13 `499` (the client left) |

Traffic alone cannot prove a rule safe, because it only sees files somebody
fetched. So the rule is also checked against everything the repository can
serve: `tests/unit/server/routes/waf-blocked-paths.spec.ts` reads the
expression from this page and matches it against every route, page, public file,
guide, legal page and Studio asset name, and fails when one matches. That check
found two things the traffic did not. A language chunk named `prisma-*.js`
exists under `/_studio-app/<version>/` and (as a shiki grammar) under `/_nuxt/`,
which is why every clause except the source-map one skips `/_nuxt/` and
`/_studio-app/`. It also skips `/files/` (stored files get a URL such as
`/files/<id>.toml` from their media type) and `/cdn-cgi/` (scripts Cloudflare
injects at the edge). And `/api/v1/connectors/<id>/credentials` is a real route, so
`credentials` is not a token. `/sw.js` is skipped by name.
`/.well-known/` stays with the existing clause and its allowlist.

Cloudflare has not validated this syntax. Paste it in the dashboard editor
(Security, WAF, Custom rules, Edit expression) and let the editor accept it
before saving. Then add every new route, public file or asset prefix that could
match to the spec: the spec only knows what is in the repository. A
check of a new public path against both rules belongs in the same list as the
one in `docs/agent-readiness.md`, runbook step 1.

After applying, these must still be 200 and these must be 403:

```bash
for route in / /byok /sw.js /_nuxt/builds/latest.json /.well-known/ai-catalog.json /api/_nuxt_icon/lucide.json; do
  curl -s -o /dev/null -w "$route %{http_code}\n" "https://besidka.com$route"
done
for route in /_nuxt/x.js.map /.npmrc /service-account.json /firebase.json /actuator/env; do
  curl -s -o /dev/null -w "$route %{http_code}\n" "https://besidka.com$route"
done
```

Not in the rule on purpose: the long tail (at least 4,626 distinct paths, none
above about 600 hits) and one real route, `/api/v1/connectors/registry/icon`, which
answered 404 403 times in 30 days. That is an application behavior to look at,
not a probe.
