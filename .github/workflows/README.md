One production deployment at a time. A new merge queues behind the running
deploy (newest pending run wins) instead of canceling it, because a cancel
between `migrations apply` and the Worker deploy can leave production with a
new schema and old code.

# GitHub Actions Workflows

CI/CD workflows for building, testing, and deploying Besidka to Cloudflare Workers.

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                      WORKFLOW ARCHITECTURE                       │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Pull Request (same-repo)                                        │
│  ├─ preview-build.yml (pull_request, unprivileged)               │
│  │   ├─ gate (PR open? build or reuse?)                          │
│  │   ├─ static | unit | integration | build (full suite)         │
│  │   ├─ e2e x3 shards (after build)                              │
│  │   └─ summary (PR comment + pending deploy status)             │
│  │                                                               │
│  ├─ scripts-check.yml (scripts/, .github/ or their tests)       │
│  │                                                               │
│  ├─ pr-check.yml (always: attribution, the required CI status)   │
│  │                                                               │
│  └─ preview-deploy.yml (workflow_run, privileged)                │
│      ├─ Checkout default branch (tooling, wrangler.jsonc)        │
│      ├─ Download artifacts into .output/ and .drizzle/ only      │
│      ├─ Apply DB migrations from PR .drizzle artifact            │
│      │   ├─ DB          (.drizzle/migrations)                    │
│      │   └─ CONSENT_DB  (.drizzle/migrations-consent)            │
│      ├─ wrangler preview --env production --name pr-{number}    │
│      └─ Comment preview URLs + metrics on PR                     │
│                                                                  │
│  Pull Request closed (merged or not)                             │
│  └─ preview-cleanup.yml (pull_request, any base branch)          │
│      └─ wrangler preview delete --name pr-{number}               │
│                                                                  │
│  Push to Main (Production)                                       │
│  └─ production.yml                                               │
│      ├─ gate (reuse the merged PR's full-suite result?)          │
│      ├─ static | unit | integration (skipped when reused)        │
│      ├─ build (always) → e2e x3 shards (skipped when reused)     │
│      ├─ deploy job (main only, after all of the above)           │
│      │   Migrates the DBs and deploys main's own build           │
│      │                                                           │
│      ├─ auth-smoke job (after deploy, auth-smoke.yml)            │
│      │   Social start + callback, OAuth metadata, smoke sign-in  │
│      │                                                           │
│      ├─ indexnow job (after deploy)                              │
│      │   No-op without INDEXNOW_KEY; else submits changed pages  │
│      │                                                           │
│      ├─ mcp-registry job (after deploy)                          │
│      │   Publishes server.json's version unless already listed   │
│      │                                                           │
│      └─ deploy-preview job (after deploy)                        │
│          ├─ Apply DB + CONSENT_DB migrations to the preview DBs  │
│          └─ wrangler preview --env production --name preview     │
│              (long-lived Preview, rebuilt from main)             │
│                                                                  │
│  Preview URLs (Cloudflare Workers Previews, one Worker):         │
│    https://{deployment-id}-besidka.chernenko.workers.dev         │
│    https://pr-{number}-besidka.chernenko.workers.dev             │
│    https://preview-besidka.chernenko.workers.dev (main)          │
│  Production:                                                     │
│    https://besidka.com                                           │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

## Workflows

### `auth-smoke.yml` - Sign-in smoke on a live host

Runs `scripts/ci/auth-smoke.mjs` against `https://besidka.com`: after every
production deploy (called from `production.yml`, a failure marks the deploy
run red), every day at 06:17 UTC, and by hand with any `base-url`. It checks
the Google and GitHub sign-in start (provider URL, exact https `redirect_uri`,
`state`, S256 PKCE), that a callback with a made-up `state` redirects to the
error page on the https host (an http redirect there is the BES-489 failure),
that both OAuth metadata documents list only https endpoints on the host, and,
once the `AUTH_SMOKE_EMAIL`, `AUTH_SMOKE_PASSWORD` and `AUTH_SMOKE_TOKEN`
secrets exist, a full email and password sign-in, `get-session` and sign-out
with the synthetic smoke account. The credentials are only sent to
`https://besidka.com`; a run with another `base-url` skips the sign-in check.
Set the repository variable `AUTH_SMOKE_REQUIRE_SIGN_IN=true` once the
secrets are in place, so a missing secret fails instead of skipping. See
`docs/auth-security.md`, "Sign-in safety net".


### `preview-build.yml` - PR Build & Test

Triggers on `pull_request` events targeting `main` only (`branches: [main]`).
An umbrella child PR (base is the parent feature branch) never triggers this
workflow, and since `preview-deploy.yml` only runs off this workflow's
`workflow_run` completion, it gets no build or deploy; the parent PR that
targets `main` builds everything. A native GitHub stacked PR is evaluated as if
it targeted the base of the stack, so every layer triggers the workflow, but the
`gate` job's guard (`stack == null || stack.position == stack.size`) skips
every job unless the PR is the top layer. `preview-deploy.yml` detects such a
run by the missing `preview-build` artifact and exits without deploying. CI runs
the full suite, so the top layer tests every layer below it. See
`docs/stacked-prs.md`. Runs in the PR author's context without access to
secrets.

The jobs form a parallel graph instead of one long serial job:

```
gate ─┬─ static ───────────────────────────────┐
      ├─ unit (shards 1/3 to 3/3) ─────────────┤
      ├─ integration ──────────────────────────┼─ summary
      └─ build ─── e2e (shards 1/3 to 3/3) ───┘
```

1. `gate` checks the PR is still open, then runs
   `scripts/ci/resolve-preview-build-source.mjs` to decide between building
   and reusing an earlier build (see below). It replaces the former
   `check-pr-state` and `check-latest-commit` jobs, so a PR pays for one
   short job before the real work starts
2. `static` ("Lint & typecheck") runs ESLint and the Nuxt type check, then
   "Check that migrations are committed": it runs `pnpm run db:generate` and
   `pnpm run db:consents:generate` and fails the PR when `git status
   --porcelain -- .drizzle` is not empty, that is, when the Drizzle schema
   changed without a committed migration. The error points at the D1 migration
   safety rules (review the SQL for `DROP TABLE`)
3. `unit` and `integration` run the full suites on every PR. `unit` is three
   parallel shards named `Unit tests (i/3)` (`pnpm run test:unit
   --shard=i/3`, which vitest splits by a hash of the spec path across both
   the node and the nuxt project; each shard also runs `pnpm run
   test:cookie-consent`, which takes about 4 seconds). `integration` stays one
   job (`pnpm run test:integration`): it runs next to `build` and finishes
   about when `build` does, so sharding it would not shorten the run. The
   affected-test selection (`scripts/test-affected*.mjs`) is no longer part of
   CI; it only drives the local hooks and `pnpm run test:affected`
4. `build` builds the application and uploads the `preview-build` and
   `preview-drizzle` artifacts. The `preview-drizzle` artifact holds the
   committed `.drizzle` directory; nothing generates migrations in CI
5. `e2e` runs after `build` as three parallel shards of the full suite
   (`node scripts/ci/e2e-shards.mjs i/3`, which runs the spec files of shard
   `i` and nothing else; see "E2E shards" below). Each shard downloads the
   `preview-build` artifact and has its own `wrangler dev` and local D1, so
   shards never share state. Inside a shard two lanes run side by side,
   each with its own `auth.setup` user and one worker. Every shard
   uploads `playwright-report-<i>` (always) and `wrangler-logs-<i>` (on
   failure). `fail-fast` is off so one failing shard does not hide the others
6. `summary` runs only when `gate` did not skip and every other job succeeded,
   `e2e` included. It reads the per-job timings from the GitHub API
   (the `job-durations` action), comments the build results on the PR (the
   E2E time is the slowest shard) and sets the pending `Preview Deploy`
   status

All jobs check out the PR head SHA (`github.event.pull_request.head.sha`),
never GitHub's ephemeral merge ref, at the default depth (only `gate` fetches
full history); see `docs/ci-pull-request-checkout-ref.md`.

