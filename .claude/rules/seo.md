---
paths:
  - 'app/pages/**'
  - 'app/app.vue'
  - 'app/utils/landing-jsonld.ts'
  - 'content/**'
  - 'nuxt.config.ts'
  - 'public/**'
---

# SEO and canonical host

- **Canonical host is the bare apex `besidka.com`.** A Cloudflare redirect rule
  sends `www.besidka.com` to the apex (`besidka.com`), so all crawler-facing
  URLs must use the apex to match the post-redirect host. Pointing them at
  `www` would advertise URLs that immediately 301, splitting SEO signals.
- `robots.txt` and `sitemap.xml` are **auto-generated** by `@nuxtjs/robots` and
  `@nuxtjs/sitemap` — there is NO static `public/robots.txt` (it was removed; a
  static file would conflict with the module-owned route). Edit the `robots`
  (disallow) and `sitemap` (exclude) keys in `nuxt.config.ts` instead.
  - `@nuxtjs/robots` also merges a `public/_robots.txt` if present — do NOT
    create one; it silently overrides the config (this resurrected a stale `www`
    sitemap line and a dead `/projects/` rule during setup).
- The canonical URL comes from `site.url` in `nuxt.config.ts`, which defaults to
  `https://besidka.com` and is overridden at runtime by
  `NUXT_PUBLIC_BASE_URL`. **Set `NUXT_PUBLIC_BASE_URL=https://besidka.com`
  in the production Worker env** so sitemap/robots/canonical all resolve to the
  apex.
- Robots indexing is blocked in dev (the module's default); verify production
  rules locally with `curl 'http://localhost:3000/robots.txt?mockProductionEnv'`.
- Studio OAuth callback URL must also use the apex host
  (`https://besidka.com/__nuxt_studio/auth/github`).
- **Canonical and `og:url` are derived per route in `app/app.vue`** from
  `useRoute()` — a single source of truth that every page inherits. Do NOT add a
  per-page `canonical` or `ogUrl`; the global one is already correct and a second
  tag risks a duplicate. `new URL()` normalizes `/` to a trailing slash so the
  canonical matches the `<loc>` the sitemap emits.
- Indexable: `/`, `/byok`, `/memory`, `/privacy-policy`, `/terms-of-use`,
  `/cookie-policy`, `/guides/<slug>` (public key guides from
  `content/key-guides/*.md`, `keyGuides` collection with
  `source.prefix: '/guides'`, route `app/pages/guides/[slug].vue`), and
  `/shared/<publicId>` when that share's `indexable` flag is set. Everything
  else is `noindex, nofollow`. `/byok` is the first `guides` collection page
  (`content/guides/`) and `/memory` the second; new explainer routes go there
  and the two-or-three-route cap in `docs/seo.md` still applies to them (one
  slot left). Key guides are one templated page
  type the owner exempted from that cap on 2026-10-20 (see `docs/seo.md`).
  `/api/`, `/chats/`, `/files/`, `/profile/`, `/_studio`, `/__nuxt_studio` and
  `/__nuxt_content/` are also disallowed in robots.
- **`/signin`, `/signup` and `/reset-password` are `noindex` but deliberately
  NOT in `robots.disallow`.** A disallowed URL is never fetched, so its
  `noindex` is never read — yet the bare URL can still be indexed without
  content, and crawlers reach these (hero CTA → `/signup`, `/signin` →
  `/reset-password`). Re-adding them to `robots.disallow` silently re-breaks it.
  `/new-password` is the exception and stays disallowed: it is only reachable
  via a tokened email link, so there is no discovery to prevent, and this keeps
  token-bearing URLs away from crawlers and prefetchers.
- Shared chats are **not** in `/sitemap.xml`. Those whose owner turned indexing
  on are in `/sitemap-shared.xml` (`server/utils/chats/share-sitemap.ts`), with
  a consent cutoff date and a length floor. Read "Shared chats sitemap" in
  `docs/seo.md` before you change who is listed.
- Landing structured data is one hand-rolled `@graph` in
  `app/utils/landing-jsonld.ts` (`Organization` + `WebSite` +
  `SoftwareApplication` + `FAQPage`, linked by `@id`). `alternateName` carries
  `Бесідка`/`Besidka AI` to disambiguate the brand from unrelated entities that
  own the same word; keep it in sync with the `#about-the-name` landing section
  (deliberately a section and not an FAQ entry — see `docs/seo.md`).
- Full audit, brand-entity strategy, the rejected options (`nuxt-og-image`,
  `nuxt-schema-org`, `/uk`, sitemap `lastmod`) and the off-page
  checklist live in `docs/seo.md`. Read it before changing SEO behavior.
- `/llms.txt` ships (`nuxt-llms`, `prerender: false`). Agent discovery lives in
  `docs/agent-readiness.md`: this app owns every `/.well-known/*` file and
  `/auth.md`. The production WAF rule "URL attackers" allows only an explicit
  list of `.well-known` paths (applied 2026-10-29), so a new discovery file
  needs that list extended (runbook step 1; the OAuth metadata paths are
  step 1b, the registry and ChatGPT verification files step 1c). The MCP server is `/mcp`: public read-only tools plus per-user
  tools behind OAuth 2.1 (see the same doc); the repo's `.mcp.json` connects
  Claude Code to it as `besidka`.
