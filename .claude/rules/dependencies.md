---
paths:
  - 'package.json'
  - 'pnpm-lock.yaml'
  - 'pnpm-workspace.yaml'
  - '**/package.json'
  - '.github/dependabot.yml'
---

# Dependencies

## Package manager

Use **pnpm** exclusively for this project. Do not use npm, npx, bun, bunx, or other package managers.

Migrating to Bun was evaluated and rejected on 2026-10-22, with a real CI
trial (besidka/besidka#489, closed unmerged): no measurable speed gain,
because every tool still runs on Node, and Dependabot has no security
updates for `bun`. Do not propose or start a Bun migration, and do not add
`bun.lock`, `bunfig.toml` or `oven-sh/setup-bun`. The decision is closed;
reopen it only when a "Revisit when" condition in
`docs/pnpm-to-bun-evaluation.md` is met, and say which one.

## Sign-in critical dependencies

`better-auth` and `@better-auth/*`, and the request layer (`nuxt` with
`@nuxt/kit`, `nitropack`, `h3`, `wrangler`), are never upgraded in a batch with
unrelated packages. A hand-made batch splits: `pnpm update` with these
excluded for the rest, a separate PR for these. Their PR shows the auth tests green and a manual
Google, GitHub and email sign-in on the PR preview. Nuxt 4.6.4 broke OAuth
sign-in for a week (2026-11-21 to 2026-11-28) behind a green CI. See
`docs/auth-dependency-policy.md`.

## Held packages

Some packages stay below their newest release on purpose. Read
`docs/dependency-holds.md` before you upgrade one.
