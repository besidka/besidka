# First stable version: plan

What takes Besidka from the MVP stage to its first stable version. The owner
set the scope and the order on 2026-12-26. The tickets are in the Linear
project "First stable version" (P-BES-5).

| Order | Milestone | Tickets | Audit |
|---|---|---|---|
| 1 | Organizations | BES-758 to BES-769, BES-792, BES-817 to BES-829, BES-832, BES-849 | BES-858 |
| 2 | Site keys and default models | BES-797 to BES-809 | BES-859 |
| 2a | Color themes, started early on 2026-12-27 | BES-835 to BES-841 | None |
| 3 | Flexible self-hosting | BES-770 to BES-784, BES-811, BES-830 | BES-861 |
| 4 | Docs at `/docs`, blog at `/blog` | BES-785 to BES-788 | BES-862 |
| 5 | Release 1.0, with a full refresh of the home page, the carousel and the promo video | BES-789, BES-843 to BES-846 | |

The owner added stages 2 and 2a, and connectors and shared projects in stage 1,
on 2026-12-27, and the full refresh in stage 5 on the same day. Telemetry of an
organization (BES-849) joined stage 1 on 2026-12-28.

Each stage except color themes ends with a security audit of its new code
(section 4a). The owner added this on 2026-12-28 and decided that color themes
do not need one. The other stages are not finished, and their features do not
open to everyone, before their audit is done.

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
  organization asks (BES-768). OpenID Connect is built (BES-767,
  `docs/organizations.md`, "Company sign-in").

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

### 1.5 Connectors and shared projects

The full plan is in `docs/organization-connectors-and-projects.md`.

- **Connectors:** admins choose what the space may use and set each connector up
  once. Members then sign in with one click with their own account. A service
  account for everybody is possible where the service has one, never for Google
  or Slack.
- **Requests:** a member asks for a connector with a reason, admins have a
  waiting list and approve, decline or block.
- **Shared projects:** instructions, files and a shared memory for a team. Chats,
  documents and artifacts stay private until their author shares them.
- Connectors come first, then projects. Both are built before stage 2.

### 1.6 Telemetry to the organization's own service

An owner or admin enters one OTLP address and its key, and the organization
gets its usage, errors and admin changes in its own monitoring service
(BES-849). One form fits every service that takes OpenTelemetry logs, such as
Axiom, Datadog and Grafana. Only a short list of fields leaves Besidka: the
person, the model, tokens, cost, the kind of an error and the change of an
admin. Never the text of a chat, a location or the message of an error. See
"Telemetry" in `docs/organizations.md`.

## 1a. Site keys and default models

Built after organizations and before the split into layers. The full plan is in
`docs/site-keys-and-default-models.md`.

- **Default models in the admin area.** The site admin picks the starting model
  for chat, dictation, voice chat, read aloud and background work, instead of in
  code. It works only for people who never picked a model.
- **No extra request.** The values travel in the features answer that the server
  already sends with a chat page. The cache is replaced on change, not once a
  day.
- **Free access.** The site admin adds keys for the whole site and picks, model
  by model, what people may use without their own key. An organization's or a
  person's own key always comes first.
- **Dates and a banner** that says what works without a key, from when and until
  when.
- **Limits** per person, per day and in total. Spending is checked in D1 before
  each request, and the offer stops by itself.

It comes before the layers for two reasons: it extends the key resolver and the
model allowlist while they are fresh, and the layers then split code that no
longer changes its key rules.

## 1b. Color themes

Low priority, but before 1.0. The themes for people started on 2026-12-27, in
parallel with stage 1, because they depend on nothing. The full plan is in
`docs/color-themes.md`.

- **For people:** fourteen ready-made themes first, then own colors from the
  Tailwind palette only. Besidka picks the shades, so text stays readable.
- **For organizations:** a default theme, a switch for members' own colors, and
  only light or only dark with the switcher hidden everywhere.
- **Checked on a production build:** opacity classes, skeletons and gradients
  follow a color that changes at runtime.

It comes before the layers, so they split finished code. It blocks nothing and
can move.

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

