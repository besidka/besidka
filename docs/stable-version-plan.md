# First stable version: plan

What takes Besidka from the MVP stage to its first stable version. The owner
set the scope and the order on 2026-12-26. The tickets are in the Linear
project "First stable version" (P-BES-5).

| Order | Milestone | Tickets |
|---|---|---|
| 1 | Organizations | BES-758 to BES-769 |
| 2 | Flexible self-hosting | BES-770 to BES-784 |
| 3 | Docs at `/docs`, blog at `/blog` | BES-785 to BES-788 |
| 4 | Release 1.0 | BES-789 |

Phase 6 (scheduled routines, BES-790) and phase 7 (browser agent, BES-791) of
`docs/agentic-capabilities-roadmap.md` wait until this version is out.

## 1. Organizations

An organization adds its provider keys once. People join it and chat without
their own keys.

### 1.1 Who can do what

| Role | Can |
|---|---|
| Site admin | Decide who may create an organization, set seats, allow features, suspend |
| Owner | Everything an admin can, plus single sign-on, email domain, transfer, delete |
| Admin | Invite and remove people, manage keys, turn features and models on or off, see usage |
| Member | Use the organization's keys in its space. Never sees a key |

### 1.2 Decisions

- **One sign-in for everyone.** The organization admin area is separate, the
  sign-in is not. A second sign-in would mean a second set of passwords,
  sessions and security bugs.
- **Two kinds of space in one account:** personal, and one for each
  organization. The space decides which keys and features a chat uses. Keys
  never cross between spaces, unless the organization lets members use their
  own keys in its space.
- **Admins see usage totals, never the text of a member's chats.** The site
  admin sees neither.
- **When a member leaves,** the organization's chats become unavailable to
  them. The owner can delete those chats, not read them.
- **An organization can only narrow.** The order of checks is: in the build,
  allowed by the host, by the site admin, by the organization, turned on by the
  member. It extends the registry in `docs/feature-flags.md`.
- **Two-factor sign-in is required** for owners and admins, because they hold
  the keys.
- **Joining comes in steps:** invitation by email, then a work email domain
  proven by a DNS record, then OIDC single sign-on. SAML and SCIM wait until an
  organization asks (BES-768).

### 1.3 Building blocks

- The `organization` plugin that ships with `better-auth`: roles, invitations,
  the active organization on the session, a member limit that can be a function,
  so the site admin sets the seats.
- `@better-auth/sso` (MIT) for OIDC. Checked on 2026-12-26: version 1.7.32
  together with the organization plugin starts in the Workers runtime with a D1
  binding, and the compressed bundle grows by about 375 KB. A real sign-in was
  not checked. Two of its hooks need interactive transactions, which D1 does not
  have.

### 1.4 Where the work is

Keys, not sign-in. A key is read by `userId` in more than 25 places: provider
and gateway utilities, custom research, voice, read aloud, code execution, skill
upload, Brave and Exa, memory. The first ticket (BES-758) puts one resolver in
front of all of them. The organization key is then one more case in that
resolver.

## 2. Self-hosting

### 2.1 Host layers

The app stays one code base. A host is a Nuxt layer in `hosts/<name>/` that
`nuxt.config.ts` extends, chosen by `BESIDKA_HOST`. The layer sets the Nitro
preset and says where data, files and jobs live.

| Need | Cloudflare | VPS, Docker, Coolify | AWS | Vercel |
|---|---|---|---|---|
| Database | D1 | SQLite file (libSQL) | Turso or a libSQL server | Turso |
| Files | R2 | Disk or S3 | S3 | S3-compatible storage |
| Short-lived data | KV | Table | Table | Table |
| Images | Cloudflare Images | sharp | sharp | sharp |
| Documents | Renderer Worker | In the app's process | In the app's process | In the function |
| Email | Cloudflare Email | SMTP | SMTP or SES | SMTP |
| Jobs | Cron triggers | Timer in the server | Timer in the server | Vercel cron |
| Custom research | Workflows | Queue in the database | Queue in the database | Open (BES-776) |

Order: Cloudflare moves into its own layer with no change in behavior, then
Docker, then Vercel, then AWS with the same Docker image.

### 2.2 SQLite everywhere, not Postgres

Every table, all migrations, about 340 `sql` fragments and the message search
(FTS5) are written for SQLite. Postgres, for example Neon, needs a second schema
and a second migration history for good. Turso speaks SQLite over the network and
is in the Vercel Marketplace, so one schema serves every host.

NuxtHub was compared too. It also keeps a separate schema for each database, and
its Vercel Blob files are always public, which is wrong for chat files. Thin
adapters of our own are smaller for this code base.

### 2.3 Limits of each host

- **Vercel:** 4.5 MB per request through a function, so large files need signed
  direct uploads. Cron on the Hobby plan runs once a day, so Besidka needs Pro.
  A function stops after 300 s on Hobby and 800 s on Pro.
