# Home page: Nuxt Content + Studio

The home page (`/`) is now an editable **Nuxt Content** document instead of a
hardcoded TypeScript object. The copy and the order of the "conversation" live
in `content/index.md`; the complex UI pieces (chat bubbles, carousel, stats,
FAQ, …) are custom Vue components embedded in the markdown via MDC.

This document explains the architecture, how to edit the page, the component
reference, and how to run Nuxt Studio for visual editing.

---

## Studio: local vs preview vs production

Studio here is the **self-hosted `nuxt-studio` module** (not the hosted
nuxt.studio SaaS dashboard). Its `studio` config in `nuxt.config.ts` points at
the GitHub repo it commits to:

```ts
studio: {
  repository: {
    provider: 'github',
    owner: 'besidka',
    repo: 'besidka',
    branch: 'main',
  },
},
```

It behaves differently depending on whether you are running dev or a built
Worker.

### Local development (`pnpm run dev`)

There is **no `/_studio` route** in dev — a 404 at
`http://localhost:3000/_studio` is **expected**. Instead Studio injects a
floating **"Edit this page" button (bottom-left)**. Clicking it opens an
in-page editor that writes changes **directly to the local content files on
disk** (e.g. `content/index.md`). No GitHub OAuth, no env vars, no
commit/publish step — it is a local file editor.

