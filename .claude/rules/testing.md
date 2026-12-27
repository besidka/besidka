---
paths:
  - 'tests/**'
  - 'scripts/test-affected-check.mjs'
  - 'vitest.config.mts'
  - 'playwright*.config.ts'
---

# Tests

## Names and selectors

- A unit test of a file in `app/components`, `app/composables` or `app/pages`
  mirrors its path and exact file name:
  - `app/components/History/ActionsDropdown.vue` ->
    `tests/unit/components/History/ActionsDropdown.spec.ts`
  - `app/composables/history.ts` -> `tests/unit/composables/history.spec.ts`
  - `app/pages/chats/new.vue` -> `tests/unit/pages/chats/new.spec.ts`
- Keep PascalCase component names, never convert them to dash-case.
  Integration and e2e tests keep the conventions of their suite.
- An element that both runtime code and tests select gets both: a `js-*` class
  and a `data-testid`.
- Select elements by `data-testid`, never by a `js-*` hook class when a test id
  is available.

## Affected test mapping

CI runs the full suite on every pull request. The mapping in
`scripts/test-affected-check.mjs` drives the pre-push hook and
`pnpm run test:affected`, so an unregistered test does not run locally.

- Add every new test and every new source file (component, composable, util,
  route) to a pattern in the same change.
- Map a file to every suite that covers its behavior, not only its mirror spec.
  A file that renders inside the chat page or changes its layout or scroll also
  maps to `tests/e2e/chat/scroll-spacer.spec.ts`,
  `tests/e2e/chat/composer-overlays-spacer.spec.ts` and
  `tests/unit/composables/chat-scroll-spacer.spec.ts`. A file that touches tool
  approvals also maps to the approval suites.
- Before you finish, run `getAffectedTests([file])` from that script for each
  new or changed source file and check that the list contains those suites.

Why: on 2026-11-20 the approval bubble shipped with its own specs registered,
but its files did not trigger the scroll spacer suites, and a scroll regression
reached production.

## Accounts on a preview

Sign up only with an `@example.com` address. Never invent an address at a real
domain: previews send real email from the production domain, and a bounce counts
against it.

Why: on 2026-12-27 Cloudflare put Email Sending at risk of a pause because of
bounces from review accounts (`docs/email.md`, "Sending reputation and test
addresses").
