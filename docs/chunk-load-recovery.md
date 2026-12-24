# Chunk load recovery and cached asset errors

How the app recovers when a lazy chunk does not load, why a missing build
asset must never be cached (BES-624), and why every production deploy keeps
its build assets for 30 days (BES-606).

## The incident (2026-12-15)

After the #1364 deploy, the installed web app on macOS showed "Besidka was
updated. Reload the page to continue." on every launch, and the model picker
did not render. Axiom (`besidka-prod`, `client-error-boundary`) logged
"Importing a module script failed." for the lazy `ChatInput/ModelsTrigger.vue`
chunk on each launch, while every file of that chunk answered `200` at the
edge.

Cause:

1. Workers Static Assets apply the `_headers` rules to a miss too. Nitro
   writes `/_nuxt/*` with `cache-control: public, max-age=31536000,
   immutable`, so a missing `/_nuxt/` file was answered `404` with a one-year
   immutable cache header and an empty body.
2. During a deploy, an edge that still runs the previous version can answer
   a request for a chunk of the new build with that `404`.
3. The browser kept the `404` for a year. On every launch the chunk failed,
   the recovery plugin reloaded once, the chunk failed again from the cache,
   and the plugin showed the toast.

## The fix

- `server/entry/cloudflare-module.ts` wraps Nitro's `cloudflare-module` entry
  (swapped in by the `nitro:init` hook in `nuxt.config.ts`, production builds
  only; the build fails if the Cloudflare module preset entry no longer
  matches, so the fix cannot silently drop out). `withUncacheableAssetError`
  (`server/utils/http/asset-error-cache-control.ts`) turns any error response
  that carries `immutable` into `cache-control: no-store`. Found assets keep
  their one-year cache.
- `app/plugins/02.chunk-error.client.ts` heals a browser that already cached a
  broken asset. Before it reloads, and when it asks the user to reload, it
  reads the resource timing entries, picks the `/_nuxt/` scripts and styles
  that came back with an error status or an empty body
  (`findBrokenBuildAssets`, at most 20), and fetches them again with
  `cache: 'reload'`, which replaces the cached error with the current file.
  Safari reports no `responseStatus`, so an empty body is the sign there.
  It also refetches a URL named in the error message (Chromium and Firefox
  name the chunk), raises the resource timing buffer to 1000 entries so a
  late chunk in a long session still has its entry, and refetches only once
  per page.
- Toasts (`app/components/ui/Messages.vue`) start below the legal notice
  banner (`useLegalNoticeHeight()`) with an 8 px gap at every width, so they
  never cover or touch it. Without the banner they keep their old place.

## The build asset archive (BES-606)

A deploy takes about a minute to reach every edge, and a Worker version only
serves its own static files. In that minute a page of one build can ask an
edge that runs the other build for its chunks. They answered `404`, and the
page ended on the 500 screen. On the PR 1353 preview, 79 chunk requests
failed like that in 80 seconds. On production, a signed-in user hit it on
`/chats/new` between 23:53 and 23:55 UTC on 2026-12-21, right after the
23:54 deploy. The one reload of the recovery plugin can land on the other
build again.

Cloudflare has no setting for this. Version affinity works only while the
deployment stays the same, and files added to a new version do not reach the
old one
([version skew](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/)).
So both builds share an archive outside the Worker versions:

- `scripts/ci/archive-build-assets.mjs` runs in `production.yml` just before
  `wrangler deploy`. It writes every hashed script and style of the new build
  to the `KV` binding as `build-asset:<file name>`, with a 30 day TTL. It is
  one bulk API request, because one request per file would come close to the
  account limit of 1,200 API requests in five minutes. A failure does not stop
  the deploy; it leaves a warning in the run summary.
- `server/entry/cloudflare-module.ts` calls `withArchivedBuildAsset`
  (`server/utils/http/build-asset-archive.ts`) for a `404` under `/_nuxt/`.
  When the archive has the file, the answer is `200` with the normal one-year
  cache and `x-build-asset-source: archive`. A found file never reads KV.
- It works both ways: the old Worker finds the chunks of the new build, and
  the new Worker finds the chunks of a tab that stayed open.
- The 30 days start when a build is uploaded, but the new Worker needs the
  files of the build it replaces. Production had pauses of 4.7 and 5.6 days
  between deploys in December 2026. After a pause longer than 30 days, a page
  of the old build can show the old error once more during that deploy.

The name decides what is kept (`shared/utils/build-asset-archive.ts`): only a
`.js` or `.css` file that ends with its content hash, so in practice
a name always means the same content. Never add `/_nuxt/builds/*`:
`01.build-freshness.client.ts` reads those files to learn which build an edge
really serves, and an archived answer would reload the page in a loop.

The cost is about 820 KV writes and 22.5 MB per production
deploy. PR previews and the long-lived preview do not fill the archive, to
keep KV writes low, so a preview can still show the old error for a minute
after a deploy.

To see how often the archive helps, look for `/_nuxt/` requests that reach the
Worker with status 200 in Workers observability: a normal hit is served
before the Worker starts.

## Speed Brain is off on the zone (BES-510)

Cloudflare turns Speed Brain on by default on the Free plan. For a zone
served by a Worker it refuses every request that carries
`Sec-Purpose: prefetch`, with `503` and
`cf-speculation-refused: prefetch refused: disabled for worker requests`. That
also refused the `<link rel="prefetch">` files of Nuxt: about a quarter of all
`/_nuxt/` requests, near 20,000 in a week. Visitors saw no error, but nothing
was fetched in advance. The owner approved turning it off on 2026-12-24 (zone
setting `speed_brain`, dashboard: Speed, Settings, Content Optimization). The
503s stopped at once. Page changes from the home page took the same time before
and after (median of 24: 0.87 s and 0.75 s on a fast network, 0.95 s and
0.96 s on simulated 4G, within the spread of the runs), so it is a cleanup of
the error numbers, not a speedup.

## Check after a change to the entry or the headers

```bash
pnpm run build
pnpm exec wrangler dev --port 8799
curl -sI http://localhost:8799/_nuxt/missing.js    # 404, cache-control: no-store
curl -sI http://localhost:8799/_nuxt/<real>.js     # 200, immutable
```

For the archive, run `node scripts/ci/archive-build-assets.mjs --local`, stop
`wrangler dev`, move one chunk out of `.output/public/_nuxt`, start it again
and request that chunk: `200` with `x-build-asset-source: archive`.

On production, `curl -sI https://besidka.com/_nuxt/missing.js` must show
`no-store`. Send a browser user agent: the zone blocks some default clients.

## Revisit

When the project moves to Nitro v3, check that the preset entry is still
swapped and that a missing `/_nuxt/` file is not cached. If Cloudflare stops
applying `_headers` to misses, the wrapper becomes a no-op and can go.
