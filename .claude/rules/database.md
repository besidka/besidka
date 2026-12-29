---
paths:
  - 'server/db/**'
  - '.drizzle/**'
  - 'drizzle*.config.ts'
  - 'server/utils/account/**'
---

# Database and D1 migrations

Read this before you generate or apply a Drizzle migration.

## The disaster pattern

Drizzle on SQLite/D1 **rebuilds the entire table** (CREATE NEW → INSERT SELECT → DROP OLD → RENAME) whenever you change anything that SQLite cannot `ALTER` in place:

- Adding/removing/changing a column `DEFAULT`
- Changing a column type, nullability, or constraint
- Removing a column
- Renaming a column
- Changing a primary key
- Changing or removing a foreign key

The generated SQL looks like this:

```sql
PRAGMA foreign_keys=OFF;
CREATE TABLE `__new_users` (...);
INSERT INTO `__new_users` SELECT ... FROM `users`;
DROP TABLE `users`;           -- ⚠️ DESTRUCTIVE on D1
ALTER TABLE `__new_users` RENAME TO `users`;
PRAGMA foreign_keys=ON;
```

**On Cloudflare D1, `PRAGMA foreign_keys=OFF` does NOT reliably prevent `ON DELETE CASCADE` from firing on DROP TABLE.** Vanilla SQLite respects it; D1 does not. This means every child table with `references(..., { onDelete: 'cascade' })` to the rebuilt table will be **wiped**.

## Tables with cascade dependencies on `users`

These tables ALL cascade-delete when `users` is rebuilt — **never** rebuild `users` without recovery plan:

- `sessions`, `accounts`, `chats`, `messages`, `projects`, `files`, `storages`, `keys`, `user_settings`, `chat_shares`, `chat_share_files`, `two_factors`, `passkeys`, `user_attribution`, `user_activation_events`, `memory_entries`, `memory_backfill_jobs`, `project_knowledge_items`, `push_subscriptions`, `push_notices`, `legal_notice_deliveries`

Other parent tables with cascade children: `chats` → `messages`, `chat_share_files`, `research_jobs`, `chat_background_runs`; `research_jobs` → `research_steps`; `push_subscriptions` → `push_notices`; `projects` → `chats` (project-scoped), `projects` → `memory_entries` (project-scoped entries), `projects` → `project_knowledge_items`, `files` → `project_knowledge_items`; `chats` → `space_shares` and `projects` → `space_shares` (shared with the people of the project), `space_shares` → `space_share_people`, `space_share_messages`, `space_share_files`; `files` → `space_share_files`.

`user_roles` and the `feature_*` tables (`server/db/schemas/features.ts`) have no FK to `users` and no cascade: `purgeUserData` deletes them explicitly and anonymizes `feature_audit_log` (see `docs/feature-flags.md`).

`legal_notice_approvals`, `legal_consent_version_approvals` and `legal_notice_email_optouts` (`server/db/schemas/legal-approvals.ts`) have no FK and no cascade: `purgeUserData` deletes the user's opt-out and nulls their id as an approver (see `docs/legal.md`, "Owner approval in the admin area", and `docs/d1-restore-reconciliation.md`).

`documents` (`server/db/schemas/documents.ts`) has no FK and no cascade: `purgeUserData` deletes its rows and the spec objects under `documents/<userId>/`, and the deletion hooks in `server/utils/documents/cleanup.ts` remove the rest (see `docs/d1-restore-reconciliation.md`).

`organization_id` on `chats`, `projects`, `files`, `artifacts`, `documents`, `voice_calls` and `research_jobs` has no FK and no cascade (`docs/organizations.md`, "Spaces"): the hourly `organization-data-sweep` plugin deletes the rows of an organization that is gone. Delete such an organization's rows only through `server/utils/spaces/left-data.ts`, because their files are in R2.