Because every PR run is a full-suite run, `production.yml` can trust it: a push
to `main` skips its own test jobs when the merged PR passed this workflow and
only ignorable, non-blocking files differ from the pushed commit (see
`production.yml`).

**Skipping builds.** A run skips the `static`, `unit`, `integration`, `build`
and `e2e` jobs only when everything changed since the last commit that was
actually built successfully for this PR is ignorable. The resolver lists
successful `preview-build.yml` runs for the PR, takes the newest one whose
`preview-build` and `preview-drizzle` artifacts are still downloadable and
whose commit is an ancestor of the PR head, and diffs that commit against the
head. Non-ignorable files in that range, no qualifying run, expired artifacts,
rewritten history or any API/git error all resolve to a normal build. The
ignored list lives in the script and must stay identical to
`on.pull_request.paths-ignore` (a unit test enforces it).

When it skips, `reuse-build` ("Reuse previous build", which `needs: gate`)
downloads both artifacts from the source run and re-uploads them under the same
names with the same retention, comments which build was reused, and sets the
pending `Preview Deploy` status. `preview-deploy.yml` is unchanged and finds the
artifacts on the skipping run, so it re-deploys the last built code. This
also redeploys a preview whose earlier deploy was canceled. All of this logic
lives in `preview-build.yml` because `workflow_run` workflows always execute
the copy on the default branch. See `docs/cloudflare-previews.md` →
"Skipping builds".

### `preview-deploy.yml` - PR Deploy

Triggers on `workflow_run` completion of Preview Build. Runs in the base repo's context with access to secrets, and never runs PR code or PR-selected tooling: it checks out the default branch, exactly like `preview-cleanup.yml`.

1. Check the build run's `preview-build` artifact. If the run uploaded none
   (a skipped non-top stack layer), set the `Preview Deploy` status to
   `success` with "Skipped (no build for this commit)" and stop. If it
   uploaded one that has since expired (a late re-run), fail the step with an
   error asking for a Preview Build re-run and set the `Preview Deploy` status
   to `failure`. Then extract
   PR number and SHA from `workflow_run` event context (not from artifacts). When `pull_requests` is empty (GitHub clears it once the PR is closed or merged), look up the open PR whose own head is that SHA in the head repository (so stacked PRs whose history merely contains the commit are never matched); if none is open, emit a notice, set the pending `Preview Deploy` status to `success` with a "Skipped" description, and end the run successfully without deploying
2. Check whether the PR changes `wrangler.jsonc` (`config-drift` step, via
   the paginated pulls files API, which lists every changed file). It records
   `true` (with a warning that the preview deploys with the default branch's
   `wrangler.jsonc`), `false`, or `unknown` when the API call fails; a failed
   check only warns and never fails the job
3. Check out the default branch (`persist-credentials: false`), then
   `rm -rf .drizzle` so main's tracked migrations cannot mix with the PR's
4. Download the `preview-build` artifact into `.output/` and the
   `preview-drizzle` artifact into `.drizzle/` from the same build run
5. Integrity check: before anything is installed, fail the job if
   `git status --porcelain --ignored --untracked-files=all` reports any
   change outside `.output/` and `.drizzle/` (an artifact trying to overwrite
   tooling, `package.json` or the lockfile)
6. Verify migrations: the artifact's `.drizzle/` must match the PR commit's
   tracked `.drizzle/` blob for blob (git blob SHAs from the GitHub trees API
   against `git hash-object` of each extracted file). A mismatch fails the job
   with instructions to run `pnpm run db:generate` and
   `pnpm run db:consents:generate` locally, review the SQL and commit it
7. Install `pnpm`, Node and dependencies from the default branch's
   `package.json` and lockfile
8. Apply preview D1 migrations from the PR's `.drizzle` artifact with plain
   `pnpm exec wrangler d1 migrations apply ... --remote` (no
   `cloudflare/wrangler-action`, so no third-party action holds the token)
   - `DB` from `.drizzle/migrations`
   - `CONSENT_DB` from `.drizzle/migrations-consent`
9. Create or update the Cloudflare Preview named `pr-{number}` with
   `pnpm exec wrangler preview --env production --name pr-{number} --json`,
   using the default branch's `wrangler.jsonc`; the per-deployment URL and the
   stable PR URL are read from the JSON output (falling back to the
   deterministic `pr-{number}-besidka` URL)
10. Comment preview URLs and metrics on PR, including a `Wrangler config` row
   that says `default branch` (`false`), `default branch (this PR's
   wrangler.jsonc changes are not deployed)` (`true`), or `not checked (default
   branch used; could not list PR files)` (`unknown`). The commit status reads
   `Deployed to preview`, `Deployed (default-branch wrangler.jsonc)` or
   `Deployed (wrangler.jsonc check skipped)` respectively

### `preview-cleanup.yml` - PR Preview Cleanup

Triggers on `pull_request` `closed` (merged or abandoned) for a
same-repository PR with any base branch; there is no `branches` filter, so
umbrella children and stack layers also run it (a missing Preview counts as
success, so they cost about one to two runner minutes each), and a PR
retargeted after it deployed still gets its Preview deleted. Same-repository
PRs get repository secrets under `pull_request`; the job checks out only the
default branch and never PR code. It runs `wrangler preview delete --name
pr-{number} --env production --skip-confirmation` (and the artifacts runtime
preview of the same name); a preview that no longer exists is treated as
success. Concurrency is per PR.

A daily `schedule` run (03:17 UTC) and `workflow_dispatch` (input `days`,
default 3) sweep the previews of every same-repository PR closed in the last
`days` days. The sweep covers the closes the event run cannot: a PR closed by
Dependabot (Dependabot-triggered runs get no repository secrets, so the event
run skips them), a conflicting PR (GitHub starts no `pull_request` workflow
for it), and a branch that still carries an older copy of this workflow.

It used `pull_request_target` until 2026-12-09 (BES-555). GitHub blocks that
event on public repositories by default since 2026-12-02 and the runs ended
in "Startup failure", so previews were not deleted from 2026-12-06 until the
sweep ran.

### `production.yml` - Production Deploy

Triggers on push to `main`, and manually via `workflow_dispatch`. The jobs
form a parallel graph:

```
gate ─┬─ static ───────────────────┐
      ├─ unit (3 shards) ──────────┤
      ├─ integration ──────────────┼─ deploy ─┬─ indexnow
      ├─ build ─── e2e (3 shards) ─┘          └─ deploy-preview ─┐
      └─ playwright-cache                                       └─ cleanup
```

**gate** ("Gate"): Decides whether the test jobs can be skipped, with
`scripts/ci/resolve-production-test-source.mjs`. On a push to `main` it finds
the merged PR that produced the commit (`commits/<sha>/pulls`, matching
`merge_commit_sha`), fetches `refs/pull/<n>/head` and looks through that PR's
successful Preview Build runs, newest first, at most ten. A run qualifies when
both hold:

- `git diff` between its head commit and the pushed commit lists only
  skip-safe paths: ignorable ones (the list `preview-build.yml` uses for
  `paths-ignore`, imported from `resolve-preview-build-source.mjs`) that are
  not skip-blocking. `SKIP_BLOCKING_PATTERNS` in the script names the ignorable
  paths that still change what CI does or checks: `scripts/**`,
  `.github/actions/**`, `preview-build.yml` and `production.yml`. Docs,
  `AGENTS.md` and the other workflows are skip-safe. The reason lists the
  blocking paths (the first five)
