## Project Overview

Besidka is an open-source AI chat application that runs on Cloudflare Workers. Users bring their own API keys for LLM providers (Anthropic, Google, OpenAI, xAI, DeepSeek, Moonshot AI, Qwen) and pay for what they use — see `docs/providers/general.md`. Users can also add Brave or Exa keys for web search — see `docs/web-search-cost-accounting.md`.

**Direct providers are the default routing path.** Gateways (Vercel AI
Gateway, Cloudflare AI Gateway, OpenRouter) are an optional, user-selected
routing layer restored on top of that default — see `docs/providers/gateways.md`.
Never route a direct-provider key through a gateway, and never
default a send to a gateway when a direct-provider key exists for the same
model. The vendored AI SDK skill's suggestion to route everything through
Vercel AI Gateway by default (`.agents/skills/ai-sdk/SKILL.md`) does not apply
here — gateway usage in this project is always an explicit user choice, never
an agent default.

## 🚨 Legal notices and consent versions: owner only 🚨

Only the owner may announce a legal change to users. An agent must never, without the owner's explicit approval in chat for that exact change:

- add, schedule or reschedule an entry in `LEGAL_NOTICES` (`shared/utils/legal-notices.ts`), or change its `sendFrom`, `publishedAt` or `effectiveAt`;
- bump `CURRENT_CONSENT_VERSION` or anything else that re-prompts users;
- turn on `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` or send legal notice emails in any other way.

This holds even when a feature is finished, every phase is done, and the legal checklist in `docs/legal.md` says a change is material. Write the Privacy Policy or Terms text, record the hash, and stop: tell the owner that a notice is needed and wait. Do not batch, schedule ahead or "prepare" a notice with a future date either.