`files.held_by_project_id` and `projects.knowledge_storage_user_id` have no FK and no cascade (`docs/organizations.md`, "Files of a shared project"): `deleteProject` and `left-data.ts` delete the files that a project holds, and the second column can name a deleted account, because the text of the project stays in that account's folder in R2.

The skills tables (`skills`, `skill_versions`, `skill_files`, `skill_chat_settings`, `server/db/schemas/skills.ts`) have no FK and no cascade: `purgeUserSkills` deletes their rows and the objects under `user-skills/u<userId>/` and `skills-staging/u<userId>/`, and `cleanupSkillsForDeletedChats` removes the per-chat rows (see `docs/d1-restore-reconciliation.md`). `project_skills` (`server/db/schemas/project-skills.ts`) is the same: no FK, deleted by `deleteProject`, `deleteUserSkill` and `purgeUserSkills`.

`research_steps` (`server/db/schemas/research-jobs.ts`) cascades from `research_jobs`, which cascades from `chats`, so a deleted chat or account takes its steps along. It has no `user_id`.

The tool approval tables (`besidka_tool_permissions`, `besidka_chat_settings`, `tool_approval_claims`, `server/db/schemas/tool-approvals.ts`) have no FK and no cascade: `purgeUserToolApprovals` deletes their rows, `cleanupToolApprovalsForDeletedChats` removes the per-chat rows and claims, and the hourly `tool-approval-claim-sweep` plugin deletes claims older than 48 hours; the `tool-approval:` KV records expire after 24 hours, and the chat deletion and account purge hooks also delete the ones the per-chat index `tool-approval:chat:<chatPublicId>` lists (see `docs/d1-restore-reconciliation.md`, which also resets restored "allow" permissions and "always" grants to ask).

`auto_web_search_feedback` (`server/db/schemas/auto-web-search-feedback.ts`) has no FK and no cascade: `purgeUserData` deletes the user's rows, and the chat deletion hooks (`deleteChat`, bulk delete) delete a chat's rows through `deleteAutoWebSearchFeedbackForChats`. Its `chat_id` is text (the encoded public id), so SQL never matches it with the integer `chats.id` (see `docs/d1-restore-reconciliation.md`).

`voice_calls` (`server/db/schemas/voice-calls.ts`) has no FK and no cascade: `purgeUserData` deletes the user's rows, and the chat deletion hooks (`deleteChat`, bulk delete) delete a chat's rows through `deleteVoiceCallsForChats`. `messages.voice_call_id` is a marker without a FK and may point at a deleted call (see `docs/d1-restore-reconciliation.md`).

The feedback tables (`feedback`, `feedback_replies`, `feedback_ratings`, `feedback_rating_history`, `server/db/schemas/feedback.ts`) have no FK and no cascade: `purgeUserFeedback` (called by `purgeUserData`) deletes the user's rows, replies, current rating, rating history and the screenshots under `feedback/<id>/` in R2, the admin delete and the hourly `feedback-retention-sweep` plugin remove the rest (see `docs/feedback.md` and `docs/d1-restore-reconciliation.md`, "Feedback").

`site_settings`, `site_keys`, `site_offers`, `site_offer_items` and `site_offer_spending` (`server/db/schemas/site-settings.ts`, `site-keys.ts`, `site-offers.ts`) belong to the site, not to a person: no FK, and nothing deletes their rows with an account. `site_usage_marks` holds keyed hashes of an IP address and a mailbox for one day, without a user id and a FK: a deleted account leaves its rows on purpose, and the hourly `site-spending-sweep` plugin deletes the days before. `site_usage_reservations` has a `user_id` without a FK: `anonymizeKeyUsage` sets it to 0 with an account, and the hourly `site-spending-sweep` plugin ends rows older than an hour. Who changed them is in `feature_audit_log` (see `docs/site-keys-and-default-models.md`).