### 2.5 A clean install

Nobody clones the repository to run Besidka. There are three ways to have it,
and the installer picks the first or the second from the answer about the host.

| Way | For | What is in the folder |
|---|---|---|
| Docker image | VPS, Coolify, AWS | `compose.yaml` and `.env`. No Node, no build, all features inside |
| Package | Cloudflare, Vercel, or a build with fewer features | `package.json`, the lockfile, pnpm settings, `nuxt.config.ts` with one `extends` line, `besidka.config.ts`, the environment file, and the files of the chosen host only |
| Clone | People who change the code | The whole repository |

In the package way Besidka is one npm package, `besidka`, that holds the app and
all hosts (BES-811). `wrangler`, `wrangler.jsonc` and the Worker types appear
only when the host is Cloudflare. The second proof of concept (3.2) ran this way.

**What is Cloudflare's in the root of the repository today:**

| Item | Can it move to `hosts/cloudflare/` |
|---|---|
| `wrangler.jsonc`, `worker-configuration.d.ts`, `env.d.ts` | Yes. Types, local migrations and a Worker build passed with the file there |
| `wrangler`, `@cloudflare/workers-types` and the scripts that call wrangler | Yes, into a `package.json` of that folder |
| `server/entry/cloudflare-module.ts`, `server/routes/cdn-cgi`, the Cloudflare parts of `nuxt.config.ts` | Yes, with BES-771 |
| `workers/` | Yes, after shared code leaves it. The app imports the document renderer from there, and every host needs the files of the artifact runtime |
| `.dev.vars` | Can stay. Wrangler reads another path through `--env-file` |
| `.github/workflows`, version overrides and `allowBuilds` in `pnpm-workspace.yaml`, the lockfile | No. GitHub and pnpm read them only there |
| Type names such as `KVNamespace` and `R2Bucket` in about 95 files | Later. Neutral names can replace them step by step |

So a clone keeps a few mentions of Cloudflare, and an installed folder has none.

Traps for the move (BES-771):

- `scripts/ci/pr-ops.mjs` and `preview-deploy.yml` compare a changed path with
  `wrangler.jsonc` in the root. After a move these guards pass everything, with
  no error. Change them in the same pull request.
- Wrangler puts the local database beside its configuration, and `pnpm run dev`
  looks in the root. Set the path for both, or migrations and the app use
  different databases.
- Nitro looks for `wrangler.jsonc` in the root to decide if it turns Node
  compatibility on. Without the file the build passes and pages open, but the
  Worker does not see its variables and sign-up answers 500. The Cloudflare
  layer must set `nitro.cloudflare.nodeCompat: true`.
- A preview deploys with the configuration from `main`, so the pull request that
  moves the file runs with the old path.

### 2.6 Updates

`npx besidka update` for the package, a new image for Docker. Both do the same:

1. Show what the release changes and whether it touches this install.
2. Take a backup: a copy of the SQLite file, a D1 bookmark or a Turso dump.
3. Raise the version and build (package), or pull the image (Docker).
4. Run the new migrations and record them in the same table on every host.
5. Check that the app answers. If it does not, go back to the previous version.

Rules that make this safe:

- Migrations stay additive, so the previous version runs on the new schema.
  Going back needs no restore of the database.
- Besidka does not start on a database that is newer than itself.
- An update may skip versions. The release holds everything before it.
- The Docker container takes the backup and migrates when it starts.

### 2.7 One version for everything

Besidka has one version number. Host layers, feature layers and the installer
carry the same number, even when a release changes only one of them. Separate
versions would give combinations that nobody has tested.

Each release says whom it affects: everyone, one host or one feature. CI works
this out from the changed paths (`hosts/<name>/`, `layers/<feature>/`), and
anything outside them affects everyone. The release carries the answer as data
too, with marks for migrations, breaking changes and security fixes. So
`update` can say "This release changes only AWS, you can skip it". A security
fix that affects the install never gets that advice.

besidka.com still deploys every merge. A release is a tagged point (BES-789).

## 3. Proof of concept