- It was a full-suite run: `Lint & typecheck` (ESLint, type check, migration
  check), `Integration tests` and `Build` succeeded with those steps, and
  every `Unit tests (i/N)` shard from 1 to N succeeded with `Run all unit
  tests` and `Run cookie-consent module tests`, and every `E2E tests (i/N)`
  shard from 1 to N succeeded with `Run all E2E tests`

Runs made before PRs ran the full suite have different step names and never
qualify. A reuse-only run ("Reuse previous build") never qualifies either, its
test jobs were skipped, although the run it reused can. A manual dispatch, a
dry run, a direct push, no qualifying run, a force-pushed history or any API or
git error all resolve to `skip-tests=false`, so uncertainty always runs the
tests. The script never fails the job; it writes `skip-tests`, `source-run-id`,
`source-sha`, `pr-number` and `reason` outputs and a job summary section.

The `gate` job is not a single point of failure. The downstream jobs use
`!cancelled()` in their `if:`, so a failed `gate` (an empty `skip-tests`
output) does not skip them: the test jobs and `build` still run and `deploy`
still requires every test job to succeed. Only a canceled run stops them.

**static**, **unit**, **integration**: Lint + typecheck and the "Check that
migrations are committed" step, the full unit suite as three shards (`Unit tests
(i/3)`, each also running the cookie-consent module tests, `pnpm run
test:cookie-consent`), and the full integration suite. They run in parallel,
need only `gate`, and are skipped when `gate` outputs `skip-tests=true`.

**build**: Builds the application, extracts the bundle size and uploads the
`preview-build` artifact (retention one day). It always runs (unless the run
is canceled), even when the tests are skipped: main builds and deploys its own
build, so the artifact's `buildId` is the `main` commit SHA.

**playwright-cache** ("Warm Playwright cache"): Runs only when the tests are
skipped, and does only the `playwright` composite action. Without it no E2E
job would run on `main`, `main` would never save a cache entry for a new
Playwright version, and a new PR branch can only restore the cache that `main`
saved. It is `continue-on-error`, so a failed install never reddens the run.

**e2e**: After a successful `build`, and skipped with the other test jobs when
`gate` outputs `skip-tests=true`, three parallel shards of the full Playwright
suite (`node scripts/ci/e2e-shards.mjs i/3`), each with its own `wrangler dev`
and local D1. Each shard downloads the `preview-build` artifact, so
E2E tests the exact bundle that `deploy` ships. Shards upload
`playwright-report-<i>` and, on failure, `wrangler-logs-<i>`.

**deploy** ("Deploy to Production"): Needs `gate`, `static`, `unit`,
`integration`, `build` and every `e2e` shard, and uses `!cancelled()` so skipped
test jobs do not skip it. It runs only for `github.ref == refs/heads/main` with
`dry-run` not set, when `build` succeeded, and either `gate` output
`skip-tests=true` or `static`, `unit`, `integration` and every `e2e` shard
succeeded. A failed or canceled test job that ran therefore blocks the deploy.
It downloads the `preview-build` artifact (no rebuild), applies the committed
remote migrations to both production databases (`DB`, then `CONSENT_DB`) and
deploys the Worker. It then reads the job timings and writes a markdown run
summary (a `Tests` row saying `reused from PR #<n> (run <id>)` or `ran on
main`, stage durations, bundle size, total time, deployed URL) to the job
summary.

**Dry run and non-main dispatch.** `workflow_dispatch` takes a boolean
`dry-run` input (default `false`). With `dry-run: true`, or when dispatched
from any ref other than `main`, `deploy` is skipped, and `indexnow`,
`deploy-preview` and the migrations skip with it because they depend on
`deploy`, and `cleanup-preview-build-artifact` skips too, so the artifact
expires on its own after one day. A dry run never reuses a PR's tests, so
`static`, `unit`, `integration`, `build` and `e2e` all run and no remote
database or Worker is touched.

**Post-deploy jobs and `!cancelled()`.** `indexnow`, `mcp-registry`,
`deploy-preview` and `cleanup-preview-build-artifact` all carry
`!cancelled() && needs.deploy.result == 'success'` in their `if:`. Without
`!cancelled()`, GitHub's implicit `success()` skips every descendant of a
skipped job, and on the skip-tests path the test jobs are skipped, so these
jobs would be skipped even though `deploy` succeeded (run 41732870499).

**indexnow**: Runs after `deploy`. A no-op unless the
`INDEXNOW_KEY` secret exists. When it does, and the push changed a public
page (`content/`, public `app/pages/`, landing components), it reads the live
sitemap, checks `https://besidka.com/indexnow-key.txt` serves the same key,
and submits the sitemap URLs to IndexNow. See `docs/seo.md` → "IndexNow".

