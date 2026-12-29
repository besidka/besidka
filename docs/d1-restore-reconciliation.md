# D1 Time Travel restore: what comes back, and how to reconcile

The D1 migration-safety section in `.claude/rules/database.md` and the runbook in
`docs/auth-security.md` both use a whole-database D1 Time Travel restore as
the recovery step. A restore is not a neutral undo. It rolls back **only D1**.
KV, R2, Axiom, Analytics Engine, browser cookies and provider-side state stay
as they are. Every user action between the bookmark and the restore that
lived in D1 is reverted, and some of those reverts are security or privacy
regressions: revoked sessions work again, revoked shares are public again,
and deleted accounts come back.

This document lists what comes back, why, and the reconciliation steps
that must follow every restore of `besidka` or `besidka-preview`. It closes
the "Restore reintroduces invalid state" unit that the 2026-10 security audit
deferred (run-1 critic, wave 2).

Terms used below:

- **B**: the bookmark timestamp you restore to.
- **R**: the moment the restore runs.
- **The window**: everything users did in (B, R].

Nothing here was run against a remote database. The Better Auth behavior is
pinned by `tests/unit/server/auth/session-database-fallback.spec.ts`. Every
command below is for the operator, preview first.

## Summary table

| State | What the restore does | Severity | Self-heals? |
| --- | --- | --- | --- |
| Sessions revoked in the window | Valid again through the D1 fallback | High | No |
| Sessions created in the window | KV-only, invisible to every D1-based list or revoke | High | Expire in ≤ 7 days |
| `users.id` reuse | New sign-ups reuse ids, and old KV sessions authenticate as them | High | No |
| Password, 2FA, passkey, email, OAuth-link changes | Reverted (an old password works again) | High | No |
| Deleted accounts | Row and every cascade child return; R2 files stay gone | High (erasure) | No |
| Revoked shares, share settings | Public again with file grants; flags revert | High (privacy) | No |
| Deleted chats, projects, keys | Return (deleted BYOK keys get used again) | Medium | No |
| Push unsubscribes | Subscriptions return; pushes resume. A held notice (`push_notices`) that returns shows one old in-app message | Low to medium | Partly (410 pruning) |
| `files` rows whose R2 object is gone | 404 on open, still counted in quota | Medium | Expired rows only |
| R2 objects uploaded in the window | No row, no owner | Medium (privacy) | No |
| `message_search` FTS index | Consistent with `messages` | None | Yes |
| Feature opt-outs and `experiments` objections (`feature_opt_ins`) | Withdrawn opt-ins come back, so a feature can spend a user's key again | High (consent) | No |
| Revoked roles (`user_roles`), deny grants and grant revocations (`feature_grants`) | Revoked testers and grants work again; deny grants vanish | High | No |
| Kill switch and rollout changes (`feature_flag_rules`) | Revert to B | Medium | No |
| `feature_audit_log` | Rolled back with the rows it describes, so it cannot be the replay source; rows anonymized in the window lose their scrub | Medium (erasure) | No |
| Artifact links revoked or taken down in the window (A-7 writes them) | Public again; a takedown is undone, also inside shared chats | High (privacy, notice-and-action) | No |
| Artifacts deleted in the window | Rows return; R2 objects stay gone, so reads answer 410 | Medium (erasure) | No |
| Artifact reports and decisions in the window | Rolled back or reopened; legal holds set in the window vanish | High (TCO preservation) | No |
| Viewer storage reset or purged in the window | Old answers return | Medium (erasure) | No |
| Documents deleted or detached in the window (`documents`) | Rows return; spec objects in R2 stay gone, so a restored row reads `spec_missing`; a deleted chat's rows return with their titles | Medium (erasure) | No |
| `documents` rows pointing at deleted files | A restored row names a `file_id` whose file row or R2 object is gone | Medium | Partly (the sweep) |
| Spec objects written in the window | No row, no owner | Medium (privacy) | No |
| Skills disabled, deleted or pruned in the window (`skills`, `skill_versions`, `skill_files`) | Rows return as they were at B, often enabled; their blobs in R2 stay gone, so a restored skill reads `broken` | High (a disabled skill is live instruction text again) | No |
| Skill blobs written in the window | No `skill_files` row references them | Low (privacy) | Yes (the hourly sweep, after one hour) |
| Project skill pins added, changed or removed in the window (`project_skills`) | A removed pin returns; a pin of a deleted skill or project returns but loads nothing | Low (a pin only loads an enabled, ready skill, and skills are disabled after a restore) | No |
| Connectors deleted, disconnected or disabled in the window (`connectors`, `connector_tool_settings`, `connector_chat_settings`) | Rows return as they were at B, often enabled, with their consent columns | High (a switched-off data channel to a third-party server is open again) | No |
| A connector's tool mode changed in the window (`connectors.tool_mode`, C-15) | Auto or Always on returns as it was at B | Low (only how the tools reach the model changes; whether the connector is on, and every approval, is decided elsewhere) | No, nothing to do |
| Connector credentials revoked in the window (`connector_credentials`) | Encrypted access and refresh tokens and header values return, usable again; the provider may or may not have revoked them | **High (a revoked credential works again)** | No |
| `connector_tool_calls` audit rows | Rolled back, so the window's calls vanish from the audit trail; rows older than the retention that the sweep deleted return | Medium | Yes (the 90-day sweep) |
| `mcp_registry_servers` | Rolled back to B | None | Yes (the next sync) |
| Tool permissions set to Blocked in the window, or "Allow" set in the window to a Besidka tool, to `memory_write`, to the Run code request (`request_run_code`) or to a row of the Documents and artifacts group (`native__read_documents`, `native__write_documents`, `native__write_artifacts`) (`besidka_tool_permissions`) | Rolled back: a Blocked tool is callable again (a Blocked memory tool is offered to the model again, with or without the `tool-approvals` flag), and rows are gone or back as they were at B | High (a switched-off or ask-first tool runs without a prompt) | No |
| "Always allow" grants (`connector_tool_settings.approval`, `approved_definition_hash`) and "Allow in this chat" grants (`connector_chat_settings.always_allow_tools`, `besidka_chat_settings.always_allow_tools`) revoked in the window | Return, with the hash they were given for | High (a revoked grant runs a tool without asking) | No |
| `tool_approval_claims` and the `tool-approval:` KV records | Claims are rolled back while KV keeps its state, so a claim can be missing for a record that still exists, and an old approval can execute a second time | Medium | Yes (KV expires in 24 hours, claims are swept after 48) |
| Google connections revoked or disconnected in the window (`google_connections`) | Encrypted access and refresh tokens return, usable again unless Google revoked them; a `revoked` or `needs_reauth` row can return as `active` | **High (a revoked Google authorization works again)** | No |
| Google files (`files.external_source`) deleted in the window, or whose Google access ended in it | Rows return with their metadata; the R2 objects stay gone (404, counted in quota), or the content is again readable without a live connection | High (Limited Use deletion promise) | Partly (the access-ended sweep) |
| `chats.google_data_at` set in the window | Reverts, so a chat that carries Google data reads as clean and the provider allow-list does not apply to it | **High (Google data to a refused provider)** | No |
| `paid_tier_confirmed_at` of `keys`, `organization_keys` or `site_keys` cleared in the window | The paid-tier confirmation returns, so a Gemini key the user no longer confirms receives Google data | High | No |
| Legal notice approvals withdrawn in the window (`legal_notice_approvals`) | Active again, so the sweep can email a notice the owner stopped | **High (mass email to every user)** | No |
| Legal notice approvals given in the window | Gone; the notice stops being emailed | Low | No (the owner approves again) |
| Consent version approved in the window (`legal_consent_version_approvals`) | Reverts to the older version once the `legal:consent-version:approved` KV cache (1 hour) and the isolate memo (1 minute) expire, so users who agreed to the newer version are asked again for the older one | Medium | No |
| Legal notice email opt-outs added or removed in the window (`legal_notice_email_optouts`) | Added ones vanish and removed ones return, so a user who asked not to be mailed can be mailed | Medium | No |
| Members removed, roles lowered, invitations canceled or accepted, organizations deleted in the window (`organization_members`, `organization_invitations`, `organizations`) | Return as they were at B: a removed member is a member again, a former admin is an admin again | High (access) | No |
| Keys of organizations deleted or replaced in the window, and the switch for members' own keys turned off (`organization_keys`, `organizations.allows_member_keys`) | A deleted key works for every member again, and members can pay with their own keys again | High (access and cost) | No |
| Work email domains deleted or lapsed, people declined or removed, "Join at once" turned off in the window (`organization_domains`, `organization_join_requests`) | A deleted domain opens the organization again, and a person who was refused or removed can ask or join again | High (access) | No |
| Company sign-in deleted or changed, or a person disconnected from it in the window (`sso_providers`, `accounts` with `org-<id>`) | The old identity provider signs people in again | High (access) | No |
| Telemetry address of an organization deleted or replaced in the window (`organization_telemetry`) | Email addresses and usage of members go to the old service again | High (privacy) | No |
| Features or models of an organization turned off in the window (`organizations.feature_rules`, `organizations.allowed_models`) | Members can use them again | Medium (access and cost) | No |
| Sharing of a project stopped, or a person removed from it or lowered to "Can use" in the window (`projects.audience`, `project_members`) | They can open the project again and read its instructions, also newer ones | High (access) | No |
| Entries deleted from the memory of a shared project in the window (`project_memory_entries`) | Everybody in the project reads them again, and chats use them | Medium (privacy) | No |
| Sharing of a chat, an artifact or a document inside an organization stopped or made narrower, a person removed from it, or a shared message deleted in the window (`space_shares`, `space_share_people`, `space_share_messages`) | They can read the shared copy again, as it was at B | High (privacy) | No |
| Artifacts and documents deleted from a shared project in the window (`project_items`) | They come back to the list, but their files in R2 are gone, so they do not open | Low | No |
| Default models changed in the window (`site_settings`) | Return as they were at B: people who picked no model get the older default | Low | No |
| Keys of the site deleted or replaced in the window (`site_keys`) | A deleted key is back, a replaced key has its old value | High (cost) | No |
| Free access taken away from an account in the window (a `deny` grant in `feature_grants`) | The account uses the key of the site again | High (misuse) | No |
| Hashes of addresses for the daily limits (`site_usage_marks`) | Old ones come back until the next hourly job. Those of the window are gone, so people get a part of today's limits again | Low | Yes, within an hour |
| Offers of the site closed or changed in the window (`site_offers`, `site_offer_items`), and free access turned off by an organization (`organizations.allows_site_keys`) | People use the key of the site again for what was closed. The chats of that organization go through the account of the site again | High (cost and access) | No |
| Free requests of the window (`site_offer_spending`, `site_usage_reservations`, and `key_usage_daily` with `payer_type` `offer`) | Their cost is gone from the limits, so people can spend the same money again | High (cost) | No |
| `d1_migrations` | Rolled back, so the next deploy re-applies migrations | **Blocking** | No |

