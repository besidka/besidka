# Admin users list and user panel (BES-614)

The owner's view of accounts in the admin area: a paged, searchable list of
every account, and a side panel for one account where the owner sets its
storage plan, gives or removes the tester role, turns legal notice emails on
or off, and reads counts of what the account holds. It shows account facts
and counts, never content.

## Where it lives

| Piece | File |
| --- | --- |
| List page and panel host | `app/pages/admin/users/index.vue` |
| Old per-user URL (redirect only) | `app/pages/admin/users/[id].vue` |
| Side panel view | `app/components/Admin/User/Panel.client.vue` |
| Panel sections | `app/components/Admin/User/{Account,StoragePlan,Access,Usage,Legal,History,Badges}.vue` |
| Pagination | `app/components/ui/Pagination.vue` (`UiPagination`) |
| Client helpers | `app/utils/admin-users.ts` |
| Queries | `server/utils/admin/users-queries.ts` |
| Plan writer | `server/utils/admin/user-storage-plan.ts` |
| Message stats | `server/utils/admin/user-usage.ts` |
| Plan model and presets | `shared/utils/storage-plan.ts` |
| Response types | `shared/types/admin-users.d.ts` |

## The list

`/admin/users?page=<n>&q=<text>`. Real pagination: the page number is in the
URL, Previous and Next plus a window of page numbers (first, last, current
and its neighbors, with gaps), 25 accounts per page, newest first
(`ORDER BY id DESC`). Below `sm` the numbers give way to "Page N of M". A
page past the end moves to the last page.