### 3.1 Without Cloudflare, 2026-12-26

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

### 3.2 As a package in an empty folder, 2026-12-27

Goal: show that Besidka runs from an npm package, not from a clone. The app was
packed locally and installed in an empty folder with the Node host. Nothing was
published or deployed.

| Check | Result |
|---|---|
| Install with pnpm | Passed, 11 s with a warm cache. The package is 11.9 MB |
| Build in that folder | Passed, under 2 minutes |
| Files in the root | Configuration, lockfile and build output. No wrangler, no Worker types, no Workers runtime in `node_modules` |
| Sign-up, sign-in, key, files, streamed chat, history, search, delete | All 13 steps passed, against a mock model provider |
| 16 pages opened in a browser, from a copy of the build without `node_modules` | No server or page error |
| Install with npm | Builds, but `/signin` answers 500. 11 server files import `zod` from a path that is not in the output |
| 5 newer migrations on a database made from an older baseline | Passed on libSQL. Same tables and columns as a new install, the data stayed |
| Cloudflare build with `wrangler.jsonc` in `hosts/cloudflare/` | Passed with `nodeCompat` set (2.5). Pages, API and sign-up work in the local Workers runtime |

The package way works, so there is no need to download a whole release and
delete the other hosts. It is not ready as it is: BES-811 lists what the package
needs. The main points are aliases that lead into the package, exact Vue
versions in the folder's pnpm settings while Vue 3.6 is a release candidate, and
the patch of `vue-router`, which does not travel with an npm package. The
installer uses pnpm.

**Not checked:** Docker, Vercel, AWS and Cloudflare from the installed package,
a build without a feature, the memory a build needs on a small server.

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

## 4a. Security audit after each stage

