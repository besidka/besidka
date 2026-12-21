# Grouping PRs: umbrella, native stack, or a plain PR

Ways to ship a change. Pick the cheapest one that fits.

> **Do not start a native stack while `main` is protected (BES-645).** `main`
> requires a green `CI` status on each pull request. A lower layer of a stack has
> no build, so its `CI` stays pending, and the layers above get no `CI` at all.
> Use an umbrella for dependent layers too: branch each layer from the parent
> branch after the layer below it has landed there. The native stack parts of
> this document describe how the workflows treat one, and past lessons.

| Pattern | Shape | CI cost |
|---------|-------|---------|
| Plain PR | One branch, one PR into `main` | One build |
| Umbrella (U) | Parent PR into `main`; child PRs into the parent branch | One build, rebuilt per child merge |
| Native stack (S) | Linear chain of dependent PRs (`gh stack`) | One build, on the top layer only |

## When to use which

- **Plain PR** for anything small or unrelated to a bigger thread. This is the
  default.
- **Umbrella (U)** for parallel, independent sub-fixes found while building a
  feature, especially when they are done in separate Claude sessions or
  worktrees. Each fix is reviewed and merged into the parent branch on its own;
  `main` gets one commit when the parent lands.
- **Native stack (S)**, not in use now, for sequential layers where each one
  depends on the one below (schema, then API, then UI). Every layer is a small, separately
  reviewed diff and `main` gets one commit per layer.

If the sub-fixes do not depend on each other, do not stack them: a stack forces
a bottom-to-top order and a rebase cascade, an umbrella does not.

## Umbrella pattern (U)

The parent PR targets `main`. Children are branched from the parent branch and
target it with `--base`.

```bash
# parent: a normal PR
git fetch origin
git switch -c feat/search-rework origin/main
gh pr create --base main --title "feat(search): rework search"

# child, usually from another session or worktree
git fetch origin
git switch -c fix/search-empty-state origin/feat/search-rework
gh pr create --base feat/search-rework --title "fix(search): empty state"

# the parent merged first: retarget the child
gh pr edit <child-number> --base main
```

PR Ops merges only into `main`. A child lands in the parent branch with git, and
GitHub then marks its pull request as merged:

```bash
git switch feat/search-rework
git merge --no-ff --no-edit origin/fix/search-empty-state
git push
```

Each merge is a push to the parent branch, so the parent PR
rebuilds. When every child is in, the parent is squash-merged into `main` with
a conventional-commit title, which becomes the single commit on `main`. The
children's own titles do not reach `main`.

Keep the parent branch updated from `main` with a merge or rebase as usual.
After a child lands in the parent, pull the parent into any other open child
(`git merge origin/<parent-branch>`) before pushing it.

## Merging an umbrella

Pushes to child branches cost nothing: the `branches: [main]` filter skips
`preview-build.yml` on them. Two workflows are not
filtered by base branch: `preview-cleanup.yml` runs when a child PR closes (see
`docs/cloudflare-previews.md`), and `update.yml` runs when a child PR opens.
The cost appears when a child merges, because that is a push to the parent
branch and runs one `preview-build.yml` on the parent PR. It uses
`cancel-in-progress`, so a newer merge cancels the run of the previous one and
the newest state wins.

Rules:

- Merge the children in the agreed order, in one sitting.
- Update a child from `origin/<parent-branch>` only after the previous child has
  landed. Never base children on each other's branches.
- With `N` children merged back to back the cost is `N-1` canceled partial runs
  plus one full run.
- The parent only builds once the first code child lands. A docs-only commit is
  in `paths-ignore`, and a docs-only change on top of a built commit reuses that
  build (`docs/cloudflare-previews.md`, "Skipping builds").

Escalation for large umbrellas (not implemented, documented only): replace the
`cancel-in-progress` value in `preview-build.yml` with
`${{ !contains(github.event.pull_request.labels.*.name, 'umbrella') }}` and put
the `umbrella` label on the parent PR. A labeled parent then queues instead of
canceling, which gives at most one running and one pending build at a time.