## Sessions: why a restore revives revoked sessions

`server/utils/auth.ts` configures Better Auth with KV `secondaryStorage` and
`session.storeSessionInDatabase: true`, without
`preserveSessionInDatabase`. In Better Auth 1.7
(`node_modules/better-auth/dist/db/internal-adapter.mjs`):

- `findSession` reads KV first. When the KV entry is missing, it does **not**
  stop. It falls back to the D1 `sessions` row (lines ~333-336). That fallback
  is why the database store was turned on: it keeps users signed in when a KV
  read misses (see the comment in `auth.ts` and issue #235).
- Revocation removes both stores (`deleteSession` / `deleteSessions`, lines
  ~466-556). Sign-out, the profile "End session" route, password changes that
  revoke other sessions, and account deletion all delete the KV entry **and**
  the D1 row.

A restore puts the D1 row back while the KV entry stays deleted. So the next
request finds it through the fallback and the session is live again. This
includes a session the user ended because it was stolen. Two details make it
worse:

- **Revival is not limited to 7 days after B.** `updateSession` refreshes
  the D1 row (`executeMainFn`) but only rewrites KV when a KV entry already
  exists (lines ~425-465). A revived session therefore keeps extending its D1
  `expiresAt` on each refresh and never re-enters KV. It lives as long as it
  is used.
- **Every session row whose `expiresAt` is after R revives.** The default
  lifetime is 7 days, refreshed daily, so with a bookmark older than about a
  week most restored rows have already expired.

### Sessions created in the window

These sessions exist only in KV now. Their D1 rows were lost. They still
authenticate, because KV answers first. But `listSessions` reads D1 whenever
the database fallback is enabled (line ~179), and so does the app's own
`GET /api/v1/profiles/sessions`. So these sessions do not appear in the
profile list, and "sign out other sessions" cannot end them. If the user
was created in the window, the KV session also points at a `users` row that
no longer exists.

### `users.id` reuse: a takeover path

`users`, `sessions`, `accounts`, `verifications`, `user_settings`,
`push_subscriptions`, `two_factors` and `passkeys` are `AUTOINCREMENT`.
`sqlite_sequence` is part of the restored database, so the next sign-up after
the restore gets the same id as a user who signed up in the window. That
window user's KV session (`auth:sha256:<hash of the token>`) still carries `session.userId` =
that id, and `useUserSession()` scopes every query by `session.user.id`. The
window user's still-valid cookie therefore opens the **new** user's account.

The other tables (`chats`, `messages`, `files`, ...) use plain
`INTEGER PRIMARY KEY`. They reuse `max(rowid) + 1` after any restore. Their
runtime external keys are short-lived: the KV generation guard has a 120 s
lease, and the storage and file-policy caches live 60 s. Chat slugs, share
slugs and R2 keys are ULIDs or UUIDs, so they never collide.

Numeric ids recorded in Axiom during the window are different: they are
long-lived, and after the restore they can name a different user's row.
This is why the bulk routes log chat **slugs**, and why every step 4 replay
statement is guarded to rows that existed at B.

### Why not the obvious levers

- **Rotating `betterAuthSecret`** would invalidate every cookie, but it also
  makes every stored TOTP secret and 2FA backup code permanently
  undecryptable (`docs/auth-security.md`, two-factor section). Do not use it
  as a sign-out switch.
- **Setting `preserveSessionInDatabase: true`** would disable the D1
  fallback, which is the root cause here. It would also bring back the
  KV-miss sign-outs that the database store was added to fix. That is a
  product trade-off, not a restore fix, and this document does not make it.

So the runbook clears **both** stores right after the restore. It runs
`DELETE FROM sessions` in D1 and removes every KV key under `auth:`. Everyone
is signed out once. The only tail is Better Auth's 5-minute `cookieCache`:
a signed `session_data` cookie issued before the wipe keeps answering
`getSession` until it expires. The same KV prefix also holds the per-user
session lists, the verification records (pending reset-password and
delete-account tokens), all under `auth:sha256:<hash>` like the sessions, and
`auth:rate-limit:*`. Entries from before BES-676 have a plain key, for example
`auth:<token>`. Losing all of them is expected.

## Credentials and account security

Better Auth stores all of this state in D1, so a restore reverts it all:
a password changed in the window (the old password works again), 2FA turned
on or off, passkeys added or removed, email changes, linked or unlinked OAuth
accounts. These requests go through `server/api/auth/[...all].ts`, and
`/api/auth/**` is excluded from the evlog identify middleware
(`server/middleware/evlog-auth.ts`). Their wide events carry only
`METHOD path`, with **no `userId`**, so Axiom cannot tell you who did what. The mitigation is the global sign-out
plus a notice to every user (step 7 below) asking anyone who changed security
settings after B to redo the change.

## Deleted accounts

Deleting an account runs `purgeUserData` (R2 objects, KV caches, KV sessions,
`message_search` rows), then deletes the `users` row so D1 cascades remove
the rest. A restore brings back the `users` row and every cascade child:
chats, messages, shares (public again), encrypted BYOK `keys`,
`push_subscriptions`, `two_factors`, `passkeys`, `accounts` (the password
hash). The R2 objects stay deleted, so the restored `files` rows point at
nothing. This reverses an erasure the user asked for.

Ledger: the deletion wide event sets `accountPurge.phase = 'completed'` with
`accountPurge.userId` (`server/utils/account/purge-user-data.ts`).

The purge also deletes the user's cached `/stats` numbers in KV
(`usage-stats-v2:<userId>:7d|30d|all`, `invalidateUsageStatsCache`, best effort:
a failure is logged and the entries expire within the hour on their own).

## Shares

Revoking a share deletes the `chat_shares` row (cascading
`chat_share_files`) and sets `chats.shared = false`. The single route is
`POST /api/v1/chats/<slug>/share/revoke`, the bulk one is
`POST /api/v1/chats/shared/revoke`. A restore brings the row back with
`revoked = false`, its file grants and `chats.shared = true`, so the public
link works again. Settings changes made in the window
(`POST /api/v1/chats/<slug>/share`: `indexable`, `showFiles`, `showMetadata`,
`showAuthorAvatar`, `allowBranch`) revert to their values at B. A chat deleted
in the window comes back together with its share.

Ledger:

- Single revoke: `chatSlug` and `userId`.
- Bulk revoke: `attributes.chatShareRevoke.chatSlugs` (owned chats only,
  added with this document).
- Chat delete: `DELETE /api/v1/chats/<slug>` with `chatSlug`.
- Bulk chat delete: `attributes.chatBulkDelete.chatSlugs`.
- Settings changes: `chatSlug` only. The flag values are not logged, so the
  safe reconciliation is to set the restrictive values and tell the owner.

The bulk routes take public chat ids in their request body but log slugs on
purpose. `chats.id` is a plain `INTEGER PRIMARY KEY`, so a chat created in
the window can have its row id reused after the restore, and replaying a
logged id would hit someone else's chat. A slug never collides.

## Artifacts

A restore rolls back every artifact table (`artifacts`, `artifact_versions`,
`artifact_shares`, `artifact_storage`, `artifact_reports`;
`server/db/schemas/artifacts.ts`, A-1) to the bookmark B. None of them has a
foreign key, so nothing cascades. R2 keeps its current state; every version's
object key is stored in `artifact_versions.r2_key`
(`artifacts/<userId>/<id>/v<n>-<uuid>`) and never re-derived. Reconcile before `/a/` is reachable again: turn the
global `artifacts` rule off in `/admin` until the steps below are done.

- **Revocations and takedowns first.** Revoked and taken-down artifact links
  come back live, and a restored takedown comes back too. Replay from Axiom
  every share revoke (`attributes.artifacts.operation = 'share-revoke'`),
  every takedown (`report-decision`, `direct-takedown`) and every restore
  (`restore`) in the window by share id (`sh_...`) and artifact id (A-7 logs
  ids, never tokens): set `revoked_at`, `takedown_at` and `takedown_reason`
  again, or clear them for a restore. The admin audit log
  (`feature_audit_log`, actions `artifact.takedown`, `artifact.restore`,
  `artifact-report.reject`) is rolled back with D1, so Axiom is the record. A
  takedown that was undone is a notice-and-action failure and, for a TCO
  order, a breach of the one-hour rule. A `direct-takedown` with scope
  `user` also wrote a deny grant for `artifacts.share` (logged as
  `attributes.featureAccess` with `action: 'grant.set'`, `effect: 'deny'`);
  write it again, or the owner can publish new links.
- **Legal holds.** Re-set `legal_hold_until` for every artifact held in the
  window, from the private content-incident record
  (`docs/legal/content-incidents.md`, section 8). A held artifact deleted
  before B and held after it is not affected; one held in the window and
  deleted after the restore point must not be purged by the sweep.
- **Reports.** Report rows created in the window are gone from D1; the mailbox
  email is the copy. Recreate the open ones by hand, or keep working from the
  mailbox and the private record. Decisions taken in the window (`status`,
  `decision`, `decision_statement`, `decided_at`) are rolled back and the
  report reopens: replay them from Axiom (`report-decision` by report id) and
  the decision emails already sent, and do not send them again.
- **Deletions.** Artifacts and viewer storage deleted in the window come back
  as rows. Replay the deletes (artifact ids, viewer resets) from Axiom; their
  R2 objects are already gone, so reads answer 410 until then. A single
  version deleted in the window (`attributes.artifacts`, operation
  `delete-version`) comes back the same way, and so do the links pinned to
  it: replay it too.
- **Ids.** Public artifact ids are encoded from the integer row id, so an
  artifact created in the window can get the same public id as one created
  after the restore. Record `SELECT name, seq FROM sqlite_sequence` before the
  restore (runbook step 0) and push the sequences past the old high-water mark
  (step 3). Match a replayed event to a row by its `created_at`, version
  SHA-256 or `r2_key`, not by the id alone.
- **R2.** Diff the `artifacts/` prefix against `artifact_versions.r2_key`:
  objects written in the window have no row after the restore. Delete them
  unless they belong to an artifact under a legal hold.
- **Pending headers.** A row with `current_version = 0` is a create that was
  interrupted between its header insert and its version batch. No reader
  shows it and the quota does not count it; delete it and its objects with
  the R2 diff.
- **Chat deletions.** Deleting a chat sets `origin_chat_id` to NULL on its
  artifacts. A restore brings back both the chat and the link, which is
  consistent.
- **Report retention.** Report rows the hourly sweep removed in the window
  come back and are removed again on its next run.

## Documents

A restore rolls back the `documents` table (`server/db/schemas/documents.ts`,
BES-293) to the bookmark B. Its `ai_generated` column (nullable, no default)
rolls back with the row; `NULL` is read by channel, so a restore to a
bookmark before the column existed changes no label. It has no foreign key to `users`, `chats` or
`files`, so nothing cascades, and R2 keeps its current state. The spec object
of a document sits under `documents/<userId>/<documentId>/spec.v<n>.json` and
is derived from the row, so the row and the object can drift in both
directions.

- **Deletions come back as rows without objects.** A document whose chat, file
  or account was deleted in the window returns as a row, with the title the
  deletion removed. The spec object was deleted with it, so the row reads
  `spec_missing` when opened. Replay the deletes from Axiom
  (`attributes.documents.cleanup`, phases `file-delete`, `chat-delete`,
  `message-delete`, `sweep`, `purge`; counts only, no ids) by chat, file and
  account events: delete the restored rows of deleted chats and accounts, and
  for a deleted file set `status = 'failed'`, `error_code = 'file_deleted'`,
  `file_id = NULL` and `title = NULL`. A restored title of a deleted chat is
  personal data that the user asked to erase.
- **Rows pointing at deleted files.** A restored row can name a `file_id`
  whose file was deleted after B. Find them with
  `SELECT d.id FROM documents d LEFT JOIN files f ON f.id = d.file_id WHERE d.file_id IS NOT NULL AND f.id IS NULL`
  and apply the same file-deleted update. The hourly retention cleanup then
  removes the row once no chat references it (`sweepOrphanedDocuments`).
- **Spec objects with no row.** Specs written in the window have no row after
  the restore and no owner. Diff the `documents/` prefix against
  `documents.spec_r2_key` and delete the strays, as for the `files` diff in
  step 5.
- **Render state.** Rows restored as `rendering` hold a lease that has long
  expired, so the next request claims them again. Nothing to fix.
- **Ids.** Public document ids are encoded from the integer row id, so a
  document created in the window can share an id with one created after the
  restore. Record the sequence before the restore (runbook step 0) and push it
  past the old high-water mark (step 3).

### The visibility-flag migrations (closed)

`20260704234926`, `20260705120249` and `20260705130243` add `indexable`,
`show_files`, `show_metadata`, `show_author_avatar` and `allow_branch` as
`NOT NULL DEFAULT true`. These permissive defaults never override a user's
choice:

- The app always writes every flag explicitly
  (`server/api/v1/chats/[slug]/share/index.post.ts`, insert and upsert). The
  SQL default is never what a user's share gets.
- Rows that existed before the migrations were unreachable. Nothing wrote
  `chat_shares` before #286 (`git log -S chatShares`: #139 added the schema
  and read helpers, #280 only relations), and public resolution goes by
  `slug`, which was added as nullable in the same migration
  (`resolveActiveShareBySlug`).
- The migrations date from July 2026, outside the 30-day Time Travel window.
  No restore available today can land before them, so they cannot re-run over
  configured rows.

The general rule still holds for future migrations: a restore to a point
before an additive migration re-runs it on the next deploy (see the next
section). A `DEFAULT true` on a privacy flag would then reset rows that users
had configured after the migration. Prefer restrictive defaults, or no SQL
default at all, which `.claude/rules/database.md` already favors for rebuild reasons.

## Skills

A restore rolls back the four skills tables (`skills`, `skill_versions`,
`skill_files` and `skill_chat_settings`, `server/db/schemas/skills.ts`) to the
bookmark B. None has a foreign key to `users`, `chats` or each other, so
nothing cascades, and R2 keeps its current state. File content sits in
content-addressed blobs at `user-skills/u<userId>/<skillPublicId>/blobs/<sha256>`
and is referenced only through `skill_files.blob_sha256`, so a row and its
blob can drift in both directions. Skill text is third-party instruction text
that the model reads, so a skill that comes back enabled is a regression, not
just stale data.

- **Disable everything first.** A skill the user disabled or deleted in the
  window returns exactly as it was at B, often enabled. Right after the
  restore, before users can send:

  ```sql
  UPDATE skills SET enabled = 0;
  ```

  The rows touched in the window cannot be told apart after the restore (the
  update was rolled back with them), so disable all of them, and say so in
  the user notice (step 7): users re-enable the skills they want. Slash and
  model toggles (`slash_command`, `model_invocable`) are settings, stay as
  they are and do nothing while `enabled` is 0.
- **Provider copies.** With `skills.scripts`, a skill row can hold the id of
  a copy in the user's Anthropic workspace (`provider_skill_id`). A restore
  can bring back an id Besidka already deleted (the delete then answers 404,
  which counts as gone) and can leave a copy uploaded in the window without
  an id (the user removes it in the Anthropic Console, under Skills). Neither
  is a Besidka-side exposure; say so in the user notice for users who allowed
  scripts. The same holds for a failed account purge: the purge is best
  effort for the provider copies (it logs only the counts), so a copy that
  could not be deleted stays in the user's own Anthropic workspace, which the
  user controls, until the user deletes it in the Anthropic Console. A single
  skill delete goes on in the same way when its copy cannot be deleted, and
  names the copy to the user (BES-445).
- **Deletions come back as rows without blobs.** A skill deleted in the
  window (or with its account) returns with its rows while its blobs under
  `user-skills/` are gone. Replay the deletes from Axiom
  (`attributes.skills.cleanup` for chats and account purges; the skill
  delete route's own wide event for single deletes) by user: delete the
  restored rows of deleted accounts and skills. Blob existence cannot be
  checked in SQL: list `user-skills/` (see "Files and R2" for the listing
  options), encode `skill_files.skill_id` into the public id with the same
  Hashids settings as the app (`encryptionHashids`, length 16), diff the
  `(user_id, public id, blob_sha256)` triples against the keys, and set
  `status = 'broken'` and `enabled = 0` on every skill that has a
  `skill_files` row without a blob in its current version. Rows whose
  `current_version` points at a version without complete `skill_files` rows
  need `current_version` set to the newest version that has them.
- **Blobs written in the window.** No row references them after the restore.
  The hourly sweep (`server/plugins/skills-storage-sweep.ts`) deletes blobs
  older than one hour with no `skill_files` row, and staged import files
  under `skills-staging/` after one hour, so this heals itself within a few
  runs (the pass resumes from a KV cursor and covers a bounded number of
  objects per run). Do not delete them by hand before the diff above: the
  same blob can belong to a restored row.
- **Pruned versions.** Versions pruned in the window return as rows, and the
  blobs only they referenced are gone, so those versions read as broken when
  opened. Only the current and pending versions are used at runtime, and the
  newest 20 versions are kept, so the diff above decides whether the skill
  itself is affected.
- **Project skills.** `project_skills` (`server/db/schemas/project-skills.ts`,
  no foreign key, `AUTOINCREMENT`) rolls back with the rest. A pin the user
  removed in the window comes back, and so does a pin of a skill or a project
  deleted in the window, pointing at a row that no longer exists. The runtime
  joins `project_skills` to `skills` for the same user, so a pin without its
  skill or project loads nothing and needs no repair. A restored always-load
  pin of a skill that comes back is held by the `UPDATE skills SET enabled = 0`
  above: the pin is read on every send but only loads an enabled, `ready`
  skill, so the user chooses again. Add the table to the `sqlite_sequence`
  record of step 0, and replay project and skill deletes from Axiom
  (`attributes.skills.projectPinsDeleted`, `attributes.skills.cleanup`) to
  delete the restored pin rows too.
- **Per-chat choices.** `skill_chat_settings` rows of chats deleted in the
  window return with a chat id that no longer exists. They do nothing and
  disappear with the account purge; no repair is needed.
- **Ids.** `skills.id` is a public id encoded from an integer primary key
  without `AUTOINCREMENT`, so the id of the newest skill can be reused after
  a delete or a restore. R2 keys carry the user id and a content hash, so a
  reused id can only meet a blob with identical content. The other three
  tables use `AUTOINCREMENT`: record `sqlite_sequence` before the restore
  (runbook step 0) and push it past the old high-water mark (step 3).
- **Shares.** Skill sharing is not built yet. When it is (S-13), its share
  rows are rolled back like artifact shares: revoked links become live again,
  so replay the revocations from Axiom and keep the share flag off until that
  is done.

## Connectors

A restore rolls back the six connector tables (`connectors`,
`connector_credentials`, `connector_tool_settings`, `connector_chat_settings`,
`connector_tool_calls` and `mcp_registry_servers`,
`server/db/schemas/connectors.ts`) to the bookmark B. None has a foreign key,
so nothing cascades, and KV keeps its current state. The tables hold tokens
and consent for third-party servers, so a stale row is a security regression,
not just stale data.

- **Revoked credentials come back.** A user who disconnected a connector, or
  an operator who revoked a stolen session's connector, in the window gets the
  credential row back exactly as it was at B: the encrypted access token,
  refresh token or header value works again unless the provider revoked it
  too. Right after the restore, before users can send:

  ```sql
  DELETE FROM connector_credentials;
  UPDATE connectors SET enabled = 0, status = 'needs-auth';
  ```

  Credentials created or updated in the window are lost with the restore and
  need no repair. Rows touched in the window cannot be told apart after the
  restore, so every connector goes back to `needs-auth` and users reconnect.
  Say so in the user notice (step 7). Consent columns stay: the consent was
  given before B and only the credentials are untrusted.
- **Deletions come back.** A connector deleted in the window, or with its
  account, returns with its rows. Replay the deletes from Axiom
  (`attributes.connectors.cleanup.connectorDelete`, which carries the connector
  id, for single deletes; `attributes.connectors.cleanup.chatDelete` for chats
  and `attributes.accountPurge` for account purges): delete the restored rows
  of deleted accounts and connectors, `connector_tool_calls` included.
- **Withdrawn consent comes back.** A connector whose consent was withdrawn
  in the window returns with `consent_withdrawn_at` unset. Replay the
  `connector-withdrawn` rows from Axiom (`attributes.legalConsent`) and set
  `consent_withdrawn_at` again; the credentials wipe above already stops any
  call.
- **Audit rows.** The audit table is rolled back with the rows it describes,
  so it cannot be the replay source (Axiom is). Rows the 90-day sweep deleted
  in the window return and are pruned again by the next sweep.
- **Per-chat choices.** `connector_chat_settings` rows of chats deleted in the
  window return with a chat id that no longer exists. They do nothing and
  disappear with the account purge; no repair is needed.
- **Ids.** `connectors.id` and `connector_tool_calls.id` use `AUTOINCREMENT`,
  so an id is never reused after a delete. After a restore the sequence is
  rolled back too, though: record `sqlite_sequence` before the restore
  (runbook step 0) and push both sequences past the old high-water marks
  (step 3), or a new connector can take an id that surviving audit rows and
  Axiom lines already name.
- **Encryption key.** The key is not part of D1. A restore never needs it
  rotated, and rotating it makes every stored credential undecryptable (wipe
  `connector_credentials`, as above).

## Tool approvals

A restore rolls back `besidka_tool_permissions`, `besidka_chat_settings` and
`tool_approval_claims` (`server/db/schemas/tool-approvals.ts`) to the bookmark
B. None has a foreign key, so nothing cascades. KV keeps its current state.

- **Revoked "allow" permissions and "always" grants come back.** A user who
  moved a tool back to "Needs approval" or "Blocked", or who revoked an
  "Always allow" or "Allow in this chat" grant in the window, gets the
  earlier row. A tool they had Blocked can be called again, and a tool they
  had stopped trusting runs without a prompt. Rows created in the window are
  lost, which fails safe (the user is asked again). Right after the restore,
  before users can send, reset every grant to "ask" (runbook step 2b). The
  grants carry no timestamp that separates the window from before it, so the
  reset is for everyone.
- **Blocked rows come back too, but only as they were at B.** A Blocked
  setting made in the window is lost with the restore. The reset in step 2b
  does not touch `blocked`, so a tool Blocked before B stays Blocked.
- **Google tool permissions follow the same table.** A `google__` row
  (`docs/google.md`, section 17) holds `blocked`, or `allow` for a tool of
  the owner-only own client (BES-465), and "Needs approval" is the absence of
  a row. A Block made in the window is lost and a switch reverted in the
  window returns, so the tool falls back to "asks": the user is asked again,
  which fails safe. A revoked Google "Always allow" comes back as a row like
  any other: the step 2b reset (`UPDATE besidka_tool_permissions SET mode =
  'ask' WHERE mode = 'allow'`) matches `google__` rows too, because it has no
  filter on the tool name, so a Google tool that runs without asking stops
  doing so until the user sets it again. This includes a row the app deleted
  in the window when the own client's connection ended, was lost or changed
  Google account (`clearGoogleAlwaysAllow`, `docs/google.md`, section 17.7),
  or when Besidka's Drive connection did (`clearGoogleDriveToolAlwaysAllow`,
  the three picked-file Drive tools only): the restore brings it back, and
  the same reset removes it again. Until that reset has run, a restored
  `allow` on one of the picked-file Drive tools (list picked, read file, save
  file) applies only while the own client is the client that runs it (same
  Google account as Besidka's Drive connection, the gate, the Drive scope;
  `docs/google.md`, section 13.2) and reads as `ask`
  (`readGoogleToolPermissionMode` with the client) whenever Besidka's client
  runs it.
- **Per-chat Google switches follow `besidka_chat_settings`.** The column
  `google_services_off` (nullable `text`, a JSON list of `drive`, `gmail` and
  `calendar`; null means every service on, `docs/google.md`, section 18)
  rolls back with its row. A switch changed in the window returns to its older
  value, and a chat whose row was created in the window loses it and reads
  "every service on", which is the default. A service the user had switched
  off can therefore be offered again, but a returning Always allow row is
  reset by step 2b, so after the reset every call asks (the user's Always allow
  setting must be set again), which fails safe like a returning Block. The
  step 2b reset SQL blanks `always_allow_tools`
  only and does not touch `google_services_off`: after the reset the switches
  are exactly what the restore brought back. Tell users in the notice (step
  7) to check which Google services are on in a chat. A corrupt stored value
  reads as every service off, never on.
- **Memory write permissions are in the same table.** `besidka_tool_permissions`
  also holds the rows `memory_write` and `memory_forget` (the user's mode for
  the native memory write tools, set on `/profile/memory`; see
  `docs/memory-architecture.md`, section 3.21). Only `memory_write` can be
  Always allow; a stored `allow` on `memory_forget` cannot be set and reads as
  `ask`. A restore can bring back an Always allow the user revoked on
  `memory_write`, or lift a Block the user set in the window, for memory too.
  Step 2b already resets it: its first statement,
  `UPDATE besidka_tool_permissions SET mode = 'ask' WHERE mode = 'allow'`, has
  no `tool_name` filter, so it covers the `memory_write` row. A `blocked`
  memory row stays Blocked, like any other. The account purge deletes them
  with the user's other rows (`purgeUserToolApprovals`).
- **The Run code request mode is in the same table too.** The row
  `request_run_code` holds the Labs mode Off, Ask first or Automatic
  (`blocked`, `ask`, `allow`; no row is Ask first; see
  `docs/chats/code-execution.md`, "Run code on request"). A restore can bring
  back Automatic after the user chose Ask first or Off in the window, so the
  model turns on a sandbox billed on the user's key without a card, or undo an
  Off so the model asks again. Step 2b resets `allow` to `ask` (no
  `tool_name` filter), which covers the first case; an Off set in the window
  comes back as Ask first or Automatic as at B and is not detectable. The
  account purge deletes it with the other rows.
- **`tool-approval:` keys older than the restore point.** The pending
  records (`tool-approval:<approvalId>`), the turn records
  (`tool-approval:turn:<messagePublicId>`) and the result records
  (`tool-approval:result:<approvalId>`) live 24 hours, as does the per-chat
  index `tool-approval:chat:<chatPublicId>` that lists the other three kinds
  for one chat (see "Deleting a chat or an account" below). A record whose claim
  row was rolled back away can be approved and run once more, because the
  claim is what makes an approval single-use. Delete every key under the
  prefix in step 2b. The cost is that users with an unanswered approval see
  "This approval expired" and ask again.
- **Brave and Exa page text.** A restore to a point before the BES-317
  pruning brings the page text of old search results back into
  `messages.parts`. Run the pruning again ("Page text is not stored" in
  `docs/web-search-cost-accounting.md`).
- **Claims.** Claim rows older than 48 hours are swept hourly, so a restore
  never needs a claims repair once the KV prefix is empty. A claim's lease
  runs from `updated_at`, so a restored row can look long expired; that only
  ever answers "Interrupted. Ask again", never runs a call twice.
- **Deleting a chat or an account.** Neither table has a foreign key, so the
  deletion hooks delete the rows by `chat_public_id` or `user_id`
  (`cleanupToolApprovalsForDeletedChats`, `purgeUserToolApprovals`). The KV
  records are found through the per-chat index
  `tool-approval:chat:<chatPublicId>` (24 hour TTL, refreshed on each write,
  at most 200 approval ids and 100 message ids): the chat hook deletes every
  pending, turn and result key the index lists, one key at a time. The
  account purge does the same for the user's 200 most recently updated
  chats, because the purge does not list chats itself. Residual: an id the
  index dropped past its bound, an id lost to two writers racing on one
  index (the read-modify-write is not atomic), the keys of a user's 201st
  and older chats, and the keys of a chat deleted before this hook shipped
  stay until their 24 hour TTL. A pending record holds the tool input the
  user was asked to approve (capped at 64 KiB; a larger input is refused),
  and a result record holds the tool output (capped at 64 KiB; a larger
  output is replaced by a marker), and neither points back to an account
  once its rows are gone.
- **Ids.** `besidka_tool_permissions.id` and `besidka_chat_settings.id` use
  `AUTOINCREMENT`; record `sqlite_sequence` before the restore (runbook step
  0) and push both sequences past the old high-water marks (step 3), as for
  the other tables. `tool_approval_claims` is keyed by the approval id.
- **Deleted accounts and chats come back.** Account purges and chat deletes
  in the window return their rows. Replay them from Axiom
  (`attributes.accountPurge`, `attributes.toolApprovals.cleanup.chatDelete`);
  a restored chat-settings row for a missing chat does nothing.

## Google

A restore rolls back `google_connections` (`server/db/schemas/google-connections.ts`),
the new `files` columns (`external_source`, `external_id`,
`external_modified_at`, `drive_copy_id`), `chats.google_data_at` and
`keys.paid_tier_confirmed_at` to the bookmark B. `google_connections` has no
foreign key, so nothing cascades. KV keeps its current state; the
`google:oauth:` state keys expire within ten minutes and the `google:refresh:`
lock keys within one.

- **Revoked tokens come back.** A user who disconnected Google, or whose
  access ended (`invalid_grant`), in the window gets the row back with its
  encrypted tokens and `status = 'active'`. Disconnect revokes the grant at
  Google (`endStoredGoogleConnection` in `server/utils/google/tokens.ts`),
  so the next refresh of such a row usually answers `invalid_grant` and ends
  it again, but the revoke is best effort: when Google did not answer, the
  restored refresh token still works. Wipe every connection right after the restore and have
  users reconnect (step 2d). Rows created in the window are lost with the
  restore and need no repair; the connection row and the user's tokens at
  Google are then out of step, and the user simply connects again. Say so in
  the user notice (step 7).
- **The Google client of an organization comes back** (`organization_google_clients`)
  with its secret, its services and its rules for tools as they were at B. The
  wipe of step 2d covers the connections of members too, because they are rows
  of the same table. Ask the owners and admins of each organization whose
  `organization_connector_events` in Axiom show a change of Google in the
  window to check the client, the services and the tools. A client that was
  deleted in the window works again until somebody deletes it.
- **Google files whose access ended.** Restored `files` rows with
  `external_source` set can belong to a connection that ended in the window.
  Their R2 objects were deleted when access ended, so they answer 404 and
  still count in quota (the `files` diff of step 5 removes them). Rows whose
  objects still exist must not outlive the wipe of step 2d: once the
  connection is `needs_reauth`, the access-ended sweep deletes every file with
  `external_source` in `GOOGLE_EXTERNAL_SOURCES` and its R2 object within 24
  hours, exactly as for a detected `invalid_grant`.
- **The "carries Google data" flag reverts.** A chat flagged in the window
  loses `google_data_at`, so the provider allow-list stops applying to it
  until the flag is set again. Re-derive it from the chats that hold Google
  parts or tool results and set it before users can send; the rule that
  decides which parts count is the one the data guard uses.
- **Derived marks revert.** `artifacts.google_derived_at`,
  `files.google_derived_at` and `documents.google_derived_at` set in the
  window are lost, so an artifact, file or document written in a flagged chat
  after B reads as clean: MCP lists it, other chats read it, it can get a
  public artifact link and become project knowledge. Re-mark every artifact,
  file and document whose origin chat has `google_data_at` set (after the
  flag re-derivation above) and whose `created_at` or `updated_at` is later
  than that flag (step 2d).
- **Share opt-ins come back or vanish.** `chat_shares.google_opt_in_at`
  reverts: an opt-in the owner gave in the window is lost (the share pauses;
  the owner shares again), and an opt-in that new Google content cleared in
  the window returns, so a share shows Google content the owner never saw
  named. Clear it for every share of a chat that has `google_data_at` set
  (step 2d); owners opt in again. `indexable` cleared by new Google content
  can return too: clear it for the same shares.
- **Paid-tier confirmations come back.** A confirmation a user removed in the
  window returns on the Gemini key. Clear all of them (step 2d); users
  confirm again before a Google-data chat can use that key.
- **The owner's own OAuth client comes back.** A client id and secret the
  owner deleted or replaced in the window return in their `keys` row
  (provider `google-oauth-client`). If the owner rotated the secret in the
  Google Cloud console because it leaked, the restored row holds the old
  secret, which Google then refuses (`invalid_client`); tell the owner to
  save the current one again or delete the row.
- **Deleted accounts return.** The account purge deletes the user's
  `google_connections` rows explicitly; a restored row of a deleted account
  has no user and is removed by the account replay of step 4
  (`attributes.accountPurge`, `googleConnectionsDeleted`).
- **Encryption key.** The key is not part of D1. A restore never needs it
  rotated, and rotating it makes every stored Google token undecryptable
  (wipe the tokens and have users reconnect).

## Migrations re-apply on the next deploy (blocking)

`d1_migrations` lives in the same database, so a restore rolls it back too.
`production.yml` (production and the long-lived preview) and
`preview-deploy.yml` run `wrangler d1 migrations apply ... --remote` on every
deploy. The most likely reason to restore is the one in `.claude/rules/database.md`: a
migration that rebuilt a table and wiped cascade children. **If that
migration is still in `.drizzle/migrations/` on `main`, the next deploy runs
it again and repeats the damage.** Remove or hand-rewrite the migration on
`main`, and make sure no deploy can run, before you restore. Until migrations
are re-applied, the deployed Worker may also expect columns the restored
database lacks.

## Files and R2

- **Rows whose retention expired in the window** come back. The hourly
  retention sweep (`server/plugins/file-retention-cleanup.ts`) picks them up
  again. Deleting an R2 key that no longer exists is a no-op, so the sweep
  removes the row. This case self-heals.
- **Rows deleted by a user in the window** (`DELETE /api/v1/files/<id>`,
  `POST /api/v1/files/delete/bulk`, chat-deletion cleanup, account purge) come
  back without their objects. Opening one returns 404, and the row still
  counts against the owner's storage quota. Reconcile by listing the bucket
  and deleting `files` rows whose `storage_key` is absent.
- **Objects uploaded in the window** stay in R2 with no `files` row. Keys are
  `crypto.randomUUID().<ext>` with only `customMetadata.name`, so they cannot
  be attributed to a user. They are orphaned personal data. Decide a retention
  period, then delete objects whose key is in no `files` row. `DATA_BUCKET`
  holds only user files: landing and key-guide media live in `CMS_BUCKET`.

- **Extracted-text sidecars** (`<storage_key>.text.md`, one per Office file,
  see `docs/files.md`) have no `files` row of their own. In the object diff,
  a `*.text.md` key is orphaned only when `<key without .text.md>` is in no
  `files` row; deleting a file removes its sidecar with it. A restored row
  whose sidecar was deleted has `text_status = 'ready'` and no object: the
  next send re-extracts it (one re-read of the file), so nothing needs fixing.

If your `wrangler` version has no command to list bucket objects, use the
R2 S3-compatible API (for
example `aws s3api list-objects-v2 --endpoint-url
https://<account-id>.r2.cloudflarestorage.com`) and diff the result against
`SELECT storage_key FROM files`.

## Feature access

`user_roles`, `feature_flag_rules`, `feature_grants`, `feature_opt_ins`,
`feature_rule_schedules` and `feature_audit_log`
(`server/db/schemas/features.ts`, `docs/feature-flags.md`)
have no foreign key to `users`, so nothing cascades to them. A restore:

- brings back opt-ins that users withdrew and `experiments` objections they
  turned off or on, so a feature could spend a user's key again without
  consent (the most serious case),
- brings back revoked `tester` roles and revoked allow grants, and removes
  deny grants set in the window,
- reverts kill-switch, rollout and variant changes made after B, and the
  scheduled steps created, canceled or applied after B: a step that applied
  in the window is `pending` again and would apply a second time on the next
  cron tick, so before the first tick re-create or cancel it from the
  `schedule.create`, `schedule.cancel` and `rule.set` (`actorKind: 'schedule'`,
  `scheduleId`) ledger lines,
- rolls back `feature_audit_log` together with the rows it describes. The
  audit table is therefore **not a replay source**. The ledger is Axiom
  `besidka-prod`: every feature-access write logs
  `attributes.featureAccess` with ids only (action, flag, target user id,
  effect, expiry; a rule write also logs `rule.before` and `rule.after`
  with `enabled`, `rolloutBps`, `allowRoles` and `variants`; the opt-in
  route logs `optedIn`, the objection switch `objected`). Those writers ship with the admin API, Labs and MCP tickets
  (P0-6, P0-7, P0-8).

Rules live in KV (`features:config:v1`, TTL 300 seconds) as a cache only.
Delete that key after the restore so every location reads the restored rules
at once.

The env admin (`NUXT_ADMIN_EMAILS`, a Worker secret, verified email
required) is not stored in D1, so a restore can never lock the owner out of
`/admin`. For an instant global off switch while reconciling, set
`NUXT_FEATURES_DISABLED=*` and redeploy.

Replay is runbook step 4, item 7.

## Storage plans

Since BES-614 the owner sets storage plans in the admin user panel
(`/admin/users?user=<id>`, `docs/admin-users.md`). A restore rolls
`storages` back to B, so a plan raised in the window drops again and a plan
lowered in the window rises again. `feature_audit_log` rolls back with it, so
the replay source is the Axiom ledger: every change logs
`attributes.featureAccess` with `action: 'storage-plan.set'`, the
`targetUserId` and `storagePlan.after` (the whole plan). For each account
with such a line after B, write `storagePlan.after` back to its `storages`
row (newest line wins), then delete the KV keys `storage-stats:<userId>`
and `file-policy:<userId>` so the Storage page and the upload limits read
the restored plan at once.

File expiry is not replayed on its own: when a change made files live
longer, `extendUserFileExpiry` moved their `files.expires_at` in the same
request, and the restored `files` rows carry the old expiry again. After the
plan is replayed, run the same update for each account whose replayed plan
has a longer retention than its row at B (VIP clears `expires_at`, more days
moves it to `created_at + days` when that is later), or the retention
cleanup cron deletes those files on the old schedule.

Replay is runbook step 4, with the feature access lines.

## Default models of the site

`site_settings` holds the default model per task that an admin set at
`/admin/default-models` (BES-797). It rolls back to B together with
`feature_audit_log`, so the replay source is the Axiom ledger: every change logs
`attributes.featureAccess` with `action: 'default-model.set'` and `defaultModel`
(the task, the model before and after). Set the newest value of each task again
on the page. Then delete the KV key `site:snapshot:v3`, or wait 5 minutes for it
to expire.

## Keys of the site

`site_keys` holds the provider keys that an admin saved at `/admin/site-keys`
(BES-799). A key deleted in the window comes back, a replaced key returns to the
old value, and one added in the window is gone. The Axiom ledger has every
change as `attributes.featureAccess` with `action: 'site-key.set'` and `siteKey`
(the provider and the change), never the key. Delete the keys that were deleted
in the window again on the page. For a key that was added or replaced, the owner
saves it again. A key that was replaced because it leaked must also be revoked
at the provider.

`site_offers` and `site_offer_items` say what people may use on these keys
(BES-800, BES-801), also which tools work there (BES-863). An offer that was
stopped in the window comes back open, so close every offer first with `UPDATE
site_offers SET is_open = 0` and delete the KV key `site:snapshot:v3`. Then open
the right ones again at `/admin/free-access`. The Axiom ledger has every change as
`attributes.featureAccess` with `action: 'site-offer.set'` and `siteOffer`.

`site_offer_spending` holds what each offer has cost, and its limits use it
(BES-802). After a restore it lacks the requests of the window, so the offer
would spend that money again. Before you open an offer, compare its total with
the billing page of the provider, and lower the total limit on the page by the
difference. Reservations in `site_usage_reservations` need nothing: the hourly
job books the ones that nobody ended.

`site_usage_marks` holds keyed hashes of IP addresses and email addresses for the
daily limits (BES-803). They must not outlive their day, and a restore brings old
ones back. The hourly job deletes them at its next run, so check after an hour
that `SELECT COUNT(*) FROM site_usage_marks WHERE day < date('now')` is 0. The
marks of today that the restore lost only give people a part of today's limits
again.

An admin takes free access away from one account with a `deny` grant for the flag
`free-access` in `feature_grants`. One that was set in the window is gone, so the
account can use the free models again. Set it again from the Axiom ledger, with
the other grants.

## Search index

`message_search` is an FTS5 table inside the same D1 database. It is restored
consistently with `messages`, so no action is needed. Its sweep cursor lives
in KV (`search-index:sweep-cursor`) and may point past the restored max
message id. The next short page resets it to 0
(`server/utils/search/sweeper.ts`). Rows orphaned by step 4 below are removed
by the hourly garbage collection.

## Smaller reverts (accept, or mention in the notice)

- BYOK keys **replaced** in the window revert to the old ciphertext. If the
  provider already revoked the old key, calls fail until the user enters it
  again.
- `image_transform_usage_monthly` counters roll back, so the monthly quota
  partly resets.
- `user_activation_events` rows from the window are lost. Those users can
  fire their activation event again, which duplicates it in Analytics Engine.
- `research_jobs` that were `pending`/`running` at B are polled again by the
  research sweep. This has not been verified against a provider whose
  response already expired.
- Custom research jobs (`engine = 'custom'`, BES-227) and their
  `research_steps` come back too. A revived job must not go on: it would
  spend the user's money again. Fail them right after the restore: `UPDATE
  research_jobs SET status = 'failed' WHERE engine = 'custom' AND status IN
  ('pending', 'running')`.
- `chat_background_runs` (BES-418) come back too, and an active one would go on
  and spend the user's money again. End them right after the restore: `UPDATE
  chat_background_runs SET status = 'failed', reason = 'interrupted', ended_at =
  unixepoch() WHERE status IN ('handover', 'waiting', 'running')`.
- `user_settings`, `projects` and favorites revert to B.
- `auto_web_search_feedback` (answers to "Was skipping the search right?",
  BES-548) has no FK and no cascade. Answers given in the window are lost,
  and answers of chats or accounts deleted in the window come back: they
  hold ids, a verdict and the Auto decision, no text. After the account and
  chat replay (step 4), delete the rows whose reply no longer exists:

  ```sql
  DELETE FROM auto_web_search_feedback WHERE NOT EXISTS (SELECT 1 FROM messages WHERE messages.public_id = auto_web_search_feedback.message_id);
  ```

  Never compare `chat_id` with `chats.id` here. `chat_id` is text (the encoded
  public chat id) and `chats.id` is an integer, so they never match and a
  `NOT IN` deletes every row. Keep `NOT EXISTS`: `messages.public_id` can be
  NULL, and a `NOT IN` over a NULL deletes nothing.

## Voice calls

`voice_calls` (BES-702) has no FK and no cascade. Calls made in the window
are lost, only their record of seconds and cost. Calls of chats or accounts
deleted in the window come back: they hold ids, the model, the voice, seconds
and cost, no audio and no text. After the account and chat replay, run:

- `DELETE FROM voice_calls WHERE user_id NOT IN (SELECT id FROM users)`
- `DELETE FROM voice_calls WHERE chat_id IS NOT NULL AND chat_id NOT IN
  (SELECT id FROM chats)`
- `UPDATE voice_calls SET ended_at = unixepoch(), end_reason = 'replaced'
  WHERE ended_at IS NULL`, so a restored open call blocks nobody. The next
  start of the same user would close it too.

## Organizations

`organizations`, `organization_members` and `organization_invitations`
(BES-759, `docs/organizations.md`) have no FK and no cascade.

- Replay the changes of the window from Axiom (`besidka-prod`):
  `attributes.organization.action` holds the endpoint
  (`/organization/remove-member`, `/organization/update-member-role`,
  `/organization/leave`, `/organization/delete`), next to `organizationId`,
  `memberId` and `role`.
- Close every open invitation, because a canceled one works again:
  `UPDATE organization_invitations SET status = 'canceled'
  WHERE status = 'pending'`. Owners and admins send them again.
- After the account replay: `DELETE FROM organization_members WHERE user_id NOT
  IN (SELECT id FROM users)`, and `DELETE FROM organization_invitations WHERE
  organization_id NOT IN (SELECT id FROM organizations)`.
- `organization_domains`: a restored domain opens its organization for up to 3
  days without a new look at the DNS record. Close all of them and let the
  owners press "Check now": `UPDATE organization_domains SET verified_at = NULL,
  join_mode = 'approval'`. Then replay the deletes from Axiom
  (`attributes.organization.action` `domain-delete`), and
  `DELETE FROM organization_domains WHERE organization_id NOT IN (SELECT id FROM
  organizations)`.
- `sso_providers` and the rows of `accounts` with `provider_id` `org-<id>`: a
  deleted or replaced identity provider signs people in again, and so does the
  link of a person who was removed or disconnected it. The safe answer is to
  delete both, `DELETE FROM sso_providers` and `DELETE FROM accounts WHERE
  provider_id LIKE 'org-%'`: owners enter the provider again (Axiom:
  `attributes.organization.action` `company-sign-in-save` and
  `company-sign-in-delete`), people connect again.
- `organization_join_requests` loses the refusals (`join-request-decline`) and
  the removals (`/organization/remove-member`) of the window, and canceled
  requests are open again. Close the open ones, people can ask again: `UPDATE
  organization_join_requests SET status = 'canceled' WHERE status = 'pending'`.
  Then write every refusal and removal of the window again as a row with
  `declined` or `removed`, before the domains are verified.
- Data of a former member that an owner deleted in the window comes back in D1
  without its files in R2 (`organization_id` on `chats`, `projects`, `files`,
  `artifacts` and `documents`). Nobody can open it. Replay
  `/api/v1/organizations/<slug>/space/former-members/<userId>` from Axiom: the
  owner deletes it again on the page of the organization. The hourly
  `organization-data-sweep` deletes the data of deleted organizations again
  once their rows in `organizations` are deleted.
- `organization_keys`: a key deleted in the window comes back and works for all
  members again, a replaced key returns to the old value, and one added in the
  window is gone. Replay the deletes from Axiom (`attributes.organization.action`
  `key-deleted`), and tell the owners of the organizations with other changes to
  check their Keys page. The hourly sweep deletes the keys of organizations that
  are gone. It keeps an Anthropic key until the copies of skills made with it are
  gone too, so do not delete those by hand.
- `organization_telemetry`: an address that was deleted or replaced in the window
  sends to the old service again, from the first minute. Before the Worker runs
  again, delete the rows of the organizations with `telemetry-deleted` or
  `telemetry-replaced` in Axiom (`attributes.organization.action`), and
  `DELETE FROM organization_telemetry_events`, whose events have been sent.
- `skill_organization_copies`: a copy that was deleted in the window comes back
  as a row. Anthropic then answers 404, and the row goes with the next send or
  the next hourly run. A copy uploaded in the window has no row, so nothing
  deletes it: tell the owners of organizations with an Anthropic key to delete
  the skills whose title starts with "Besidka" in the Anthropic Console. Besidka
  uploads the ones in use again.
- `organizations.allows_member_keys` returns to its old value. When it was
  turned off in the window, set it to 0 again: otherwise members pay with their
  own keys without knowing.
- `organizations.allows_site_keys` returns to its old value too. When it was turned
  off in the window (`attributes.organization.action` `key-site-keys-blocked`), set
  it to 0 again: otherwise chats of the organization go through the account of the
  site.
- `UPDATE organizations SET allows_member_keys = 0, allows_site_keys = 0` is the
  safe answer when the logs are not enough.
- `organizations.feature_rules` and `organizations.allowed_models` return to
  their old values. Replay the changes from Axiom
  (`attributes.organization.action` `feature-off`, `feature-allowed`,
  `feature-on`, `models-chosen` and `models-all`), or ask the owners to check their Features page.
- `projects.audience`, `projects.everyone_role`, `projects.user_id` and
  `project_members` return to their old values. Replay the changes from Axiom
  (`attributes.projectSharing.action` with `projectId`), or make each project
  whose sharing changed in the window private and tell its owner:
  `UPDATE projects SET audience = NULL, everyone_role = NULL WHERE id = ?` and
  `DELETE FROM project_members WHERE project_id = ?`. Then
  `DELETE FROM project_members WHERE NOT EXISTS (SELECT 1 FROM
  organization_members WHERE organization_members.organization_id =
  project_members.organization_id AND organization_members.user_id =
  project_members.user_id)`, and the same for `project_states`.
- `project_memory_entries` gets back what was deleted in the window. Axiom has
  the ids (`attributes.sharedMemory.action` with `projectId`), never the text.
  Delete these rows again. For an account that was deleted in the window, set
  `added_by` and `updated_by` to 0 again. The memory of a person in an
  organization (`memory_entries.organization_id`) follows the steps for
  `memory_entries`.
- `projects.files_given_at`, `projects.knowledge_storage_user_id`,
  `files.held_by_project_id`, and the `user_id` and `organization_id` of these
  files return to their old values. A project that was shared for the first time
  in the window is private again after the step above, and its files are back in
  the library of its owner. A project that got a new owner in the window has the
  old one again. If that account was deleted, purge it again only after the
  project has its new owner (Axiom, `attributes.projectSharing.action`), because
  the purge deletes the files of a project that nobody else owns.
- `organizations.seats`, `storage_limit_bytes`, `site_feature_rules` and
  `suspended_at` return to their old values, so an organization that was
  suspended in the window works again. Replay the changes from Axiom
  (`attributes.featureAccess.action` `organization-seats.set`,
  `organization-storage.set`, `organization-feature.set`, `organization.suspend`
  and `organization.restore`, with `targetOrganizationId`) on
  `/admin/organizations`. Do the suspensions first.
- `organizations.member_monthly_limit` and
  `organization_members.monthly_limit` with `has_own_monthly_limit` return to
  their old values. Ask the owners to check their Usage page, or replay
  `limit-set`, `limit-removed` and the `member-limit-*` actions from Axiom.
- `key_usage_daily` loses the requests of the window, so a member can spend a
  little more than their limit in this month. Nobody can restore them. Then
  delete what a deleted account or organization left:
  `DELETE FROM key_usage_daily WHERE payer_type = 'organization' AND payer_id
  NOT IN (SELECT id FROM organizations)` (the hourly sweep does the same), and
  purge the deleted accounts again, which moves their numbers to user 0.
- `organization_policy_events` loses the changes of the window, like the
  history of the keys. `DELETE FROM organization_policy_events WHERE
  organization_id NOT IN (SELECT id FROM organizations)`; the hourly sweep does
  the same.
- The rules for connectors return to their old state, so a connector, a person
  or a tool that was turned off in the window works again. Ask the owners to
  check their Connectors page, or replay the changes from Axiom. Tools that were
  reviewed in the window are off until the next review. Then delete what a
  deleted organization or account left. Of a deleted organization, in
  `organization_connectors`, `organization_connector_tools`,
  `organization_connector_people`, `organization_connector_accounts`,
  `organization_connector_apps`, `organization_connector_gateways`,
  `organization_connector_opt_outs`,
  `organization_blocked_hosts`,
  `organization_connector_requests` and `organization_connector_events`: `DELETE FROM <table> WHERE organization_id NOT
  IN (SELECT id FROM organizations)` (the hourly sweep does the same).
- Requests for connectors return as they were: one that was answered or taken
  back in the window is open again, and an owner or admin answers it once more.
  Purge the accounts that were deleted in the window again, which deletes theirs.
  At most one more email goes out.
- The keys that everybody uses (`organization_connector_accounts`) return as they
  were, so one that was deleted or replaced in the window is back. Delete all
  rows of the table, and ask the owners to save their keys again. A member who
  turned a connector off in the window may have it on again.
- The same for the apps of organizations (`organization_connector_apps`): a
  secret that was replaced or deleted is back. Delete all rows and ask the owners
  to save their apps again. The sign-ins that were made with them end by
  themselves in the hourly sweep.
- The same for the headers of gateways (`organization_connector_gateways`). Delete
  all rows and ask the owners to save them again. Until then a server behind a
  gateway refuses its members, who stay signed in.
- Sign-ins of members to the connectors of an organization (`connectors` with an
  `organization_id`) return for people who left in the window. They are refused
  at once, because each call reads the membership, and the hourly sweep deletes
  them. The first step in "Connectors" above deletes every token anyway.
- `organization_key_events` loses the changes of the window. Nobody can restore
  them except from Axiom.
- `organization_invitation_emails` counts the invitation emails of the last day.
  Leave it as it is: the hourly sweep deletes old rows.
- Triggers keep the last owner of an organization that exists. If they refuse the
  first statement (`organization_last_owner`), a deleted account was the only
  owner: make another member an owner, or delete the row in `organizations`
  first.
- Logos are in R2 and a restore of D1 does not bring them back. A logo that was
  changed or deleted in the window has a row that points to a missing file: the
  page shows the building icon. Clear it with `UPDATE organizations SET logo =
  NULL WHERE id = <id>`, or upload the logo again.

## Feedback

`feedback`, `feedback_replies`, `feedback_ratings` and
`feedback_rating_history` (`server/db/schemas/feedback.ts`, BES-603,
`docs/feedback.md`) have no FK and no cascade.

- Feedback sent in the window is lost in D1. Messages are still in the
  support mailbox (the owner email); ratings from the window are lost, and
  the current rating of those accounts reverts to B.
- Feedback the admin deleted, and feedback of accounts deleted in the
  window, come back. Replay `attributes.feedback.operation = 'delete'` and
  the account purges from Axiom (`besidka-prod`) for the window, then delete
  again. After the account replay:
  `DELETE FROM feedback WHERE user_id NOT IN (SELECT id FROM users)`, and the
  same for `feedback_ratings` and `feedback_rating_history` by `user_id`,
  and `feedback_replies` by `feedback_id NOT IN (SELECT id FROM feedback)`.
- R2: objects under `feedback/` with no row (uploaded in the window) and
  rows whose objects were deleted. Diff the prefix against `feedback.images`
  and delete the orphans. A reused `feedback.id` can sit over stale objects;
  the admin image route serves only names listed in the row, so they are
  orphans to delete, never a leak.
- Replies and status changes made in the window are gone; the users still
  have the reply emails.

## Legal notice approvals and opt-outs

`legal_notice_approvals`, `legal_consent_version_approvals` and
`legal_notice_email_optouts` (`server/db/schemas/legal-approvals.ts`,
`docs/legal.md`, "Owner approval in the admin area") have no foreign key to
`users`. A notice is emailed only while it has an active approval and
`NUXT_LEGAL_NOTICE_SWEEP_ENABLED` is on, so a restore that revives a
withdrawn approval re-arms a mass email. The approved consent version is read
from KV (`legal:consent-version:approved`, 1 hour) before D1, so after a
restore the old value keeps answering until that key expires.

The `feature_audit_log` rows of these actions (`legal-notice.approve`,
`legal-notice.withdraw`, `legal-consent-version.approve`,
`legal-notice-opt-out.add`, `legal-notice-opt-out.remove`) roll back with
them. The ledger is Axiom `besidka-prod`, `attributes.legalAdmin` (action,
notice id, version, target user id).

Reconcile with runbook step 2c, before the first sweep tick after the
restore.

## Runbook

Run every step on `besidka-preview` first (`--remote`, no `--env`), check it,
then run it on `besidka` (`--env production --remote`). The KV namespaces
are in `wrangler.jsonc`: production uses binding `KV` under `env.production`,
previews use namespace `6ee10a2a05034ba092a9fb815f633e06`.

### 0. Before the restore

0. Turn legal notice emails off on preview and production, before anything
   else. A restore can revive approvals the owner withdrew and drop the
   `skipped` and `sent` delivery rows written after B, which makes those
   users recipients again. Every `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` line must
   read `false` (it is a plain var, so a dashboard edit would be overwritten
   by the next deploy):

   ```bash
   git grep -n '"NUXT_LEGAL_NOTICE_SWEEP_ENABLED"' wrangler.jsonc
   ```

   If any line reads `true`, set all of them to `false` and deploy both
   Workers before the restore:

   ```bash
   pnpm run deploy:prod   # production (besidka.com)
   pnpm run deploy        # the long-lived preview, shared by PR previews
   ```

   Keep it off until step 2c is done, every approval is withdrawn and the
   opt-outs are checked against the Axiom ledger.
1. Stop deploys. If the restore undoes a migration, merge its removal or
   rewrite into `main` first (see "Migrations re-apply" above).
2. Write down **R** and keep the undo bookmark that `time-travel restore`
   prints.
3. Record the `AUTOINCREMENT` high-water marks of the live database. They
   survive deletes, so they are accurate even after a cascade disaster:

   ```bash
   npx wrangler d1 execute besidka --env production --remote --command="SELECT name, seq FROM sqlite_sequence;"
   ```

4. Check that Axiom retention on `besidka-prod` covers B. The ledger
   queries in step 4 depend on it.

### 1. Restore

Use the restore in `.claude/rules/database.md` ("Recovery if it goes wrong"), then verify the
row counts there.

### 2. Invalidate every session, immediately

```bash
npx wrangler d1 execute besidka --env production --remote --command="DELETE FROM sessions;"
npx wrangler kv key list --binding KV --env production --remote --prefix "auth:" > auth-keys.json
jq '[.[].name]' auth-keys.json > auth-key-names.json
npx wrangler kv bulk delete auth-key-names.json --binding KV --env production --remote
```

One pass is enough. Do not repeat until the list is empty: every new sign-in
writes a fresh `auth:sha256:<hash>` key, so under live traffic the list never
empties, and each extra pass signs out people who just signed in. A revived
session never writes itself back into KV (`updateSession` only rewrites an
existing KV entry), so nothing illegitimate reappears. KV deletes can take
about 60 s to reach every location, and the `cookieCache` tail ends 5
minutes after the wipe.

The `DELETE /api/v1/chats/<slug>` alternative in step 4 is anchored with
`$` on purpose. Without the anchor it also matches the single-message delete
(`DELETE /api/v1/chats/<slug>/messages/<id>`), which logs the same
`chatSlug`, and step 4 would then delete whole chats.

### 2a. Wipe connector credentials

Right after the session wipe, run on `besidka-preview` and then `besidka`:

```bash
npx wrangler d1 execute besidka --env production --remote --command="DELETE FROM connector_credentials; UPDATE connectors SET enabled = 0, status = 'needs-auth';"
```

See "Connectors" above for why every connector is reset. Nothing in KV needs
a wipe: the OAuth state and refresh locks expire within minutes, and the tool
cache is keyed by the credential generation.

### 2b. Reset tool approval grants and clear the approval KV records

Right after the session wipe, run on `besidka-preview` and then `besidka`:

```bash
npx wrangler d1 execute besidka --env production --remote --command="UPDATE besidka_tool_permissions SET mode = 'ask' WHERE mode = 'allow'; UPDATE besidka_chat_settings SET always_allow_tools = '{}'; UPDATE connector_chat_settings SET always_allow_tools = '{}'; UPDATE connector_tool_settings SET approval = 'ask', approved_definition_hash = NULL WHERE approval = 'always';"
npx wrangler kv key list --binding KV --env production --remote --prefix "tool-approval:" > tool-approval-keys.json
jq '[.[].name]' tool-approval-keys.json > tool-approval-key-names.json
npx wrangler kv bulk delete tool-approval-key-names.json --binding KV --env production --remote
```

See "Tool approvals" above for why every grant is reset. Tools set to
`blocked` stay as they were at B, and the per-chat Google switches
(`besidka_chat_settings.google_services_off`) are not part of the reset. Tell
users to re-grant "Always allow" in the notice (step 7).

### 2c. Disarm legal notice emails and restore the owner's decisions

Right after the session wipe, and before the next 5-minute sweep tick, run
on `besidka-preview` and then `besidka`:

```bash
npx wrangler d1 execute besidka --env production --remote --command="UPDATE legal_notice_approvals SET withdrawn_at = CAST(strftime('%s','now') AS INTEGER), updated_at = CAST(strftime('%s','now') AS INTEGER) WHERE withdrawn_at IS NULL;"
```

Do **not** delete the KV key `legal:consent-version:approved` here. While it
holds a version approved in the window, users who agreed to that version stay
current; deleting it first would make every location read the older version
from the restored D1 and ask those users again, and record them under the
older version.

Run the same `UPDATE` on `besidka-preview` (`--remote`, no `--env`).
Every approval is withdrawn, whether or not the restore revived it, so no
notice is emailed until the owner approves it again in `/admin/legal`. The
sweep switch stays off from step 0: the restore may also have removed the
`skipped` and `sent` rows written after B, so a re-approved notice would
reach users who were already told or who were deliberately skipped. The
admin page shows the new recipient count before any approval. Then query
`attributes.legalAdmin` in `besidka-prod` for the window and:

1. re-approve, in the admin area and within an hour of the restore (the KV
   lifetime), a consent version approved in the window
   (`legal-consent-version.approve`). The approval writes D1 and rewrites the
   KV key, so users who agreed to it are not asked again for the older one,
2. re-add opt-outs added in the window (`legal-notice-opt-out.add`) and
   remove those removed in it (`legal-notice-opt-out.remove`), in the admin
   area, for users with `created_at <= <B_s>` only (the `users.id` reuse
   guard of step 4),
3. ask the owner which notices to approve again.

### 2d. Wipe Google tokens and paid-tier confirmations

Revoke first where possible. The wipe below only clears the tokens in D1; a
grant it clears stays valid at Google until the user removes Besidka at
myaccount.google.com/connections or Google expires the refresh token. While
the encryption key still decrypts the restored tokens, revoke each stored
grant before the wipe with `revokeAllGoogleConnectionsOfUser`
(`server/utils/google/tokens.ts`) for every user who has a row; no script
wraps this yet, so it is a one-off admin task. Then, right after the session
wipe, run on `besidka-preview` and then `besidka`:

```bash
npx wrangler d1 execute besidka --env production --remote --command="UPDATE google_connections SET access_token = NULL, refresh_token = NULL, access_token_expires_at = NULL, status = 'needs_reauth'; UPDATE keys SET paid_tier_confirmed_at = NULL WHERE provider = 'google'; UPDATE organization_keys SET paid_tier_confirmed_at = NULL WHERE provider = 'google'; UPDATE site_keys SET paid_tier_confirmed_at = NULL WHERE provider = 'google';"
```

See "Google" above for why every connection is reset. Users reconnect and
confirm the paid tier of their Gemini key again. Then set `chats.google_data_at`
again for the chats that carry Google data, as described there, and after
that pause their shares and re-mark derived items:

```bash
npx wrangler d1 execute besidka --env production --remote --command="UPDATE chat_shares SET google_opt_in_at = NULL, indexable = 0 WHERE chat_id IN (SELECT id FROM chats WHERE google_data_at IS NOT NULL); UPDATE artifacts SET google_derived_at = unixepoch() WHERE google_derived_at IS NULL AND origin_chat_id IN (SELECT id FROM chats WHERE google_data_at IS NOT NULL AND artifacts.updated_at >= chats.google_data_at); UPDATE documents SET google_derived_at = unixepoch() WHERE google_derived_at IS NULL AND origin_chat_id IN (SELECT id FROM chats WHERE google_data_at IS NOT NULL AND documents.created_at >= chats.google_data_at);"
```

Files have no origin chat column: re-mark the files of those documents
(`documents.file_id`) the same way, and list generated images and code
execution files from the flagged chats' file parts (`messages.parts`, by
storage key) for a one-off update. Verify the column names against
`server/db/schemas/` before running; the timestamps are Unix seconds.

After the wipe no connection is `active`, so the hourly access-ended sweep
(`server/plugins/google-access-sweep.ts`, `sweepGoogleAccessEnded`) deletes
every user's Drive copies: 25 users per run, so with more than 600 users who
hold Google files it takes longer than 24 hours unless the sweep is run more
often until it reports `usersCleaned: 0`. The user notice (step 7) must say
the copies are deleted. Known gap, owned by a later child of the Google
stack: the command that re-derives `chats.google_data_at` is written with the
data guard (child 3), which defines what counts as a Google part.

### 3. Push id sequences past the pre-restore high-water marks

For each table from step 0.3 whose restored `seq` is lower:

```sql
UPDATE sqlite_sequence SET seq = <pre-restore seq> WHERE name = '<table>' AND seq < <pre-restore seq>;
```

Nobody has confirmed that D1 accepts writes to `sqlite_sequence`. Try it on
`besidka-preview` first. If D1 refuses, skip the step: step 2 already closes
the session takeover. What remains is id reuse in Axiom attribution, in
caches that expire within 120 s, and in the step 4 replay. Step 4 has its
own guard for that. Even when this step succeeds, ids handed out between
step 1 and step 3 have already been reused, so the step 4 guard is required
either way.

### 4. Replay the window's revocations and deletions from Axiom

Query `besidka-prod` for the window. Wide events set `message` to
`METHOD path`. Keep only successful requests (`status < 400`).

```kusto
['besidka-prod']
| where _time between (datetime(<B>) .. datetime(<R>))
| where status < 400
| where message matches regex @"^(POST /api/v1/chats/[^/]+/share/revoke|POST /api/v1/chats/[^/]+/share$|POST /api/v1/chats/shared/revoke|DELETE /api/v1/chats/[^/]+$|POST /api/v1/chats/history/delete/bulk|DELETE /api/v1/profiles/keys/[^/]+$|DELETE /api/v1/files/[^/]+$|POST /api/v1/files/delete/bulk|DELETE /api/v1/projects/[^/]+$|POST /api/v1/push/unsubscribe)"
| project _time, message, userId, chatSlug, fileId, projectId, shareRevokeChatSlugs = attributes['chatShareRevoke']['chatSlugs'], bulkDeleteChatSlugs = attributes['chatBulkDelete']['chatSlugs']
| order by _time asc
```

```kusto
['besidka-prod']
| where _time between (datetime(<B>) .. datetime(<R>))
| where ['accountPurge.phase'] == "completed"
| project _time, ['accountPurge.userId']
```

`userId` comes from `server/middleware/evlog-auth.ts` (evlog's Better Auth
identify middleware). It is set on every authenticated request except
`/api/auth/**`, `/api/v1/stats*` and `/api/v1/consents*`. The middleware
writes it as a string, while routes that set it themselves write a number, so
compare it with `tostring(userId)`.

**Replay guard: only touch rows that existed at B.** A numeric id from the
window can belong to someone else after the restore. `users` ids come back
through the restored `sqlite_sequence`, and `chats` and `projects` ids
through `max(rowid) + 1` reuse. Example: a user signs up in the window, gets
id N, and deletes their account. After the restore, a new sign-up gets id N.
An unguarded `DELETE FROM users WHERE id = N` then wipes the new user's
account. Every statement below therefore carries the guard, where `<B_s>` is
B in Unix seconds (`created_at` columns store seconds):

- `user_id IN (SELECT id FROM users WHERE created_at <= <B_s>)` for
  user-scoped rows,
- `created_at <= <B_s>` on the row itself when the ledger names it by
  numeric id.

Chats are matched by `slug`, a ULID, which never collides: a slug from a chat
created in the window matches nothing after the restore. Apply, in this
order:

1. **Deleted accounts**: for each `userId`,
   `DELETE FROM image_generation_locks WHERE user_id = <id> AND user_id IN (SELECT id FROM users WHERE created_at <= <B_s>);`,
   the same `DELETE` for `feature_grants`, `feature_opt_ins` and
   `user_roles` (no foreign key, so no cascade), and the audit scrub that
   `purgeUserFeatureAccess` (`server/utils/account/purge-feature-access.ts`)
   runs:
   `UPDATE feature_audit_log SET actor_user_id = CASE WHEN actor_user_id = <id> THEN NULL ELSE actor_user_id END, target_user_id = CASE WHEN target_user_id = <id> THEN NULL ELSE target_user_id END, before = CASE WHEN json_valid(before) THEN json_remove(before, '$.userId', '$.targetUserId', '$.actorUserId', '$.grantedBy', '$.updatedBy', '$.reason') ELSE NULL END, after = CASE WHEN json_valid(after) THEN json_remove(after, '$.userId', '$.targetUserId', '$.actorUserId', '$.grantedBy', '$.updatedBy', '$.reason') ELSE NULL END WHERE (actor_user_id = <id> OR target_user_id = <id>) AND <id> IN (SELECT id FROM users WHERE created_at <= <B_s>);`
   and the grantor clean-up
   `UPDATE feature_grants SET granted_by = NULL WHERE granted_by = <id>;`,
   the same for `user_roles.granted_by`, and
   `UPDATE feature_flag_rules SET updated_by = NULL WHERE updated_by = <id>;`
   (all guarded the same way),
   then `DELETE FROM users WHERE id = <id> AND created_at <= <B_s>;`. The
   cascade removes the restored children. This is the cascade `.claude/rules/database.md`
   warns about, and here it is intended. R2 and KV were already purged
   before B, and `message_search` orphans are collected by the hourly sweep.
2. **Share revokes and deleted chats**, by `chatSlug` (single routes) and
   `chatSlugs` (bulk routes):
   `DELETE FROM chat_shares WHERE chat_id IN (SELECT id FROM chats WHERE slug IN (...));`
   then `UPDATE chats SET shared = 0 WHERE slug IN (...);`. For deleted chats,
   `DELETE FROM chats WHERE slug IN (...);`.
3. **Share settings changes** (`POST /api/v1/chats/<slug>/share`): set the
   restrictive flags for those `chatSlug`s and tell the owners. The same
   route also creates shares, but a share created after B no longer exists
   after the restore, so those rows match nothing.
4. **Key deletions**:
   `DELETE FROM keys WHERE user_id = <id> AND provider = '<provider from path>' AND user_id IN (SELECT id FROM users WHERE created_at <= <B_s>);`.
5. **Push unsubscribes**:
   `DELETE FROM push_subscriptions WHERE user_id = <id> AND user_id IN (SELECT id FROM users WHERE created_at <= <B_s>);`.
   The user re-subscribes from the device that should get pushes.
6. **Project deletions**: the path carries a public (Hashids) project id.
   Decode it with the production `encryptionHashids` salt and minimum length
   16, as `decodePublicId` in `server/utils/custom-db-types.ts` does, then run
   `DELETE FROM projects WHERE id = <decoded id> AND user_id = <id> AND created_at <= <B_s> AND user_id IN (SELECT id FROM users WHERE created_at <= <B_s>);`.

7. **Feature access** (`docs/feature-flags.md`). Query the ledger, not
   `feature_audit_log`:

   ```kusto
   ['besidka-prod']
   | where _time between (datetime(<B>) .. datetime(<R>))
   | where status < 400
   | where isnotnull(attributes['featureAccess'])
   | project _time, userId, featureAccess = attributes['featureAccess']
   | order by _time asc
   ```

   Re-apply, in this order, each statement guarded with
   `user_id IN (SELECT id FROM users WHERE created_at <= <B_s>)`:
   1. opt-outs (`opt_in.set` with `optedIn: false`): set `opted_out_at` on
      the user's `feature_opt_ins` row; and `experiments` objections
      (`experiments.set` with `objected: true`): upsert the `experiments`
      row with `opted_out_at`,
   2. role revocations (`role.revoke`): delete the `user_roles` row,
   3. deny grants (`grant.set` with `effect: 'deny'`) and grant revocations
      (`grant.revoke`): upsert the deny row or delete the grant,
   4. rule changes (`rule.set`): set `enabled`, `rollout_bps`,
      `allow_roles` and `variants` to `rule.after` of the last event logged
      per flag in the window, then delete the KV key `features:config:v1`.
      The env kill switch (`NUXT_FEATURES_DISABLED`) is not in D1 and needs
      no replay.

   Within each group, take only the **last** logged event per (user, flag)
   in `_time asc` order: an opt-out followed by a fresh opt-in in the window
   ends opted in, and a deny grant followed by a revocation ends with no
   grant.

   Do not replay grants, roles or opt-ins that were *added* in the window:
   those were the user's or admin's choice at the time and can be redone by
   them. Re-adding consent from a log line would be wrong for opt-ins.

Back up anything you delete with a `SELECT` first. Each `DELETE` here
removes data that users already asked to delete.

### 5. Reconcile files and R2

For artifacts, documents and skills, run the R2 diffs of the Artifacts,
Documents and Skills sections as well. Run `UPDATE skills SET enabled = 0;`
before the diffs, so no restored skill stays live while they run. Connectors
have no R2 objects; step 2a covers them.

1. `files` rows whose object is missing: delete those rows. This lowers the
   owners' quota usage.
2. R2 objects with no row: list them, decide a retention period, delete.

### 6. Verify

Run the row counts from `.claude/rules/database.md` again and add:

```bash
npx wrangler d1 execute besidka --env production --remote --command="SELECT (SELECT COUNT(*) FROM sessions) AS sessions, (SELECT COUNT(*) FROM chat_shares) AS shares, (SELECT COUNT(*) FROM keys) AS keys, (SELECT COUNT(*) FROM push_subscriptions) AS push_subscriptions, (SELECT COUNT(*) FROM files) AS files;"
```

`sessions` stays near 0 until users sign in again.

### 7. Tell users

Send one notice to all users. It says that everything done after B was
undone, that everyone was signed out, and that anyone who changed their
password, 2FA, passkeys, email, linked accounts, BYOK keys or share settings
after B must redo the change, that they must reconnect Google and confirm
the paid tier of their Gemini key again, and that they should re-check the tools they
set to Blocked, because a Blocked setting made after B is gone and the tool
can be called again. No ledger can do that last part for them.

## Known gaps and follow-ups

- Better Auth routes (`/api/auth/*`) are excluded from the identify
  middleware and carry no `userId`, so credential changes cannot be
  attributed. Logging the user in a Better Auth `hooks.after` would close
  this gap.
- Settings changes on shares, projects and user settings log no values, so
  they can be reset but not replayed.
- A durable revocation ledger outside D1 (KV or Analytics Engine) would make
  step 4 independent of Axiom retention and field naming.