- **AWS:** App Runner is closed to new customers, so ECS Express Mode. The
  container has no permanent disk, so the database is outside it.
- **Coolify:** the one-click catalog needs at least 1,000 GitHub stars. A
  compose file works without it.
- **Every host except Cloudflare:** `cf-connecting-ip` must not be trusted
  (BES-777). Artifacts that run code need a second address (BES-778).

### 2.4 Leaving features out of the build

`NUXT_FEATURES_DISABLED` hides a feature, its code stays in the build. The plan
is `besidka.config.ts` with a host and a list of features, where each optional
feature is a layer in `layers/<feature>/` behind the capability contract in
`server/capabilities/`. Tables stay in every install, so a feature can be added
later. besidka.com keeps everything. This was **not** part of the proof of
concept, so BES-783 starts with one small feature and a measurement.

`npx create-besidka` (BES-784) asks for the host, the features and the
organization mode, writes the configuration and starts or deploys the app. Each
question also has a flag, so an agent can run it.

## 3. Proof of concept, 2026-12-26

Goal: show that every Cloudflare service can be replaced without a rewrite.
It ran only in a cloud session. Nothing was deployed and no code was merged.

**What changed:** `nuxt.config.ts`, three host layers and one folder of adapters
that offer the same interface as the Cloudflare bindings. No other app or server
file. An alias replaces the `cloudflare:workers` import, which only 14 server
files use.

**Results:**

| Check | Result |
|---|---|
| Build for a plain Node server | Passed, about 2 minutes, 194 MB on disk |
| Sign-up, sign-in, encrypted key, upload, download, streamed chat, history, delete on that server | Passed, with a SQLite file and files on disk, against a mock model provider |
| Picture conversion and a PDF made by the model | Passed (sharp, renderer in the app's process) |
| The whole Playwright suite against that server | 327 of 330 passed, 2 of them on a second try. 8 were skipped |
| Build for Vercel | Passed. The function is 123 MB of the 250 MB limit |
| The same user flow on the Vercel function, run locally | Passed, with a libSQL server over HTTP and an S3 server |
| Build for Cloudflare through the new host layer | Passed, and pages and sign-up work in the local Workers runtime |

The three browser tests that failed have known causes. One reads the local D1
through wrangler, and the record it looks for was in the SQLite file. Two cover
custom deep research, whose engine has no replacement for Workflows yet
(BES-776). They stopped before a run because the server had no search prices
configured.

**Found on the way:**

- Old migrations do not run on libSQL. `20250708162612_icy_zombie` uses
  `"tools"` in double quotes as text, which only D1 accepts. New installs need a
  baseline schema and CI must run new migrations on both (BES-773).
- The MinIO image is no longer on Docker Hub. RustFS worked as the S3 server.

**Not checked:** a deployment to Vercel or AWS, a real Turso database, email,
custom deep research, statistics, two copies of the server at once.

## 4. Docs and blog

- **`/docs`:** a separate app in `apps/docs/` and a separate Worker on
  `besidka.com/docs*`, so docs change together with the code and deploy on their
  own. Built on Docus, a Nuxt layer with search, MCP, `llms.txt` and skills. Its
  assistant stays off, because the host would pay for it. Comark is a Markdown
  parser, not a docs site.
- **Checked with a small test site:** Docus 5.15.1 works under `/docs`. Pages,
  raw Markdown, `llms.txt`, `llms-full.txt`, MCP, skills and the sitemap all
  answer below that path. The favicon and `robots.txt` come from the main site.
  Not checked: `npx skills add` with an address that has a path.
- **`/blog`:** a separate app in the same repository. It can move to its own
  repository later.
- The developer notes in this folder stay here. The site has its own content.

## 5. Risks

| Risk | Answer |
|---|---|
| One space reads the data or uses the key of another | One resolver, one space check, tests that try to break it, strict review |
| Account takeover through single sign-on | Verified domains only, never `trustEmailVerified`, own pull request |
| Besidka processes data on behalf of an organization | Legal texts before organizations open to others (BES-769) |
| Each host adds work to every change | Same test set for each adapter, browser tests on the Docker build (BES-782) |
| Nitro 3 and Nuxt 5 arrive during this work | Host layers stay thin. Do not wait for them |

## 6. Sources

Read on 2026-12-26.

- [Better Auth organization](https://www.better-auth.com/docs/plugins/organization), [SSO](https://www.better-auth.com/docs/plugins/sso)
- [Nuxt layers](https://nuxt.com/docs/4.x/guide/going-further/layers), [NuxtHub database](https://hub.nuxt.com/docs/database)
- [Vercel function limits](https://vercel.com/docs/functions/limitations), [Vercel cron](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Turso on Vercel](https://vercel.com/marketplace/tursocloud)
- [ECS Express Mode](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-overview.html), [Coolify catalog rules](https://coolify.io/docs/get-started/contribute/service)
- [Docus](https://docus.dev), [Workers routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)