## Native stack (S)

GitHub stacked PRs, driven by the `gh-stack` extension.

```bash
gh extension install github/gh-stack

gh stack init feat/schema-layer
git commit -am "feat(db): add column"
gh stack add -Am "feat(api): expose column" feat/api-layer
gh stack add -Am "feat(ui): show column" feat/ui-layer

gh stack submit
gh stack view
```

Day to day:

- `gh stack rebase` rebases every layer onto the one below (and onto `main`);
  `gh stack sync` fetches, rebases, force-pushes with lease and relinks.
- `gh stack link <bottom> ... <top>` builds a stack from existing branches or
  PR numbers.
- `gh stack unstack` dissolves a stack on GitHub.
- `gh stack merge --squash` merges the whole stack (or everything up to a given
  PR) atomically: all or nothing, one squash commit per layer, so `main` gets
  `n` commits. Each layer title must be a conventional commit.

## CI behavior

GitHub runs Actions for a stacked PR as if it targeted the base of the whole
stack, so `on.pull_request.branches: [main]` matches every layer. The
`pull_request.stack` object (`number`, `size`, `position` with 1 = bottom,
`base.ref`, `base.sha`) exists only on stacked PRs; `pull_request.base.ref` is
still the real direct base (the branch below).

| Workflow | Umbrella child | Umbrella parent | Stack non-top layer | Stack top layer | Plain PR |
|----------|----------------|-----------------|---------------------|-----------------|----------|
| `preview-build.yml` | Not triggered (base is not `main`) | Full build | Triggered, every job skipped | Full build of the combined head | Full build |
| `preview-deploy.yml` | Not triggered | Deploy `pr-<n>` | Triggered, exits at the no-build gate, deploys nothing | Deploy `pr-<n>` | Deploy `pr-<n>` |
| `pr-check.yml` | Attribution check only, no `CI` | Both | Attribution check; `CI` stays pending on the bottom layer, not set above it | Attribution check, no `CI` | Both |
| `preview-cleanup.yml` | Runs on close, nothing to delete | Deletes `pr-<n>` | Runs on close, nothing to delete | Deletes `pr-<n>` | Deletes `pr-<n>` |
| Cloudflare preview | None | `pr-<n>` | None | `pr-<n>` | `pr-<n>` |

How the non-top skip works:

- `gate` in `preview-build.yml` carries the guard
  `stack == null || stack.position == stack.size`. Every other job `needs`
  `gate` directly or through `build`, so a skipped `gate` skips them all. The
  final `summary` job uses an explicit `!cancelled() && ...` condition that
  also requires the upstream jobs to have succeeded.
- A run whose jobs are all skipped still completes, and `preview-deploy.yml`
  fires on `workflow_run` completed with `conclusion == 'success'`, then would
  fail downloading the `preview-build` artifact. The first step of the deploy
  job therefore lists the build run's artifacts: no live `preview-build`
  artifact means set the `Preview Deploy` commit status to success with
  "Skipped (no build for this commit)" and exit before any download, migration
  or deploy. The check does not depend on whether GitHub reports an all-skipped
  run as `success` or `skipped`.
- CI runs the full suite, so the top layer tests everything it contains, every
  layer below it included. The build checks out the PR head commit (see
  `docs/ci-pull-request-checkout-ref.md`).
- `preview-cleanup.yml` is left unfiltered on purpose. It handles a PR that was
  retargeted after it deployed, and an unfiltered run costs about one to two
  runner minutes.
- `edited` is deliberately not a `preview-build.yml` trigger type: the
  workflow-level `cancel-in-progress` would let a title edit cancel an
  in-flight build.

## Warnings

