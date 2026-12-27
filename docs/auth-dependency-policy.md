# Sign-in critical dependencies

Some packages sit on the sign-in path. A bad upgrade of one of them breaks
sign-in for every user, and CI can stay green. This policy says which packages
those are and how they are upgraded.

## Why this exists

Google and GitHub sign-in were broken in production from 2026-11-21 to
2026-11-28 (BES-489). A hand-made dependency batch PR (#1003, branch
`chore/deps-2026-11-21`) bumped `better-auth` from 1.7.14 to 1.7.27 together
with Nuxt 4.6.4 and many other packages. The cause was Nuxt 4.6.4: on Workers
it hands Better Auth an `http://` request URL, so the OAuth callback sent
Google a different `redirect_uri` than the sign-in step did. No test covered the
OAuth callback, so CI was green, and the batch was too large to point at one
package. The post-mortem is
[`docs/postmortems/2026-11-21-postmortem-social-sign-in-redirect-uri.md`](./postmortems/2026-11-21-postmortem-social-sign-in-redirect-uri.md).

## Which packages are sign-in critical

| Group | Packages | Why |
|---|---|---|
| Better Auth family | `better-auth`, `@better-auth/*` (`mcp`, `oauth-provider`, `passkey`, `sso`) | Sessions, OAuth, passkeys and 2FA. The packages are version-locked, so they move together |
| Request layer | `nuxt` with `@nuxt/kit`, `nitropack` or `nitro`, `h3` | They build the request, and its URL, that Better Auth sees |
| Worker build and runtime | `wrangler` | It builds and runs the Worker |

`@cloudflare/*` runtime types are not on this list. They change types, not
request handling.

`h3` and `nitropack` are not direct dependencies today. They arrive through
`nuxt`. Treat a change in their resolved version in the lockfile the same way.

## Rules

1. A sign-in critical package is never upgraded in a batch with unrelated
   packages. Its PR contains only that group.
2. The Better Auth family may move together in one PR. Nuxt may move with its
   `@nuxt/kit` in one PR. The two groups do not share a PR.
3. The PR description must show:
   - The auth tests green:
     `pnpm vitest run tests/integration/api/auth-social-sign-in.spec.ts tests/unit/server/auth tests/unit/utils/auth*.spec.ts`,
     plus the e2e specs in `tests/e2e/auth` (they run in CI).
   - A manual sign-in on the PR preview
     `https://pr-<n>-besidka.chernenko.workers.dev` with Google, GitHub and
     email and password. The owner does it, or an agent does it with the
     preview test account. Never use the owner's password.
4. Do not merge on a green CI alone. The incident passed CI.

5. When `@better-auth/sso` moves, also run
   `tests/integration/api/organization-sso.spec.ts` and read the release notes
   for the two endpoints that Besidka uses
   (`docs/organizations.md`, "Company sign-in").

## Dependabot

`.github/dependabot.yml` enforces rule 1 for the `npm` ecosystem:

- The `better-auth` group holds `better-auth` and `@better-auth/*`.
- The `request-layer` group holds `nuxt`, `@nuxt/kit`, `nitropack`, `nitro`,
  `h3` and `wrangler`.
- Both groups take every update type, majors included.
- Both pattern lists are in `exclude-patterns` of
  `development-dependencies` and `production-dependencies`, so these packages
  never ride in a minor and patch batch.

When you add a package to a critical group, add it to the group and to both
`exclude-patterns` lists in the same PR.

## Hand-made batches

A manual batch, like #1003, must split:

1. Update everything that is not sign-in critical, with the critical packages
   excluded (plain `pnpm update` also moves `nuxt`, `wrangler` and the
   transitive `h3` and `nitropack`, which is how #1003 happened):

   ```bash
   pnpm update '!better-auth' '!@better-auth/*' '!nuxt' '!@nuxt/kit' '!wrangler'
   ```

   Before opening that PR, check that `git diff pnpm-lock.yaml` changes no
   `better-auth`, `@better-auth/`, `nuxt@`, `h3@`, `nitropack@`, `nitro@` or
   `wrangler@` entry. If one moved, keep it out of the batch.
2. Upgrade the critical packages in a separate PR (or one PR per group, see
   rule 2) with the evidence from rule 3.

`workers/artifacts-runtime`, `workers/doc-renderer`, `workers/mail-alerts` and
`workers/research-orchestrator` pin `wrangler` in their own `package.json`. Dependabot only watches the root
directory, so those pins move by hand, under the same rules.

Production deploys the four satellite Workers with these pins: the deploy
steps in `production.yml` set no `wranglerVersion`, so the action uses the
version from the lockfile. Do not add that input again. Until BES-693 it held
the satellites on 4.151.1 while the app moved to 4.177.0.
`tests/unit/workflows/production-satellites.spec.ts` fails when a step sets a
version, or when a satellite and the app have different ones.

Held packages are listed in [`dependency-holds.md`](./dependency-holds.md).
