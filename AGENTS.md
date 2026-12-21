# Besidka

Besidka is an open-source AI chat application on Cloudflare Workers. Users
bring their own API keys for LLM providers and pay for what they use.

Stack: Nuxt 4 (Nitro preset for Workers), Vue 3, D1 with Drizzle ORM, KV, R2,
Better Auth, Vercel AI SDK, Tailwind CSS v4 with daisyUI v5, Nuxt Content.
Package manager: pnpm only.

## Rules for each area

The detailed rules live in `.claude/rules/`. Claude Code loads one by itself only
when its Read, Edit or Write tool opens a file that the rule covers. A shell
command (`cat`, `sed`, `grep`, a script) or another agent tool loads nothing. In
that case read the rule file yourself before you change anything in its area.

| When you change | Read |
|---|---|
| Database schema, migrations, D1 restore | `.claude/rules/database.md` |
| `server/`, `shared/`, `wrangler.jsonc`, Workers bindings, logging | `.claude/rules/server.md` |
| `app/`: any component, page, composable or UI copy | `.claude/rules/frontend.md` |
| Any TypeScript, Vue or script file | `.claude/rules/code-style.md` |
| Tests, or a new source file (affected test mapping) | `.claude/rules/testing.md` |
| Pages, metadata, robots, sitemap | `.claude/rules/seo.md` |
| Legal pages, notices, consent | `.claude/rules/legal.md` |
| `package.json`, lockfile, upgrades | `.claude/rules/dependencies.md` |
| `.github/`, CI scripts | `.claude/rules/github-actions.md` |
| Reviewing a pull request | `REVIEW.md` |

Design decisions and past incidents are in `docs/`. Before you change a feature,
search the index and read the document it names:
`grep -n -i '<feature>' docs/README.md`. Library guides are in
`.agents/skills/`.

## Hard limits

- **Legal announcements belong to the owner.** Without the owner's approval in
  chat for that exact change, never add or reschedule an entry in
  `LEGAL_NOTICES`, bump `CURRENT_CONSENT_VERSION`, turn on
  `NUXT_LEGAL_NOTICE_SWEEP_ENABLED`, or approve, withdraw or seed a legal
  approval. A mistake emails every user.
- **Migrations are additive.** Open the generated SQL before you apply it. If it
  contains `DROP TABLE` or `__new_`, stop: on D1 a table rebuild deletes the rows
  of every cascading child table. Read `.claude/rules/database.md` before
  `pnpm run db:migrate`, `wrangler d1 migrations apply` or a Time Travel restore.
- **Direct providers are the default route.** Never send a direct-provider key
  through a gateway, and never default to a gateway when a direct key exists for
  the same model. A gateway is always the user's explicit choice
  (`docs/providers/gateways.md`), whatever the AI SDK skill suggests.
- **No Bun migration.** The decision is closed (`docs/pnpm-to-bun-evaluation.md`).
- **Sign-in critical packages** (`better-auth`, `@better-auth/*`, `nuxt`,
  `@nuxt/kit`, `nitropack`, `h3`, `wrangler`) get their own pull request, with
  the evidence from `docs/auth-dependency-policy.md`.
- Never print or commit secrets. They live in `.dev.vars` files, which git
  ignores.

## Commands

```bash
pnpm run dev                          # Dev server with .dev.vars
pnpm run build                        # Production build
pnpm run preview                      # Build and run in the Workers runtime
pnpm run format                       # ESLint with --fix
pnpm run typecheck
pnpm vitest run path/to/file.test.ts  # One test file
pnpm run test:affected                # Tests mapped to the changed files
pnpm run db:generate                  # Migration from schema changes
pnpm run db:migrate                   # Apply migrations to the local D1
pnpm run db:reset                     # Recreate the local D1
pnpm run cf-typegen                   # Types of the Cloudflare bindings
```

Merging to `main` deploys to production. Do not deploy by hand.

## Structure

- `app/` - Nuxt frontend
- `server/` - Nitro API routes, database, utilities
- `shared/` - Types and utilities for both sides, imported through `#shared`
- `providers/` - LLM provider and model configuration
- `packages/`, `workers/` - Shared packages and satellite Workers
- `content/` - Landing page, legal pages and guides (Nuxt Content)

## Before you finish

1. Run `pnpm run format && pnpm run typecheck` after any `.ts` or `.vue` change
   and fix what they report. `no-console` warnings are fine.
2. Run the tests of what you changed. Register a new source or test file in
   `scripts/test-affected-check.mjs`.
3. Add a new document to `docs/README.md`.
4. When a Snyk scan tool is available, scan new first-party code, fix what it
   finds and scan again.

## Commits and pull requests

- Conventional commits, subject in lower or sentence case. Types: `feat`, `fix`,
  `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`,
  `security`, `legal`, `kludge`, `ai`, `content`.
- Commit as the person who owns the change. No tool attribution in commits,
  titles, bodies or comments: no co-author line, session link or "generated
  with" line. The commit hook and the "PR check" job reject it.
- `main` accepts pull requests only. Name the branch
  `<type>/BES-<n>-<summary>`.
- Open, edit and merge pull requests and attach screenshots with
  `node scripts/pr.mjs`, which works without the owner's computer. See "PR Ops"
  in `.github/workflows/README.md`.
- Merge once the checks are green and the review has no blocking finding. The
  exceptions are listed in `REVIEW.md`.
- For a group of dependent pull requests, read `docs/stacked-prs.md`.

## Writing

Use American English in all UI copy, code, docs and commit messages (license,
color, behavior, canceled).