- **"Add to stack" banner.** GitHub shows it when PR bases form a chain, which
  is exactly an umbrella child on its parent. Clicking it turns the child into a
  native stack member, after which it passes `branches: [main]` and gets the
  stack treatment. The top-only guard still builds only the top PR, but the
  umbrella's "no CI on children" property is gone, and the merge semantics
  change. Do not click it unless you want a stack.
- **Parent merged while a child is open.** GitHub retargets the child to `main`
  (the repository deletes merged branches). That event is only `edited`, which
  `preview-build.yml` ignores, so the child does not build until it is closed
  and reopened or receives a push. Merge children first, or retarget and push.
- **Cloudflare previews.** Only the umbrella parent and the stack top get
  `pr-<n>`. Umbrella children and lower stack layers have no preview; take
  screenshots from a local dev server.
- **Creation build (confirmed 2026-11-08, stack #744).** `opened` fires before
  a PR joins a stack, so `stack` is absent at that moment and creating a new
  bottom layer triggers one full build and a `pr-<n>` preview deploy. That
  deploy applied the layer's D1 migration to `besidka-preview`. Later events
  carry `stack`, so the zero-build behavior only starts after creation. Plan
  for one full build and a preview for each new bottom layer, and take the
  `besidka-preview` Time Travel bookmark before creating a bottom layer that
  carries a migration.
- **Unverified: path filter on lower layers.** It is not confirmed whether
  `paths-ignore` is evaluated against the direct base or the stack base for
  lower layers. It only affects whether a lower layer's (skipped) run fires.
- **Stale preview after a layer is added.** A PR that was the top (and
  deployed) keeps its `pr-<n>` preview when a layer is stacked above it, until
  that PR closes. It simply stops being rebuilt.
- **Database migrations.** Children must not add D1 migrations without
  following the migration rules in
  `.claude/rules/database.md` (never rebuild a table with
  cascade children, no `DROP TABLE`). Migrations are applied to the shared
  preview database by the parent or top-layer preview deploy, so a migration in
  a child is only exercised once it is inside the parent.
- **The workflow edits cannot test themselves.** `.github/**` and `docs/**` are
  in `paths-ignore`, so the PR that introduced this setup was not built, and
  `workflow_run` workflows always run the default-branch copy. The first real
  exercise is the first native stack after merge.

## Lessons from the artifacts stack (2026-11)

The artifacts feature ran as a native stack of several layers. These are the
traps it hit.

- **A conflicting layer silently skips CI.** When a layer's branch conflicts
  with `main`, GitHub reports `mergeable: UNKNOWN` for that PR and does not
  start any `pull_request` workflow. Since BES-555 the repository has no
  `pull_request_target` workflow, so nothing runs at all. No error or banner says why, and the PR looks like it is waiting.
  The conflict can show only at the top of the stack.
- **Diagnose with a temporary draft PR.** Open a draft PR from the same
  branch with base `main`. GitHub computes the real merge state there and
  shows `dirty` when the branch conflicts. Close the draft when done.
- **Fix by merging `main` into each layer, bottom-up.** Use merge commits,
  one layer at a time, starting at the bottom. Do not rebase and
  force-push a stack that CI already tested.
- **A stacked PR cannot change its base.** The API answers 422. To move a
  layer, rebuild the stack.
- **`gh stack` cannot drop a single layer.** A parked layer above the one you
  want to ship stays in the stack and blocks the preview of the stack top
  (only the top layer builds). Workaround: open a temporary draft PR to
  `main` from the branch you want to preview, and delete its preview Worker
  when the PR closes.
- **The artifacts runtime preview step uses `main`'s config.** It deploys
  with `workers/artifacts-runtime/wrangler.jsonc` as it is on `main`, not the
  one in the PR. A change to that file is only tested after it merges.
- **Subagents cannot open PRs.** The `require-pr-writing-skill` hook does
  not see a Skill call made inside a subagent, so PR creation is blocked
  there. The subagent pushes the branch and writes the PR body to a file; the
  coordinator opens the PR from the main session.
