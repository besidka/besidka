# Chunk load recovery and cached asset errors

How the app recovers when a lazy chunk does not load, and why a missing
build asset must never be cached (BES-624).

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

## Check after a change to the entry or the headers

```bash
pnpm run build
pnpm exec wrangler dev --port 8799
curl -sI http://localhost:8799/_nuxt/missing.js    # 404, cache-control: no-store
curl -sI http://localhost:8799/_nuxt/<real>.js     # 200, immutable
```

On production, `curl -sI https://besidka.com/_nuxt/missing.js` must show
`no-store`. Send a browser user agent: the zone blocks some default clients.

## Revisit

When the project moves to Nitro v3, check that the preset entry is still
swapped and that a missing `/_nuxt/` file is not cached. If Cloudflare stops
applying `_headers` to misses, the wrapper becomes a no-op and can go.