> **Caveat** (see also [Troubleshooting](#7-troubleshooting)): opening the dev
> editor rewrites `content/index.md` into Studio's canonical serialization and
> can revert outside edits made in the same session. The file on disk is the
> source of truth — edit in the file **or** in the dev editor, not both.

### Preview & production (a built Worker — `pnpm run preview` or deployed)

A real **`/_studio` route exists**. Editors visit
`https://<host>/_studio`, sign in with **GitHub OAuth**, and edit content
through the browser UI. Clicking **Publish** makes Studio **commit the change
to the configured GitHub repo/branch**: `besidka/besidka` @ `content/studio` in
production.

`main` accepts pull requests only, so the "Studio Publish" workflow
(`.github/workflows/studio-publish.yml`, BES-645) opens a pull request from
that branch and merges it when the checks are green. The change is live about 20
to 40 minutes after Publish. Until then Studio can report that the file in the
branch differs from the site.

- A change of a legal page is **not** merged automatically. It needs the text
  hash (`pnpm run legal:hash`) and the owner's approval, like in any other pull
  request (`docs/legal.md`).
- If the checks fail or the change conflicts with `main`, the workflow run fails
  and the pull request stays open. Fix it there. Publishing again adds to the
  same pull request.
  If a check failed by chance, re-run its failed jobs, wait until they are green
  and re-run the failed "Studio Publish" run.
- Only text in `content/` and media in `public/` merge by themselves. As soon as
  the branch has another file, for example a test fix, the pull request needs
  the normal review and a merge with `node scripts/pr.mjs merge`.
- Closing the pull request does not drop the change: it stays on the branch and
  the next Publish brings it back. To drop it, close the pull request and reset
  the branch: `git push --force origin origin/main:content/studio`.
- After each merge into `main` the workflow moves `content/studio` to `main`. Do
  not delete the branch and do not commit to it by hand.
- A Publish in the minute between the merge and that move can conflict with
  `main`, because the merge is a squash. Then reset the branch as above and
  publish again.
- The branch comes from the Worker variable
  `NUXT_PUBLIC_STUDIO_REPOSITORY_BRANCH` in `wrangler.jsonc`. The value in
  `nuxt.config.ts` does not reach a CI build: Studio replaces it with the branch
  of the workflow run. Previews do not set the variable, so Publish does not
  work there.

The merge into `main` then triggers the normal CI (`production.yml`), which
rebuilds and redeploys, so the live content updates the same way a code change
ships. This is **why** the CI `paths-ignore` was fixed to stop ignoring
`content/*.md` — otherwise the content commit would not trigger a deploy.

### Summary

| Environment              | Editor entry point                      | Where edits go                                   | Auth required |
| ------------------------ | --------------------------------------- | ------------------------------------------------ | ------------- |
| Local dev (`pnpm run dev`) | "Edit this page" button (bottom-left) | Local files on disk (`content/index.md`)         | None          |
| Preview (built Worker)   | `/_studio` route                        | Nowhere: Publish does not work on a preview      | GitHub OAuth  |
| Production (built Worker) | `/_studio` route                       | Commit to `content/studio` → pull request → CI deploy | GitHub OAuth  |

### Why OAuth/secrets are needed only for preview/prod

The `/_studio` GitHub sign-in requires a **GitHub OAuth App**. Dev has no
`/_studio` route, so it needs no OAuth at all. To enable sign-in on a deployed
Worker:

1. GitHub → Settings → Developer settings → OAuth Apps → **New OAuth App**.
2. **Authorization callback URL**: `https://besidka.com/__nuxt_studio/auth/github`
   (production — use the apex host, since a Cloudflare redirect sends
   `www.besidka.com` to the apex) or the long-lived preview host
   `https://preview-besidka.chernenko.workers.dev/__nuxt_studio/auth/github` (Studio sign-in
   does not go through `oAuthProxy`, so it works only on that host, not on
   `pr-<n>` preview hosts; see `docs/cloudflare-previews.md`).
   `http://localhost:3000/_studio` is **not** needed — dev has no `/_studio`
   route.
3. Provide the client id/secret to the deployed Worker as wrangler secrets:
   ```bash
   pnpm exec wrangler secret put STUDIO_GITHUB_CLIENT_ID
   pnpm exec wrangler secret put STUDIO_GITHUB_CLIENT_SECRET
   # production env:
   pnpm exec wrangler secret put STUDIO_GITHUB_CLIENT_ID --env production
   pnpm exec wrangler secret put STUDIO_GITHUB_CLIENT_SECRET --env production
   ```
4. Also set `NUXT_STUDIO_AUTH_SESSION_SECRET` (a random string of at least 32
   characters) and, to limit who can publish, `STUDIO_GITHUB_MODERATORS`:
   ```bash
   pnpm exec wrangler secret put NUXT_STUDIO_AUTH_SESSION_SECRET
   pnpm exec wrangler secret put STUDIO_GITHUB_MODERATORS
   # production env:
   pnpm exec wrangler secret put NUXT_STUDIO_AUTH_SESSION_SECRET --env production
   pnpm exec wrangler secret put STUDIO_GITHUB_MODERATORS --env production
   ```
   `runtimeConfig.studio.auth.sessionSecret` is computed at build time from the
   `STUDIO_*` auth values. CI builds have none of them, so the baked-in value is
   the md5 of an empty string (`d41d8cd98f00b204e9800998ecf8427e`), which anyone
   can use to forge a `studio-session` cookie. `NUXT_STUDIO_AUTH_SESSION_SECRET`
   overrides it at runtime. `server/middleware/00.studio-guard.ts` fails closed:
   until a real secret is set, every `/_studio` and `/__nuxt_studio/**` request
   returns 404 (and logs one evlog error per isolate). In dev the guard is
   skipped. Set the secret on production and on the preview base config before
   deploying; see `docs/security-audit-2026-10.md`.

> For the full owner-only provisioning checklist (D1, R2, secrets, account
> plan), see [`docs/landing-production-todo.md`](./landing-production-todo.md).

---

## 1. How it works (architecture)

```
content/index.md                     ← the editable home page
  frontmatter: title, description, hero, faqs   (typed → Studio form fields)
  body:        the chat conversation as MDC components
        │  queryCollection('landing').path('/').first()
        ▼
app/pages/index.vue                  ← renders the hero from frontmatter,
                                       then <ContentRenderer> for the body,
                                       then SEO meta + JSON-LD
        │  MDC resolves ::home-*  →
        ▼
app/components/content/Home*.vue     ← thin wrappers that delegate to the
                                       existing app/components/landing/* UI
```

- **Collection schema** lives in `content.config.ts` (`landing` collection).
  The `.describe()` text on each field becomes the field label in Studio's
  editor.
- **Database**: Nuxt Content stores parsed content in SQL. On the Cloudflare
  `cloudflare_module` preset it must use **D1**, bound as `CONTENT_DB` (a
  dedicated database — never the app's `DB` binding). Local `pnpm run dev` and
  `pnpm run preview` use wrangler's **local D1 emulation**, so you do **not**
  need a real Cloudflare database to develop.
- **Rendering**: the page is **server-rendered at runtime** (verified working
  on the real Worker via `pnpm run preview`). We do **not** prerender it — the
  Nitro prerenderer runs in Node and cannot load the `cloudflare:workers`
  imports used by the app's server utilities.

---

## 2. Editing the content

### Option A — edit the file directly (always works)

Edit `content/index.md` and save. With `pnpm run dev` running, the page hot
reloads.

- **Text & conversation flow**: edit the markdown body. Each turn is a
  `::home-bubble` block; reorder/add/remove them freely.
- **Hero, SEO description, FAQ list**: edit the **frontmatter** at the top of
  the file (between the `---` fences).

### Option B — Nuxt Studio (visual editor)

Studio gives a Notion-like editor and commits changes back to the GitHub repo.
See section 4 for setup. Once connected, you edit the same `content/index.md`
visually; frontmatter shows as form fields, and the body is a rich editor where
the `::home-*` components appear as editable blocks.

---

## 3. The editing model: data in frontmatter, prose in the body

Structured data (hero, carousel, steps, features, benefits, comparison,
video, faqs, and the optional, currently unused useCases) lives in the **frontmatter** so Studio edits it as
clean **Page Settings forms**. The markdown **body** holds the editable
conversation prose and **data-less widget placeholders** that pull from that
frontmatter. This split exists on purpose: Studio's inline property popover
clips off-screen for complex array/object props, but frontmatter forms render
full-width — so the structured lists are edited as forms, and the body stays a
clean, reorderable conversation.

- **Edit a stat label, a feature, an FAQ answer, a carousel image** → Page
  Settings (frontmatter forms).
- **Edit the conversation wording, reorder turns, add/remove a bubble** → the
  body.

### `::home-bubble` — a chat turn (body)

```md
::home-bubble{role="user" sr-label="User question"}
Short user question goes here.
::
```

| Prop       | Type                  | Notes                                            |
| ---------- | --------------------- | ------------------------------------------------ |
| `role`     | `user` \| `assistant` | default `assistant`                              |
| `wide`     | boolean (presence)    | full-width bubble (for bubbles holding a widget) |
| `heading`  | boolean (presence)    | on a `role="user"` bubble, promotes its own visible text to a real `<h2>` — see below |
| `id`       | string                | anchor target for nav links (e.g. `features`) and the heading's own self-link href, set alongside `heading` on the same bubble |
| `sr-label` | string                | screen-reader label for the turn; only meaningful on a bubble that has no `heading` |

**`heading` is boolean, not a string.** It opts a `role="user"` turn's own
question text into a real `<h2>` — there is no separate heading string to
author or keep in sync, because the visible question *is* the heading. Every
conversation turn should carry one, so the page has a real (not
visually-hidden) outline that mirrors its simulated Q&A structure:

```md
::home-bubble
---
role: user
heading: true
id: features
---
What can I actually do with it?
::
```

The paired `role="assistant"` bubble that answers the question keeps `wide`
and, if it has no heading of its own, `sr-label` — but no longer carries
`heading` or `id`. The anchor and the heading must be the same element, so
`id` moves with `heading` onto the user turn.

**When `id` is set alongside `heading`, the `<h2>`'s visible text is also a
self-link to `#<id>`** — the same "heading text links to its own anchor"
pattern the legal pages already use for prose headings (`.prose :is(h1..h6) >
a` in `main.css`; the landing page mirrors it via the `.landing-anchor` class
instead, since the conversation body is never inside `.prose`). This is not
decorative: `tabindex="0"` on a heading is an anti-pattern (WCAG 2.1.1/2.4.3,
ARIA APG — Tab is for controls, not text), so a plain `<h2>` gives keyboard
users no way to stop on that turn. A self-link is genuinely interactive — it
navigates, updates the URL hash, and is copyable as a permalink — so it earns
a real Tab stop without faking interactivity. The `id`/`tabindex="-1"` stay on
the `<h2>` itself rather than moving to the `<a>`, so hash navigation
(`scrollToHash` in `app/composables/hash-anchor-scroll.ts`) keeps landing and
focusing exactly as before; only the visible/Tab-reachable affordance changed.
If `id` is omitted, the heading renders as plain text with no link, same as
before. Every `role="user"` heading turn should set `id`, so every simulated
Q&A turn is Tab-reachable — including the "subscription trap" turn
(`#subscriptions`), which was the last one missing this.

A bubble may contain prose and/or a widget placeholder. Nest the widget with
more colons, indented two spaces:

```md
::home-bubble{wide role="assistant"}
  :::home-features{set="features"}
  :::
::
```

### Widget placeholders (body) — they read data from the frontmatter

| Placeholder                          | Reads frontmatter                      | Notes                                            |
| ------------------------------------ | -------------------------------------- | ------------------------------------------------ |
| `:home-carousel`                     | `carousel`                             | click-to-zoom lightbox                           |
| `:home-stats`                        | — (live from `/api/v1/stats`)          | 12 tiles (4 rows of 3 at md+), and a 13th, the number of organizations, once everyone can use organizations (the last row then has 4 tiles; `toPublicLandingStats` leaves the number out of the answer until then and checks the feature rules on each request, outside the daily cache, so it needs no deploy), counts KV-cached 24 h and refreshed at 03:00 UTC by `landing-cache-refresh`; next to each value: rows created in the last 30 days and a badge against the 30 days before (percent when that window held at least 5, otherwise the difference; "New" when that window was empty; only growth shows a badge, a fall or an equal count shows none; badges are grayscale until the tile is hovered, half gray on touch screens), from `created_at` with no snapshot table, so deletions do not show in the change; documents count only `ready`, artifacts skip takedowns, connectors count `ready` and enabled; metrics in `LANDING_METRICS`, `server/utils/landing/stats.ts` |
| `:home-features{set="steps"}`        | `steps`                                | the "How it works" grid; on phones one tile with a line from step to step |
| `:home-features{set="features"}`     | `features`                             | the full feature grid; on phones rows that open on tap, like the FAQ |
| `:home-features{set="benefits"}`     | `benefits`                             | customer-outcome benefits grid (3 items); on phones full-width tiles |
| `:home-testimonials`                 | `useCases` (optional)                  | **unused by the landing**: the "Who is it for?" bubble is plain markdown now; component and key kept for reuse |
| `:home-comparison`                   | `comparison`                           | short table of the rows without a `group`, the other rows behind one button by topic, the cost note, then the method and the sources behind "How we compared" (BES-736) |
| `:home-video`                        | `video`                                | custom Video.js v10 player (DaisyUI-themed): quality switch, captions, chapter markers, hover thumbnails; streamed from CMS_BUCKET with Range |
| `:home-faq`                          | `faqs`                                 | also emitted as FAQPage structured data          |
| `:home-stars`                        | — (live from `/api/v1/github/stars`)   | live GitHub star count                           |
| `:::home-cta`                        | inline `primary`/`secondary`/`align`   | small CTA block, edited in place; each CTA accepts optional `icon` |

### Frontmatter keys — Studio editability

| Key          | Studio form type     | Notes                                                      |
| ------------ | -------------------- | ---------------------------------------------------------- |
| `title`      | text                 | Page `<title>` tag                                         |
| `description`| textarea             | SEO meta description and OG description                    |
| `hero`       | object               | headline, subheadline, eyebrow, CTAs (each CTA: `label`, `href`, optional `icon`), optional `guideLink` (`label`, `href`; small text link under the CTAs) |
| `carousel`   | array of objects     | `src`, `alt`, `caption` per slide                          |
| `steps`      | array of objects     | `icon`, `title`, `body` per step                           |
| `features`   | array of objects     | `icon`, `title`, `body` per feature                        |
| `benefits`   | array of objects     | `icon`, `title`, `body` — customer-outcome wording         |
| `useCases`   | array of objects     | optional and currently unused (see `:home-testimonials`); `icon`, `persona`, `scenario`, `payoff` |
| `comparison` | object               | `caption`, `columns[]`, `rows[]{label, group?, values[]}`, `moreLabel?`, `note?`, `method?`, `priceDate?`, `sources[]?`; see "The comparison table" below |
| `video`      | object               | `src`, `poster?`, `caption?`, `qualities[]{src,size,label?}`, `captions[]{src,label,srclang,default?}`, `markers[]{time:"m:ss",label}`, `thumbnails?` — see Demo video player note below |
| `faqs`       | array of objects     | `question`, `answer` — also powers FAQPage JSON-LD         |

So to change the carousel images you edit the **`carousel`** list in Page
Settings; the `::home-carousel` placeholder in the body just marks where it
appears. To move the demo earlier in the conversation, drag the
`::home-carousel` bubble up in the body.

**One order for every list of features** (BES-734). The feature grid, the
carousel, the comparison rows, the FAQ, the stats tiles
(`app/components/content/HomeStats.vue`), the help topics (`order` in
`content/help/*.md`) and the README list follow the same groups. Put a new
feature into its group, not at the end of the list. A list skips what it does
not cover.

1. The app itself, prices, models and keys
2. Answers: reasoning, web search, then deep research right after it
3. Voice: input, chats, then read aloud
4. What a chat creates: images, documents, artifacts, code
5. Projects, memory, past chats and files
6. Connected services: Google, connectors, skills, extra checks
7. The chat itself: context panel, branching, sharing

Icons use [Lucide](https://lucide.dev) names, e.g. `lucide:layers`. Links
starting with `http(s)://` open in a new tab automatically; `#anchors` and
`/paths` stay in the same tab.

### The comparison table

The table had grown to 26 rows and 7 columns, so nobody could read it on a phone
(BES-736). The owner chose this layout on 2026-12-25:

- **A row without `group` is always visible.** Keep these to about 8, only where
  Besidka differs from the subscriptions. Every new feature gets a row **with** a
  `group`, so it goes behind the button and the short table stays short.
- **Rows with the same `group` form one topic**, in the order in which the groups
  first appear. Keep them in the "One order for every list of features" above.
- **One column per service, not per plan.** Where the plans of a service differ,
  the cell says so (`Yes, limited on Go`), and `method` names the plans.
- **Cell values:** `yes` and `no` show a mark. Words after `Yes,` or `No,` go
  under the row name (`Yes, in the mobile app`). `Not listed by ...` shows a
  dash. Other text, for example a price, is shown in the cell, one line per part
  between commas, so keep it to a word or two.
- The parser is `app/utils/comparison-cell.ts`. The Markdown version for agents
  prints the values as written, so they must read well on their own.

---

## 4. Running Nuxt Studio

Studio (`nuxt-studio`) is **self-hosted** in this app — there is no dependency
on the nuxt.studio cloud. It behaves differently in dev vs production:

### Local editing (development) — the "Edit this page" button

```bash
pnpm run dev          # http://localhost:3000
```

Open the site and look for the **"Edit this page"** floating button in the
**bottom-left** corner. Click it to open the visual editor. In dev, edits sync
**straight to your local files** (`content/index.md`) — no account, no OAuth,
no env vars required.

> There is **no `/_studio` route in development** — that route only exists in a
> production build (so `http://localhost:3000/_studio` returning 404 is
> expected). Likewise, **Publish (Git commit) is disabled in dev**: you save to
> the local file and commit with git yourself.

You can of course also just edit `content/index.md` in your code editor — both
paths write the same file, and the page hot-reloads.

### Production editing — the `/_studio` route

On a deployed build, the editor lives at **`/_studio`** (the default
`studio.route`). To enable sign-in and publishing, set GitHub OAuth credentials
as deployment secrets (names verified against the module source):

```
STUDIO_GITHUB_CLIENT_ID=...
STUDIO_GITHUB_CLIENT_SECRET=...
NUXT_STUDIO_AUTH_SESSION_SECRET=...   # random, 32+ chars; Studio 404s without it
STUDIO_GITHUB_MODERATORS=...
```

Create them at GitHub → Settings → Developer settings → OAuth Apps → New OAuth
App, with **Authorization callback URL** `https://<your-domain>/_studio`. The
repository is already configured in `nuxt.config.ts`:

```ts
studio: {
  repository: {
    provider: 'github',
    owner: 'besidka',
    repo: 'besidka',
    branch: 'main',
  },
},
```

Then deploy. Visit `https://<your-domain>/_studio`, sign in with GitHub, edit
visually, and **Publish**, which commits the change to `content/studio`. The
"Studio Publish" workflow merges it, and the deploy pipeline ships it.

> Studio publishes by committing to Git, so a content change goes live the same
> way a code change does: pull request → build → deploy. The deploy also changes the
> `buildId` that keys the route cache of `/`, `/byok`, `/memory`, the legal pages
> and the guides, so no page keeps serving the previous text
> (`docs/static-page-cache.md`).

> **Alternative**: the nuxt.studio cloud editor can also connect to this repo
> (it's the same module). Self-hosting `/_studio` keeps everything on your own
> domain; check <https://nuxt.studio> if you prefer the hosted route.

---

## 5. Production deploy — create the CONTENT_DB database

Local dev/preview use a local D1 emulation, but production needs a real,
**dedicated** D1 database for content (kept separate from the app's `DB`).

```bash
# 1. Create the production content database
pnpm wrangler d1 create besidka-content
#    → copy the printed database_id

# 2. (optional) a separate database for the preview environment
pnpm wrangler d1 create besidka-content-preview
```

Then replace the `"database_id": "TO_BE_CREATED"` placeholders in
`wrangler.jsonc` for the `CONTENT_DB` binding — there are **two** blocks (the
preview env around line 39 and the production env around line 107). Use the
real ids you just created.

Build and deploy as usual:

```bash
pnpm run build
pnpm run deploy
```

On the first request after deploy, Nuxt Content loads its content dump into
`CONTENT_DB` automatically (no manual migration step). After a content change
is published in Studio, the rebuild + redeploy refreshes it.

> **Studio production editing (optional)** also needs GitHub OAuth credentials
> so editors can authenticate and publish. If you enable it, create a GitHub
> OAuth app and provide its client id/secret to the deployment as secrets, per
> the current <https://nuxt.studio> docs. This is **not** required for the site
> to build, deploy, or be edited locally.

---

## 6. Gotchas / notes for maintainers

- **Never point `CONTENT_DB` at the `DB` binding.** They are isolated on
  purpose; Content writes its own tables.
- **Do not prerender `/`.** It fails on this preset because the Node
  prerenderer can't load `cloudflare:workers` imports. Runtime SSR already
  produces full HTML for SEO.
- **MDC nesting**: in `content/index.md` the bubble uses `::home-bubble` and the
  nested widget is indented two spaces with one extra colon (`:::home-widget`).
- **Adding a new widget**: create `app/components/content/HomeX.vue` (delegating
  to a real UI component), then use it as `::home-x` in the markdown.

- **The help page is another Content collection.** `content/help/*.md` (the
  `help` collection, `app/pages/help.vue`) is plain how-to text, one file per
  feature, shown on `/help` in `order` and anchored by file name
  (`/help#connectors`). It is `noindex` and not in the sitemap (`docs/seo.md`,
  "The shared help page"). Adding a collection needs the dev content DB reset
  (`rm -rf .data/content`) and reaches production like the legal pages
  (`docs/legal.md`, "How legal text reaches production").

### Demo video player

- The player is `app/components/landing/VideoPlayer.client.vue` (client-only),
  rendered through the shared Video.js v10 skin `app/components/Video/Shell.vue`
  and themed to DaisyUI via `app/assets/css/video-player-theme.css`
  (`--video-*` custom properties on `--color-accent`/glass; scoped to
  `.landing-player`). Architecture, workarounds and upgrade notes:
  `docs/video-player.md`.
  The section is the `::home-video` bubble in `content/index.md`; the player
  config lives in the `video:` frontmatter.

#### Assets

The video is a real 99-second silent promo, not a placeholder. Renditions
(bucket key = local filename in `.files/`):

| Key | Rendition |
| --- | --- |
| `demo-1080.mp4` | 1920×1080 |
| `demo.mp4` | 1280×720, the fallback starting quality and the hover-thumbnail source |
| `demo-360.mp4` | 640×360 |
| `demo.en.vtt` | English captions, committed at `scripts/cms-assets/demo.en.vtt` |

The poster is the committed `public/promo/poster.webp` (served from the app,
not R2). The MP4s are **not** committed (`.files/` is gitignored — large
binaries); they live in the `CMS_BUCKET` R2 bucket.

- The promo is a HyperFrames composition. The **source project lives outside
  this repo** (archived in the owner's design folder). To change the video,
  re-render it there, encode the three renditions as below, and copy them into
  `.files/<key>`. `cms-bucket-manager.mjs` fails with a pointer to this section
  when a video is missing from `.files/`.
- Renditions were encoded as H.264 High, `yuv420p`, CRF 21 (1080p) / 23 (720p)
  / 26 (360p), a fixed 2-second GOP (keyframe every 2 s, so seeking and
  mediabunny thumbnail decoding stay cheap), and `+faststart` (moov atom at the
  front, so `preload="metadata"` needs only the first range request). No audio
  track.
- `pnpm run cms:files:upload` (`scripts/cms-bucket-manager.mjs`) works in two
  phases. **Preflight:** every asset is prepared and validated before anything
  is written: videos must exist in `.files/` and are validated with
  **mediabunny** (H.264 check, duration, dimensions); the captions are
  *always* copied from the committed `scripts/cms-assets/demo.en.vtt` over
  `.files/demo.en.vtt`, so a stale local copy can never be uploaded. **Upload:**
  each asset is PUT into `CMS_BUCKET` via `pnpm exec wrangler` (argv, no shell,
  no `npx`). It never downloads or generates a video. Local persisted R2 is
  the default target; `--remote` and `-e production` target remote R2.
- By default an object already present in the bucket is **skipped**. The
  existence check **fails closed**: wrangler has no `info`/`head` command, so
  the script runs `r2 object get --pipe`, reads at most the first 64 KiB, and
  kills it; only the exact "The specified key does not exist" error means the
  object is absent. Any other failure (auth, network, wrong bucket, a wrangler
  change) aborts the run instead of overwriting blindly.
- `--force` overwrites existing objects, e.g. after re-rendering:
  `pnpm run cms:files:upload --remote --force` (preview). Overwriting
  production (`--remote -e production --force`) additionally requires
  `--yes`; without it the script prints the key list with sizes and durations
  and exits non-zero. `--force` and `--yes` are rejected for `download`, which
  pulls the objects back into `.files/` and skips files already there.

#### Replacing the promo (cache-safe URLs)

`/videos/*` answers with `Cache-Control: public, max-age=86400`, so a
re-uploaded `demo*.mp4` under the same URL can stay stale in browsers for a
day. Version the URLs in `content/index.md` instead of renaming objects: bump
`?v=<n>` on `video.src`, every `video.qualities` entry and `video.poster` in
the change that replaces the files (the poster is a static file served with
`max-age=0, must-revalidate`, so its query only keeps the pair in step). The
route reads the name from the router param, so the query never reaches the
allow-list or the R2 key. Bump the captions URL too when `demo.en.vtt` changes.
Then upload with `--force`.

On 2026-10-26 the three renditions were replaced (`?v=2`): frame 0 is now the
composed hook title, the same image as the new poster, and from frame 1 on the
video is unchanged (same 1620 frames, captions and markers). The splice and
its checks are described under "First frame" in `docs/key-guides.md`.

Since 2026-12-25 (`?v=10`, BES-744) the promo also shows deep research on any
model and a voice chat, and every scene was captured again from the current UI.
The research scene replays a real run with Claude Haiku 5.5 and Exa: 60 sources
for $0.13. The voice chat uses the real interface with a mocked provider and a
demo conversation. Chats, files and connectors in the video are demo data.

#### Serving: one R2 read per request

`server/routes/videos/[name].ts` serves a fixed allow-list (`demo.mp4`,
`demo-360.mp4`, `demo-1080.mp4`, `demo.en.vtt`, plus the key guide and memory
explainer videos and the two MCP reviewer demos, see
`docs/mcp-marketplaces.md`; anything else is 404). Only
`GET` and `HEAD` are accepted; every other method is `405` with
`Allow: GET, HEAD`. Successful responses carry `Accept-Ranges: bytes` and
`Cache-Control: public, max-age=86400`; **all** responses carry
`X-Content-Type-Options: nosniff`, and every error response (400, 404, 405,
412, 416, 503) carries `Cache-Control: no-store` so an edge or browser never
caches a failure (a 412 additionally keeps only its `ETag`).

Every request costs one Worker request and **one R2 operation**: the route
calls `CMS_BUCKET.get(name, { range, onlyIf })` and streams the body (never
buffered). `onlyIf` is the incoming request `Headers`, so R2 evaluates the
conditionals. `range` is an explicit `R2Range` built from the parsed header,
never the raw headers, so garbage cannot reach R2. There is no preceding
`head()`.

- **Ranges** (`server/utils/landing/video.ts`) follow RFC 9110. `parseRangeSpec`
  parses the syntax, `parseRangeHeader` resolves it against `object.size`
  *after* the read: an end past EOF is **clamped** to the last byte (`206`,
  `Content-Range: bytes a-<size-1>/<size>`); a range is unsatisfiable only when
  its start is at or beyond the size or start > end. Unsatisfiable, malformed
  (`items=0-10`) and multi-range requests answer `416` with
  `Content-Range: bytes */<size>`; the unread body is canceled. Malformed and
  multi-range requests are read *without* a range so they cost no `head()`.
- **Conditionals.** R2 returns an object without a body when `onlyIf` fails.
  The route then picks the status itself: `412` if `If-Match` or
  `If-Unmodified-Since` failed (checked against the object's ETag and upload
  time), otherwise `304` (`If-None-Match`/`If-Modified-Since`, weak ETags
  compare weakly). A malformed `If-Match`/`If-None-Match` makes workerd throw
  while parsing `onlyIf`; that is caught and answered `400`, not `500`.
- **`If-Range`.** The range is read speculatively; if `If-Range` is not equal
  to the object's current strong ETag the `Range` is ignored and the full
  object is served as `200`. That mismatch path (rare: resumed downloads of a
  replaced file) costs a second R2 read.
- `head()` is used on exactly one path: R2 itself throwing "range not
  satisfiable" (code 10039), to learn the size for that `416`. Local miniflare
  does not throw there and returns the whole object instead, which is why the
  post-read validation exists.
- `HEAD` requests do the same `get()`, cancel the body and return a bodyless
  `Response` that carries the real `Content-Length`/`Content-Range`. Note that
  `wrangler dev` omits `Content-Length` on every HEAD response, including
  static assets, so it cannot confirm that header locally (the headless
  `nuxt dev` server does show it); check `curl -I` against a deployed preview.

#### Why it loads lazily

Each Range request is one Worker request **and** one R2 Class B read. Both
come with 10M/month included on Workers Paid, and R2 egress is free, so normal
traffic is far inside the free quotas. The risk is abuse (a script hammering
`/videos/*`), not organic viewers. To keep organic traffic at the minimum:

- `app/components/content/HomeVideo.vue` mounts `LazyLandingVideoPlayer` only
  once the section is within ~300px of the visible area (VueUse
  `useIntersectionObserver`, `rootMargin: 300px`, one-shot). The page does not
  scroll the viewport: `app/app.vue` wraps it in a `flex-1 overflow-y-auto`
  region (`js-page-content`), which is passed as the observer `root`. Without
  it the margin would be measured against the window and the lookahead would
  never fire. Until then the component renders the skeleton, so a visitor who
  never scrolls down makes **zero** `/videos/*` requests.
- The `<video>` uses `preload="metadata"` (set on the `<video>` the
  page renders; Video.js does not replace the media element), so mounting costs only the metadata range plus the captions
  file.
- Hover thumbnails are **not** generated on mount or on play. `loadThumbnails()`
  starts once, on the first `pointerenter`/`focusin` on the Video.js time slider
  (the only moment a preview is needed). Starting it on `play` would run a
  second full decode of the same file alongside playback and double the
  download. Generation takes an `AbortSignal`
  (`useLandingVideoThumbnails.generate`): aborting disposes the mediabunny
  `Input`, stops the frame loop and resolves `null`; the player aborts on
  unmount. Playback never waits on it.

#### Owner action item: rate-limit `/videos/*`

The route has no per-client throttle and Cloudflare does not cache Worker
responses by default, so cap abuse at the edge. In the Cloudflare dashboard for
the zone: **Security → WAF → Rate limiting rules → Create rule**, match
`URI Path` starts with `/videos/`, count by IP, e.g. 120 requests per 10
seconds (a normal viewer issues well under a dozen), action *Block* (or
*Managed challenge*) for 10 minutes. This is a dashboard step; nothing in the
repo configures it. Tighten after checking Workers/R2 analytics.

#### Why progressive MP4 on R2 (not HLS, Stream or Media Transformations)

Decision record from the 2026-10-22 investigation into adaptive delivery for
the demo video. Dollar figures and per-play request counts are estimates, not
measurements.

- **HLS is not Cloudflare Stream.** HLS is a file format (playlists plus
  segments) and can be served as static files from R2 with no per-minute
  billing. Stream is the per-minute service: about $5 per 1000 minutes stored
  (prepaid) plus $1 per 1000 minutes delivered. For the current scenario (11
  clips, about 6.6 minutes in total, about 10k plays a month) that is roughly
  $11-14 a month. The same traffic through R2 and the Worker route is about
  $0: tens of thousands of Worker requests and R2 Class B reads against 10M
  free each, and R2 egress is free.
- **Why not static CMAF HLS on R2 now.**
  - The clips run 34-99 s, so adaptive bitrate has nothing to adapt to: the
    player would pick a rendition once and finish before it could switch.
  - A play costs roughly 10-12 requests (master playlist, media playlist,
    init segment, then the segments) against a few Range reads for one MP4.
  - It needs an encode step, a cache-everything rule, and route changes
    (allow-list entries and playlist/segment `Content-Type`s).
  - Video.js `<hls-video>` (SPF) is beta and unverified on iPhone.
    `<hlsjs-video>` hides the renditions on Safari's native HLS path unless
    MSE is forced.
  - mediabunny reads the MP4 for hover thumbnails anyway, so the MP4 stays
    regardless.
- **Why not Cloudflare Media Transformations.** It belongs to the Stream
  product family, outputs H.264 only, has no adaptive bitrate, does not
  document Range or seek behavior on transformed output, does not document
  its spritesheet layout, and adds first-request encode latency.
- **Why not `<source media>`.** The `media` attribute is evaluated once at
  load (WHATWG), it is untested under Video.js, and it would remove the
  manual quality menu.
- **What we do instead.** Progressive H.264 MP4 with `+faststart`, three
  renditions, the manual quality menu, and a starting rendition chosen by the
  rendered player width, the pixel density and the network (see
  `docs/video-player.md`, "Starting quality").
- **Revisit triggers.** Clips longer than about 2-3 minutes, millions of plays
  a month, or measured mobile start-up problems. The next step is static CMAF
  HLS on R2 (mediabunny's `HlsOutputFormat`, or ffmpeg
  `-hls_segment_type fmp4 -hls_flags single_file`), still not Stream.
- **Edge caching.** The current route has no CDN cache in front: Workers run
  before the cache, so every request is a Worker plus an R2 read. If traffic
  grows, serve the bucket through an R2 custom domain with a Cache Rule; that
  is the documented way to edge-cache R2 objects.

#### Player behavior

- **Markers** are authored in the `video.markers` frontmatter as `"m:ss"`
  timecodes (quote them — unquoted `0:12` is parsed by YAML as a number) and
  turned into a Blob-URL WebVTT chapters track, which the Video.js time slider
  renders as segments separated by gaps (cue-point pins are not implemented
  upstream, https://github.com/videojs/v10/issues/1442). A click near a
  chapter start snaps to it. The promo has sixteen chapters: Any model,
  Desktop and phone, Reasoning, Search and cost, Deep research, Voice input,
  Voice chats, Images, Documents, Artifacts, Code and diagrams, Projects and
  files, Google, Connectors and approvals, Skills and commands, Get started.
  They follow the order of the feature list on the home page.
- **Hover thumbnails** are generated on the client: mediabunny streams the MP4
  via `UrlSource` (Range) and decodes frames with `CanvasSink` into a sprite,
  exposed as a Blob-URL WebVTT storyboard track (cues carry `#xywh` into the
  sprite) that the slider preview renders (`useVideoTimeline`). A hidden-`<video>` canvas-seek fallback covers browsers without WebCodecs.
- mediabunny is in `vite.optimizeDeps.exclude` (`nuxt.config.ts`) — its Web
  Worker breaks under Vite's dep pre-bundler otherwise.

## 7. Troubleshooting

### "table _content_landing has N columns but M values" / content vanishes in Studio

This means **`content.config.ts`'s schema changed** (a frontmatter field was
added/removed) while Studio still has a **browser-cached draft DB on the old
schema**. Studio keeps a SQLite mirror + drafts in the browser (IndexedDB); the
server can't reset it. After any schema change, reset the browser state once:

1. Stop & restart `pnpm run dev` (rebuilds the server DB on the new schema — we
   also `rm -rf .data` to be sure).
2. In the browser: DevTools → **Application → Storage → Clear site data** for
   `http://localhost:3000`, then hard-reload. (Or use Studio's "discard local
   changes" if shown.) This makes Studio re-download the new schema + content.

The page itself (server-rendered) is unaffected — only Studio's local editor
cache needs the reset. Keep the schema stable to avoid repeating this.

### Studio reverts a change I made in the file

Opening the dev editor syncs Studio's draft back to the file. Edit a value in
**either** the file **or** Studio in a given session, not both. The file is the
build source of truth; if it drifts, restart dev or edit the field in Studio.

### `<svg> attribute width/height: Expected length, "xs"` console errors

These come from **Studio's own editor chrome** (its toolbar icons), not the
site — none of the landing components pass `size="xs"`. Harmless.
