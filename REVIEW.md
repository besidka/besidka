# Review rules

For anyone who reviews a pull request in this repository. The author never
reviews their own change.

## How much review a change needs

| Change | Review |
|---|---|
| Docs, tests, comments, copy fixes without legal meaning | Green CI, no reviewer |
| Everything else, including `AGENTS.md`, `REVIEW.md` and `.claude/rules/` | One independent reviewer |
| Sign-in, keys and encryption, personal data, legal text, migrations, tool approvals, sharing, workflows that hold a secret | One independent reviewer who also tries to break it |

When a change fits two rows, use the lower one.

## Rounds

1. **First round:** read the whole diff and check the behavior, not only the
   code. Report every blocking finding at once.
2. **Second round:** check only the fixes and what they touch. Report a new
   finding elsewhere only if it is blocking.

There is no third round. If something still blocks after the second one, the
owner decides, with one short summary of what is left. A fix for a finding is
new code: the author tests it before asking for the second round.

## What blocks a merge

- A bug that a user or the data would notice, or a requested item that is
  missing.
- A security or privacy problem: a leaked secret or private data, a missing
  permission check, untrusted input that reaches a prompt, a query or HTML.
- Data loss, or a migration that rebuilds a table.
- A legal problem, or a legal announcement the owner did not approve.
- Broken sign-in, or a production cost the user did not agree to.
- A visible UI defect: something overlaps, is cut off, unreadable, unreachable
  by touch or keyboard, broken in one theme or at 390 px, or clearly different
  from its sibling component.

Report everything else as a nit, at most five, in one line each. A nit never
blocks a merge and never needs another round. A difference of a pixel or two
that a user would not notice is a nit. Do not report what ESLint, the type
check or a test already covers.

## Evidence

- Give the file and line, what happens and how to reproduce it. If you did not
  reproduce it, say so.
- For a UI change, open the deployed preview and take screenshots of each
  changed state. Cover both themes and both 390 and 1440 px across the set, not
  in every combination.
- Use a throwaway account on the preview, or the preview test account
  (`node scripts/preview-sign-in.mjs <n>`) when the check needs its provider
  keys or plan. That account holds real data: never capture it, and run
  `node scripts/preview-sign-in.mjs sign-out` after the check. The
  owner's computer is needed only for real Google or connector data and
  production secrets.
- Give a throwaway account an `@example.com` address: the app never sends mail
  there. An invented address at a real domain bounces and harms the sending
  reputation of production (`docs/email.md`).
- Check iOS with `node scripts/ios-check.mjs`. Its log and screenshots are
  public, so use a throwaway account only. A real iPhone stays with the owner.

## Merging

The merge needs no approval from the owner when the review has no blocking
finding and the checks are green: `node scripts/pr.mjs merge <n> --sha <reviewed
head commit>`. The exceptions:

- The owner asked to test or approve this change first.
- Migrations that drop or rebuild a table, and changes of the legal approvals,
  the notice email switch or the feature rollout switch: the owner merges them
  on GitHub.
- The text of a legal page (`content/legal/`), a legal notice and the consent
  version: only after the owner approved the change, with `--owner-approved`.
- Any other production database change: only after the owner approved it, and
  with a Time Travel bookmark taken first.

One change per production deploy. After the merge, follow "Deploy to
Production" and its sign-in smoke to the end.