The search box writes `q` to the URL after 300 ms and resets the page. It
matches the email address or the name anywhere (`LIKE %q%`, with `%`, `_`
and `\` escaped, so they match themselves), or the exact account number
when `q` is all digits. A name that a provider gives for a person in a report
about a key of the site (`user_` and 40 characters) finds its account, see "A
name for the provider" in
[`site-keys-and-default-models.md`](site-keys-and-default-models.md). SQLite `LIKE` ignores case only for ASCII letters.
The total is a live `COUNT(*)` over the same filter; there is no count
cache yet (see Revisit).

Each row shows the number, email (with "unverified" next to it when the
email is not verified), name, sign-up day, plan tier and roles. Table from
`md`, link rows below. A click anywhere on a table row opens the account;
the email stays a real link for the keyboard and for opening in a new tab.
Emails wrap before the `@` (`AdminUserEmail`), never in the middle of a
word.

## The user panel

A row opens the account in the shared side panel (`docs/ui/side-panel.md`)
without leaving the list. The account is in the URL as `?user=<id>`, so a
direct link opens the list with that panel already open, Back and Forward
work, and closing the panel drops `user` from the URL while keeping the page
and the search. `/admin/users/<id>` still works and redirects to
`/admin/users?user=<id>`. The panel is keyed `admin-user:<id>`; the page
closes it when it unmounts.

Sections, top to bottom:

- **Account**: number, sign-up day, last chat activity day, email verified,
  sign-in methods (password, Google, GitHub), last sign-in method, 2FA,
  passkey and push (yes or no), onboarding milestones with their day
  (`user_activation_events`).
- **Storage plan**: use against the allowance with the category breakdown
  (`getUserStorageBreakdown`), image transforms used, and the plan form (see
  below).
- **Access**: roles, "Make tester" or "Remove tester role"
  (`UiCountdownButton`), feature grants linking to their flag page, Labs
  opt-ins.
- **Usage**: counts of chats (in projects, shared), projects, artifacts and
  active artifact links, documents, skills, connectors (enabled), memory
  entries, knowledge items, research jobs, connected apps, feedback, the
  Google connection (yes or no) and the providers it holds keys for (never
  the key). Message stats for the last 30 days or all time: messages,
  replies, active chats, the top 5 models by replies, the spend on its own
  keys rounded to cents, and replies with no price.
- **Legal**: the Terms and Privacy Policy version the account accepted and
  the day, age confirmation, sensitive information consent, the "Legal
  notice emails" switch, the notice emails sent to it (status and day) and
  the notice banners it closed.
- **History**: the last 10 audit rows about the account
  (`/api/v1/admin/audit?targetUserId=`), in words (`describeAdminUserChange`
  in `app/utils/admin-users.ts`: "Storage plan set" with the plan in one
  line, "Legal notice emails turned off", "Free access turned off", "Role
  tester removed") with the
  time in UTC. An action it does not know shows its name and its JSON
  snapshot; the Audit tab keeps the raw snapshots.

Every change refreshes the panel, the history, the list and the roles card.

## Never shown

Chat, file, project, memory, skill or document content, titles or names;
API keys; connector names or URLs; anything from Google; memory categories;
IP addresses, user agents and sessions; per-model cost, tokens, active days,
streaks. `getAdminUserUsage` drops the fields of `getUsageStats` the panel
does not show before they leave the server.

## Routes

All under `server/api/v1/admin/users/`, `requireAdmin` first,
`Cache-Control: private, no-store`.

| Route | Returns | Read log |
| --- | --- | --- |
| `GET index` `?page=&q=` | `AdminUserList` | `user_list`, result count, `page` |
| `GET [id]` | `AdminUserDetail`, 404 `unknown_user` | `user_detail`, `targetUserId` |
| `GET [id]/usage` `?period=30d\|all` | `AdminUserUsage` | `user_usage`, `targetUserId` |
| `PUT [id]/storage-plan` | `{ changed, filesUpdated }` | write, see below |

The tester role uses the existing `roles` routes, and the legal email switch
the existing `legal/opt-outs` routes (`docs/legal.md`). The `/admin/legal`
opt-out list stays as the overview of every account that is opted out.

Reading the detail never writes: an account with no `storages` row shows the
Free defaults (`hasRow: false`) and no row is created.

The message stats reuse `getUsageStats` (the `/stats` command) and its KV
cache with `skipRunLimit: true`, so opening an account does not use up that
account's own limit of 20 uncached runs in 10 minutes.

## Storage plans

A plan is six values: tier, allowance, files per message, bytes per
message, file retention in days (none for VIP) and the image transform
limit (none means unlimited). `STORAGE_PLAN_PRESETS` holds Free (20 MB, 10
files, 1000 MB, 30 days, 0 transforms) and VIP (200 MB, 20 files, 2048 MB,
no expiry, 100 transforms), the values of the SQL runbook in
`docs/files.md`. The presets only fill the form; every field stays
editable. The allowance cannot exceed `filesHardMaxStorageBytes` (1 GB),
checked in the form and on the server, with one exception: a plan that
already sits above the cap (set by hand in SQL before this page) may keep
its size or go down while other fields change, but never go up. The form
says so under the field. A Free row with no retention days is read as 30
days everywhere (`getStoragePlanRetentionDays`, the panel, the form), the
same as `getEffectiveFilePolicy`. Plans are free and set by hand, never
sold.

`setUserStoragePlan`:

1. 404 for an unknown account, 400 `storage_above_hard_max` above the
   cap (unless it keeps or lowers a stored size that is already above it).
2. 409 `storage_plan_stale` when `expectedUpdatedAt` (the row's
   `updated_at` the form was opened with, or null with no row) does not
   match; the panel reloads.
3. No change: writes nothing, no audit row.
4. Otherwise one `db.batch` of a conditional write and a
   `storage-plan.set` audit row with flat before and after snapshots. The
   write is an `UPDATE` whose `WHERE` repeats every value it read,
   `updated_at` included, or an `INSERT ... ON CONFLICT DO NOTHING` when
   there was no row; the audit row is an `INSERT ... SELECT ... WHERE
   changes() = 1`. If another save got in between (even in the same
   second, which `updated_at` cannot tell apart), the write changes no row,
   no audit row is written and the route answers 409. D1 keeps `changes()`
   across the statements of one batch (checked on `besidka-preview`). Then
   the ledger line (`attributes.featureAccess.storagePlan`,
   `docs/feature-flags.md`), then `invalidateStorageCache` (both
   `storage-stats:` and `file-policy:`). `image_transform_used_total` is
   never changed.
5. Only when retention gets longer, `extendUserFileExpiry` runs one
   set-based `UPDATE`: VIP clears `expires_at`, more days moves it to
   `created_at + days` when that is later. Profile photos and files linked
   to project knowledge keep their own rules.

Lowering a plan never touches existing files: a smaller allowance only
blocks new files until the account is under it, and a shorter retention
applies only to new files. The form says both before saving.

## Logs and privacy

The search text is never logged: the `evlog-request-observability` hook
drops the query string from `/api/v1/admin/` and `/admin/` paths, so `q` and
`user` stay out of the wide events. Reads log ids only. The Privacy Policy
describes the admin area; the GDPR records are in
`docs/legal/art30-record.md` and `docs/legal/dpia.md`.

No rate limit: only the owner reaches these routes, and each is a handful of
indexed reads. No MCP tool: account administration stays in the browser,
behind 2FA, and every change needs a code typed in the last 10 minutes
(`docs/auth-security.md`, "Fresh code before admin changes").

## Restore

A D1 restore reverts plans; replay them from the ledger
(`docs/d1-restore-reconciliation.md`, "Storage plans").

## Revisit

- A count cache when `COUNT(*)` over `users` gets slow on the list.
- An index on `projects.user_id` if the counts statement gets slow.
- A fresh code before the list and the panel open. Today only changes ask for
  one (`docs/auth-security.md`, "Fresh code before admin changes").