When the code of a stage is merged, that code is audited with
[Cloudflare's security audit skill](https://github.com/cloudflare/security-audit-skill).
Its ticket is the last one of the stage. Color themes have no audit, by the
owner's decision. The skill was used here once before, see
`docs/security-audit-2026-10.md`.

### 4a.1 The tool

- **Pinned version:** commit `ff8913ca900023b4b50b7d0db54fb9c321d7d29f`
  (2026-12-17). Clone it outside this repository and follow its files. The copy
  in `.agents/skills/security-audit/` is from September 2026 and has only the
  older and much longer way of working.
- **Read before use:** `SKILL.md`, `UNIT-REVIEW.md` and every script that a run
  starts. Take a newer commit only after reading what changed, and write the new
  hash here.
- **It needs** Node.js 18 or later, git, and an agent that can start other
  agents. The default audit only reads code and runs none of it.

### 4a.2 A run

1. Start in a disposable cloud session, from a fresh clone of `main` with full
   history. Note the commit. No `.dev.vars` file is needed, and none may be
   there.
2. List the files that the stage added or changed and pass them as `--scope`.
   Add the files that decide access for them, even if the stage did not change
   them.
3. Run `advise.cjs` with this scope. It prints the steps and an estimate of
   agents and hours.
4. Run the unit review, the second check of every finding, the cross-unit pass,
   and the other steps that `advise.cjs` lists. Give it the baseline of the last
   audit when there is one.
5. If a critical or high finding is confirmed in stage 1 or 2, add the second
   unit pass. These stages hold other people's keys and chats, and one pass
   misses a part of the defects.

Estimates of `advise.cjs` on 2026-12-28, at medium effort with 4 agents at a
time: about 230 agents and 4 hours for everything merged since stage 1 began,
fewer when only the files of stage 1 are in the scope. The whole repository
would take about 500 agents and 9 hours, which is why each audit covers one
stage.

### 4a.3 What never leaves the session

- The code goes only to the model that does the audit. No secrets, no user data
  and no production data are part of a run.
- No requests to besidka.com, to a preview, to a real database or to the
  Cloudflare API. What only a live service can answer is written down as a
  question and checked by hand.
- The dependency check may send the names and versions of public packages to the
  OSV database and the public registries. The lockfile is public anyway.

### 4a.4 Findings

This repository is public, and its Linear tickets are mirrored to public GitHub
issues. So until the fix is live:

- The report, the findings and the baseline stay in the owner's private project
  files. They are never committed.
- Tickets, branch names, commit messages, pull requests and their comments do
  not say what the weakness is or how to use it. A neutral title such as
  "tighten the check of project files" is enough.
- A pull request with a fix shows the weakness in its diff, so it is merged as
  soon as its review and CI are clean.

| Severity | Before the stage is finished |
|---|---|
| Critical, high | Fixed, live and checked again by a fresh agent. If the weakness is already open to people, the fix goes before all other work |
| Medium | Fixed, or a written decision of the owner to leave it |
| Low | Listed in the report |

After the fixes are live, a short record goes to `docs/`, in the form of
`docs/security-audit-2026-10.md`: the audited commit, the scope, what was fixed,
and what was left on purpose without details that help an attacker.

## 5. Release 1.0

The release itself, version numbers and the changelog are in BES-789.

### 5.1 The full refresh

After all the stages, everything that shows Besidka to people is made again
once, and goes live together with the release:

| Part | What is done | Ticket |
|---|---|---|
| Home page | Features, comparison table, FAQ, statistics, self-hosting block and the rest, then README, guides and help topics | BES-843 |
| Carousel | Every slide compared with the real screen, stale ones captured again, new slides for the new features | BES-844 |
| Promo video | A new version with the new features, old scenes shot again where the screen changed | BES-845 |
| Posts | A wave about the release, the video and each stage, then the details | BES-846 |

The rules of the page, and how to replace the video, are in
`docs/landing-studio.md`.

### 5.2 Each feature on the way

The refresh does not replace the work of each stage:

- A user-facing feature brings its own home page changes: the feature list, the
  comparison table, the FAQ and a carousel slide.
- These changes go live when the owner opens the feature to everyone, not when
  its code merges. A feature that is still hidden is never on the home page.
- Each feature also gets a set of post topics: one introduction and a few
  details. They wait without a date until the owner opens the feature, and the
  facts are checked again at that moment.

## 6. Risks

| Risk | Answer |
|---|---|
| One space reads the data or uses the key of another | One resolver, one space check, tests that try to break it, strict review |
| Account takeover through single sign-on | Verified domains only, never `trustEmailVerified`, own pull request |
| A shared connector or project shows people more than they may see | Own accounts by default, two memories, one access check, strict review (BES-817, BES-818) |
| A weakness in a new stage reaches everyone | A security audit of each stage before it opens (4a) |
| Besidka processes data on behalf of an organization | Legal texts before organizations open to others (BES-769) |
| Many accounts or a mistake empty the site's keys | A required total limit, a daily limit for the site, a stop button that works at once (BES-802, BES-803) |
| Provider or credit terms do not allow sharing | Only models whose terms were read, written consent where needed (BES-808) |
| Each host adds work to every change | Same test set for each adapter, browser tests on the Docker build (BES-782) |
| The package builds in the repository and breaks in an empty folder | CI packs it, installs it in an empty folder, builds and opens pages (BES-811) |
| An update breaks somebody's install | Backup first, additive migrations, a check after the update, a way back (BES-773, BES-784) |
| Nitro 3 and Nuxt 5 arrive during this work | Host layers stay thin. Do not wait for them |

## 7. Sources

Read on 2026-12-26, the security audit skill on 2026-12-28.

- [Better Auth organization](https://www.better-auth.com/docs/plugins/organization), [SSO](https://www.better-auth.com/docs/plugins/sso)
- [Nuxt layers](https://nuxt.com/docs/4.x/guide/going-further/layers), [NuxtHub database](https://hub.nuxt.com/docs/database)
- [Vercel function limits](https://vercel.com/docs/functions/limitations), [Vercel cron](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Turso on Vercel](https://vercel.com/marketplace/tursocloud)
- [ECS Express Mode](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-overview.html), [Coolify catalog rules](https://coolify.io/docs/get-started/contribute/service)
- [Docus](https://docus.dev), [Workers routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)
- [Security audit skill](https://github.com/cloudflare/security-audit-skill)