**mcp-registry**: Runs after `deploy` (main only, not on a dry run). Reads
the `server.json` version and stops when the MCP Registry already lists it.
Otherwise it installs the pinned `mcp-publisher` (SHA-256 checked against the
release's checksums file), logs in with the `MCP_REGISTRY_PRIVATE_KEY` secret,
publishes, and fails unless the version comes back `active`. On pull requests,
the `static` job's `scripts/mcp-version-guard.mjs` step makes sure a changed
MCP surface comes with a higher `MCP_SERVER_VERSION`. See
`docs/mcp-marketplaces.md`.

**deploy-preview**: Runs after `deploy`. Downloads the
`preview-build` artifact (the build of this exact `main` HEAD, whose tests ran
on `main` or reused from the merged PR's full-suite run), applies the committed
remote migrations to both preview databases (`DB`, then `CONSENT_DB`) and
updates the long-lived Preview named
`preview` with `wrangler preview --env production --name preview`. There is
no version lookup or PR-alias promotion any more: the previous
`resolve-preview-context`, `update-preview` and `deploy-preview-fallback`
jobs (and the stacked-merge edge case they handled) are gone because every
push to `main` redeploys the same Preview from its own build. The job
installs dependencies through the shared `setup` action, a plain
`pnpm install --frozen-lockfile` (not `--ignore-scripts`), so `postinstall`'s
`nuxt prepare` runs and `.nuxt/tsconfig.json` exists — `drizzle-kit generate`
loads the root `tsconfig.json`, which `extends` that file, and hard-fails
without it.

**cleanup-preview-build-artifact**: Runs only after `deploy` and
`deploy-preview` both succeed and deletes the run's `preview-build` artifact.
It runs only when `deploy` and `deploy-preview` both report `success`, not
under `if: always()`, on purpose: the E2E shards and `deploy` download that
artifact, so keeping it after a failed, canceled or dry run lets "Re-run
failed jobs" re-run a failed E2E shard or deploy job without an "Artifact not
found" error. A failed run, a canceled run or a dry run leaves the artifact in
place until its one-day retention expires it, and a failed-jobs re-run that
then succeeds also re-runs this skipped cleanup job.

Both `deploy` and `deploy-preview` apply migrations to
`DB` and `CONSENT_DB` unconditionally on every run — an earlier git-diff-based
`drizzle-changed` gate was removed because a diff of only the current push's
before/after SHAs could permanently miss a migration if an unrelated prior
run failed before reaching the migration step. `wrangler d1 migrations apply`
is idempotent — it only runs migrations not yet recorded in each database's
`d1_migrations` table, so applying both every time (even when neither
changed) is a harmless no-op.

### Shared composite actions

Four local composite actions in `.github/actions/` hold the steps the workflows
share. Callers must run `actions/checkout` first because a local
action is read from the checked-out workspace.

- **`setup`** installs pnpm, Node.js 24 (with the `pnpm` store cache) and runs
  `pnpm install --frozen-lockfile`. The optional `install-args` input is
  appended to the install command. It runs `postinstall`, so `nuxt prepare`
  has already generated `.nuxt`; typecheck needs no separate `dev:prepare`.
- **`playwright`** resolves the Playwright version, restores Playwright
  Chromium from the cache and installs it on a cache miss (see "Playwright
  cache" below). It needs `pnpm install` to have run, so call it after `setup`.
  `prepare-e2e` uses it, and so does the `playwright-cache` job of
  `production.yml`.
- **`prepare-e2e`** downloads the `preview-build` artifact into `.output/`,
  runs the `playwright` action, applies the committed `DB` and `CONSENT_DB`
  migrations to the local D1 (it generates nothing, so E2E tests exactly the
  migrations in the PR), and writes the `.dev.vars` file that `wrangler dev`
  reads. It assumes checkout and `setup` already ran.
- **`job-durations`** reads this run's jobs from the GitHub API
  (`actions/runs/{id}/attempts/{attempt}/jobs`) and outputs `static`, `unit`,
  `integration`, `build`, `e2e` and `total`. Each value is `Xm Ys`, or
  `skipped` when no job with that name succeeded. `unit` and `e2e` are the
  slowest successful shard (jobs whose name starts with `Unit tests` or
  `E2E tests`). The calling job needs `actions: read`.

**E2E shards.** Playwright's `--shard` cuts contiguous blocks with the same
number of tests, which left one shard 2 to 3 times longer than the fastest.
`scripts/ci/e2e-shards.mjs` lists the spec files with `playwright test --list`,
weighs each with `tests/e2e/shard-weights.json` (seconds per spec file; a file
that is not in the table counts 4 s for each of its tests, so a new spec is
never skipped), spreads them over the shards with the longest-processing-time
rule and runs the files of its shard. Every shard computes the same assignment,
so each test runs exactly once.

A shard runs its files in two **lanes** (`LANES_PER_SHARD`), side by side on
one runner. The script passes the files of each lane in `E2E_LANES`, and
`playwright.config.ts` turns every lane into its own `setup-<n>` and
`chromium-<n>` project with one worker and its own signed-in user, so the specs
that use that user never see each other's chats and history. The lanes do share
one server, one D1, one IP address and the account `e2e-admin@example.com`,
which several specs sign in to: a spec must not change state that another spec
reads (the specs with the admin account mock their lists),
and a spec that needs the signed-in state reads it from
`testInfo.project.use.storageState`, not from a file path. After tests are added
or get much slower, refresh the table from a green run's reports:
`gh run download <run id> -p 'playwright-report-*' -D /tmp/e2e-reports`, then
`node scripts/ci/e2e-shard-weights.mjs /tmp/e2e-reports`. A stale table only
makes the shards less even; it never drops a test. Changing the shard count
means changing the `shard:` matrix in both workflows and the contract spec.

**Playwright cache.** `playwright` caches `~/.cache/ms-playwright` under the
key `{os}-{arch}-playwright-{Playwright version}-chromium-headless-shell`. The
version comes from `playwright --version`, so the cache follows the installed
Playwright instead of the whole lockfile. Only the headless shell is
installed (`playwright install chromium --only-shell`) because headless runs
use it, and without `--with-deps`: the `ubuntu-24.04` image already has the
Chromium libraries, and `--with-deps` once spent 7 minutes downloading fonts
from a slow apt mirror. The install is wrapped in `timeout 180` (composite
steps cannot set `timeout-minutes`). Do not set `PLAYWRIGHT_BROWSERS_PATH` in
YAML `env`: the runner never expands `~` there, so the browsers landed in
`<repo>/~/.cache/ms-playwright` and the cache step never saved anything. The
Linux default is already `~/.cache/ms-playwright`.

### `scripts-check.yml` - Scripts Check

Triggers on `pull_request` events targeting `main` (`opened`, `synchronize`,
`reopened`) only when the PR changes `scripts/**`, `tests/unit/scripts/**`,
`tests/unit/providers/**`, `tests/unit/workflows/**`, or a workflow or composite
action in `.github/`, and only for same-repository PRs. `scripts/**` is in the `paths-ignore` of `preview-build.yml` and
`production.yml`, so without this workflow a scripts-only PR would get no CI at
all, although `resolve-preview-build-source.mjs` and
`resolve-production-test-source.mjs` now decide what CI builds and tests. One
job ("Lint & test scripts", `ubuntu-24.04`, read-only `contents`) checks out the
PR head, runs the `setup` action, then `pnpm exec eslint scripts` and
`pnpm exec vitest run tests/unit/scripts tests/unit/providers
tests/unit/workflows`, which also hold the contract tests of the workflows
(BES-421). Concurrency is
per PR and cancels in-progress runs. A PR that also changes application code
runs this workflow next to `preview-build.yml`, which already runs the same
specs in its full unit suite.

### `pr-check.yml` - PR Check

Runs on every pull request, with no path filter, and reports the two results
the ruleset of `main` requires (BES-645):

- the **PR check** job (`scripts/ci/attribution.mjs`) fails on a tool
  attribution line in a commit, the title or the body, and on a commit made
  with a tool identity. It runs again when the title or body is edited. The
  husky `commit-msg` hook makes the same check on each commit.
- the **`CI`** commit status (`scripts/ci/merge-gate.mjs`) is green when every
  workflow that the changed files need has passed on the head commit.
  `preview-build.yml` and `scripts-check.yml` have path filters, so neither can
  be a required check itself: a documentation pull request would wait for it
  forever. The status is set when the pull request changes and again when one
  of the two workflows ends. A lower layer of a native stack stays pending,
  because only the top layer builds.

Both run the scripts of `main`, never the copy in the pull request, so a change
to a checker applies only after it is merged.

### `pr-ops.yml` - PR Ops

Opens, edits and merges pull requests, attaches screenshots and deletes leftover
branches, so that no agent needs the owner's computer for it (BES-645). Start it with the client,
which waits for the result:

```bash
node scripts/pr.mjs open --title 'fix(chat): ...' --body-file body.md
node scripts/pr.mjs edit 123 --body-file body.md
node scripts/pr.mjs attach 123 01-picker-light.png 02-picker-dark.png
node scripts/pr.mjs merge 123 --sha <reviewed head commit>
node scripts/pr.mjs delete-branch fix/BES-1-dropped --sha <its last commit>
```

`merge` needs no typed approval. `scripts/ci/pr-ops.mjs` refuses it unless the
head is still the reviewed commit, every check is green and no production
deploy is running. It never merges a changed line that names the switches of the
notice emails or of the feature rollout, the baseline consent version or the
legal approval tables, or a migration with `DROP TABLE` or a table rebuild: the
owner merges those on GitHub. This also stops ordinary edits of the admin legal
code, on purpose. A change of the legal notices or the consent version, the text
of a legal page, any other migration and a change of the migration folder need
`--owner-approved`, given only after the owner approved that change (BES-731).
The flag is a promise of the caller, not a check, so the run lists the paths it
was used for. A merged notice emails nobody until the owner approves it in
`/admin/legal`, but from its `publishedAt` it shows the in-app banner and an
entry in the change history without that approval. A higher consent version asks
nobody again until the owner approves it there. A lower one, for example a
mistyped date, asks everyone again right after the deploy, so check the value.

The job runs in the `pr-ops` environment, which holds `PR_OPS_TOKEN` and accepts
deployments from `main` only, so a workflow file on another branch cannot read
the token. The token is a fine-grained personal access token of the owner,
limited to this repository, with read and write access to contents, pull
requests, issues and workflows. A pull request opened with the default workflow
token would not start CI.

`attach` reads the files from `pr-media/<number>/<batch>/` in the preview R2
bucket, where the client puts them, and deletes them after the upload. It fails
when it does not find or attach exactly as many files as the client sent.

`delete-branch` removes the branch of dropped work, because a cloud session
cannot delete a remote branch itself (BES-756). A merge already deletes its own
branch. It refuses every name that is not `<type>/BES-<n>-<summary>`, so `main`,
`content/studio` and `data/linear-docs-map` are safe, a branch that an open pull
request uses, and a branch whose head is not the given commit. The run prints
that commit. To restore the branch, push the commit again:
`git fetch origin <commit> && git push origin <commit>:refs/heads/<branch>`.

### `preview-sign-in.yml` - Preview sign-in

Gives a cloud session a signed-in browser state for a preview, as the preview
test account, so that a preview check does not need the owner's computer
(BES-662):

```bash
node scripts/preview-sign-in.mjs 123        # https://pr-123-besidka...
node scripts/preview-sign-in.mjs preview    # the long-lived preview (main)
node scripts/preview-sign-in.mjs sign-out   # when the check is done
```

The command prints a Playwright `storageState` file and a curl cookie file.
A second call reuses the session. The account holds real connected data, so
never print, copy or attach these files, never capture that data, and always
sign out after the check. With these files the session ends after one day, but
whoever copies the session cookie can keep it alive until the sign-out.

This is not a new way to sign in: the app has no code for it. The job signs in
like a person, with the email, the password and a TOTP code.

- The credentials are secrets of the `preview-sign-in` environment, which must
  accept deployments from `main` only, so a workflow file on another branch
  cannot read them: `PREVIEW_TEST_EMAIL`, `PREVIEW_TEST_PASSWORD` and
  `PREVIEW_TEST_TOTP_SECRET`.
- The job sends them only to `https://preview-besidka.chernenko.workers.dev`, a
  constant in `scripts/ci/preview-sign-in.mjs`. That host runs `main`, so the
  code of an open pull request never receives the password. Someone with write
  access could still deploy other code to that host, so never use the password
  anywhere else.
- All previews share the auth secret, D1 and KV, so the session works on each
  of them. Production has its own D1 and KV, where the session does not exist.
- The session itself does reach the code of the pull request you open with it,
  as with any sign-in on a preview.
- Run logs are public. The client makes a one-time X25519 key, and the job
  prints the session only encrypted to that key (AES-256-GCM).
- Starting the workflow needs write access to the repository, the same access
  that PR Ops needs.

### `ios-check.yml` - iOS check

Opens a deployed page in the iPhone Simulator, in Safari and as the home-screen
app, so that an iOS check does not need the owner's computer (BES-663):

```bash
node scripts/ios-check.mjs 123 steps.mjs         # https://pr-123-besidka...
node scripts/ios-check.mjs preview steps.mjs     # the long-lived preview (main)
node scripts/ios-check.mjs production steps.mjs
```

The command starts the workflow, waits, downloads the screenshots and the log,
and deletes them from GitHub. Your steps file is one module with a default
export:

```js
export default async (ios) => {
  await ios.open('/signin')
  await ios.tap('button=Reject all')
  await ios.tap('input[type=email]')
  ios.screenshot('keyboard')
  await ios.installApp('/signin')
  await ios.tap('input[type=email]')
  ios.screenshot('keyboard')
}
```

| Helper | What it does |
|---|---|
| `open(path)` | Opens a page of the target |
| `tap(selector)` | Taps an element with a real touch, so the keyboard opens. The selectors are those of WebdriverIO |
| `type(text)` | Types with the on-screen keyboard into the focused field |
| `screenshot(name)` | Saves the whole screen, with the keyboard and the toolbars |
| `installApp(path)` | Adds the page to the home screen through the share sheet and opens it from the icon. The steps after it run in the app |
| `run(function, ...args)` | Runs a function in the page and returns its result |
| `tapNative(label)`, `native(callback)` | Control of iOS itself |
| `wait(ms)`, `driver` | A pause, and the WebdriverIO session |

- The simulator is an iPhone 17 with iOS 26.5, the newest on the GitHub runner.
  A newer iOS and a real iPhone stay with the owner.
- The repository is public, so anybody can read the log and, until the command
  deletes them, the screenshots (one day at most when the command stops early). Use a throwaway account of the preview, never
  the preview test account or the owner's.
- The workflow runs the caller's code and npm packages without a lockfile, so it
  must never hold a secret. Its token can only read the repository, and
  `cache-mode: none` keeps it away from the build cache of `main`, which the
  production deploy restores.
- The home-screen app starts with a copy of Safari's cookies and then has its own
  storage. What you set in Safari before `installApp` (cookie consent) carries
  over, what you set after it does not.
- A field behind the keyboard cannot be tapped, as on a real phone. Close the
  keyboard first: `await ios.run(() => document.activeElement.blur())`.
- Free macOS runners are scarce. GitHub drops a job that waits for about 16
  minutes, and the command starts it again, up to five attempts in total. The
  check itself takes about 15 minutes, so put all the steps into one file.

### `studio-publish.yml` - Studio Publish

Keeps the Publish button of Nuxt Studio working while `main` accepts pull
requests only (BES-645). Studio commits to `content/studio`.

- **Studio publish** runs on that commit. It opens a pull request through PR
  Ops, waits for the checks and any running production deploy, and merges it
  through PR Ops. A later Publish goes into the same pull request. A conflict
  with `main` or a red `CI` fails the job, and the pull request stays open. So
  does any file that is not text in `content/` or media in `public/`: that is
  code and needs a review.
- **Studio sync** runs on each push to `main` and moves the branch to `main`,
  unless it has a change that is not merged. Never delete the branch: Studio
  cannot publish without it (the next push to `main` creates it again).

### `cleanup-runs.yml` - Workflow Run Cleanup

Triggers once per day (`cron: 23 3 * * *`) and manually via
`workflow_dispatch`.

1. Checks out the repository
2. Runs `./scripts/clean-gh-runs.sh --yes --limit 500`
3. Deletes skipped runs and runs matching cleanup title patterns

### `models-drift-check.yml` - Models Metadata Drift Check

Triggers on Monday and Thursday (`cron: 0 9 * * 1,4`) and manually via
`workflow_dispatch`. Runs `pnpm run models:fetch`, proposes same-family
successors, validates the catalog and opens a refresh PR. A curated id that
models.dev dropped no longer stops the refresh: the fetch exits with code 3,
the snapshot keeps the previous entries for those ids, the PR lists them and
the run stays red. Failures raise one Linear alert, "models.dev drift check
failed" (priority 2, High), through `scripts/linear-alert.mjs` and the
`LINEAR_API_KEY` secret: an exit 1 or 3 of the fetch, a failed later step and
a failed setup step all use it, its body holds no run URL or log so an
unchanged cause adds no comment, and a clean run closes it. No GitHub issue is
opened for a failure. The weekly "models.dev lists new models to review"
GitHub issue stays (a review list, not an alert) and is assigned to the
repository variable `MODELS_DRIFT_ASSIGNEE` (default `serhii-chernenko`). See
[`/docs/models-data-fetching.md`](/docs/models-data-fetching.md).

### `models-drift-watchdog.yml` - Models Drift Watchdog

Triggers daily (`cron: 40 7 * * *`) and manually via `workflow_dispatch`.
One matrix job per watched workflow (`matrix.workflow`:
`models-drift-check.yml` and `voice-models-drift-check.yml`; only `schedule`
and `workflow_dispatch` runs count, not pull request runs). Decides from two times
(`scripts/drift-watchdog-decision.mjs`), each measured from when a run last started (a re-run counts as fresh): the
newest completed, not canceled run, older than 120 hours starts one with
`gh workflow run`; the newest **successful** run, older than 8 days (or none),
raises an Urgent (priority 1) Linear alert titled "<workflow file> has had no
successful run for 8 days" through `scripts/linear-alert.mjs`, and within 100
hours closes it again with `--resolve`. The alert body has no age in hours and
no run URL, so an unchanged state adds no daily comment. A check that runs but
fails every time therefore still alerts. The dispatch step is
`continue-on-error`: if `gh workflow run` fails (workflow disabled or renamed,
no `workflow_dispatch`), the alert step still runs and the alert says the
dispatch itself failed. If the Linear step fails (for example a revoked
`LINEAR_API_KEY`), the next step opens one plain GitHub issue "Linear alert
failed for <workflow file>" instead. The job needs only `actions: write`,
`contents: read` and `issues: write`, plus `LINEAR_API_KEY`. A watched workflow needs
a `workflow_dispatch` trigger. A newly watched workflow with no run history
alerts on its first watchdog run and is dispatched.

### `voice-models-drift-check.yml` - Voice Models Drift Check

Runs Monday and Thursday at 06:37 UTC and on `workflow_dispatch`. Runs
`scripts/check-voice-models.mjs` (no `pnpm install`: Node built-ins only),
which compares the hand-curated voice input catalog with OpenRouter, Vercel
AI Gateway, Cloudflare Workers AI and models.dev, then keeps one Linear
issue "Voice models to review" open while anything needs a human through
`scripts/linear-alert.mjs`. A source that fails after three tries leaves
that alert as it is; one that fails two runs in a row (count kept in the
Actions cache), or a run that breaks, raises "Voice models drift check
failed" in Linear, and the next complete run closes it. On pull requests
that touch the voice catalog or these scripts it only runs
`--imports-only` (no fetch, no secret). Uses `CLOUDFLARE_AI_READ_TOKEN`
when that secret exists, else `CLOUDFLARE_API_TOKEN`. Read only: no
commit, no pull request. See `docs/chats/voice-input.md`, "Keeping the
voice catalog current".

### `linear-docs-sync.yml` - Sync Docs to Linear

Triggers on pushes to `main` that touch `docs/**` (or the sync script), and
manually via `workflow_dispatch` (tick **full** to re-sync every document).

1. Runs `scripts/linear-docs-sync.mjs`, which mirrors `docs/**/*.md` into
   Linear team documents (team BES) and rebuilds the "Docs index" document.
   Only files changed since the last synced commit (recorded in the Docs
   index) are synced, so canceled or skipped runs are caught up; renames keep
   the same Linear document, deleted files delete their Linear document
   (restorable from Linear's "Recently deleted" for 30 days).
2. Commits the document map (path → Linear document id) to the branch
   `data/linear-docs-map` when a document was created or deleted. The branch
   holds only that file, because `main` accepts pull requests only. Never
   delete it: without the map the next sync creates every document again.

The repo is the source of truth: edits made in Linear are overwritten on
the next sync. Without the `LINEAR_API_KEY` secret the job exits with a
warning and changes nothing.

## Security Model

### The Split Workflow Pattern

The repository accepts pull requests only from collaborators (repository
setting `pull_request_creation_policy=collaborators_only`), and every PR
workflow also guards on `head.repo.full_name == github.repository`, so fork code
never reaches a job that holds secrets. The guard compares the head repository,
never `author_association`: bot PRs (Dependabot, the models drift PR) come from
the same repository and must keep working.

Build and deploy are still split in two phases:

1. **`preview-build.yml`** runs on `pull_request` - executes the PR code without secrets
2. **`preview-deploy.yml`** runs on `workflow_run` - deploys with secrets after build succeeds

No workflow uses `pull_request_target`: GitHub blocks it on public
repositories by default since 2026-12-02, and `preview-cleanup.yml` and
`update.yml` moved to `pull_request` (BES-555). Do not add it back; a
workflow that needs secrets for a same-repository PR gets them under
`pull_request`, and one that needs them for every PR follows the
`workflow_run` split above.

`preview-deploy.yml` follows the same rule. It never runs PR code or
PR-selected tooling with the token: `pnpm`, `wrangler`, `wrangler.jsonc`,
`package.json` and the lockfile all come from the default branch checkout. The
only PR-controlled inputs are the two build artifacts, `preview-build`
(extracted into `.output/`) and `preview-drizzle` (extracted into
`.drizzle/`). They are deployed to the preview Worker and applied to the
shared preview D1, never executed on the runner. Bot PRs must keep working
(Dependabot included), and this layout keeps them working with no actor
filter: Dependabot-actor runs do receive the Cloudflare secrets, so the
protection is the default-branch tooling, not who opened the PR.

### Key Security Properties

**PR metadata from event context, not artifacts**: The PR number and SHA are extracted from `github.event.workflow_run` properties. This prevents command injection via tampered artifact files (e.g., a malicious `pr_number.txt` containing shell commands).

**Same-repository guard**: `preview-deploy.yml` runs only when `workflow_run.head_repository.full_name` equals the repository. `preview-build.yml` and `preview-cleanup.yml` apply the same check to `pull_request.head.repo.full_name`. There is no fork deploy path: the former `/deploy-preview` comment workflow ran Cloudflare secrets against fork code and was removed.

**Default-branch tooling**: `preview-deploy.yml` checks out the default
branch with `persist-credentials: false` and installs dependencies from its
lockfile, so a compromised dependency in a PR (for example a Dependabot bump)
never runs next to `CLOUDFLARE_API_TOKEN`. Migrations and deploy use the plain
`pnpm exec wrangler` from that install; no third-party action ever holds the
token. The job requests no `id-token: write` because nothing uses OIDC.

**Artifact confinement and integrity check**: the build artifact is extracted
only into `.output/` and the drizzle artifact only into `.drizzle/` (never the
workspace root). Before `pnpm install`, a step fails the job if
`git status --porcelain --ignored --untracked-files=all` shows any file
outside those two directories differing from the default-branch checkout.
A second step then requires the artifact's `.drizzle/` to equal the PR commit's
tracked `.drizzle/` blob for blob, so build-generated, uncommitted migrations
and anything planted by build-time code never reach the shared preview D1.

**SHA-pinned third-party actions in secret-bearing workflows**: in workflows
that reference `secrets.*` (`preview-deploy.yml`, `preview-cleanup.yml`,
`production.yml`, `update.yml`, `linear-docs-sync.yml`, `pr-ops.yml`), every non-`actions/` action is pinned to a full commit
SHA. `.github/dependabot.yml`
has the `github-actions` ecosystem, which updates SHA pins. A unit test
(`tests/unit/workflows/preview-deploy.spec.ts`) enforces the rule and the
`preview-deploy.yml` invariants above. It runs locally through the pre-push
hook's affected-test mapping, not in CI, because `.github/**` is path-ignored
by the build workflows.

**`production` environment**: the `deploy` and `deploy-preview` jobs in
`production.yml` declare `environment: production`, so the owner can restrict
which branches may run them (see "Secrets & Environments"). The test and build
jobs hold no secrets and run outside the environment.

**Migration source consistency**: `preview-build.yml` uploads `.drizzle` as an
artifact (both `migrations/` and `migrations-consent/`; the artifact root is
the contents of `.drizzle/`). `preview-deploy.yml` removes the default
branch's tracked `.drizzle/` and extracts the artifact into `.drizzle/` (never
the repository root, so artifact files cannot overwrite checked-out files such
as `wrangler.jsonc`), so the applied migration set is exactly the PR's
artifact and not an overlay on main's files. The `wrangler.jsonc`
`migrations_dir` paths (`.drizzle/migrations`, `.drizzle/migrations-consent`)
resolve to those files, so `DB` and `CONSENT_DB` migrations are applied from
that artifact before deploy, keeping both preview DB schemas aligned with the
deployed PR build. The "Verify migrations match the PR commit" step requires
that artifact to equal the PR commit's tracked `.drizzle/` blob for blob.
`preview-build.yml` runs `db:generate` and `db:consents:generate` before
uploading, so the artifact could otherwise carry generated-but-uncommitted
migrations (possibly `DROP TABLE` rebuilds that cascade-wipe children on D1).
A PR with uncommitted schema changes fails its preview deploy with
instructions.

**Artifact trust boundary**: only artifacts built from same-repository branches are ever deployed.

### Accepted Residual Risk

- PR artifacts still run on the preview Worker with the preview
  secrets/bindings, and PR migrations hit the shared preview D1. Both are
  bounded to preview resources because bindings and database ids come from
  the default branch's `wrangler.jsonc`.
- Trade-off: a PR that changes `wrangler.jsonc` previews with main's config
  until it merges. The deploy warns, the PR comment shows a `Wrangler config`
  row and the commit status says so. The `main` long-lived preview
  (`production.yml` → `deploy-preview`) is where config changes are first
  exercised.

### Decision Log

**V1 (monolithic)**: Single reusable `build.yml` called by `preview.yml` and `production.yml`.

- Used `pull_request_target` which runs base branch code, not PR code
- Reusable workflow had 18+ conditional steps for PR vs. main test logic
- Fork PRs with `secrets: inherit` could exfiltrate secrets
- 368 lines of duplicated conditional logic

**V2 (current)**: Split into purpose-specific inline workflows.

- `pull_request` trigger correctly runs PR code
- No secrets during build phase
- Clean separation of concerns
- Each workflow is self-contained and readable
- Fork PRs are not accepted (repository setting plus same-repository guards)

## Concurrency

### `preview-build.yml`
```yaml
group: preview-build-{pr_number}
cancel-in-progress: true
```
One build per PR. New commits cancel in-progress builds.

### `preview-deploy.yml`
```yaml
group: preview-deploy-{pr_number || run_id}
cancel-in-progress: true
```
One deploy per PR. Falls back to run ID if PR number unavailable. This group
is separate from the cleanup group, so a deploy never cancels a cleanup (and
vice versa). To avoid orphaning a Preview, the deploy checks the PR state via
the GitHub API before migrating/deploying and skips everything if the PR is no
longer open. After `wrangler preview` succeeds it checks again; if the PR was
closed meanwhile, it runs `wrangler preview delete` itself (a missing Preview
counts as success) and skips the PR comment and success status.

Remaining window: a run canceled (`cancel-in-progress` by a newer build) after
`wrangler preview` finished but before its post-deploy PR state check ran,
while the PR closed and cleanup already ran in between, can leave an orphaned
Preview. Delete it by hand with
`pnpm exec wrangler preview delete --name pr-<n> --env production --skip-confirmation`;
Previews also auto-expire at the 500-per-Worker limit.

### `production.yml`
```yaml
group: ${{ github.ref == 'refs/heads/main' && !inputs.dry-run && 'production' || format('production-dry-run-{0}', github.ref) }}
cancel-in-progress: false
```
Pushes to `main` and non-dry-run dispatches from `main` share the `production`
group. A dry run, or a dispatch from any other ref, gets its own
`production-dry-run-{ref}` group so it can never queue behind, or replace a
pending, deploy from `main`. One production deployment at a time. A new merge
queues behind the running deploy instead of canceling it, because a
cancellation between `migrations apply` and the Worker deploy can leave
production with a new schema and old code. GitHub keeps at most one pending
run; a newer pending run replaces the older one, so the newest commit still
deploys last.

### `preview-cleanup.yml`
```yaml
group: preview-cleanup-{pr_number}
cancel-in-progress: false
```
One cleanup per PR, in its own group (not shared with `preview-deploy`); a
queued deploy can no longer cancel a delete in progress.

## Cloudflare Previews

Previews use Cloudflare's [Workers Previews](https://developers.cloudflare.com/workers/previews/)
(open beta). There is one Worker, `besidka`; every Preview is a named,
independently updatable copy of it, configured by `env.production.previews`
in `wrangler.jsonc`. See [`/docs/cloudflare-previews.md`](/docs/cloudflare-previews.md)
for the decision log and runbook.

```
PR #123 with 3 commits (one Preview, three deployments):

Commit 1 (abc1234):
├─ Deployment: https://3f9c1d2e-besidka.chernenko.workers.dev (permanent)
└─ PR Preview: https://pr-123-besidka.chernenko.workers.dev (updated)

Commit 2 (def5678):
├─ Deployment: https://8a47b6c0-besidka.chernenko.workers.dev (permanent)
└─ PR Preview: https://pr-123-besidka.chernenko.workers.dev (updated)

main (long-lived):
└─ https://preview-besidka.chernenko.workers.dev (Preview named `preview`)
```

- **Deployment URL**: unique per deployment, permanent while the deployment exists
- **PR Preview URL**: stable per PR, always points at the latest deployment
- **`preview-besidka` URL**: stable, rebuilt from `main` on every merge
- Every call with the same `--name` updates that Preview with a new deployment
- Limits: 500 Previews per Worker and 100 deployments per Preview on the Paid
  plan; the oldest are deleted automatically
- `--env production` is required on every `wrangler preview` command
  (deploy, delete, secret); without it wrangler targets the local-only
  top-level config
- PR Previews are deleted by `preview-cleanup.yml` when the PR closes
- Previews do not run cron triggers or queue consumers and get no routes

## Cloudflare Environments

**Production** (`--env production`):
- Domain: `besidka.com`
- Bindings: Production D1, KV, R2
- Triggered by: Push to `main`

**Previews** (`env.production.previews`):
- Hosts: `*-besidka.chernenko.workers.dev`
- Bindings: Preview D1, KV, R2 (shared by all Previews)
- Triggered by: PR commits (`pr-{number}`) and merges to `main` (`preview`)
- Secrets are not inherited from production; they are set once with
  `wrangler preview base-config secret bulk` (see the runbook)

**Top-level config** (`besidka-local`):
- Local development only, never deployed
- Still points at the preview D1 databases so `wrangler d1 migrations apply
  DB --remote` (no `--env`) keeps migrating the preview databases

## Secrets & Environments

| Secret | Used In | Phase |
|--------|---------|-------|
| `CLOUDFLARE_ACCOUNT_ID` | preview-deploy, preview-cleanup, production, voice-models-drift-check | Deploy, Workers AI model search |
| `CLOUDFLARE_API_TOKEN` | preview-deploy, preview-cleanup, production, voice-models-drift-check | Deploy, Workers AI model search |
| `CLOUDFLARE_AI_READ_TOKEN` (optional) | voice-models-drift-check | Read-only Workers AI model search; without it the check uses `CLOUDFLARE_API_TOKEN` |
| `LINEAR_API_KEY` | linear-docs-sync, voice-models-drift-check, models-drift-check, models-drift-watchdog | Docs sync and alerts (Linear personal API key, write access to team BES) |
| `github.token` | All workflows | Build + Deploy |

Build-time workflows (`preview-build.yml`) require no secrets. Only the `deploy` and `deploy-preview` jobs of `production.yml` declare a GitHub `environment:` (`production`); the other deploy-time workflows (`preview-deploy.yml`, `preview-cleanup.yml`) do not. They use Actions secrets (`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` are inherited from the `besidka` organization, not set on the repository) and `github.token`. CI never handles runtime secret values for Previews; those are set out-of-band (see [`/docs/cloudflare-previews.md`](/docs/cloudflare-previews.md)).

### The `production` environment

`deploy` and `deploy-preview` in `production.yml` run with
`environment: production`. The environment does not exist yet: the first
`production.yml` run on `main` auto-creates it unprotected, and it gives no
protection until the owner sets Deployment branches to `main` (checklist
below). It has no secrets of its own; `CLOUDFLARE_*` stay organization Actions
secrets, and Dependabot-actor runs receive them (verified on run
39229739041), so the default-branch tooling in `preview-deploy.yml` is what
protects them. Every push to `main` now also shows GitHub Deployment records
for `production`, including one for the `deploy-preview` job; this is
cosmetic.

Owner checklist (repository settings, not automatable from the repo):

1. Settings > Environments > production: set Deployment branches to `main`
   only. This blocks `workflow_dispatch` of `production.yml` from any other
   branch. Do not add required reviewers: they would gate every merge.
2. Moving `CLOUDFLARE_*` into environment-scoped secrets is NOT done yet,
   because `preview-deploy.yml` and `preview-cleanup.yml` also need the token.
   That would be a separate change (a separate preview-scoped token, or an
   environment for those two workflows).

### Verifying on the next PR

`preview-deploy.yml` is a `workflow_run` workflow, so it always runs the
default branch's copy: the PR that introduces this layout still deploys with
the old flow, and the change first takes effect on the first PR preview after
it merges. On that run check that:

- the "Checkout default branch" log shows `main`
- "Verify artifacts stayed inside .output and .drizzle" passes
- the preview comment lands with the `Wrangler config` row
- the migrations and `wrangler preview` steps succeed under
  `pnpm install --frozen-lockfile --ignore-scripts`, a configuration that has
  not run a deploy before
- the next Dependabot PR still gets a preview

No repository variables are required. The Wrangler CLI version is pinned as a `devDependency` in `pnpm-lock.yaml` and installed via `pnpm install --frozen-lockfile`; deploy steps use that pinned binary directly, so no `wranglerVersion` input or `WRANGLER_VERSION` variable is needed. The satellite Workers have their own `wrangler` pin in `workers/*/package.json`, and a test keeps it equal to the app's.

## Path Filters

`preview-build.yml` and `production.yml` share one `paths-ignore` list: agent
and editor directories (`.agents/**`, `.claude/**`, `.cursor/**` and similar),
`.github/**`, `.husky/**`, `docs/**`, `lib/**`, `scripts/**`, `.gitignore`,
`commitlint.config.ts`, root `*.md` and `skills-lock.json`. Nested markdown is
not ignored because `content/*.md` is the landing page source. The `.*rc` dot
files are deliberately not ignored: `.npmrc` and `.nuxtrc` change installs and
the Nuxt build. `IGNORED_PATH_PATTERNS` in `resolve-preview-build-source.mjs`
must stay identical to the list in `preview-build.yml` (a unit test enforces
it). A PR that only touches `scripts/**` runs `scripts-check.yml` instead.

## Local Testing

```bash
# Long-lived preview (build + wrangler preview --env production --name preview)
pnpm run deploy

# Production environment
pnpm run deploy:prod

# Throwaway Preview (PR simulation); delete it afterwards
pnpm exec wrangler preview --env production --name pr-test
pnpm exec wrangler preview delete --name pr-test --env production --skip-confirmation
```

## Database Migrations

The app uses **two** independent Cloudflare D1 databases, each with its own
Drizzle config, migrations directory, and binding:

| Binding | Migrations dir | Drizzle config | Purpose |
|---------|----------------|----------------|---------|
| `DB` | `.drizzle/migrations` | `drizzle.config.ts` | Main app schema (users, chats, projects, files, …) |
| `CONSENT_DB` | `.drizzle/migrations-consent` | `drizzle-consent.config.ts` | Cookie-consent receipts (system of record) |

CI applies migrations for **both** databases at every deploy. Each binding is
migrated with a separate step so a failure is attributable to one database:

| Workflow / job | Trigger | DB step | CONSENT_DB step | Source |
|----------------|---------|---------|-----------------|--------|
| `preview-deploy.yml` → `deploy` | Same-repo PR build success | `wrangler d1 migrations apply DB --remote` | `wrangler d1 migrations apply CONSENT_DB --remote` | Downloaded `preview-drizzle` artifact (committed migrations) |
| `production.yml` → `deploy` | Merge / push to `main` | `… apply DB --remote --env production` | `… apply CONSENT_DB --remote --env production` | Committed `.drizzle` from the checkout |
| `production.yml` → `deploy-preview` | Merge / push to `main` (after `deploy`) | `… apply DB --remote` | `… apply CONSENT_DB --remote` | Committed `.drizzle` from the checkout |

**Migration source.** No job generates migrations before applying them.
Preview-deploy applies the exact migration files from the uploaded `.drizzle`
artifact, which is the committed directory, and the production jobs apply the
committed `.drizzle` of the checkout. The `static` job of both
`preview-build.yml` and `production.yml` has a "Check that migrations are
committed" step that runs `pnpm run db:generate` and
`pnpm run db:consents:generate` and fails when
`git status --porcelain -- .drizzle` is not empty. The step also fails with an
explanation when drizzle-kit itself exits non-zero, which it does when it needs
an interactive answer (for example whether a column was renamed or created) that
a non-TTY CI cannot give: run it locally and commit the migration. A schema
change without a committed migration therefore fails its PR instead of
generating SQL nobody reviewed (for `DROP TABLE`, see the D1 rules) right
before it reaches a remote database. The E2E jobs apply the committed
migrations to the local D1 for the same reason.

**Gating.** Both DB and CONSENT_DB apply steps in `production.yml` run
unconditionally on every push, in both `deploy` and
`deploy-preview` — there is no `.drizzle/`-change gate. An earlier
git-diff-based gate (comparing only the current push's before/after SHAs)
was removed because it could permanently miss a migration if an unrelated
prior run failed before reaching the migration step. Because
`wrangler d1 migrations apply` only runs migrations missing from each
database's `d1_migrations` tracking table, running both steps on every push
regardless of what changed is an idempotent no-op.

**Local commands** (mirror the CI steps; run these yourself for remote DBs —
never let CI touch a remote DB you have not migrated locally first):

```bash
# Main DB
pnpm run db:generate            # generate migrations from schema
pnpm run db:migrate             # apply to local
pnpm run db:migrate:preview     # apply to remote preview
pnpm run db:migrate:prod        # apply to remote production

# Consent DB
pnpm run db:consents:generate         # generate from server/db/consent/schema.ts
pnpm run db:consents:migrate          # apply to local
pnpm run db:consents:migrate:preview  # apply to remote preview
pnpm run db:consents:migrate:prod     # apply to remote production
```

> [!WARNING]
> Read the D1 migration-safety rules in [`.claude/rules/database.md`](/.claude/rules/database.md) before
> generating or applying any migration. SQLite/D1 table rebuilds can trigger
> cascade deletes; always inspect the generated `.sql` for `DROP TABLE` first.

## Related Documentation

- Project setup: [`/AGENTS.md`](/AGENTS.md)
- Cloudflare configuration: [`/wrangler.jsonc`](/wrangler.jsonc)
- Previews decision log and runbook: [`/docs/cloudflare-previews.md`](/docs/cloudflare-previews.md)
- Cookie-consent / `CONSENT_DB` details: [`/docs/cookie-consent.md`](/docs/cookie-consent.md)