`skill_organization_copies` (`server/db/schemas/skill-organization-copies.ts`) has no FK and no cascade: a row is the record of a copy at Anthropic, so nothing may delete it before the copy (`server/utils/skills/organization-copies.ts`). Leaving, a deleted skill, organization, account or key release the copies, and the hourly `organization-data-sweep` plugin finishes the rest (see `docs/skills.md`, section 7).

The organization tables (`organizations`, `organization_members`, `organization_invitations`, `organization_invitation_emails`, `server/db/schemas/organizations.ts`, and `organization_keys`, `organization_key_events`, `server/db/schemas/organization-keys.ts`, and `organization_policy_events`, `server/db/schemas/organization-policy.ts`, and `key_usage_daily`, `server/db/schemas/key-usage.ts`, and `organization_telemetry`, `organization_telemetry_events`, `server/db/schemas/organization-telemetry.ts`, and `organization_domains`, `organization_join_requests`, `server/db/schemas/organization-domains.ts`, `sso_providers`, `server/db/schemas/organization-sso.ts`, and `organization_connectors`, `organization_connector_tools`, `organization_connector_people`, `organization_connector_accounts`, `organization_connector_apps`, `organization_connector_gateways`, `organization_connector_opt_outs`, `organization_blocked_hosts`, `organization_connector_requests`, `organization_connector_events`, `server/db/schemas/organization-connectors.ts`, and `organization_google_clients`, `server/db/schemas/organization-google.ts`, and `project_members`, `project_states`, `project_memory_entries`, `server/db/schemas/projects.ts`) have no FK and no cascade: the Better Auth plugin deletes the rows of a deleted organization, and `purgeUserOrganizations` (called by `purgeUserData`) the rows of a deleted account. Two triggers on `organization_members` keep the last owner of an organization; Drizzle does not know them, and a table rebuild would drop them (see `docs/organizations.md` and `docs/d1-restore-reconciliation.md`, "Organizations").

`connectors.organization_id`, `connectors.organization_connector_id` and `connector_tool_calls.organization_connector_id` have no FK and no cascade: a row of `connectors` with an `organization_id` holds the token of a member for one organization, so end it only through `endOrganizationConnections` (`server/utils/organizations/connections.ts`), which revokes the token first. The hourly `organization-data-sweep` plugin ends what is left (see `docs/organizations.md`, "Connectors").

`google_connections` (`server/db/schemas/google-connections.ts`) has no FK and no cascade: `purgeUserData` deletes its rows through `purgeUserGoogleConnections` (`server/utils/account/purge-google-connections.ts`), a row with an `organization_id` is a member's connection for one organization and ends through `server/utils/google/organization-connections.ts`, which revokes the token first, the user's Google file copies leave with their `files` rows (`files.external_source`, `external_id`, `external_modified_at`, `drive_copy_id`), and the restore runbook wipes every stored token and every `keys.paid_tier_confirmed_at` (see `docs/d1-restore-reconciliation.md`, "Google").

## Checklist before applying

Before running `pnpm run db:migrate` or `wrangler d1 migrations apply ... --remote`:

1. **Open the generated `.sql` file in `.drizzle/migrations/`**
2. **Search it for `DROP TABLE`**
3. If `DROP TABLE` is present:
   - **STOP. Do not apply.**
   - Identify what schema change caused it (usually: default change, type change, column rename).
   - Ask: can the schema change be avoided? (e.g., set the default in application code instead of SQL).
   - If the change is truly necessary, hand-write a migration that:
     - Temporarily nulls out FK references in cascade-children, OR
     - Drops the FK constraints first, performs the rebuild, then re-adds them, OR
     - Uses a backup-and-replay strategy for affected child tables.
4. Even for "safe-looking" additive migrations: **verify the SQL contains only `ALTER TABLE ADD COLUMN`, `CREATE INDEX`, `CREATE TABLE` (new tables only), `DROP INDEX`.** Anything else needs scrutiny.

CI enforces this on the pull request: the `static` job fails a PR whose schema changed without a committed migration, and CI never generates migrations before applying them, so only reviewed, committed SQL ever reaches a remote database.