Why: on 2026-11-15 three notices that agents had scheduled earlier emailed every user three times in one morning about one Privacy Policy update, and users asked to unsubscribe. The sweep was stopped (#906). Announcing legal changes is the owner's decision, made in the admin area.

The admin area enforces this (BES-396): a notice is emailed only after the owner approves it in `/admin/legal` and while `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` is on, and a `CURRENT_CONSENT_VERSION` bump re-prompts nobody until the owner approves that version there. An agent never approves, withdraws or seeds an approval (`legal_notice_approvals`, `legal_consent_version_approvals`), in code, SQL, a migration or a test fixture that reaches a real database. See `docs/legal.md`, "Owner approval in the admin area".

## Package Manager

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

## Commands

```bash
# Development
pnpm run dev              # Start dev server with .dev.vars environment
pnpm run build            # Build for production (Cloudflare Workers)
pnpm run preview          # Build and run with wrangler locally

# Type checking & Linting
pnpm run typecheck        # Run Nuxt type checking
pnpm run lint             # Run ESLint
pnpm run format           # Run ESLint with --fix

# Testing
pnpm run test             # Run Vitest in watch mode
pnpm vitest run           # Run tests once
pnpm vitest run path/to/file.test.ts  # Run specific test file

# Database (Drizzle + D1)
pnpm run db:generate      # Generate migrations from schema changes
pnpm run db:migrate       # Apply migrations
pnpm run db:studio        # Open Drizzle Studio
pnpm run db:reset         # Reset local D1 database and regenerate

# D1 Time Travel (point-in-time recovery, up to 30 days)
npx wrangler d1 time-travel info <db-name>
npx wrangler d1 time-travel info <db-name> --timestamp=<ISO8601>
npx wrangler d1 time-travel restore <db-name> --bookmark=<bookmark>
# Production DB: besidka (needs --env production)  |  Preview DB: besidka-preview (shared by all Cloudflare Previews)

# Cloudflare
pnpm run cf-typegen       # Generate Cloudflare env types
pnpm run deploy           # Build and update the long-lived preview (wrangler preview --env production --name preview)
pnpm run deploy:prod      # Build and deploy to production (wrangler deploy --env production)
```

## 🚨 SUPER IMPORTANT — HIGH RISK: D1 Migration Safety 🚨

**READ THIS BEFORE GENERATING OR APPLYING ANY DRIZZLE MIGRATION.**

### The disaster pattern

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

### Tables with cascade dependencies on `users`

These tables ALL cascade-delete when `users` is rebuilt — **never** rebuild `users` without recovery plan:

- `sessions`, `accounts`, `chats`, `messages`, `projects`, `files`, `storages`, `keys`, `user_settings`, `chat_shares`, `chat_share_files`, `two_factors`, `passkeys`, `user_attribution`, `user_activation_events`, `memory_entries`, `memory_backfill_jobs`, `project_knowledge_items`, `push_subscriptions`, `legal_notice_deliveries`

Other parent tables with cascade children: `chats` → `messages`, `chat_share_files`, `research_jobs`; `projects` → `chats` (project-scoped), `projects` → `memory_entries` (project-scoped entries), `projects` → `project_knowledge_items`, `files` → `project_knowledge_items`.

`user_roles` and the `feature_*` tables (`server/db/schemas/features.ts`) have no FK to `users` and no cascade: `purgeUserData` deletes them explicitly and anonymizes `feature_audit_log` (see `docs/feature-flags.md`).

`legal_notice_approvals`, `legal_consent_version_approvals` and `legal_notice_email_optouts` (`server/db/schemas/legal-approvals.ts`) have no FK and no cascade: `purgeUserData` deletes the user's opt-out and nulls their id as an approver (see `docs/legal.md`, "Owner approval in the admin area", and `docs/d1-restore-reconciliation.md`).

`documents` (`server/db/schemas/documents.ts`) has no FK and no cascade: `purgeUserData` deletes its rows and the spec objects under `documents/<userId>/`, and the deletion hooks in `server/utils/documents/cleanup.ts` remove the rest (see `docs/d1-restore-reconciliation.md`).

The skills tables (`skills`, `skill_versions`, `skill_files`, `skill_chat_settings`, `server/db/schemas/skills.ts`) have no FK and no cascade: `purgeUserSkills` deletes their rows and the objects under `user-skills/u<userId>/` and `skills-staging/u<userId>/`, and `cleanupSkillsForDeletedChats` removes the per-chat rows (see `docs/d1-restore-reconciliation.md`). `project_skills` (`server/db/schemas/project-skills.ts`) is the same: no FK, deleted by `deleteProject`, `deleteUserSkill` and `purgeUserSkills`.

The tool approval tables (`besidka_tool_permissions`, `besidka_chat_settings`, `tool_approval_claims`, `server/db/schemas/tool-approvals.ts`) have no FK and no cascade: `purgeUserToolApprovals` deletes their rows, `cleanupToolApprovalsForDeletedChats` removes the per-chat rows and claims, and the hourly `tool-approval-claim-sweep` plugin deletes claims older than 48 hours; the `tool-approval:` KV records expire after 24 hours, and the chat deletion and account purge hooks also delete the ones the per-chat index `tool-approval:chat:<chatPublicId>` lists (see `docs/d1-restore-reconciliation.md`, which also resets restored "allow" permissions and "always" grants to ask).

`auto_web_search_feedback` (`server/db/schemas/auto-web-search-feedback.ts`) has no FK and no cascade: `purgeUserData` deletes the user's rows, and the chat deletion hooks (`deleteChat`, bulk delete) delete a chat's rows through `deleteAutoWebSearchFeedbackForChats` (see `docs/d1-restore-reconciliation.md`).

The feedback tables (`feedback`, `feedback_replies`, `feedback_ratings`, `feedback_rating_history`, `server/db/schemas/feedback.ts`) have no FK and no cascade: `purgeUserFeedback` (called by `purgeUserData`) deletes the user's rows, replies, current rating, rating history and the screenshots under `feedback/<id>/` in R2, the admin delete and the hourly `feedback-retention-sweep` plugin remove the rest (see `docs/feedback.md` and `docs/d1-restore-reconciliation.md`, "Feedback").

`google_connections` (`server/db/schemas/google-connections.ts`) has no FK and no cascade: `purgeUserData` deletes its rows through `purgeUserGoogleConnections` (`server/utils/account/purge-google-connections.ts`), the user's Google file copies leave with their `files` rows (`files.external_source`, `external_id`, `external_modified_at`, `drive_copy_id`), and the restore runbook wipes every stored token and every `keys.paid_tier_confirmed_at` (see `docs/d1-restore-reconciliation.md`, "Google").

### MANDATORY pre-apply checklist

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

### Required when applying to production

- Always take a Time Travel bookmark **before** applying, save it somewhere retrievable:
  ```bash
  npx wrangler d1 time-travel info besidka --env production
  npx wrangler d1 time-travel info besidka-preview
  ```
- Apply to `besidka-preview` first, verify data integrity, then `besidka`.
- Verify row counts before/after on cascade-children:
  ```bash
  npx wrangler d1 execute besidka --env production --remote --command="SELECT
    (SELECT COUNT(*) FROM chats) AS chats,
    (SELECT COUNT(*) FROM messages) AS messages,
    (SELECT COUNT(*) FROM projects) AS projects,
    (SELECT COUNT(*) FROM accounts) AS accounts;"
  ```

### Recovery if it goes wrong

D1 Time Travel keeps point-in-time bookmarks for **30 days** (Workers Paid) / **7 days** (Free):

```bash
# Find a pre-disaster bookmark by walking back timestamps
npx wrangler d1 time-travel info besidka --env production --timestamp=2026-05-15T16:00:00Z

# Restore (overwrites current state — irreversible without the undo bookmark it prints)
npx wrangler d1 time-travel restore besidka --env production --bookmark=<bookmark>
```

The first bookmark whose timestamp predates the migration is **not necessarily safe** — the migration may have been applied minutes before it became the "active" bookmark for that timestamp window. **Always verify row counts after each restore and walk further back if cascade-children are still empty.**

### After every restore: reconcile (MANDATORY)

A restore rolls back **only D1**. KV, R2 and Axiom keep their current state, so every user action after the bookmark is reverted, including security-relevant ones. Full analysis and commands: `docs/d1-restore-reconciliation.md`. In short:

- **Before the restore**: stop deploys and remove or rewrite the bad migration on `main`. `d1_migrations` is restored too, and CI runs `migrations apply --remote` on every deploy, so the destructive migration would run again. Record `SELECT name, seq FROM sqlite_sequence` from the live DB.
- **Revoked sessions come back.** Better Auth falls back to the D1 `sessions` row when the KV entry is missing (`storeSessionInDatabase: true`), so a restored row is a live session again, even one ended because it was stolen. Right after the restore, run `DELETE FROM sessions` **and** delete every KV key under the `auth:` prefix. Sessions created after the bookmark exist only in KV, and with `users.id` reuse they can authenticate as a different, newly signed-up user. Do **not** rotate `betterAuthSecret` to sign users out: that destroys every 2FA secret.
- **Revoked shares, deleted accounts, deleted keys/chats/projects and push unsubscribes come back.** Replay them from Axiom (`besidka-prod`) for the bookmark-to-restore window, then delete again.
- **Files**: restored rows whose R2 object was deleted (404, still counted in quota) and R2 objects uploaded in the window with no row both need a diff of the bucket against `files`.
- **Password, 2FA, passkey, email and OAuth-link changes revert** and cannot be attributed. Tell all users to redo security changes made after the bookmark.

### Style consequence — bias schema decisions toward NON-rebuild changes

- Prefer setting defaults in application code over SQL `DEFAULT` constraints (avoids table rebuild later).
- When removing a column, consider leaving it in place and stopping writes — only physically drop in a coordinated migration with confirmed clean backup.
- When adding cascade FKs, think twice: every cascade is a future blast-radius multiplier on a rebuild.

## Architecture

### Directory Structure

- `app/` - Frontend Nuxt application (Vue 3 components, composables, pages)
- `server/` - Backend Nitro server (API routes, database, utilities)
- `shared/` - Code shared between client and server (types, utility functions)
- `providers/` - LLM provider configurations (Google, OpenAI models)
- `packages/` - Workspace packages shared by the app and satellite Workers
  (`artifacts-protocol`)
- `workers/` - Satellite Workers deployed by `deploy-satellites`
  (`artifacts-runtime`, see `docs/artifacts-runtime.md`)

### Project Docs

- `docs/files.md` - Files functionality, upload flow, and Workers constraints
- `docs/profile-photo.md` - The uploaded profile photo (BES-590): the
  `avatar` file source and `avatars/<userId>/` R2 folder, the Profile photo
  storage category, no expiry and no file list, the browser re-encode that
  strips metadata, the crop for plans with image transforms, the shared
  5-a-minute rate limit, the owner-only serving route and the share avatar
  route, and the `set_profile_photo` and `delete_profile_photo` tools
- `docs/admin-users.md` - The admin users list and user panel (BES-614):
  page-number pagination and search in the URL, the side panel opened by
  `?user=<id>` (and the `/admin/users/<id>` redirect), what the panel shows
  and never shows, the routes and their read logs, the storage plan writer
  (Free and VIP presets as an editable form, the 1 GB hard cap, the stale
  check, the audit row and ledger line, cache invalidation, expiry extended
  only when retention gets longer, a downgrade never touching existing
  files), the usage stats without the user's run limit, the legal notice
  email switch, and what to revisit
- `docs/feedback.md` - Feedback and star ratings (BES-603): the four
  entry points (Help page form, the sidebar "⋯" item, the search row, the
  chat context panel action) and the one shared draft, the owner's rules
  (`validateFeedbackInput`: 1 or 2 stars need a message, screenshots only
  with a message, stars alone send no email and close at once), the atomic
  one-a-minute and ten-a-day limit, Turnstile for every sender, screenshots
  (browser re-encode, server sniff and strip, `feedback/<id>/` in R2 outside
  the storage allowance, the global transform pool), the three emails and
  the `support` sender, the four tables with no FK and the rating history
  that shows users changing their mind, retention, account purge, the admin
  delete that rolls the current rating back, the unlinked hourly
  `feedback_rating` Axiom event, the admin page and stats, and what is left
  for the tools and legal PR
- `docs/storage.md` - The one storage allowance (BES-393): the nine
  categories (AI images, uploads, Google Drive copies, generated files,
  connector images, profile photo, artifacts, project knowledge, skills)
  and how
  each is told apart from existing `files` columns with no migration, what is
  not counted, the single usage number (`userStorageUsedBytesSql`, shared with
  the atomic knowledge guards), enforcement on every write path (413 `Storage
  is full` with a link to `/profile/storage`, plain tool errors for models, the
  retired 25 MB artifact quota), the `storage-stats:<userId>` cache, the
  Storage page, the `get_settings` storage block, the skills category (unique
  blobs per skill, no byte cap of its own, atomic guards) and how a feature
  registers a category with one entry
- `docs/d1-restore-reconciliation.md` - What a whole-database D1 Time Travel
  restore brings back that users had already revoked or deleted: sessions
  revived through Better Auth's D1 fallback, `users.id` reuse handing
  window-era KV sessions to new sign-ups, deleted accounts and BYOK keys,
  revoked shares and their file grants, `files` rows without R2 objects,
  re-applied migrations; the post-restore runbook (session wipe in D1 and KV,
  Axiom ledger replay, R2 diff, user notice), and the closed chat_shares
  `DEFAULT true` flag question
- `docs/email.md` - Transactional email (Cloudflare Email Sending binding):
  architecture, config, testing, and the Resend-revert runbook
- `docs/mail-alerts.md` - Phone push for mail to `privacy@`, `abuse@`,
  `security@` and `contact@` (TCO one-hour rule, 72-hour breach clock): the
  `besidka-mail-alerts` Email Worker (`workers/mail-alerts/`) forwards first,
  exactly like the old Email Routing rule, then calls the HMAC-signed internal
  route `/api/v1/internal/mail-alert` over a service binding, which pushes to
  every admin; urgency rules (keywords, DMARC-checked authority domains), the
  KV collapse (2 min, urgent 60 s), what is logged (mailbox, urgent, outcome
  only), the legal note (no Privacy Policy change, no new Art. 30 row), the
  `MAIL_ALERTS_DEPLOY_ENABLED` CI gate, and the owner runbook (secrets, test
  rule, `cf email-routing rules update` per mailbox, restore to forward), and
  why there is no cover person (owner works alone, the push is the only
  safeguard)
- `docs/landing-studio.md` - Landing page (Nuxt Content + Studio): editing,
  components, Studio local-vs-preview-vs-prod flow, deploy runbook
- `docs/landing-production-todo.md` - Owner checklist of remaining manual steps
  to make the landing page production-ready (D1/R2/secrets per environment)
- `docs/push-notifications.md` - Web Push: in-house RFC 8291/8292 WebCrypto
  protocol, VAPID key management/rotation, subscription lifecycle, service
  worker behavior, platform quirks (iOS/desktop), delivery troubleshooting
- `docs/chats/shared-pwa-handoff.md` - Opening shared chats inside the
  installed PWA (push handoff + cold-start tap navigation)
- `docs/chats/stuck-generation-guard.md` - Stuck "generation pending" chat: a
  client disconnect mid-stream kills the Worker invocation, and the
  generation-in-progress KV guard (once a fixed 660s TTL) held the chat ~11
  min; the 120s lease + heartbeat fix, the deterministic tab-close repro, the
  Axiom investigation runbook, unresolved options (waitUntil,
  Queues/Workflows, Durable Objects) for surviving the disconnect itself,
  and the client stall watchdog (relies on the send route's 15s
  `data-heartbeat` from the connector-approvals branch; 45s of silence
  after one aborts the stream and recovers it like a dropped connection)
- `docs/chats/chat-input-tools-menu.md` - The chat input "+" tools menu
  (popover at md+, bottom sheet below) and the setting tiles in the
  attachments row: component map, tile rules and order, capability gating
  before resolution, the effective default reasoning level and the inline
  "Save X as default" caption link, rows hidden until they can act (animated
  reveal plus the reveal guard), section header icons, the web search price
  badge with its InfoNote, memory icons, the inline Exa mark, the owner rule
  that Add stays the last section and the menu opens scrolled to it, and the
  Quick settings modal (Steps, Image uploads presets shared with the Storage
  page, the Settings button, focus return)
- `docs/chats/chat-input-markdown.md` - The Markdown-aware chat textarea
  (`useMarkdownTextarea`, also on the project instructions card): HTML paste
  conversion from Apple Mail, Gmail and web pages (the `shouldConvertHtml` gate
  that lets VS Code span soup fall through, `htmlToChatMarkdown`, bullet glyph
  normalization for `text/plain`), long paste (over 1200 characters or 40
  lines) becoming a visual-only "Pasted text" chip (edit, Insert as text, max
  10) that is appended to the message as plain text on send, and why it is
  neither an uploaded file nor a message part, the keyboard rules (Enter
  inside an open fence does not send, Shift+Enter list continuation, Tab
  indent, IME guard), the single insertion helper that keeps native undo, and
  why a TipTap/ProseMirror editor was deferred
- `docs/chats/voice-input.md` - Voice input (dictation, BES-23): the
  mic that replaces the empty Send button, the recording bar without a timer,
  Stop and the 600 ms send guard, the mini mic, Esc and Enter, hold Space,
  the AudioWorklet and the `PhraseCutter` voice gate (phrases at pauses,
  silence never sent, forced cut at 12 s), the sequential upload queue, the
  worklet shipped through `?url` because a `.js` outside `/_nuxt/` hits the
  WAF probe rule, the transcription route and its check order, cost pending
  in the composer and stored on the sent message, the panel badge and menu
  row, the wide event without language and the separate id-free language
  event, settings in `user_settings.voice_input`, the twice-weekly voice
  catalog check (BES-616: OpenRouter, Vercel, Cloudflare and models.dev
  against the curated list, the reviewed-ids JSON, one Linear alert through
  `scripts/linear-alert.mjs`), and what is not built
- `docs/chats/context-panel.md` - The chat context panel: the contextual
  fifth pill slot (Chat button with an outputs badge on owned and shared chat
  pages, ⋯ More elsewhere), Pin sidebar and Cookie settings reached through
  the search popup on chat pages, Branch, Share, memory exclusion and Send
  feedback in the panel header, the Outputs, Inputs and Used sections, the
  `GET /api/v1/chats/[slug]/context` and shared aggregates, the section
  registry later features add to, and the `get_chat` context summary
- `docs/chats/code-execution.md` - Provider-native "Run code" (Anthropic,
  OpenAI, Gemini sandboxes on the user's key): which models, the Labs opt-in
  gate and the silent drop when off, the stream transform that compacts runs
  and saves container files, the output allowlist and validation seam over
  `@besidka/doc-renderer`, what Besidka deletes at each provider and what it
  cannot (Anthropic container data), input uploads, cost recording, and the
  known limits (`pause_turn`, cache impact)
- `docs/chats/model-picker.md` - The chat input model picker: dropdown at
  md+, bottom sheet below (same breakpoint and chrome as the tools sheet),
  the `layout` prop on the shared Panel, inline filter chips, the
  horizontal provider chip row, no search autofocus, the visual-viewport
  keyboard lift, and the only events that close the sheet
- `docs/ui/semantic-colors.md` - The daisyUI semantic color pairs and their
  measured contrast (light `success-content` was emerald-950 on emerald-700 at
  2.8:1, fixed once in `main.css`), the rule to never patch a solid success,
  warning or error element per component, and why `btn-soft` alone renders
  solid on a button with `aria-checked` (the `btn-soft-selected` utility)
- `docs/ui/touch-targets.md` - The 48x48 tap area rule for every button
  smaller than the default: the `hitslop` utility, `pointer-coarse:min-h-12`
  for stacked rows, no overlapping slop, and the baseline guard
  `scripts/small-button-hitslop.mjs` with its spec
- `docs/ui/remove-vs-delete.md` - The owner rule for the words Remove
  (recoverable) and Delete (irreversible) in labels, tooltips, function and
  tool names, and `UiCountdownButton`, the 5-second countdown confirm button
  with cancel on the same focused button that every Remove or Delete button
  uses instead of a confirmation dialog
- `docs/ui/tooltips.md` - Hints: `v-tooltip` (one shared daisyUI tooltip in
  the top layer, so modals and overflow containers never clip or cover it,
  flip and viewport shift, `data-tooltip` for tests, `aria-description`), when
  `UiButton` or the CSS `tooltip` class is enough, the dark-theme tooltip color
  in modals, and why the native `title` attribute is never used for a hint
- `docs/ui/side-panel.md` - The shared right side panel (`UiSidePanel`,
  `useSidePanel()`): one surface for every "view a result" screen, docked at
  lg with the nav pill on the seam, overlay at md, full-screen bottom sheet
  below; the `--side-panel-width` contract (`.side-panel-inset` on the app
  shell, `max-w-chat-column`, the composer and pill), scroll anchoring, drag,
  keyboard and click-preset resize (WCAG 2.5.7), the consent-gated
  `besidka:side-panel-width` preference, focus and Esc rules, and how a
  feature opens its view
- `docs/chats/ios-keyboard.md` - Keeping the chat composer above the iOS
  keyboard: why a fixed composer driven by focus/blur was covered when the
  keyboard opened after focus (layout vs visual viewport, iOS pans only at
  focus time), the shared `useVisualViewportInset` (inset formula, rAF
  batching, settle re-reads for WebKit 237851, the text-entry focus gate for
  the iOS 26 drift, pinch-zoom guard), the inline `bottom` lift and the
  keyboard-open class matrix, the scroll spacer inset, why not
  `interactive-widget` or the VirtualKeyboard API, the deferred focus-pan
  suppression, the out-of-scope round trip strip in the installed web app
  (BES-481: `svh` frozen after OAuth, the `max(100svh, 100%)` shell, the
  iOS-only `viewport-fit` meta nudge for a stale bfcache restore), and the
  iOS Simulator verification recipe
- `docs/chats/documents-spec-package.md` - `@besidka/doc-renderer` (D-2,
  BES-282): the versioned JSON spec, `render()`, `validate()` and the
  provenance stamp for PDF, DOCX, PPTX and XLSX; subpath exports and weights,
  the validation code table and how each check avoids the obvious bypass
  (linear XML tokenizer, streaming inflate cap, structural PDF scan),
  provenance `ai | channel-only | missing`, determinism pins, the notices
  collector, the browser Worker smoke, and the deviations from the ticket
- `docs/chats/documents-renderer-worker.md` - The `DOC_RENDERER` renderer
  Worker (D-3, BES-286): `workers/doc-renderer` as an RPC `WorkerEntrypoint`
  with errors returned as values, the contract and payload bounds (32 MiB RPC
  limit, why bytes and not R2 keys), the code mapping from the package, spec
  version negotiation in `server/utils/documents/renderer.ts`, the build
  aliases and `fflate` shim, measured CPU per format against
  `limits.cpu_ms: 15000`, the local two-process dev setup, the
  `deploy-satellites` order and why the renderer has no opt-in variable, why
  there is no per-PR renderer preview, and the deviations from the ticket
- `docs/chats/documents-chat.md` - The `create_document` chat tool (D-4,
  BES-293): the capability and tool, spec in R2, the `data-document` part
  rewrite, the client Web Worker render with server validation and fallback,
  the claim lease and its identity, retention and deletion hooks, share and
  branch handling, the card and side-panel preview, the file manager `kind`
  filter, flags, deviations and what is not verified
- `docs/chats/model-switch-context.md` - What the model sees when a user
  switches model/provider mid-chat: history rebuilt from D1 on every send, the
  whitelist sanitizer (only text survives past assistant turns, so no
  cross-provider reasoning/tool incompatibility but lost sources and
  generated pixels), modality-gated earlier user files, the newest-message
  file gap (PDFs to Grok/Kimi throw, DeepSeek drops silently), the missing
  omitted-context indicator, suspected edge cases, and the three child PRs
- `docs/chunk-load-recovery.md` - Lazy chunk load recovery and the
  BES-624 incident: Workers Static Assets apply `_headers` to a miss, so a
  missing `/_nuxt/` file was a `404` cached for a year and a chunk that
  missed during a deploy failed on every launch; the wrapped Workers entry
  that answers such errors `no-store`, the client heal that refetches broken
  assets with `cache: 'reload'`, toasts below the legal banner, and the check
  after a change
- `docs/pwa-safari-dock-app-launch.md` - Two macOS Safari Dock app launch
  bugs: WebKit not applying SW-`respondWith` stylesheet responses on a Web
  App process's first document load (fixed, push-only service worker), and
  a stale-shell relaunch from WebKit's session-restore cache path
  (`ReturnCacheDataElseLoad` ignores `Cache-Control`; `private, no-store`
  plus an async-eviction race explain the observed staleness; the
  `01.build-freshness.client` plugin heals it with a bounded reload)
- `docs/deep-research.md` - Deep research: async provider-agent jobs
  (OpenAI Responses background mode, Google Interactions API), job store,
  finalize/cron sweep, UI, live-spike checklist
- `docs/deep-research-failed-attempt.md` - Post-mortem of the abandoned v1
  agentic-loop approach; read before changing the deep-research architecture
- `docs/vite-css-minify.md` - Why `vite.build.cssMinify` is pinned to
  `esbuild`: a Vite 8 default-change + DaisyUI/Lightning CSS `:is()`
  specificity bug that broke the light theme in production builds only;
  when to prefer lightningcss vs esbuild, and revert criteria
- `docs/code-highlighting.md` - Chat code highlighting: shiki core loaded
  only in the browser (the rule that shiki is never imported statically from
  server-reachable code, and the grep that checks the Worker), the JavaScript
  regex engine, grammars from `shiki/langs` on first use, one highlighter per
  root language (shiki freezes injections and lazy embeds at first
  reference), the line-by-line `ProseCodeStream` renderer on
  `@shikijs/stream`, the byte-for-byte parity script against the old
  `shiki/bundle/web` (`pnpm run shiki:parity`), before/after numbers (Worker,
  first highlight, streaming 1,047 lines), why rangi was rejected, and when to
  revisit
- `docs/nuxt-icon-collections.md` - Why `icon.collections`/
  `icon.serverBundle.collections` are pinned to four prefixes: `@nuxt/icon`'s
  per-`<Icon>` reactive-array sort over the default ~220-entry catalog, the
  rule for adding a new prefix, why `thesvg` stays excluded, the local
  `google-brand` custom collection (Google's official 2026 Drive, Docs, Sheets
  and Slides SVGs: source URLs, SHA-256 list, the one added `viewBox`, why the
  folder sits outside the `nuxt-svgo` path), and revert criteria
- `docs/axiom-map-fields.md` - Why `besidka-prod` hit Axiom's 256-field
  schema limit, the `attributes` map-field convention that fixes it, the
  `scripts/axiom-declare-map-field.mjs` rollout step that MUST run before
  deploying, and why the fix doesn't reclaim existing schema headroom
- `docs/web-search-cost-accounting.md` - Why provider-native web search
  tools (Google grounding, Anthropic/OpenAI `web_search`) are billed
  separately from tokens with no standardized unit and no automated pricing
  source; the `google-search-cost.ts`/`web-search-cost.ts`/`search-usage.ts`
  dispatcher architecture, the "always record count, conditionally record
  cost" contract, and why real rates live in `wrangler.jsonc` as public
  pricing (not secrets); gray zones for adding more providers, the AI
  Gateway pass-through question, and a non-decided sketch for a
  Brave/Exa-backed external search tool
- `docs/legal.md` - Privacy Policy / Terms / Cookie Policy as Nuxt Content: why
  three separate documents, the `:privacy-email-link{}` MDC component
  config-not-content binding (and its silent-empty failure mode), why no postal
  address is published (UŚUDE Art. 2 pkt 6 `działalność zarobkową`), why
  adding ANY donation channel breaks that conclusion, the consent records on
  `user_settings` (not `CONSENT_DB`) and the `CURRENT_CONSENT_VERSION`
  re-prompt rule, how a `content/legal/*.md` edit reaches the production
  `CONTENT_DB` (build dump, checksum import, Studio, preview and re-import
  hazards), and the automatic "Last updated" date (derived from git at build
  time, so CI build jobs need full history) and the account-email registry
  (`shared/utils/account-emails.ts`) behind the generated "Email I send you"
  list, and "Notifying users of changes": the three signals (git-derived Last
  updated date, `CURRENT_CONSENT_VERSION`, `LEGAL_NOTICES` for material
  changes: email, in-app banner and the generated `::legal-change-history`),
  the owner approval in `/admin/legal` that every notice email and consent
  version bump needs (two switches for email, the notice content hash, the
  stated recipient count, the effective consent version and its
  `2026-11-a` baseline, opt-outs, audit actions), the CI hash gate
  (`legal-document-revisions.ts`, `pnpm run legal:hash`), the WP260
  materiality checklist, the 30/14-day rule, and how to add a notice
- `docs/legal-memory-sensitive-data.md` - GDPR Art. 9 decision log for memory
  (opt-in removed from v1, owner 2026-10-25, option (c)): why explicit consent
  is the only basis, why it was not shipped, option (b) with its launch
  conditions as the path to revisit, the 2026-10-25 engineering decisions, the
  2026-10-26 status (the chat consent gate shipped, refusal blocks sending, the
  Art. 49(1)(a) transfer-consent decision for DeepSeek, Moonshot AI, Qwen and
  the gateway vendors in China, Singapore and Malaysia/Indonesia, the TypeSafe
  AI recipient, and the residual risk), and the remaining open owner/counsel questions
- `docs/legal/dpia.md` - DPIA for chats, memory and the consent gate
  (engineer-drafted, not lawyer-reviewed): UODO and WP248 criteria, systematic
  description including the eight TypeSafe AI roles (3.7a), 27-row risk table
  with built/planned status, residual risks, and
  the DPF list check of 2026-10-26; read before changing a purpose, provider,
  consent text or retention rule
- `docs/legal/art30-record.md` - GDPR Art. 30 record of processing activities
  (engineer-drafted, not lawyer-reviewed): why the Art. 30(5) exemption fails,
  24 activities (rows 1 to 22, 11a, the TypeSafe AI roles, and 14a, report
  and copyright-notice handling) with recipients,
  transfers, retention and security codes, and
  the third-country tables (providers, processors); keep it in step with the
  Privacy Policy and the DPIA
- `docs/legal/compliance-review-2026-10.md` - The 2026-10-28 compliance review
  (engineer-drafted, not lawyer-reviewed): six launch risks (age gate and
  COPPA, external fonts and IP leaks, session replay and CIPA, marketing email
  and CAN-SPAM, subscriptions and the California ARL, uploads and the DMCA)
  with status, what changed, owner follow-ups and sources; plus the DSA
  applicability argument and the Polish implementing act (Dz.U. 2026 poz.
  1296), AI Act Art. 50 (the 50(2) marking recorded as partly done: provider C2PA
  passed through byte-identical, an IPTC XMP tag with model id only added by
  `server/utils/ai/image-provenance.ts`, residual gaps, the open owner decision
  before 2.12.2026 and revisit conditions),
  TCO Regulation 2021/784, the GDPR Art. 33 runbook (now
  `docs/legal/breach-runbook.md`),
  and the DMCA designated-agent decision that conflicts with the
  no-postal-address position
- `docs/legal/breach-runbook.md` - GDPR Art. 33/34 personal-data breach runbook
  for a private-individual controller in Poland (engineer-drafted, not
  lawyer-reviewed, 2026-11-04): what counts as a breach and when the 72 hours
  start (weekends included, a processor's notice starts the clock), the
  first-hour checklist (evidence: D1 Time Travel bookmark, Axiom
  `besidka-prod`, Cloudflare audit log; containment per incident type: revoke
  sessions in D1 and under the KV `auth:` prefix, never rotate
  `betterAuthSecret` as a sign-out switch because it destroys 2FA secrets and
  backup codes, `NUXT_ENCRYPTION_KEY` rotation needing a re-encryption job for
  the `keys` table, share revocation, route disable, WAF), the EDPB-based risk
  table (session tokens, encrypted BYOK keys, share links, R2 exposure,
  outage and loss, IP logs) with the Art. 34(3) exceptions, the UODO channels
  (biznes.gov.pl e-form, ePUAP, post; Profil Zaufany needed; preliminary then
  supplementary filing) with the Art. 33(3) fill-in, the user email template
  and why the legal-notice sweep is not the sender (the owner decision of
  2026-11-04: no in-app mailer, a manual BCC batch from the privacy mailbox),
  processor notices (Cloudflare DPA 3.1(e), Axiom DPA 5.3), the private
  breach record template (Art. 33(5), never in this public repo), and the
  unconfirmed points (e-form for a private individual, Cloudflare notice
  channel, KSC amendment, CERT Polska)
- `docs/legal/monetization-readiness.md` - Everything that must happen before
  and when Besidka earns in any form (donations, ads, affiliate links, a paid
  tier, credits, paid support; selling data excluded), engineer-drafted,
  research date 2026-10-28: decision triggers (an unused tip link already
  counts), the ordered before/at/ongoing checklist, JDG vs unregistered
  activity (225% of minimum wage per quarter) and who may open a JDG, virtual
  office address, PIT/ZUS/VAT 240k/OSS/KSeF/cash-register facts, merchant of
  record vs own merchant, Polish consumer law and the unimplemented EU
  withdrawal button, California ARL and the vacated FTC rule, CAN-SPAM and
  RFC 8058, DSA and AI Act effects, the DMCA agent, open questions for counsel,
  and the repo files to change; read before adding any payment or donation link
- `docs/legal/agentic-capabilities-precheck.md` - Compliance pre-checks for
  the Agentic capabilities program (engineer-drafted, not lawyer-reviewed,
  2026-11-07): the shared gate G1 to G7 every track runs before building
  (GDPR records and transfers, public documents, materiality and consent
  version, review items and breach runbook, third-party terms, monetization
  guard, accessibility), the accessibility decision for all tracks (European
  Accessibility Act most likely not applicable through the microenterprise
  services exemption, revisit on monetization; WCAG 2.2 AA as the engineering
  target with the criteria that matter, such as 2.5.7 dragging alternatives
  and 2.4.11 focus not obscured), and the Phase 0 verdict GO with changes:
  bucketing is not profiling, Art. 6(1)(f) for rollout, no bucket in
  exposure events, an Art. 21 experiments switch in Labs, rollout and
  variants inert in production until the material Privacy Policy notice takes
  effect, audit-log scrub and 12-month sweep, tester-only role grants, admin
  2FA, no other users' emails over MCP, the Axiom `featureAccess` replay
  ledger, the side-panel width as a Preferences key, and the exact input list
  for the P0-9 legal records; later track pre-checks append a section here
- `docs/legal/content-incidents.md` - Content incidents runbook (engineer-drafted,
  2026-11-08, A-9): triage order for reports, the TCO one-hour removal order
  (Szef ABW, takedown without a report, six-month `legalHoldUntil`, Annex II
  confirmation, 1 March duties), the DSA Art. 18 threat-to-life path, takedown
  and statement-of-reasons steps, the Cloudflare abuse-complaint response on
  the shared account, the private record, and the email templates T1 to T4
  (receipt, decision, statement of reasons, TCO owner notice)
- `docs/legal/memory-legal-changes-draft.md` - "DRAFT FOR COUNSEL" outlines
  only, not legal text, superseded on 2026-10-26 by the published pages (its
  anchor table is stale): Privacy Policy/ToU clause outlines for memory, a DPIA
  skeleton (UODO M.P. 2019 poz. 666 + EDPB criteria) and an Art. 30 record
  skeleton
- `docs/legal/prechecks/` - Per-track compliance pre-checks for the agentic
  capabilities program (engineer-drafted, not lawyer-reviewed, 2026-11-07):
  one file per track (`research.md` R-11, `google.md` G-11, `artifacts.md`
  A-12, `documents.md` D-10, `connectors.md` C-12, `skills.md` S-8), each with
  a verdict, a question table with sources, the shared gate from P0-14, the
  ticket changes and the input list for the track's legal ticket. Key
  results: research may not keep Brave/Exa results past a run (Brave §3(b)(i),
  Exa §4.2(a)); a public BYO Google OAuth client is an owner risk call,
  recommended owner-only; Google data only to providers that do not train on
  API input. Read the track's file before building that track
- `docs/static-page-cache.md` - The build-keyed route cache for `/`, `/byok`,
  `/memory`, the legal pages, `/guides/**` and `/raw/**` (BES-507): the one
  path list in `config/static-page-cache.ts` behind the route rules and the two
  plugins (cache key without the query string, browser `no-cache`), why a
  cached render is always the signed-out page, the date-gated change history
  that now refreshes after mount, revalidation on every deploy (Studio is a
  git commit; no other path writes `CONTENT_DB`), the markdown 307, the pages
  that stay uncached, how to add a page, and the prepared (not applied) WAF
  "Probe paths" rule with the 30-day 404 analysis behind it
- `docs/seo.md` - Canonical/`og:url` derivation, the indexable surface and why
  auth routes are noindex-but-crawlable, the "besidka"/"бесідка" brand-entity
  collision the schema and copy are shaped around, deliberate non-actions
  (dynamic OG images, `nuxt-schema-org`, `/uk`, sitemap `lastmod`,
  indexing shared chats; `llms.txt` moved out, it now ships), the off-page checklist, and the SWR/buildId
  post-deploy verification trap
- `docs/models-data-fetching.md` - Model catalog architecture: curated
  capabilities (`providers/*.ts`) merged at import time with objective
  metadata fetched from models.dev (`providers/data/*.snapshot.json`,
  `scripts/fetch-models-metadata.mjs`); the per-field merge policy; why a
  curated-id-driven join can't pull in junk/legacy/open-weights models;
  the `EXEMPT_IDS` soft-fail behavior (BES-623); the weekly drift check's
  draft entries for new model families (BES-623: rules, template choice,
  the draft PR and its review); DB-persisted cross-device favorites;
  owner action items and known trade-offs
- `docs/postmortems/2026-11-21-postmortem-social-sign-in-redirect-uri.md` -
  Google and GitHub sign-in broken for a week (BES-489): Nuxt 4.6.4 reports
  every `event.req.url` on Workers as http, so Better Auth built an http
  `redirect_uri` for the code exchange (`redirect_uri_mismatch`, shown as
  `invalid_code`); give Better Auth `resolveAuthRequest(event)`, never the raw
  `event.req`; why `baseURL.protocol` must stay `auto` (an https pin renames
  every cookie); the callback outcome logging and the Axiom monitor
- `docs/auth-security.md` - Turnstile captcha (Better Auth's `captcha`
  plugin), hardened per-endpoint rate limits (including the inert
  `/revoke-session` row), two-factor authentication (TOTP + encrypted
  backup codes, the auth-secret-rotation undecryptability trap, the
  from-scratch client-side QR encoder), passkeys (the RP-ID vs.
  `allowedHosts` mismatch that blocks versioned preview URLs), and why
  password-only 2FA gating (no challenge via passkey/OAuth sign-in) is a
  confirmed, accepted design decision rather than a gap; also the auth
  instance init rule on Workers (only a settled instance is shared across
  requests) and rate-limit storage failures (a KV error answers 429, never
  allows; `/get-session`, `/.well-known/**` and key-route reads do not write
  KV)
- `docs/analytics-utm.md` - Campaign attribution + activation funnel: UTM
  sanitizer, URL-only propagation (no cookie) into `user_attribution`, the
  `user_activation_events` ledger (once per user), the Analytics Engine blob
  layout (blob2..5 differ per event — filter on blob1), ready SQL/APL
  queries, `scripts/utm-report.mjs`, and why no analytics-consent cookie
- `docs/key-guides.md` - "How to get a key" guides on `/profile/keys` (the
  same `keyGuides` files are the public `/guides/<slug>` pages in
  `docs/seo.md`): the shared schema in `shared/utils/key-guide-schema.ts`,
  `-api-key` slugs, content DB reset, the `key-guide-<id>.mp4` R2 names and
  `pnpm run cms:files:upload`, why the lean `GuideVideo.client.vue` Video.js
  player is not `LandingVideoPlayer` (lazy mount, autoplay gates), the
  `?provider=<id>` deep link, scroll alignment and default Google card, the
  signed-out `?next=` capture, and the two `key_guide_*` analytics events
- `docs/video-player.md` - The Plyr -> Video.js v10 migration (Plyr deprecated
  2026-10-06): HTML custom elements and the composed light-DOM skin
  `Video/Shell.vue` (`full | lean`) instead of the packaged `<video-skin>`,
  the shell contract, element registration and the rule that a new `media-*`
  tag goes in both `videojs-elements.ts` and the `isCustomElement` Set in
  `nuxt.config.ts`, every Video.js gap and its workaround (MP4 quality menu,
  fixed speed list, consent-gated `video-player` preferences, Blob-URL VTT
  chapters and storyboard thumbnails, controls hover lock), the fragile seams
  to re-check on every `@videojs/html` upgrade (`publishMenuOptionState`,
  `<template>` via `v-html`, stale store `playbackRate`), the `tsconfig`
  `watchOptions` fix for the dev `EBADF` / "DB binding missing" failure, the
  vendored agent skill, and upgrade/revert criteria
- `docs/domain-migration-www-to-apex.md` - The `www.besidka.com` →
  `besidka.com` canonical-host migration: D1 Time Travel bookmarks and
  read-only scan, blast radius for existing sessions/push/passkeys, and the
  ordered manual runbook for the Cloudflare redirect rule flip and OAuth
  app callback updates that can't be automated from this repo
- `docs/providers/` - Direct LLM providers (xAI, DeepSeek, Moonshot AI,
  Qwen), split by provider: `general.md` for the shared architecture and
  cross-cutting patterns (curated-vs-fetched model catalog split, the
  multi-step tool loop, per-provider prompt caching and its cost limits),
  `anthropic.md` (automatic prompt caching and the cache-aware cost
  formula), `xai.md`, `deepseek.md`, `moonshotai.md`,
  `alibaba.md` for per-provider capability decisions and wiring (Qwen
  DashScope search, Moonshot Formula-API search, direct-provider reasoning
  controls), and `gateways.md` for the restored gateway half (Vercel AI
  Gateway, Cloudflare AI Gateway, OpenRouter): the three-id-space naming
  trap, per-gateway cost capture and the blended-vs-search double-count
  guard, gateway reasoning/web-search/image-generation/prompt-caching
  mechanisms, and the `GatewayModel.toolCall` Brave/Exa gate
- `docs/providers/conversation-state.md` - Why Besidka does not use
  provider-side conversation state (OpenAI `previous_response_id` and the
  Conversations API, Anthropic message threads), decided on 2026-11-03: neither
  lowers cost, they clash with D1 as the source of truth (message delete, edit,
  branch, regenerate), the text-only history sanitizer and model switches, and
  Anthropic threads expire after 5 minutes with a frozen system prompt and
  tools; the only candidate is chaining inside one send's tool loop; the AI SDK
  support for each, data-handling notes, and the revisit criteria
- `docs/nuxt-4-6-upgrade.md` - Decision log for the Nuxt 4.5 -> 4.6 upgrade
  branch: the Vue 3.6 release candidate (twelve pnpm overrides, accepted RC
  risk), the one-shot `minimum_release_age=0` install and the
  frozen-lockfile CI simulation, compat-5 flips applied automatically,
  the experimental-flag table (enabled, removed, kept, skipped and why),
  Vapor mode (converted components, eligibility rules, the `@nuxtjs/mdc`
  `viteMDCSlot` guard, vitest compiling Vapor SFCs as VDOM), and known
  follow-ups
- `docs/nuxt-4-7-upgrade.md` - Decision log for the Nuxt 4.6.4 -> 4.7.0
  upgrade (#1160): the typed runtime config under compat 5 that crashed the
  Worker at startup on JSON-typed `wrangler.jsonc` vars (every var is now a
  string, guarded by `wrangler-vars.spec.ts`; string defaults stay strings,
  type mismatches throw at startup), template `NuxtLink` rendered as a plain
  anchor in non-dev builds and the unit test changes it forced, the
  `@nuxt/content` components template typed by a local module, the unchanged
  request URL path behind the BES-489 fix, the new flags table, the shared
  `node_modules/.cache/nuxt/.nuxt` build directory, and revert criteria
- `docs/nuxt-server-imports.md` - Server handlers on the portable
  `nuxt/server` API (Nuxt 5 / Nitro v3 / h3 v2 readiness): importing
  `defineEventHandler` and request helpers together, the `NUXT_E8012`
  failure mode, and test conventions
- `docs/ci-runner-blacksmith-to-github.md` - Why CI runners are on
  GitHub-hosted `ubuntu-24.04`: moved on 2026-10-23 because the Blacksmith
  free tier (3,000 min/month, `4vcpu` billed 2×) was exhausted; also
  records the earlier 2026-09 switch and revert, which was a dead end for
  a CI-only test failure — see the doc below for the real cause
- `docs/ci-pull-request-checkout-ref.md` - The real root cause of a
  CI-only integration test failure chased across many diagnostic rounds:
  `preview-build.yml`'s `build` job checked out `refs/pull/<n>/merge`
  (GitHub's ephemeral merge preview) instead of the PR head, so once an
  unrelated PR changed assistant-persistence semantics on `main`, every
  CI run silently tested code that existed in no real checkout; the fix,
  and the lesson for diagnosing CI-only failures on long-lived branches
- `docs/ci-e2e-webserver-exit.md` - The `wrangler dev` e2e webServer
  exiting mid-suite in ~4% of CI runs (empty `[ERROR]`, then
  `ERR_CONNECTION_REFUSED`): the signature, why the exit reason was
  invisible, the stdout piping and `wrangler-logs` artifact diagnostics, and
  what to do on the next occurrence; also the local cold-`nuxt dev` e2e flake
  (Vite discovering dependencies at runtime reloads every page, mocked reply
  vanishes), `devPrebundledDependencies` in `nuxt.config.ts` and how to
  refresh it
- `docs/ci-speed-audit.md` - Where CI time went, measured across 300 runs
  (serial E2E with `workers: 1`, one serial job, a dead Playwright cache on
  `main` from an unexpanded `~`, `main` re-testing what the PR already
  tested), the target job graph with 3 E2E shards on free GitHub-hosted
  runners (raised to 6 on 2026-11-22: the suite outgrew the 10-minute step
  limit, and unit tests are the next bound), and the staged plan (stages 0-1
  implemented, 2-3 open)
- `docs/cloudflare-previews.md` - PR and `main` previews on Cloudflare
  Workers Previews (one Worker, `env.production.previews`) instead of the
  separate `besidka-preview` Worker: `wrangler preview --env production`
  flow and URL scheme, why `NUXT_AUTH_ADDITIONAL_ALLOWED_HOSTS` exists,
  the secrets runbook (not inherited; set via `preview base-config secret
  bulk`), CI deploy/cleanup flow, accepted trade-offs (no crons on
  previews, shared preview resources, passkeys only on the long-lived
  host), the bootstrap-PR hazard, owner OAuth-callback steps, and revert
  criteria
- `docs/worker-startup.md` - Worker startup time (BES-469): why a lazy
  `import()` defers nothing while the module sits in `chunks/nitro/nitro.mjs`,
  the rule for no heavy top-level work (regex rule tables, schemas, catalog
  merges; cache the settled value, never a promise), the 1 s limit and error
  10021 at deploy validation, how to measure (`wrangler check startup` is
  local, `Worker Startup Time` on deploy is authoritative, about 1.4 to 1.9
  times the local number), the measured numbers, the chunking, service
  binding and `find_additional_modules` options left to the owner, and
  BES-633 (section 7): module routes made lazy by
  `lazyLoadModuleServerHandlers` in `nuxt.config.ts`, cron sweeps loaded with
  `import()`, the eager chunk cut from 7.8 to 3.5 MiB, and the deterministic
  eager-code budget `scripts/ci/eager-server-code-budget.mjs` in the PR build
- `docs/stacked-prs.md` - When to group PRs and how: the umbrella pattern
  (children `--base` the parent branch, no CI on children, parent builds
  everything) versus native `gh stack` layers (only the top layer builds,
  CI tests the whole stack) versus a plain PR; exact
  commands, the per-workflow CI table, merge order and squash semantics, the
  no-build gate in `preview-deploy.yml`, and warnings (the "Add to stack"
  banner, retarget-on-merge firing only `edited`, previews only for the
  parent/top, unverified stack-event behavior, migrations in children), and
  the artifacts-stack lessons (a conflicting layer silently skips CI)
- `docs/nuxt-entry-import-map.md` - Why `experimental.entryImportMap` is
  pinned to `false`: with it on, lazy chunks keep the same filename while
  their embedded `entry.<hash>.css` preload changes, so immutable-cached
  stale chunks inject the previous build's full CSS after the new one
  (breaking the DaisyUI cascade) or 404; detection, the upstream issue
  (nuxt/nuxt#36136), rejected alternatives, the more-chunk-renames trade-off,
  revert criteria, and the build-comparison verification recipe
- `docs/memory-architecture.md` - Memory proposal (2026-10-24): claude.ai's
  observed design (small MD entries + one-line descriptions as an index), the
  audit of today's project-memory blob and its bugs, the target layers
  (memory entries, cached index, on-demand memory/search tools over the
  existing FTS5, cron-sweep extraction), the code-enforced compliance gate
  (never-store list, deterministic sensitive-topic rejection on every write
  path; no GDPR Art. 9 opt-in in v1, see its decision log), project memory
  swept only after the extraction opt-in, token budgets incl. the Cyrillic
  multiplier, owner-overridable defaults, the parallel workstreams, the
  2026-10-26 security audit dispositions (3.17), the "tell Besidka what to
  remember" editor (3.18), the optional TypeSafe AI Jev checks (3.19: one role
  table matching `shared/utils/jev-policy.ts`, the add-only memory check, the
  `memory-check` key kind, the eight per-role toggles in
  `user_settings.typesafe_roles` (the skill selector J7 is opt-in: off for a
  null column), the failure direction of each role, J1 to J7, the SS-7 and
  SS-14 evals, the delta audit fixes #560, and the `experimental_decide` seam
  to re-check on SDK upgrades), the as-built phase map (section 5), the
  decision log (section 7: no expiry, singletons, entry caps, the write lock,
  the pending Anthropic token factor, non-atomic leases, deferred issues
  #537 to #540), and the cross-project memory proposal (3.20: per-project
  `share_memory`, the `search_other_projects` tool, no entry FTS)
- `docs/artifacts.md` - Artifacts entry point (A-10): the six `artifacts.*`
  flags and their rollout rules, the golden-prompt evals
  (`tests/evals/artifacts/prompts.json`, `scripts/artifact-evals.mjs` run
  through a preview as the test account, the opt-in render spec
  `tests/e2e/artifacts/evals-render.spec.ts`), the results per model with
  cost, the client `artifact_open`/`artifact_runtime_error` events, the Axiom
  dashboard `besidka-artifacts` and `scripts/artifact-rollout-report.mjs`,
  the staged rollout tied to the 2026-12-19 notices with the P0-16 schedule
  to enter in the admin UI, and the stop rules
- `docs/artifacts-runtime.md` - The sandboxed artifacts runtime Worker
  `besidka-artifacts` (`workers/artifacts-runtime`, assets only, no bindings)
  and `packages/artifacts-protocol` (JSON-RPC over one MessagePort, shaped
  like MCP Apps `ui/*`): the isolation layers (iframe + header `sandbox`,
  the CSP, port-only trust, the self-navigation tripwire and its residual
  URL leak), why the HTML renderer replaces the root element instead of
  `document.write()`, the vendored import allowlist (no esm.sh), the license
  scan and `THIRD_PARTY_NOTICES.txt` (ELK excluded, dagre layout), the
  consent error codes for A-5/A-6, the separate Playwright sandbox spec, and
  the CI jobs guarded by the `ARTIFACTS_RUNTIME_DEPLOY_ENABLED` variable with
  the owner steps before the first deploy
- `docs/artifacts/panel.md` - Artifact cards and the artifact side panel
  (A-4): card states (streaming, ready, failed, unavailable), the detail view
  (Preview and Code tabs, version select, copy and download, runtime errors
  with Ask to fix through the `chat-input:prefill` hook), the Frame host end
  of the protocol (handshake capabilities, 250ms partial throttle, link
  confirm, tripwire, 10s timeout), capabilities per viewer in v1, the
  shared-chat read rule (global `artifacts` kill switch, active share,
  `json_each` membership, artifact owner equals chat owner, 404 vs 410,
  `private, no-store`), the report route and its 5-per-hour KV limit, the
  `artifacts:auto-opened:<chat id>` sessionStorage marker and its Cookie
  Policy row, the `frame-src` CSP as a route header plus a script-inserted
  meta tag for client-side navigation (and why), the standalone export rule
  (no third-party hosts, React and Mermaid as source only), and the open
  items (the non-atomic report limiter, MCP `get_chat` omits artifacts)
- `docs/artifacts/viewer-storage.md` - Saved progress for artifacts (A-5):
  who gets `persistent` storage (signed in, `artifacts.storage`, own chat,
  saved artifact) and why shared chats stay in memory until A-7, the owner
  resolver, the four routes (reset is `DELETE storage`, not `reset.post`),
  limits (64 keys, 100 KB, 32 KB per value, key pattern, 120 writes/min),
  the per-artifact write queue and error-code mapping, Reset saved progress,
  and the hourly non-owner purge (30 days after the last share ended,
  takedown, deleted artifact)
- `docs/artifacts/llm-bridge.md` - The artifact LLM bridge (A-6):
  `window.besidka.complete(prompt, { system, maxOutputTokens })` on the
  viewer's own direct provider key, who gets it (signed in, flag plus Labs
  opt-in, own chat), the confirmation modal (full prompt and system text,
  invisible characters revealed, cost estimate, remaining calls, Cancel
  focused, keyboard guard, session-only "Don't ask again"), the server order
  (consent before key before caps before the provider), caps (200 per day,
  30 per hour per artifact), 502 for provider errors, id-only logging and
  `artifact_bridge_call` analytics, the `resolve-cheapest-model` extraction
  from memory, and the JSON-RPC error codes
- `docs/artifacts/shares.md` - Public artifact links, reports and takedown
  (A-7): the token model (32 random bytes, sha256 lookup, encrypted copy for
  the owner, `sh_` share ids, token only in the `x-besidka-artifact-share`
  header), owner, public and admin routes with bodies and error codes, the
  404 versus 410 states, the kill-switch and flag gates, share mode in the
  viewer resolver (403 when a link does not allow storage or the bridge), the
  link token in the path (`/artifacts/<token>`; the API calls keep it in the
  header; sign-in returns through a `sessionStorage` key and
  `next=/artifacts/return`), the `/artifacts` route rules, the 404 for
  `/artifacts/<token>/<more>` and mis-cased paths, the merged
  `frame-src` CSP, log redaction of every link form, the
  report flow (Turnstile, rate limit,
  copyright notice elements, no IP), report decisions, direct takedowns by
  link, token, artifact or user with the six-month legal hold, restore
  without email, the T1 to T3 emails, soft revoke and D1 restore replay
- `docs/project-knowledge-design.md` - Project knowledge (W7: files, notes,
  folders): which model's window decides full injection versus the search
  and read tools (the dynamic `min(64k, 7% × context window)` budget plus a
  per-send fit check), R2 text and packs, the owner decisions, and, now that
  it is implemented, the K0 to K3 as-built sections (15, 16.5 to 16.7: DOCX
  and XLSX ZIP-bomb limits, the send path, the spike results)
- `docs/agentic-capabilities-roadmap.md` - The Agentic capabilities program
  (Linear P-BES-3), the repo source of truth that the Linear roadmap document
  mirrors: phases 0 to 7 with a status table every merged ticket updates
  (0 foundation, 1 artifacts, 2 documents and code execution, 3a connectors,
  3b Google, 3c skills, 4 custom research; 5 voice, 6 scheduled
  routines, 7 browser agent as roadmap only; computer use deferred), the
  per-track compliance pre-check and launch-content tickets, execution
  order, the owner decisions of 2026-11-07 (Flagship later, artifacts
  runtime on its own `workers.dev` Worker, `artifacts:share`, hybrid document
  renderer, research overriding the general-model rule, BYO Google client for
  Gmail, right-hand side panel with a contextual pill slot), the planning
  decisions (no `users` columns or FKs, UI-only rollout and kill switch,
  orchestrator Worker with HMAC callbacks, `retries.limit: 0` on spending
  steps, new scopes instead of reused ones), the host-vs-user cost model, the
  assumptions table with the Workers Paid finding (confirmed 2026-11-08 by
  three read-only indicators, not from the billing page), the cross-cutting
  conventions (flag wiring, MCP rule pack, D1, Workers, legal, telemetry,
  monorepo `packages/*` and `workers/*`), the UX principles and the
  one-stack-per-track PR strategy
- `docs/feature-flags.md` - Per-user feature access design (P0-2 to P0-10):
  the five tables (`user_roles`, `feature_flag_rules`, `feature_grants`,
  `feature_opt_ins`, `feature_audit_log`; no FK to `users`, explicit purge,
  audit rows anonymized and kept 12 months), the registry entry shape
  (`spend` implies opt-in, variants only on non-spending flags), the
  evaluation precedence (unknown, `NUXT_FEATURES_DISABLED`, host mode, rule
  disabled, anonymous, deny, allow, role, sticky salted-hash rollout gated by
  the computed rollout gate (the Privacy notice date, `NUXT_FEATURES_ROLLOUT_ENABLED`
  only as an override) and the user's experiments objection,
  default), KV rules cache and per-request user state, env admins with
  verified email and 2FA (`NUXT_ADMIN_EMAILS` is a secret, tester-only role
  grants in v1), exposure telemetry without a bucket, the Axiom
  `featureAccess` replay ledger, client access and Labs, MCP limits, the
  Flagship path, the "adding a flag" checklist and scheduled rollouts (the
  `feature_rule_schedules` table, the 5-minute applier, the claim, the
  notice-gated `blocked` state, admin notifications)
- `docs/mcp-server.md` - The `/mcp` server (four public read-only tools, plus
  67 per-user tools behind OAuth, three of them admin-only; `@nuxtjs/mcp-toolkit` on Workers): UI parity
  (everything the web UI does except chatting: the resource scopes, `feedback:write` for `send_feedback` since 6.0.0, the tool table
  with scope and destructive flag, permanent deletes and their guard rails
  `confirmName`/`confirm`/caps, existing-client scope upgrade), the
  "What MCP does not do (and why)" list (no spend on the user's keys, no
  public share create/update, no injection "Allow anyway", no spend or
  recipient settings, no keys/sessions/security, and what is impossible: chat
  archive, folders, binary upload) with revisit criteria,
  minimark-to-markdown instead
  of a `rawbody` schema change, Worker size delta,
  the forced node transport that keeps `agents` out of the Worker, the
  `attributes.mcp` Axiom move, the toolkit 404 OAuth stubs that the OAuth
  metadata routes replace on `feat/mcp-oauth`, the 405 on `GET`, and why
  there is no `send_message` tool (decided 2026-10-30: no per-call approval
  guarantee, Art. 49 consent path; revisit criteria and the zero-spend
  `create_chat_draft` alternative)
- `docs/connectors.md` - Connectors design (Phase 3a, C-1, not built yet):
  user-brought remote MCP servers that Besidka calls as an MCP client
  (outbound, unlike Connected apps); the threat model with the mitigating
  ticket per row (SSRF, DNS rebinding and the Workers limits of section 4.5,
  LibreChat-style interpolation, token passthrough, lookalike hosts, rug
  pulls, cross-connector exfiltration, CIMD tampering); the SSRF validator
  rules and test vectors; the add-without-request, connect, consent and
  OAuth flow (CIMD at `/connectors/client-metadata.json`, the preview host
  rule, DCR fallback, PKCE, `resource`, `iss`); the per-send lifecycle;
  approvals (every tool starts at "ask", forced rules F1 and F2, "approval
  ends the send"); the data model, limits table (`connectors-policy.ts`),
  UI placement, MCP tools and scopes, the OpenAI-only native path, the
  `@ai-sdk/mcp` verification, host portability, the vendor-policy re-check,
  and the ticket changes it imposes on C-2 to C-11; section 7.10 for the
  reasoning step icons (one registry, connector icons only through the
  owner-only KV-backed route, never a remote image); section 10.2 for the
  directory (Browse and search over the registry mirror, the Featured
  presets), icons on directory cards through the Besidka registry icon
  route (registry `icons`, favicon, page `<link rel=icon>`, SVG allowlist) and
  the admin-only "Sync now"; section 10.3 for directory v2 (Yours and
  Discover tabs, the curated Top list in `config/connectors-directory.ts` and
  how to edit it, New, keyword categories, the quality filter, ranked search,
  the Featured and Community marks, the verified presets for services the registry lacks, the detail view with its anonymous tool probe, the
  KV directory index, and icons for every connector); section 6.2 for the tool index (C-15): the
  `tool_index__load` tool over `prepareStep` `activeTools`, the per-connector
  mode (`connectors.tool_mode`: `manual`, `auto` or `always-on`, null is
  Auto through `CONNECTOR_UNSET_TOOL_MODE`; Off is `enabled`), the room kept
  for loading, the prompt-cache effect, and the "Turn it on?" chip triggered
  only by the user's own text; section 6.3 for Auto connectors in every
  chat: the per-chat plan (an off always wins), the 30-day tool-definition
  snapshot with no connection at send start, warm-ups, the live hash check
  on first call, the `<connector_catalog>` block and `use_connector`; section
  6.5 for images in tool results (shown to the model in the same send and
  kept with the chat as hidden `connector` files: the `data-connector-image`
  part, dedupe per chat, the step thumbnails, deletion with the chat or from
  the Storage page; the direct Anthropic and OpenAI allowlist, caps,
  continuation placeholder); section 6.6 for the runtime fixes of
  2026-11-20 (model-readable cap refusals instead of `over-cap`, caps 12 to
  50 calls and 4 to 12 steps, per-minute pacing and the KV one-write-a-second
  trap, `settleOnAbort`, SSE answers closed at their response, the 900 KiB
  stored-output budget, DeepSeek first-chunk and chunk timeouts with the
  `provider-queued` and `provider-stalled` errors, the `data-heartbeat`
  chunk) and long tasks in rounds (the `data-tool-budget` part, the
  `{ continue }` body, 10 rounds per message, the background-runner design
  not built); section 7.12 for the owner decision of 2026-11-20: the user's
  grant wins over taint, another source and the always-ask tier, the
  Delete and share group takes Always allow, MCP stays reduce-only, and the
  accepted cross-connector exfiltration risk
- `docs/skills.md` - Skills and commands design (Phase 3c, not built yet,
  amended 2026-11-13): Agent Skills (agentskills.io) written in the app, started
  from templates, or added by archive (zip, `.skill`), pasted text, GitHub link
  or MCP; commands as skills with two user-set columns (`model_invocable`,
  `slash_command`) and the `data-skill-invocation` part; numbered versions (20
  kept) over content-addressed R2 blobs (`user-skills/`); pinning, archive rules,
  findings, the license classifier (Anthropic's 2026-11-06 Apache-2.0 relicense,
  content-based blocking, class `authored`), the narrow allowlisted GitHub
  fetcher (not C-3), the runtime (catalog budget, `activate_skill`,
  `read_skill_file`, re-injection past the text-only sanitizer, the interim tool
  rule until C-6), the threat model, Anthropic-only provider-container scripts,
  the data model, limits, the manager, editor and `/` picker, project
  skills that always load or are preferred in a project's chats (S-15,
  section 5.8), the optional TypeSafe AI skill selector (S-14, section 5.9),
  the built-in commands `/cost`, `/stats` and `/debug` (section 5.6: a shared
  registry, answered by the server with no model, key or spend, never sent to
  a model or shown in a share; their names are reserved for skills) and
  command uniqueness (one normalized form, "The command /x is already used
  by the skill y"),
  MCP tools
  (`list_skills`, `get_skill`, `create_skill`, `update_skill`, `rename_skill`,
  `delete_skills`, `set_project_skills`, `import_skill`; MCP 5.8.0; the name `skills:share` reserved in the docs only), the never-public
  invariant and the optional S-13 sharing design, and the ticket changes it
  imposes on S-1 to S-14
- `docs/google.md` - Google Drive, Calendar and Gmail (Phase 3b, 2026-11-23):
  the umbrella `feat/google-connectors` is feature-complete for 3b and not
  merged into `main` (the owner decides), with the status block listing what
  is still open, and what exists on it (the four `google.*` flags with `optIn: 'required'`,
  `google.gmail` and `google.calendar` under `google.byo`;
  `shared/utils/google-scopes.ts` with
  `hasScopes` and the per-client scope map; `shared/utils/google-data-policy.ts`
  with the provider allow-list as data and `GOOGLE_EXTERNAL_SOURCES`), the
  two client modes (Besidka's client with `drive.file` and the Picker, the
  owner-only bring-your-own client), the G-1 Picker and token question table
  with empty answers, the Google Cloud console configuration for project
  `chernenko-chat` (redirect URI forms for localhost, the long-lived preview,
  `pr-<n>` and production; Picker key referrers), the data rule (allow-list,
  references-only persistence, deletion within 24 hours when access ends),
  approvals in section 5.2 (the `google` tool family, the `google` taint and
  the sticky `chats.google_data_at` flag, the Google egress grant for
  connectors, rule 14 for Besidka writes after Google content,
  references-only persistence, the 64 KiB output cap, the 24 h KV stash of
  bodies for a paused reply, tolerant reads of records from another deploy),
  the data guard in section 5.3 (`server/utils/google/data-guard.ts` over
  `shared/utils/google-data-recipient.ts`: every enforcement point as a table
  with what the user sees, the recipient check on every model call of a
  flagged chat, the gateway safeguards sent, the Gemini paid-tier route,
  skipped web search and TypeSafe AI, memory exclusion, the derived mark
  `google_derived_at` on artifacts and files and how a marked item is read,
  the stored share opt-in `chat_shares.google_opt_in_at`, MCP and Besidka
  tool withholding, no Google copies or marked files as project knowledge,
  and the exits still open), the BYO owner runbook outline, what is not in
  the phase (legal notices stay the owner's decision), and section 9, the
  connection flow as built
  (routes under `/api/v1/google/`, state and PKCE, the redirect URI from the
  request origin, the `drive.file` comparison, tokens decrypted only in
  `server/utils/google/tokens.ts`, the `google:refresh:` lock, what
  disconnect, `invalid_grant` and account deletion revoke and delete, the
  hourly `google-access-sweep`, KV keys, logging, the Google tab on API Keys,
  local testing and the open items), and section 10, the owner-only
  bring-your-own client (one encrypted `keys` row of the
  `google-oauth-client` kind, the admin gate, `/api/v1/google/byo/callback`,
  copies owned by Besidka's mode, the owner runbook in section 6), and
  section 11, the MCP tools `list_google_connections` and `disconnect_google`
  (status without email or tokens, the owner's mode hidden from non-admins,
  disconnect through the app's function, excluded from chats), and section
  12, the Drive Picker (the G-1 answers marked documented, inferred or NOT
  VERIFIED in section 3; the token route, why only Besidka's client and what
  stays exposed, export choices and every limit, the one-hop download
  redirect rule, reuse of an unchanged copy, the `data-drive-file` part
  rebuilt on the server, names only in shares, the path-scoped `frame-src`
  source and why, and the owner's real-account checklist), section 12.12,
  the Drive tab in the file manager (states, the `google` list source, the
  dialog suspended around the Picker, refresh as a new copy), and section 13,
  the Drive tools (`google__drive_list_picked`, `_read_file`, `_save_file`:
  when they are offered, the output cap, the multipart save and its atomic
  claim, `POST /api/v1/google/drive/saved-files`, the Save to Google Drive
  button, and what is stored and shown after a reload), and section 14, the
  Gmail tools and Drive search on the owner's own client
  (`google__gmail_search`, `_read_thread`, `_create_draft`,
  `google__drive_search`, `google__drive_read_found_file`: mail and shared
  files as hostile input, thread ids and dates as the only stored mail
  fields, reads and replies only for ids a search of the chat returned,
  once-only reads, the cap of 5 granted searches per message, the draft
  builder's refuse-never-repair rules and that nothing can send, the
  read-and-store-nothing path for a found Drive file, the request bounds,
  the legacy charsets, the differences from BES-295 and the owner's
  real-account checklist), and section 15, the Calendar tools on the owner's
  own client (`google__calendar_list_events`, `_free_busy`, `_create_event`:
  the two narrow scopes `calendar.events.owned` and `.freebusy` checked
  against Google's reference and never on Besidka's client or the Picker
  token, the `google.calendar` flag under `google.byo`, event text as hostile
  input and guests reduced to a count by the `fields` mask, the create-event
  write that can carry no attendee, video call, repeat, reminder or
  attachment and sends `sendUpdates=none`, the refuse-never-repair time rules
  (explicit offset that must match the IANA zone at that instant, the spring
  gap, the exclusive all-day end), the card that shows the validated request
  body, references of an id, a link and a day only, and the owner's
  real-account checklist), and section 17, per-tool permissions with Always
  allow for own-client tools only (17.7), and section 19, Drive writes on the
  own client (scope `drive`, create folder and file, rename, move, the write
  boundary with no delete, trash, copy or share), section 19.14, created-file
  cards, the preview, Outputs and Download as a real file, and section 21,
  quotas and cost (the Worker startup rule is in `docs/worker-startup.md`)
- `docs/besidka-tools.md` - Per-tool permissions for Besidka's own tools
  (BES-394 L8, L9): the `besidka-tools` opt-in flag, the three tiers and the
  Blocked, Needs approval, Always allow modes (the ask-every-time tier takes
  Always allow since 2026-11-20, with a warning line), `besidka_tool_permissions` with the default "ask" and no
  row, the `GET` and `PUT /api/v1/besidka-tools/permissions` routes and their
  guards, `resolveBesidkaPermissionMode` and the continuation replay seam that
  denies a tool blocked after approval, the Labs "Tool permissions" panel and
  the Search row, why MCP has no tool for it, and the chat exposure (L9): the
  four-part gate, `besidka__` tools from the registry, the current-chat
  guard, no scopes for handlers, the mode-by-taint table (Besidka reads
  ignore Besidka taint), the 24 tools offered up front with the rest in the
  tool index (C-15: loaded on demand, never cut, no notice or Labs line),
  the per-chat Besidka row in the connector picker, the approval step and
  Besidka grants in the chat panel, and the Chat tool permissions panel
  (BES-537: Memory and Run code groups, links to Besidka and connector
  tools, its entry points) with the memory write lock that asks for
  approval instead of a 403
- `docs/mcp-marketplaces.md` - Where the `/mcp` server is listed (official
  MCP Registry, Claude, ChatGPT, Cursor, Google Connected Apps) and why Grok,
  Meta Muse, Microsoft 365, Salesforce and AWS do not fit; `server.json`, the
  `/.well-known/mcp-registry-auth` key, the automatic registry publish on
  every `MCP_SERVER_VERSION` bump, the `config/mcp-surface.json` snapshot
  (`pnpm run mcp:surface`) and the PR version guard, the
  `plugins/besidka/` plugin for Cursor and the ChatGPT ZIP, the
  `NUXT_OPENAI_APPS_CHALLENGE` token route, paste-ready listing text, the
  reviewer account rules, and the owner checklist
- `docs/agent-readiness.md` - How besidka.com answers AI agents
  (isitagentready.com: Level 1, score 20, before 2026-10-29; Level 4 in
  production since that day): the check-by-check
  table (robots, sitemap, Link headers, Content Signals, markdown negotiation
  and `/raw/*.md` twins, API catalog, MCP Server Card, Agent Skills v0.2.0
  index, WebMCP, ARD catalog, Poppy), the OAuth authorization server metadata,
  protected resource metadata and `/auth.md` (why `agent_auth` is not
  published and `/auth.md` says agentic registration is unsupported), the
  checks deliberately not done (A2A, Web Bot Auth, commerce), the level rules,
  how `nuxt-llms` and `nuxt-agent-discovery` are wired (the
  empty landing twin, the content-path 301s, the skills sha256 digest and its
  module-internal dependencies, the prerender guard), the ownership boundary
  for a future `/docs` and `/blog` split, and the owner runbook (the WAF
  `.well-known` allowlist and `/mcp` plus `/raw/` in the rate-limit rule, both
  applied 2026-10-29; steps 1b and 1c, the OAuth discovery paths and the MCP
  Registry and ChatGPT verification files, both applied; the Anthropic egress range against the per-IP limit; the optional
  WebMCP origin-trial token; DNSSEC and the DNS-AID records per draft -02)
- `docs/ai-search-for-agents.md` - Cloudflare Search for Agents (BES-491),
  tried and turned off on 2026-11-29 by owner decision because Cloudflare
  offers no hard spend cap for AI Search (an alert is not a cap): what the
  zone switch `search_for_agents` did, the one-night measurement (11 to 13
  outside searches, none from AI agents) and the analytics SQL query behind
  it, why no available limit capped `/.well-known/search`, the state left
  behind (switch off, instance kept for the owner to decide, public endpoint
  with every path off, the closed decision to never enable
  `/chat/completions`, the WAF revert in `docs/agent-readiness.md` step 1d),
  and the revisit condition: Cloudflare adds a hard spend cap
- `docs/pnpm-to-bun-evaluation.md` - Why the project stays on pnpm: the CI
  trial (#489) and local benchmarks measured no speed gain, because every
  tool runs on Node under both package managers; warm Bun install ~= pnpm,
  cold is slower (cache save); Dependabot has no security updates for `bun`;
  the Bun >=1.4 floor (nested `fontless>esbuild` override, Workers Builds
  defaults to 1.2.15); the migration friction list (`bunfig.toml` release
  age, `trustedDependencies`, missing `NODE_PATH` in bin shims, hardcoded
  `pnpm` call sites); and the criteria for revisiting the decision
- `docs/dependency-holds.md` - Packages deliberately kept below their newest
  release (nuxt-studio, vue-router, @nuxtjs/color-mode, vitest, stylistic,
  nuxt-email-renderer, @vite-pwa/nuxt, typescript, @types/node): the
  version held, the version blocked, the concrete error or upstream issue, what
  unblocks each, the matching `ignore` entries in `.github/dependabot.yml`, and
  the rule to remove the ignore entry in the same PR that does the upgrade
- `docs/auth-dependency-policy.md` - Sign-in critical dependencies (BES-490,
  after the BES-489 incident of 2026-11-21 to 2026-11-28, when a hand-made
  batch that bumped Nuxt 4.6.4 and `better-auth` together broke Google and
  GitHub sign-in behind a green CI): which packages are critical (the Better
  Auth family, the request layer `nuxt`, `nitropack`, `h3`, and `wrangler`),
  the rule that they never share a PR with unrelated packages, the evidence a
  PR must show (the auth test suite and a manual Google, GitHub and email
  sign-in on the PR preview), how a hand-made batch splits, and the matching
  `better-auth` and `request-layer` groups with `exclude-patterns` in
  `.github/dependabot.yml`
- `docs/security-audit-2026-10.md` - The 2026-10-24 security-audit skill run
  (source-only, standard profile, 21 leads + 2 rejected): the table of fixes
  (Better Auth rate limit and reset revocation, MDC directive-prop stripping,
  evlog client-ingest confinement, upload and chat input caps, push limits,
  Studio guard middleware, preview artifact path), how each owner action was
  resolved (Studio secrets, org Dependabot secrets kept behind #498, the
  single Free-plan rate-limit slot now used for API paths instead of the
  leaked-credential rule, `preview_urls` left on), open policy questions, the
  deliberately unfixed leads, and the `NODE_ENV`-unset-in-Worker lesson

### Tech Stack

- **Framework**: Nuxt 4 with Nitro server preset for Cloudflare Workers
- **Database**: Cloudflare D1 (SQLite) via Drizzle ORM
- **Storage**: Cloudflare KV for caching, R2 for file storage
- **Auth**: Better Auth with email/password, Google, GitHub OAuth
- **AI**: Vercel AI SDK with resumable streams
- **UI**: Tailwind CSS v4 + DaisyUI v5 (see [DaisyUI Reference](#daisyui-reference))
- **Landing CMS**: Nuxt Content v3 (isolated `CONTENT_DB` D1) + Nuxt Studio
- **SEO**: `@nuxtjs/robots` + `@nuxtjs/sitemap` (auto-generated `/robots.txt`
  and `/sitemap.xml`; see [SEO and canonical host](#seo-and-canonical-host))

### SEO and canonical host

- **Canonical host is the bare apex `besidka.com`.** A Cloudflare redirect rule
  sends `www.besidka.com` to the apex (`besidka.com`), so all crawler-facing
  URLs must use the apex to match the post-redirect host. Pointing them at
  `www` would advertise URLs that immediately 301, splitting SEO signals.
- `robots.txt` and `sitemap.xml` are **auto-generated** by `@nuxtjs/robots` and
  `@nuxtjs/sitemap` — there is NO static `public/robots.txt` (it was removed; a
  static file would conflict with the module-owned route). Edit the `robots`
  (disallow) and `sitemap` (exclude) keys in `nuxt.config.ts` instead.
  - `@nuxtjs/robots` also merges a `public/_robots.txt` if present — do NOT
    create one; it silently overrides the config (this resurrected a stale `www`
    sitemap line and a dead `/projects/` rule during setup).
- The canonical URL comes from `site.url` in `nuxt.config.ts`, which defaults to
  `https://besidka.com` and is overridden at runtime by
  `NUXT_PUBLIC_BASE_URL`. **Set `NUXT_PUBLIC_BASE_URL=https://besidka.com`
  in the production Worker env** so sitemap/robots/canonical all resolve to the
  apex.
- Robots indexing is blocked in dev (the module's default); verify production
  rules locally with `curl 'http://localhost:3000/robots.txt?mockProductionEnv'`.
- Studio OAuth callback URL must also use the apex host
  (`https://besidka.com/__nuxt_studio/auth/github`).
- **Canonical and `og:url` are derived per route in `app/app.vue`** from
  `useRoute()` — a single source of truth that every page inherits. Do NOT add a
  per-page `canonical` or `ogUrl`; the global one is already correct and a second
  tag risks a duplicate. `new URL()` normalizes `/` to a trailing slash so the
  canonical matches the `<loc>` the sitemap emits.
- Indexable: `/`, `/byok`, `/memory`, `/privacy-policy`, `/terms-of-use`,
  `/cookie-policy`, `/guides/<slug>` (public key guides from
  `content/key-guides/*.md`, `keyGuides` collection with
  `source.prefix: '/guides'`, route `app/pages/guides/[slug].vue`), and
  `/shared/<publicId>` when that share's `indexable` flag is set. Everything
  else is `noindex, nofollow`. `/byok` is the first `guides` collection page
  (`content/guides/`) and `/memory` the second; new explainer routes go there
  and the two-or-three-route cap in `docs/seo.md` still applies to them (one
  slot left). Key guides are one templated page
  type the owner exempted from that cap on 2026-10-20 (see `docs/seo.md`).
  `/api/`, `/chats/`, `/files/`, `/profile/`, `/_studio`, `/__nuxt_studio` and
  `/__nuxt_content/` are also disallowed in robots.
- **`/signin`, `/signup` and `/reset-password` are `noindex` but deliberately
  NOT in `robots.disallow`.** A disallowed URL is never fetched, so its
  `noindex` is never read — yet the bare URL can still be indexed without
  content, and crawlers reach these (hero CTA → `/signup`, `/signin` →
  `/reset-password`). Re-adding them to `robots.disallow` silently re-breaks it.
  `/new-password` is the exception and stays disallowed: it is only reachable
  via a tokened email link, so there is no discovery to prevent, and this keeps
  token-bearing URLs away from crawlers and prefetchers.
- Shared chats are **not** in the sitemap, by decision — see `docs/seo.md`.
- Landing structured data is one hand-rolled `@graph` in
  `app/utils/landing-jsonld.ts` (`Organization` + `WebSite` +
  `SoftwareApplication` + `FAQPage`, linked by `@id`). `alternateName` carries
  `Бесідка`/`Besidka AI` to disambiguate the brand from unrelated entities that
  own the same word; keep it in sync with the `#about-the-name` landing section
  (deliberately a section and not an FAQ entry — see `docs/seo.md`).
- Full audit, brand-entity strategy, the rejected options (`nuxt-og-image`,
  `nuxt-schema-org`, `/uk`, sitemap `lastmod`) and the off-page
  checklist live in `docs/seo.md`. Read it before changing SEO behavior.
- `/llms.txt` ships (`nuxt-llms`, `prerender: false`). Agent discovery lives in
  `docs/agent-readiness.md`: this app owns every `/.well-known/*` file and
  `/auth.md`. The production WAF rule "URL attackers" allows only an explicit
  list of `.well-known` paths (applied 2026-10-29), so a new discovery file
  needs that list extended (runbook step 1; the OAuth metadata paths are
  step 1b, the registry and ChatGPT verification files step 1c). The MCP server is `/mcp`: public read-only tools plus per-user
  tools behind OAuth 2.1 (see the same doc); the repo's `.mcp.json` connects
  Claude Code to it as `besidka`.

### Key Patterns

**Shared types import**: Always use the `#shared` alias for importing types and utilities from the `shared/` directory. Never use relative imports.
  ```typescript
  // Correct - use #shared alias
  import type { User } from '#shared/types/auth.d'
  import type { Chat } from '#shared/types/chats.d'
  import type { Providers, Provider, Model } from '#shared/types/providers.d'
  import { getModel } from '#shared/utils/model'

  // Wrong - relative imports
  import type { User } from '../../shared/types/auth.d'
  import { getModel } from '../shared/utils/model'
  ```

**Server utilities auto-import**: Functions in `server/utils/` are auto-imported. Key utilities:
- `useDb()` - Get Drizzle D1 database instance
- `useKV()` - Get Cloudflare KV instance
- `useServerAuth()` - Get Better Auth instance
- `useUserSession()` - Get current user session

**Server utility imports**: When a server utility is not auto-imported (e.g., nested helpers), use the `~~/` alias. Never use relative imports in server code.
  ```typescript
  // Correct - use ~~ alias
  import { getReasoningStepsCount } from '~~/server/utils/chats/test/steps-count'

  // Wrong - relative imports
  import { getReasoningStepsCount } from './utils'
  import { getReasoningStepsCount } from '../../utils/chats/test/steps-count'
  ```

**🚨 Nuxt and Nitro APIs: follow the docs for the next targeted version (mandatory)**:
This rule is mandatory for every server and SSR change. The project builds on
Nuxt 4 with Nitro v2 and h3 v1, but `future.compatibilityVersion: 5` in
`nuxt.config.ts` targets Nuxt 5, which runs on Nitro v3 and h3 v2.

- Before you use a server or SSR API, check the official Nuxt docs (the
  `nuxt` MCP server in `.mcp.json`, or nuxt.com/docs) and the Nitro and h3
  docs. Do not write an API from memory: h3 v1 examples are everywhere and
  are often the old form.
- When two APIs work today, use the one the docs give for the next targeted
  version (now Nuxt 5, Nitro v3, h3 v2). An API that h3 v2 marks
  `@deprecated`, or that works only through `nitroLegacy`, is the wrong
  choice for new code.
- Import handlers and helpers from `nuxt/server` (see
  `docs/nuxt-server-imports.md`). A helper that `nuxt/server` does not export
  comes from h3 or `nitropack` and pins the code to that runtime: prefer the
  web-standard property of the event instead.
- Response headers: `event.res.headers.set()`, `.append()`, `.get()` and
  `.delete()` (a standard `Headers` object), or `applyResponseHeaders(event,
  headers)` from `~~/server/utils/http/apply-response-headers` for several.
  Never h3's `setHeader`, `setResponseHeader`, `setResponseHeaders`,
  `appendResponseHeader`, `getResponseHeader` or `event.node.res` in new
  code: h3 v2 deprecates them, and the Nuxt upgrade guide maps each one to
  `event.res.headers`. In pages, components and app plugins use
  `useResponseHeader(name)`, not h3 helpers on `useRequestEvent()`.
- Request headers: `getRequestHeader(event, name)` from `nuxt/server`, or
  `event.req.headers.get(name)`. Status: `setResponseStatus` from
  `nuxt/server`, or `event.res.status`.
- If the docs and the code you are copying disagree, follow the docs and say
  so in the PR. When the docs leave the choice open, ask the owner.

Why: on 2026-12-13 a review questioned `event.res.headers.set('Retry-After',
...)` in #1332 against the h3 v1 `setHeader(event, ...)`. The Nuxt docs
("Server Imports", "The Event", and the 4.x upgrade guide, "Differences From
h3 v1") confirm `event.res.headers` is the correct form for Nuxt 5 (BES-591).

**Database schema**: Defined in `server/db/schemas/*.ts`, exported from `server/db/schema.ts`. Uses snake_case column naming.

**API routes**: Located in `server/api/v1/`. Chat endpoints stream AI responses.
Never put `debug`, `login`, `.key`, `uploads`, `php`, `aws` or an unlisted
`.well-known` in a route path: the production zone WAF rule "URL attackers"
answers 403 before the app sees the request (a Cloudflare HTML block page, and
preview hosts do not show it). `tests/unit/server/routes/waf-blocked-paths.spec.ts`
fails on such a path; see `docs/agent-readiness.md`, owner runbook step 1.

**API route file layout (consistency rule)**: When a resource has more than one
route (a base route plus sub-actions), group them all under a directory named
after the resource and use `index.<method>.ts` for the base route — do NOT mix a
flat `resource.<method>.ts` file with a `resource/subaction.<method>.ts`
subdirectory. Pick the directory form as soon as a second route appears.
  ```
  # Correct — everything for the resource lives in one dir
  server/api/v1/chats/[slug]/share/index.get.ts     # GET  /chats/:slug/share
  server/api/v1/chats/[slug]/share/index.post.ts    # POST /chats/:slug/share
  server/api/v1/chats/[slug]/share/revoke.post.ts   # POST /chats/:slug/share/revoke

  # Wrong — flat files alongside a same-named subdirectory
  server/api/v1/chats/[slug]/share.get.ts
  server/api/v1/chats/[slug]/share.post.ts
  server/api/v1/chats/[slug]/share/revoke.post.ts
  ```
  Nitro routes `share/index.get.ts` and `share.get.ts` to the same URL, so
  moving between the two forms never changes the route — prefer the directory
  form for consistency.

**Composables**: Frontend state/logic in `app/composables/`. The `useChat()` composable manages chat state with AI SDK.

**Profile pages navigation**: every new top-level page under
`app/pages/profile/` gets three entries:
- a tab in the `tabs` array of `app/layouts/profile.vue`;
- a quick-access row in the Settings group of the search popup
  (`app/components/Search/Modal.client.vue`), with the same icon and label as
  the tab, and its id added to `tests/unit/components/Search/Modal.spec.ts`;
- nothing in the sidebar user dropdown (`app/components/Sidebar/AuthCta.vue`)
  by default. That dropdown holds only the most important pages (Security and
  API Keys); add to it only when the owner asks. On chat pages, where slot 5
  of the pill is the Chat context button instead of "⋯", Pin sidebar and
  Cookie settings are reached through the search popup's Interface group
  (`docs/chats/context-panel.md`).

The profile tabs show every label only from `lg`. Below that, only the active
tab shows its label and the rest show icons, so a sixth tab still fits.
Re-check the tab row at 768 to 1024px when you add one.

**Environment**: Runtime config in `nuxt.config.ts`. Secrets go in `.dev.vars` (gitignored), with example in `.dev.vars.example`.

### Cloudflare Bindings

Configured in `wrangler.jsonc`:
- `DB` - D1 database binding
- `KV` - KV namespace binding
- `DATA_BUCKET` - R2 storage bucket
- `IMAGES` - Cloudflare Images binding
- `DOC_RENDERER` - Service binding (RPC `DocRenderer` entrypoint) to the
  document renderer Worker; missing binding means 503 and the `documents`
  features off (see `docs/chats/documents-renderer-worker.md`)

**Binding access patterns**:
```ts
// @ts-ignore
import { env } from 'cloudflare:workers'
```

- For D1 and KV: use `const { KV } = env`
- For R2: use `const { DATA_BUCKET } = env` 

This is intentional and correct, do NOT change to `event.context.cloudflare.env`

**Simultaneous connection limit**: Workers can only have **6 simultaneous connections** to external services (R2, KV, fetch). Operations beyond 6 are queued. If queued operations wait too long, the Worker hangs with "script will never generate a response" error.

```typescript
// Wrong - spawns many parallel connections, causes hang with 7+ files
await Promise.allSettled(
  keys.map(async (key) => {
    await storage.delete(key)  // Each is a separate connection
  }),
)

// Correct - R2 supports batch delete (single connection)
await storage.delete(keys)

// Correct - sequential operations for KV (no batch delete API)
for (const key of keys) {
  await kv.delete(key)
}
```

**Async context in parallel execution**: When using `Promise.all`/`Promise.allSettled`, always capture binding references before entering parallel loops to avoid async context loss:
```typescript
// Correct - capture before parallel execution
const storage = useFileStorage()

// Wrong - useFileStorage() calls useEvent() inside parallel callback
await Promise.allSettled(
  keys.map(async (key) => {
    await useFileStorage().delete(key)  // May hang in production
  }),
)
```

**Async context default usage**: Inside a normal request lifecycle, prefer
`useEvent()`/auto-imported composables directly and avoid threading `event`
through utility function signatures. Pass or capture explicit references only
in risky async fan-out contexts (parallel callbacks, timers, detached jobs).

**D1/SQLite bound parameter limit**: D1 limits ~100 bound parameters per SQL statement. Multi-row `INSERT ... VALUES` (Drizzle `.values([...])` with array) binds all rows in one statement. Use `db.batch()` to send individual INSERTs in a single HTTP round-trip instead:

```typescript
// Wrong - array insert may exceed ~100 param limit with many rows
// Also breaks Drizzle custom types (publicId) by including id=null
await db.insert(schema.messages).values(
  messages.map(message => ({ chatId, ...message })),
)

// Correct - db.batch() sends separate statements in one call
await db.batch(
  messages.map((message) => {
    return db.insert(schema.messages).values({
      chatId,
      ...message,
    })
  }),
)
```

**DELETE requests with body**: Per RFC 9110, DELETE request bodies have "no generally defined semantics" and Cloudflare's edge network may strip them. Use POST for bulk operations requiring a body:
```typescript
// Wrong - body may be stripped by edge network
$fetch('/api/v1/files/delete/bulk', { method: 'DELETE', body: { ids } })

// Correct - POST preserves body
$fetch('/api/v1/files/delete/bulk', { method: 'POST', body: { ids } })
```

### Async Context and Connection Guidance

#### Default Rule

- In normal request flow, use `useEvent()`/auto-imported utilities directly.
- Do not thread `event` through utility signatures unless needed.

#### Background Runtime Rule

- In infra utilities that may run outside request handlers (`db`, `kv`,
  `storage`, shared `utils`), do not call `useEvent()`.
- For runtime config in such utilities, use `useRuntimeConfig()` directly.
- Scheduled/queue/background paths must rely on bindings + runtime config, not
  request context.

#### Explicit Capture Rule

- Capture bindings or context explicitly only in risky fan-out contexts:
  - `Promise.all` / `Promise.allSettled` loops,
  - delayed callbacks/timers,
  - detached/background async jobs.

#### Connection Saturation Rule

- Prefer sequential operations for per-item R2/KV calls.
- Use batch APIs when available (for example, R2 batch delete where applicable).
- Never cache an unsettled promise across requests on Workers: a promise
  that waits on I/O belongs to the request that started it and never settles
  once that request ends. Cache only the settled value, and let each request
  await its own init until one is ready (see `docs/auth-security.md`, "Auth
  instance init on Workers").

## File Management

Files are stored in Cloudflare R2 with metadata in D1. Key components:

**API Endpoints** (`server/api/v1/files/`):
- `GET /` - List files with pagination and search
- `DELETE /[id]` - Delete single file
- `PATCH /[id]/name` - Rename file
- `POST /delete/bulk` - Bulk delete files (uses POST because DELETE with body is unreliable per RFC 9110)

**Composables**:
- `useFileManager()` - File browser state (files, selection, search, pagination)
- `useChatFiles()` - Chat attachment handling with upload progress

**UI Components** (`app/components/ChatInput/Files/`):
- `Modal.client.vue` - File manager modal with tabs
- `Modal/Select.client.vue` - Browse/select existing files
- `Modal/Upload.client.vue` - Upload new files
- `Trigger.vue` - Modal trigger button
- `DropZone.client.vue` - Drag-drop upload zone

**Patterns**:
- For GET data needed during component setup/mount, use `useFetch` or
  `useLazyFetch` (prefer `useLazyFetch` when navigation must not block).
- Use `$fetch` for mutation requests and imperative user-triggered actions.
- Use `$fetch` with `query` option, not query strings in URLs:
  ```typescript
  // Correct for imperative/user-triggered fetches
  $fetch('/api/v1/files', { query: { offset, limit } })
  // Wrong - causes Vue Router warnings
  $fetch(`/api/v1/files?offset=${offset}&limit=${limit}`)
  ```
- Delayed loading indicators (300ms threshold) prevent visual jumps on fast responses
- Sticky header/footer in modals: use `shrink-0` for fixed areas, `flex-1 min-h-0 overflow-y-auto` for scrollable content
- Client-only components (modals, interactive widgets):
  - Use `.client.vue` suffix for components that should only render on client
  - Use `<Lazy` prefix when referencing them in templates (e.g., `<LazyChatInputFilesModal>`)
  - Wrap in `<ClientOnly>` when a skeleton fallback improves UX
- Skeleton loading:
  - Use `skeleton` alone for text or logo elements
  - Use `skeleton skeleton--default` for box or line areas
  - Ensures consistent appearance across light/dark themes

## Code Style

- Use American English spelling in all UI copy, code, docs and commit messages (license, color, behavior, canceled). Never mix British and American spellings.
- ESLint with `@stylistic` plugin enforces 2-space indentation, no semicolons, single quotes
- Max line length: 80 characters (imports, URLs, strings exempt)
- Textareas get the box radius globally from `main.css` (`:where(.textarea)`), because the theme's `--radius-field: 2rem` would make them pills; do not add `rounded-*` to a `.textarea` to undo the pill shape.
- Box tabs (`tabs tabs-box`) get a pill radius globally from `main.css` (`:where(.tabs-box)`): daisyUI derives the box radius from `--tab-height`, which is wrong when a tab is taller (`min-h-11` touch targets), so the rule lets the browser clamp the radius to half the real box height. Keep every `tabs-box` on one row (`flex-nowrap` when it can overflow) and do not set a `rounded-*` on it to fix the curve.
- A new scrolled list of selectable rows (a picker, a panel list, any `max-h-* overflow-y-auto` list of buttons or links), and an old one you change, uses the `scroll-list` utility from `main.css` instead of its own `overflow-y-auto`/padding mix: it keeps row highlights and focus rings off the edges and fades the bottom while more rows remain. Rows inside it use `rounded-box`, never the `rounded-field` pill. The fade is a mask, so the frame (`border`, `bg-*`, `shadow-*`, `rounded-*`) goes on a wrapper (`flex min-h-0 flex-col overflow-hidden rounded-box border`) and the list inside it gets `scroll-list min-h-0 flex-1`. Never pull the list out with a negative margin (`-mx-1`) to align its rows with a heading: inside a scroll container Chrome adds the end padding after the list's edge and the container scrolls sideways. Inset the heading and any row outside the list by the same `p-1` wrapper instead, so text and hover backgrounds line up. The tools menu and the model picker keep their own padding and fade for now. Do not invent per-component padding hacks (BES-558).
- Never use the native `title` attribute for a hint or tooltip. Use `v-tooltip` (`app/utils/tooltip-directive.ts`) on any element, the `title` prop of `UiButton`, or the daisyUI `tooltip` class, so every hint has the project's daisyUI look and works in modals. `title` stays only on an `<iframe>`. An icon-only control still needs its `aria-label`. See `docs/ui/tooltips.md` (BES-580).
- **Touch targets: every small button has a 48x48 tap area (owner rule, hard).** A button smaller than the default (`btn-xs`, `btn-sm`, `size="xs"` or `size="sm"` on `UiButton`/`UiCountdownButton`, any icon-only or circle button under 48 px) MUST carry the `hitslop` utility from `main.css`, which centers a 48x48 invisible area on it. No exceptions for "it is only a menu" or "it was copied from a sibling without it": fix the sibling too when you touch it. Rows stacked tighter than 48 px (menu items, list actions) cannot share overlapping slop, so they get `pointer-coarse:min-h-12` instead (48 px tall on touch screens). Neighboring slops must not overlap: keep at least `gap-3` between small icon buttons or raise them on touch. `tests/unit/scripts/small-button-hitslop.spec.ts` fails when any `.vue` file gains a small button without either class (older files are in a baseline that may only go down: `node scripts/small-button-hitslop.mjs`). Every UI thread and every reviewer checks this in the diff and on the 390 px screenshots. See `docs/ui/touch-targets.md`.
- **Remove versus Delete (owner rule).** "Remove" is only for what can come back (taken out of a place, data kept or restorable); "Delete" is only for what is gone for good. Pick the word from what the code really does and use it everywhere for that action: button text, tooltips, `aria-label`, toasts, function and route names, Besidka tools and MCP tools (`deletePhoto`, `delete_profile_photo`). Every button that starts a Remove or Delete action uses `UiCountdownButton` (`app/components/ui/CountdownButton.vue`): a 5-second countdown, cancel by pressing the same focused button again or Esc, instead of an "Are you sure?" dialog. Move an older `useConfirm()` delete or remove button to it when you next change its component. See `docs/ui/remove-vs-delete.md` (BES-590).
- When line length limit requires breaking single-line statements, use explicit braces:
  ```typescript
  // Correct - explicit braces when breaking lines
  if (condition) {
    return value
  }

  files.map((file, index) => {
    return file.name
  })

  files.findIndex((file) => {
    return file.storageKey === storageKey
  })

  // Wrong - implicit returns broken across lines
  if (condition)
    return value

  files.map((file, index) =>
    file.name)

  files.findIndex(file =>
    file.storageKey === storageKey)
  ```
- Use American English spelling in all UI copy, code, docs and commit messages (license, color, behavior, canceled).
- Remove unused variables entirely instead of prefixing with `_`. For function parameters, omit them from the signature:
  ```typescript
  // Correct - omit unused parameter
  export default defineEventHandler(async () => {

  // Wrong - underscore prefix
  export default defineEventHandler(async (_event) => {
  ```
  Use `_` prefix only when the parameter cannot be omitted (e.g., it precedes a used parameter):
  ```typescript
  // Correct - _ prefix needed to reach second parameter
  files.map((_file, index) => index)
  ```
- **Never remove `console.log`, `debugger` statements, or commented-out code without explicit confirmation from the user.** If you think something should be removed, ask first.
- Do not add inline comments within functions unless explicitly requested. For large functions (80+ lines), a JSDoc-style comment above the function is acceptable
- Strictly follow this code style guide; when asked to refactor, apply it across the entire requested scope.
- Use descriptive variable names, avoid abbreviations:
  ```typescript
  // Correct
  files.map((file, index) => ...)

  // Wrong
  files.map((f, i) => ...)
  ```
  When a descriptive name conflicts with an outer scope variable, use a shorter form:
  ```typescript
  const file = getFile()
  files.map((f, index) => f.id === file.id)
  ```
- Be consistent with index naming - prefer `index` over `i` or `idx`. For nested loops, use logical prefixes:
  ```typescript
  rows.forEach((row, rowIndex) => {
    row.columns.forEach((column, columnIndex) => ...)
  })
  ```
- Add types explicitly for reactive variables where not inferred. Primitives should use `shallowRef`:
  ```typescript
  // Correct
  const isOpen = shallowRef<boolean>(false)
  const count = shallowRef<number>(0)
  const name = shallowRef<string>('')

  // Wrong
  const isOpen = ref(false)
  const count = ref(0)
  const name = shallowRef('')
  ```
- For `async` functions, use `try/catch` for error handling instead of `.then().catch()` chaining.
- For `try/catch` use `catch (exception) {}` instead of `catch (e) {}` or `catch (error) {}` for clarity.
- **NEVER use `console.log()` or `console.error()` in server code.** Use evlog instead (see [Logging](#logging) section below).
- Use `throw createError()` from evlog instead of `throw new Error()` for HTTP errors with structured context:
  ```typescript
  import { createError } from 'evlog'

  throw createError({
    message: 'Payment failed',           // User-facing message
    status: 402,                         // HTTP status code
    why: 'Card declined by issuer',      // Technical reason
    fix: 'Try a different card',         // Actionable solution
  })
  ```
- In frontend code, use `exception.message` for error titles, not `exception.statusMessage`.
- Add an empty line after variable declarations and before return statements:
  ```typescript
  // Correct
  function processData(items: Item[]) {
    const filtered = items.filter(item => item.active)
    const sorted = filtered.sort((a, b) => a.name.localeCompare(b.name))

    doSomething(sorted)

    return sorted
  }

  // Wrong
  function processData(items: Item[]) {
    const filtered = items.filter(item => item.active)
    const sorted = filtered.sort((a, b) => a.name.localeCompare(b.name))
    doSomething(sorted)
    return sorted
  }
  ```
- When returning from a block after a `catch`, add a blank line before
  the `return` for readability:
  ```typescript
  // Correct
  try {
    await cache.get(key)
  } catch (exception) {
    logger.set()

    return null
  }

  // Wrong
  try {
    await cache.get(key)
  } catch (exception) {
    logger.set()
    return null
  }
  ```
- Do not use `void` before calling functions. Call the function directly.
- Use early exit (guard clauses) to avoid deep nesting:
  ```typescript
  // Correct
  function handleSubmit(data: FormData) {
    if (!data.isValid) {
      return
    }

    processData(data)
  }

  // Wrong
  function handleSubmit(data: FormData) {
    if (data.isValid) {
      processData(data)
    }
  }
  ```

## Reviews

- When `/review` is requested, include style preferences from this file
  in the review analysis.

### Vue/Nuxt Patterns

- Use async functions with `await nextTick()` instead of callback style:
  ```typescript
  // Correct
  async function handleClick() {
    await nextTick()
    doSomething()
  }

  // Wrong
  function handleClick() {
    nextTick(() => {
      doSomething()
    })
  }
  ```
- Use `shallowRef()` for primitives instead of `ref()` for better performance
- Rely on Nuxt auto-imports; avoid explicit imports unless required to resolve errors
- For GET requests on component setup/mount, use `useFetch`/`useLazyFetch`
  instead of custom `$fetch` calls in `onMounted`.
- Always `await` data-fetching composables (`useFetch`, `useLazyFetch`,
  `useAsyncData`, `useLazyAsyncData`) when calling them directly in
  `<script setup>` or page/component code. However, **do not `await` them
  inside wrapper composables** — this causes unexpected behavior. See
  [Nuxt docs](https://nuxt.com/docs/api/composables/use-async-data).
- For `$fetch`/`useFetch`/`useLazyFetch`/`useAsyncData`/`useLazyAsyncData`,
  prefer Nuxt/Nitro route-type inference.
- Do not add explicit generic response types for those APIs by default
  (for example, avoid `$fetch<Foo>()` and `useFetch<Foo>()`).
- Add explicit response generics only when typecheck cannot be solved with
  inferred route types, and keep that exception minimal and local.
- Custom runtime hooks: declare types in `app/types/runtime-hooks.d.ts`, not in `index.d.ts`
- Nuxt hooks registered via `nuxtApp.hook()` do not require cleanup in `onUnmounted`
- Runtime DOM selectors must not use `data-testid`. Reserve `data-testid` for
  tests only; use explicit JS hook classes (`js-*`) for runtime queries:
  ```vue
  <!-- Good -->
  <dialog class="js-files-modal modal modal-bottom sm:modal-middle" />
  ```
  ```typescript
  // Good
  const isFilesModalOpen = !!document.querySelector(
    'dialog.js-files-modal[open]',
  )
  ```
  ```vue
  <!-- Bad -->
  <dialog
    data-testid="files-modal"
    class="modal modal-bottom sm:modal-middle"
  />
  ```
  ```typescript
  // Bad
  const isFilesModalOpen = !!document.querySelector(
    'dialog[data-testid="files-modal"][open]',
  )
  ```
- Tests must prefer `data-testid` selectors and must not rely on `js-*` hook
  classes when a test id is available.
- If an element needs both runtime JS querying and test automation querying,
  include both selectors on the element (`js-*` class + `data-testid`) and keep
  usage separated:
  runtime code uses `js-*`, tests use `data-testid`.
- Test file naming must mirror the source file path and filename casing for
  unit tests covering `app/components`, `app/composables`, and `app/pages`.
  Examples:
  - `app/components/History/ActionsDropdown.vue` ->
    `tests/unit/components/History/ActionsDropdown.spec.ts`
  - `app/composables/history.ts` ->
    `tests/unit/composables/history.spec.ts`
  - `app/pages/chats/new.vue` ->
    `tests/unit/pages/chats/new.spec.ts`
- Do not convert PascalCase component filenames to dash-case in unit test
  filenames. Keep the original component name to preserve grep/discoverability.
- For integration and e2e tests, existing suite conventions may be kept unless
  the task explicitly requires renaming them.
- When editing large components (100+ lines), check for existing composable declarations before adding new ones (e.g., `useNuxtApp()`, `useRoute()`, `useRouter()`). Search the entire `<script setup>` block to avoid duplicate declarations that cause "Cannot redeclare block-scoped variable" errors

### Watchers

**Choosing the right watcher:**
- Use `watch()` when you need access to **old and new values**, or when watching a specific source explicitly
- Use `watchEffect()` or `watchPostEffect()` when you need side effects that depend on **multiple reactive dependencies** - they auto-track all accessed refs
- In `.client.vue` components or those wrapped in `<ClientOnly>`, use `flush: 'post'` to ensure DOM is updated before callback runs:
  ```typescript
  watch(source, callback, { flush: 'post' })
  watchPostEffect(() => { /* DOM is ready */ })
  ```

**Cleanup with `onCleanup`**: Use the `onCleanup` callback (third argument) to cancel stale async operations. This runs before the next callback execution and when the watcher stops:
```typescript
watch(id, (newId, _oldId, onCleanup) => {
  const controller = new AbortController()
  fetch(`/api/${newId}`, { signal: controller.signal })
  onCleanup(() => controller.abort())
})

watchEffect((onCleanup) => {
  const controller = new AbortController()
  fetch(`/api/${id.value}`, { signal: controller.signal })
  onCleanup(() => controller.abort())
})
```

**Performance considerations:**
- Avoid `deep: true` on large objects - traverses all nested properties
- Prefer getter functions over reactive objects: `watch(() => obj.prop, cb)` instead of `watch(obj, cb, { deep: true })`
- Never use `flush: 'sync'` unless absolutely necessary (cache invalidation) - triggers on every mutation without batching

## Logging

**IMPORTANT: Never use `console.log()` or `console.error()` in server code.** Use evlog for structured logging and error handling.

This project uses [evlog](https://evlog.dev) for structured logging with wide events. See `.agents/skills/evlog/` for detailed patterns and examples.

### Server-Side Logging

**Wide Events** - Use `useLogger(event)` to accumulate request context that auto-emits at request end:

```typescript
// server/api/checkout.post.ts
import { useLogger, createError } from 'evlog'

export default defineEventHandler(async (event) => {
  const logger = useLogger(event)  // Auto-created, auto-emitted

  // Accumulate context throughout request
  logger.set({ user: { id: user.id, plan: user.plan } })
  logger.set({ cart: { items: 3, total: 9999 } })

  // Non-critical errors (swallowed, logged as context)
  try {
    await cache.set(key, value)
  } catch (exception) {
    logger.set({
      cache: {
        operation: 'write',
        error: exception instanceof Error ? exception.message : String(exception),
      },
    })
  }

  // Critical errors (thrown with structured context)
  throw createError({
    message: 'Payment failed',
    status: 402,
    why: 'Card declined by issuer',
    fix: 'Try a different payment method',
  })

  // logger.emit() called automatically at request end
})
```

**Logger naming and helpers**
- Prefer the variable name `logger` instead of `log`.
- When passing a logger into helper functions, place it last in the
  parameter list so primary inputs come first.

**Reference files:**
- Wide events patterns: `.agents/skills/evlog/references/wide-events.md`
- Structured errors: `.agents/skills/evlog/references/structured-errors.md`

### Frontend Error Handling

**IMPORTANT:** Always use `parseError` from evlog when catching errors from `$fetch`:

```typescript
import { parseError } from 'evlog'

try {
  await $fetch('/api/checkout')
} catch (exception) {
  const parsedException = parseError(exception)

  // parsedException.message - user-facing title (required)
  // parsedException.why - technical reason (optional)
  // parsedException.fix - actionable solution (optional)
  // parsedException.link - documentation URL (optional)
  useErrorMessage(
    parsedException.message || 'Something went wrong',
    parsedException.why,
  )
}
```

**Why `parseError`?** When the server throws `createError()`, it's serialized to an HTTP response. The client needs `parseError()` to extract all structured fields (`message`, `why`, `fix`, `link`) from the error response.

**Pattern for all client-side error handling:**
- Catch as `exception` (unknown type)
- Use `parseError(exception)` to extract structured fields
- Pass `parsedException.message` as title, `parsedException.why` as description
- Never use `parsedException?.data?.message` or `parsedException.statusMessage`

## Automated Checks

**CRITICAL: Pre-completion validation**:
- Before saying "task complete" or finishing any task that modifies `.ts` or `.vue` files, you MUST run:
  ```bash
  pnpm run format && pnpm run typecheck
  ```
- If either command reports errors, fix all issues before completing the task
- Do NOT skip this step - it prevents Stop hook failures and ensures code quality

**Running the checks:**
1. After making changes to `.ts` or `.vue` files, run `pnpm run format && pnpm run typecheck`
2. Review the output for any errors or warnings
3. Fix all reported issues
4. Re-run the checks until they pass without errors
5. Only then mark the task as complete

**Common fixes:**
- `@stylistic/max-len` - Break long lines (max 80 chars, exclude imports/URLs/strings from counting)
- `@stylistic/*` formatting - Run `pnpm run format` to auto-fix
- `no-console` - Warnings only, can be ignored unless explicitly requested to fix
- Type errors - Must be fixed; use proper types, check for missing imports or wrong types
- Unused variables - Prefix with underscore (`_variable`) or remove if truly unused
- For infra utility changes, verify no accidental `useEvent()` usage in
  request-agnostic modules.

**Stop hooks**: These still run after each response as a safety net, but should not be relied upon as the primary validation mechanism.

**Affected test mappings**: CI runs the full suite on every pull request, so an unregistered test still runs there. The mapping in `scripts/test-affected-check.mjs` now drives the pre-push hook (`.husky/pre-push`) and `pnpm run test:affected`, so when writing new test files you MUST still update it to register them — unregistered tests won't run locally when their source files change. Add new test files to existing test groups or create a new group as appropriate.
A new source file (component, composable, util, route) must be added to a pattern in that script in the same change.
Map each file to every suite that covers its behavior, not only its mirror spec. A file that renders inside the chat page or changes its layout or scroll also maps to `tests/e2e/chat/scroll-spacer.spec.ts`, `tests/e2e/chat/composer-overlays-spacer.spec.ts` and `tests/unit/composables/chat-scroll-spacer.spec.ts`; a file that touches tool approvals also maps to the approval suites.
Before finishing, run the script's `getAffectedTests([file])` for each new or changed source file and check that the resolved list contains those suites.
Why: on 2026-11-20 the approval bubble shipped with its own specs registered, but its files did not trigger the scroll spacer suites, and a scroll regression reached production.

## iOS Simulator Testing

When a change touches mobile layout, the on-screen keyboard, bottom sheets,
focus, paste or anything else iOS-specific, verify it in the iOS Simulator
in **both** modes, because they behave differently (viewport, keyboard,
safe areas, toolbars):

1. **Safari**: open the page in Safari.
2. **PWA**: in Safari use Share → Add to Home Screen, then open Besidka from
   the home-screen icon (standalone mode) and repeat the same checks.

Prefer testing a **deployed** build (the PR preview
`https://pr-<n>-besidka.chernenko.workers.dev`), because it is closest to
production. The PWA check is only meaningful there: `pnpm run dev` disables
the PWA module (`devOptions.enabled: false`), so the page has no web app
manifest and iOS opens the home-screen icon as a half-browser web app (title
bar and toolbar) instead of full screen. The owner signs in on the preview;
never type the owner's password.

A local dev server (`pnpm run dev`, the simulator reaches the Mac's
`localhost`) is fine for debugging when you need server logs or fast
iteration, in Safari only. Sign in there with a test account created through
the auth API with the e2e helper's dummy Turnstile token
(`tests/e2e/helpers/auth.ts`). Confirm the final result on the deployed
preview in both Safari and PWA mode: a bug can show in one mode and not the
other.

Show the on-screen keyboard (the simulator hides it while a hardware
keyboard is connected) and focus fields by tapping, the way a user does:
toggling the keyboard on an already focused field does not reproduce real
behavior. Report which build and mode each result came from.

## Commit Messages

Conventional commits with types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, `security`, `legal`, `kludge`

Subject must be sentence-case or lower-case.

## Pull Requests

When a feature thread spawns parallel fix sessions, use the umbrella pattern:
children `--base` the parent branch, get no CI, and the parent builds
everything. For dependent layers use native `gh stack`. A small or unrelated
change is a plain PR. See `docs/stacked-prs.md`. Merges are done by the owner.

## GitHub Actions

**Token usage**: Always use `${{ github.token }}` instead of `${{ secrets.GITHUB_TOKEN }}`:

```yaml
# Correct - recommended syntax
env:
  GH_TOKEN: ${{ github.token }}
  GITHUB_TOKEN: ${{ github.token }}

# Wrong - deprecated syntax
env:
  GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

Both refer to the same automatically-generated token, but `github.token` is GitHub's current recommendation for:
- Clearer semantics (context value, not a user-configured secret)
- Shorter, more readable syntax
- Consistency with official documentation

**Permissions**: Token permissions are controlled by the workflow's `permissions` block, not the syntax used to access it.

## Project security best practices

- Always run snyk_code_scan tool for new first party code that is generated in a Snyk-supported language.
- If any security issues are found based on newly introduced or modified code or dependencies, attempt to fix the issues using the results context from Snyk.
- Rescan the code after fixing the issues to ensure that the issues were fixed and that there are no newly introduced issues.
- Repeat this process until no new issues are found.

## Documentation References

### Nuxt

Before using Nuxt MCP docs, check local Nuxt best-practice guidance in the
skills directory: `.agents/skills/nuxt/SKILL.md`.

When implementing complex features, making architectural decisions, or answering questions about Nuxt best practices, use all the nested MD files in `.agents/skills/nuxt/references/`

**IMPORTANT: Token-efficient usage**

NEVER read MCP resources directly (`resource://nuxt-com/*`) - they consume 70k+ tokens

### DaisyUI

When working with DaisyUI components or answering questions about DaisyUI, fetch the official LLM documentation:

**URL**: https://daisyui.com/llms.txt

This file contains DaisyUI 5 component specifications, class names, theming instructions, and implementation guidelines.