## Required when applying to production

- Always take a Time Travel bookmark **before** applying, save it somewhere retrievable:
  ```bash
  pnpm exec wrangler d1 time-travel info besidka --env production
  pnpm exec wrangler d1 time-travel info besidka-preview
  ```
- All previews share the one database `besidka-preview`. Apply to it first, verify data integrity, then `besidka`.
- Verify row counts before/after on cascade-children:
  ```bash
  pnpm exec wrangler d1 execute besidka --env production --remote --command="SELECT
    (SELECT COUNT(*) FROM chats) AS chats,
    (SELECT COUNT(*) FROM messages) AS messages,
    (SELECT COUNT(*) FROM projects) AS projects,
    (SELECT COUNT(*) FROM accounts) AS accounts;"
  ```

## Recovery if it goes wrong

D1 Time Travel keeps point-in-time bookmarks for **30 days** (Workers Paid) / **7 days** (Free):

```bash
# Find a pre-disaster bookmark by walking back timestamps
pnpm exec wrangler d1 time-travel info besidka --env production --timestamp=2026-05-15T16:00:00Z

# Restore (overwrites current state — irreversible without the undo bookmark it prints)
pnpm exec wrangler d1 time-travel restore besidka --env production --bookmark=<bookmark>
```

The first bookmark whose timestamp predates the migration is **not necessarily safe** — the migration may have been applied minutes before it became the "active" bookmark for that timestamp window. **Always verify row counts after each restore and walk further back if cascade-children are still empty.**

## After every restore: reconcile

A restore rolls back **only D1**. KV, R2 and Axiom keep their current state, so every user action after the bookmark is reverted, including security-relevant ones. Full analysis and commands: `docs/d1-restore-reconciliation.md`. In short:

- **Before the restore**: stop deploys and remove or rewrite the bad migration on `main`. `d1_migrations` is restored too, and CI runs `migrations apply --remote` on every deploy, so the destructive migration would run again. Record `SELECT name, seq FROM sqlite_sequence` from the live DB.
- **Revoked sessions come back.** Better Auth falls back to the D1 `sessions` row when the KV entry is missing (`storeSessionInDatabase: true`), so a restored row is a live session again, even one ended because it was stolen. Right after the restore, run `DELETE FROM sessions` **and** delete every KV key under the `auth:` prefix. Sessions created after the bookmark exist only in KV, and with `users.id` reuse they can authenticate as a different, newly signed-up user. Do **not** rotate `betterAuthSecret` to sign users out: that destroys every 2FA secret.
- **Revoked shares, deleted accounts, deleted keys/chats/projects and push unsubscribes come back.** Replay them from Axiom (`besidka-prod`) for the bookmark-to-restore window, then delete again.
- **Files**: restored rows whose R2 object was deleted (404, still counted in quota) and R2 objects uploaded in the window with no row both need a diff of the bucket against `files`.
- **Password, 2FA, passkey, email and OAuth-link changes revert** and cannot be attributed. Tell all users to redo security changes made after the bookmark.

## Style consequence — bias schema decisions toward NON-rebuild changes

- Prefer setting defaults in application code over SQL `DEFAULT` constraints (avoids table rebuild later).
- When removing a column, consider leaving it in place and stopping writes — only physically drop in a coordinated migration with confirmed clean backup.
- When adding cascade FKs, think twice: every cascade is a future blast-radius multiplier on a rebuild.

## Schema

Tables live in `server/db/schemas/*.ts` and are exported from `server/db/schema.ts`.
Column names use snake_case.

## Selects inside `db.batch`

D1 returns the rows of a batch as objects, and Drizzle reads their values in
order. Two selected columns with the same name (`chats.id` and `projects.id`,
or a column next to `sql` that is only that column) become one, so a value is
lost and the rest move. Give one of them an alias with `.as('...')`. SQLite in
the tests does not show it: `createMemoryExtractionTestDb` checks the names,
other test databases do not.
