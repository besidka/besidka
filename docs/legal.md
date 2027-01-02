# Legal pages

The Privacy Policy, Terms of Use and Cookie Policy are Nuxt Content documents in
`content/legal/`, rendered by `app/components/LegalDocument.vue` through three
thin pages under `app/pages/(legal)/`. They are Studio-editable like the landing
page.

Structural facts worth knowing before editing:

- **Three separate documents, deliberately.** Google OAuth verification requires
  a privacy policy on its own URL, and GDPR Art. 7(2) expects consent matters to
  be "clearly distinguishable" from contract terms.
- Slugs are `/privacy-policy`, `/terms-of-use`, `/cookie-policy`. The old
  `/privacy` and `/terms` were indexed, so `nuxt.config.ts` `routeRules` 301s
  them. Keep those redirects.
- **The published contact address is configuration, not content.** The pages
  write it as the MDC component `**:privacy-email-link{}**`, which resolves to
  `app/components/content/PrivacyEmailLink.vue`. That component reads
  `useRuntimeConfig().public.privacyEmail` (from `NUXT_PUBLIC_PRIVACY_EMAIL`,
  which `wrangler.jsonc` sets for the local, production and preview configs) and
  renders a `NuxtLink` to `mailto:<address>` whose text is the address. Keep the
  component form exactly: `**:privacy-email-link{}**`. The markdown twins and
  MCP render it as the plain address.
- **Failure mode: the address vanishes silently.** If the env var is unset or
  empty the component still renders, as a link to `mailto:` with no visible
  text, and nothing errors. Any verification must assert that the address is
  *present* in the rendered page, not merely that the page renders.
- The old `{{ privacyEmail }}` interpolation is gone from the pages.
  `LegalDocument.vue` still passes `:data="{ privacyEmail }"` to
  `ContentRenderer` and still has a comment about `{{ privacyEmail }}`. Both are
  vestigial: nothing in the markdown reads that data any more, so a
  `{{ privacyEmail }}` written in a page would publish literally.
- Frontmatter is **not** rendered through MDC. `description` becomes a meta tag
  and `summary` renders as plain text, so a component there would publish
  literally. Keep the email address out of frontmatter, and keep `summary` and
  `description` double-quoted without inner double quotes: an unquoted `: ` in a
  frontmatter value breaks the YAML (`tests/unit/config/content-frontmatter.spec.ts`
  guards this).
- **The list of account emails is generated, not typed.** The Privacy Policy
  "Email I send you" list is the block component `::account-email-list` (closed
  with `::`), `app/components/content/AccountEmailList.vue`. It imports
  `shared/utils/account-emails.ts` directly, like `PrivacyEmailLink.vue`, and
  renders the same three-item ordered list the policy used to have by hand. The
  registry has one entry per email with its `category` and the exact
  `policyText`; identical texts collapse and first-seen order is kept. The MCP
  `get_page` markdown renders the component through `createPageComponentRenderers`.
  The `/raw/legal/*.md` twins and `Accept: text/markdown` render both
  components through the same renderers (`agent-discovery-page-components`
  plugin, `docs/agent-readiness.md`). A new content component needs a renderer
  in `server/utils/mcp/pages.ts`, or the twins publish it as a literal
  `::name` directive.
  **Failure mode: the list vanishes silently.** A mistyped tag
  (`::account-emails`) renders nothing and nothing errors, so verification must
  assert the rendered text (`tests/unit/content/account-email-list.spec.ts`
  and `tests/unit/components/content/AccountEmailList.spec.ts` do).
- **A new email still needs its `policyText` reviewed in the PR.** The list
  and the date update on their own, but GDPR Art. 13 asks for notice of a new
  purpose or recipient, not only a new date. Read the wording, decide whether
  the email is a new purpose, and update `docs/legal/art30-record.md` if it is.
- **`updatedAt` is derived at build time, and the frontmatter value is the
  floor.** `nuxt.config.ts` hooks `content:file:afterParse` for the `legal`
  collection and sets `updatedAt` to the latest of the frontmatter date, the
  last git commit date of the page file and, for pages that use
  `::account-email-list`, the last git commit date of
  `shared/utils/account-emails.ts`, and, for pages that use
  `::legal-change-history`, the last git commit date of
  `shared/utils/legal-notices.ts` (`config/legal-updated-at.ts`). Any commit to
  a page, typo fixes included, moves its date, so the date means "last
  committed change", not "last substantive change". Raise the frontmatter value
  only to pin a later date than git reports. In a shallow clone git is ignored
  and the frontmatter value is used, because every file would report HEAD's
  date. The CI jobs that run `pnpm run build` (`build` in `production.yml` and
  `preview-build.yml`) therefore check out with `fetch-depth: 0`; a new job that
  builds needs the same. Nuxt Content caches parsed files in `.data/content`
  keyed on the file text, so a local build can keep a stale date after a
  registry-only change; remove `.data/content` to refresh. The legal pages spec
  asserts valid ISO dates, not fixed values.
- **The change history is generated too.** Every page ends its "Changes"
  section with a `### Change history` heading (its auto id is
  `#change-history`, which the notice email links to) and the block component
  `::legal-change-history{document="<slug>"}` (closed with `::`),
  `app/components/content/LegalChangeHistory.vue`. It lists the
  `LEGAL_NOTICES` that include that document, newest first, once their
  `publishedAt` has passed, and says "No material changes have been announced
  yet." when there is none (so a mistyped tag or a wrong `document` value
  cannot fail silently as an empty block). The `document` attribute arrives as
  `props.document`; the renderer in `server/utils/mcp/pages.ts` reads the same
  prop for `/raw/*.md`, `Accept: text/markdown` and MCP `get_page`, and lists
  every notice when the value is not a legal page id. `legal-pages.spec.ts`
  asserts each page parses to exactly one such node whose `document` equals its
  slug.
- `SURFACE_BY_PATH` in `server/utils/landing/client-events.ts` maps page paths
  to analytics surfaces and must track these slugs, or client analytics events
  from a legal page are rejected.
- **The Turnstile Privacy Addendum link is a compliance obligation, not
  a nice-to-have.** Enabling Cloudflare Turnstile (the `captcha` plugin —
  see `docs/auth-security.md`) requires this site's Privacy Policy to
  reference Cloudflare's Turnstile Privacy Addendum
  (https://www.cloudflare.com/en-gb/turnstile-privacy-policy/). It lives
  in the "Who else receives your data" section, right after the
  recipients table. A future edit to that section must keep this link —
  removing it silently breaks the condition Cloudflare attaches to using
  Turnstile at all.

## Consent records

The consent gate (`CURRENT_CONSENT_VERSION = '2026-11-a'` in
`server/utils/legal/consent.ts`) is one gate for every signed-in user (existing,
email, Google, GitHub, passkey). It has two separate unticked boxes: the Terms of
Use with the 18+ confirmation, and the explicit Art. 9(2)(a) consent described
in the Privacy Policy section `#sensitive-information-in-your-chats`.

- **The records live on `user_settings`, not in `CONSENT_DB`.** The nullable
  columns are `terms_accepted_at`, `terms_version`, `age_confirmed_at`,
  `sensitive_content_consent_at`, `sensitive_content_consent_version`,
  `sensitive_content_consent_withdrawn_at` and `provider_transfer_consents`
  (JSON, per provider: `consentedAt`, `withdrawnAt`). The migration is
  `.drizzle/migrations/20261026144709_legal_consent/migration.sql` (additive
  `ALTER TABLE ... ADD`, no rebuild). Withdrawal writes a withdrawal timestamp
  and keeps the earlier ones. The columns go away with the account. Times are
  stored in whole seconds; the code floors `now` before it writes or compares,
  so a withdrawal and a re-consent inside the same second leave a current
  consent.
- **Only the latest grant and withdrawal live in the database.** A re-consent
  overwrites the grant time and version, and a second withdrawal overwrites the
  withdrawal time. The full history (every grant, withdrawal and transfer
  consent, with the version) is in the Axiom wide events under
  `attributes.legalConsent` (`action`, `version`, `provider`). So the proof of
  an earlier grant lasts as long as the Axiom retention of the plan in use;
  that retention is an open placeholder in `docs/legal/dpia.md` section 8.
- **Why not `CONSENT_DB.consent_receipts`.** That table is pseudonymous by design:
  no user id, cookie receipts only. A record that proves what a named user
  agreed to needs the user id, and putting it in `CONSENT_DB` would either break
  that pseudonymity or break the rule that `CONSENT_DB` stays isolated from the
  main database. The earlier plan to reuse it (in
  `docs/legal-memory-sensitive-data.md`) is superseded.
- **The predicate is `server/utils/legal/consent.ts`.** Status is `current` only
  when `sensitive_content_consent_version` **and** `terms_version` both equal
  the effective consent version (`CURRENT_CONSENT_VERSION` capped at the
  owner-approved one), `terms_accepted_at` and `age_confirmed_at` are set,
  and the consent was not withdrawn after it was given. One version string
  therefore gates the Terms acceptance, the age confirmation and the Art. 9
  consent together. `currentLegalConsentCondition()` is the same rule as SQL for
  the background memory passes.
- **Bumping the version re-prompts everyone, once the owner approves it.**
  Change `CURRENT_CONSENT_VERSION` (owner only) when the consent text changes
  in a way that matters (a new purpose, a new kind of recipient). Nothing
  happens until the owner approves the new version in `/admin/legal`; from
  then every user has status `outdated` and must confirm the gate again before
  the next send. The predicates compare with the effective version, the lower
  of the code version and the approved one (see "Owner approval in the admin
  area"). `CURRENT_CONSENT_TEXT_SHA256`, next to the
  version, is a hash of the two consent boxes' wording in
  `app/components/Legal/ConsentModal.client.vue` (the `data-consent-text`
  spans). `tests/unit/server/utils/legal/consent-text-version.spec.ts` fails
  when the wording changes and the hash does not, so a wording change cannot
  ship without a deliberate decision on the version.
- **One version covers chats, project memory and memory.** There is no separate
  memory consent. A `2026-10-a` text was never shipped and nobody consented to
  it, so no record can be in that state.
- **Refusal or withdrawal blocks sending and storing new content.** Owner
  decision, 2026-10-26: the consent covers storing, so content writes are gated
  as well as sends. The server answers 403 with the code
  `LEGAL_CONSENT_REQUIRED` on: chat send and new chat, chat title generation
  (which falls back to a plain title instead), deep research start and
  clarify, file upload and create, project knowledge items (create and
  description edit) and notes (create and edit), project instructions, memory
  entry create and edit, "tell Besidka what to remember" (preview and apply),
  memory import, extract-now, backfill start and step, project memory refresh,
  and chat branch from an own chat or from a share. The extraction and backfill
  sweeps skip such users. Reading, exporting and deleting stay open: the
  knowledge commit (it only removes items and rebuilds the index), item and
  entry delete, memory reset, the share handoff (it sends a push with a link
  and stores nothing) and clearing the legacy about-me text are not gated.
- **Consent is read once per request.** A withdrawal that arrives while an
  answer is streaming does not drop that answer: the assistant message of the
  request already under way, and a deep-research job already started, are
  still saved. The next message is refused. Accepted, owner decision
  2026-10-26; the policy speaks of new messages.
- **Rollout.** When this ships, every existing user has status `missing` until
  they consent. Until then the extraction sweep skips their chats (including
  users who opted in to background extraction), and a backfill that is running
  stalls: the sweep skips it and its step route answers 403. Both resume after
  the user consents.
- **The client shows the dialog for any consent 403.** Every consent refusal
  carries `code: 'LEGAL_CONSENT_REQUIRED'` or `'TRANSFER_CONSENT_REQUIRED'`
  (with `data.provider`). `useLegalConsent().handleConsentError()` reloads the
  consent state and opens the matching dialog. The client cache is keyed by the
  signed-in user and cleared on sign-out.
- **Transfer consents** (Art. 49(1)(a)) for DeepSeek, Moonshot AI and Qwen are
  stored in `provider_transfer_consents` and managed in **Profile → Security →
  Privacy & consent**. Deleting the DeepSeek, Moonshot AI or Qwen key withdraws
  the consent (their `server/api/v1/profiles/keys/<provider>/index.delete.ts`
  routes call `withdrawProviderTransferConsent`). The gateway-vendor and
  `router` consents below have no key of their own, so deleting a gateway key
  does not withdraw them; only the Privacy & consent page does. Owner decision,
  2026-10-26: the same consent is required for a model reached through a
  gateway (Vercel, OpenRouter or Cloudflare) when its id names one of these
  vendors (`deepseek/`, `moonshotai/`, `alibaba/` or `qwen/`), because the
  gateway passes the request on to that company. Models a gateway runs itself,
  such as Cloudflare's `@cf/` Workers AI ids, do not need it. The mapping is
  `resolveTransferConsentProviderId()` in `shared/utils/legal-consent.ts`, used
  by the chat send, title generation, the memory model resolver and the client.
  Owner decision, 2026-10-26 (delta audit finding 5):
  - The vendor list covers the other mainland-China/Singapore-linked vendors
    present in the Vercel and OpenRouter catalogs on that date, each a
    gateway-only entry (`route: 'gateway'`) in `transferConsentProviders`:
    `zai` (`z-ai/`, `zai/`; Singapore, JINGSHENG HENGXING TECHNOLOGY PTE.
    LTD., docs.z.ai privacy policy and DPA), `minimax` (`minimax/`; Singapore
    entity Nanonoble Pte. Ltd., storage stated as US), `tencent` (`tencent/`;
    China, since Tencent Cloud names no fixed Hunyuan region and says servers
    may be in mainland China) and `bytedance` (`bytedance/`,
    `bytedance-seed/`; BytePlus states processing in Malaysia, Indonesia
    and/or the EU, shown as "Malaysia or Indonesia"). `zhipuai/` and `baidu/`
    were not in either catalog. Follow-up owner decision the same day: the
    other mainland-China vendors present are mapped defensively to China,
    like `tencent`: `xiaomi` (`xiaomi/`), `meituan` (`meituan/`), `stepfun`
    (`stepfun/`), `inclusionai` (`inclusionai/`), `teleai` (`xingchen-agi/`,
    China Telecom's TeleAI) and `dotsstudio` (`dots-studio/`). Provider ids
    never contain a hyphen, because they are JSON path segments in the
    `json_set` writes to `provider_transfer_consents`.
  - OpenRouter's `~vendor/...-latest` aliases resolve to the vendor after the
    `~` (before this, `~deepseek/...` needed no consent at all).
  - Router ids that can reach any vendor need one generic `router` consent
    (`route: 'router'`): every `openrouter/` meta-router (`openrouter/auto`,
    `openrouter/free`, ...) and any model string containing `@preset/`
    (OpenRouter accepts `@preset/<slug>` as the model and as a
    `model@preset/<slug>` suffix). The transfer dialog
    (`TransferConsentModal.client.vue`) has its own router wording; the
    consent modal and its hash are unchanged. Vercel AI Gateway's catalog
    had no router id. All of it lives in the existing
    `provider_transfer_consents` JSON, no migration.
  Writes to `provider_transfer_consents` are one atomic `json_set` UPDATE each,
  so concurrent grants and withdrawals for different providers cannot drop one
  another. The consent routes share the `legal-consent` bucket of
  `server/utils/memory/rate-limit.ts`.
- The gate copy, the Privacy Policy section, `docs/legal/dpia.md` and
  `docs/legal/art30-record.md` must be edited together. If a change alters what
  the user agrees to, bump the version.
- **Adding TypeSafe AI did not bump the version (2026-10-26).** The Art. 9
  box names recipients by category, not by vendor: "the AI providers, AI
  gateways and search providers whose keys I add (for my chats, project
  memory and memory)", and it already names the automatic check before text
  is saved to memory. TypeSafe AI is an AI provider whose key the user adds,
  used at the time only for memory checks, so the agreed wording covers it and
  the hash is unchanged. A wording that listed vendors would have needed a bump. The
  recipient is listed in the Privacy Policy (recipients table, Memory and
  Transfers sections), in `docs/legal/art30-record.md` row 11a and in
  `docs/legal/dpia.md` section 3.7a and risk row 20. Design:
  `docs/memory-architecture.md` 3.19.
- **The TypeSafe AI roles, one list for every legal document.** The source of
  truth is `JEV_ROLE_IDS` in `shared/utils/jev-policy.ts`: `memoryChecks`,
  `autoWebSearch`, `extractionPrefilter`, `injectionScreening`, `rerank`,
  `sharePiiCheck` and `pastChatRetrieval`. Default: all seven are on once the
  user saves a TypeSafe AI key (`user_settings.typesafe_roles` null means all
  on, and a missing role id means on); saving the key is the opt-in, each role
  has its own switch under Profile → API Keys → Smart checks, and deleting the
  key stops every role. Failure direction, from the code: `memoryChecks` fails
  open to the deterministic gate alone and can only add a refusal;
  `autoWebSearch` fails toward searching; `extractionPrefilter` fails toward
  generating memory as usual; `injectionScreening` treats undecided text as
  unscreened (search results are kept, project files and notes are stored
  `ready` and queued in KV for re-screening by the hourly knowledge sweep,
  kept 14 days, at most 5 failed attempts); `rerank` keeps the original
  order; `sharePiiCheck` only ever warns, and shows the generic reminder when
  Jev did not answer; `pastChatRetrieval` fails toward searching the past
  chats. Every text is stripped of never-store values before it is sent. A new
  role means editing the Privacy Policy table "TypeSafe AI checks", the
  DPIA table in section 3.7a, Art. 30 row 11a and this list in the same
  change.
- **Broadening TypeSafe AI to per-role checks did not bump the version
  (2026-10-26).** The pinned Art. 9 wording names recipients by category:
  "the AI providers, AI gateways and search providers whose keys I add (for
  my chats, project memory and memory)". TypeSafe AI is an AI provider whose
  key the user adds. The new checks (Auto web search, the memory pre-filter,
  injection screening, re-ranking, the share personal-data check and
  past-chat retrieval) send text from the user's chats, project memory and
  memory to that provider, which the wording already covers. Nothing about
  what is collected, or for which purpose beyond that, changes, and the hash
  is unchanged. Each check has its own toggle under Profile → API Keys →
  Smart checks. **Open owner and counsel question:** whether screening
  Brave and Exa results and project knowledge files (third-party text, not
  strictly "my chats, project memory and memory") and sending whole
  transcripts for the pre-filter still fit that wording, or need a wording
  change and a version bump. See `docs/legal/memory-legal-changes-draft.md`.
- **Connected AI apps (OAuth) have their own consent record, 2026-10-29.**
  Besidka is an OAuth 2.1 authorization server for its MCP server at
  `https://besidka.com/mcp` (Better Auth `@better-auth/mcp`). The user's
  approval of a client and its scopes (read: `chats:read`, `projects:read`,
  `memory:read`, `files:read`, `settings:read`; write: `projects:write`,
  `memory:write`, `chats:write`, `files:write`, `settings:write`, see
  `shared/utils/mcp-oauth-scopes.ts`) is a row in `oauth_consents`
  (`server/db/schemas/oauth.ts`: user id, client id, scopes, timestamps). It is
  **not** on `user_settings`, **not** in `CONSENT_DB`, and **not** a copy of the
  gate record above. Two things it is, and it must not be read as anything
  more:
  - an **authorization instruction** to Besidka to disclose the approved data
    to that client (the Art. 6(1)(b) basis, a judgment call: `docs/legal/dpia.md`
    section 6, item 13), and
  - the carrier of the **Art. 9(2)(a) explicit consent** for sensitive data in
    what the client reads, per client and per scope. The gate's wording names
    "the AI providers, AI gateways and search providers whose keys I add", so
    it does not reach a connected client. The `/oauth/consent` page text must
    therefore say that chats, projects, files and memory can hold sensitive and
    third-party data, that approving sends it to that app, that the app may be
    outside the EU and that Besidka has no contract with it (the Art. 49(1)(a)
    warning). Without that text the record proves nothing. The Privacy Policy
    section `#connected-ai-apps` promises it.
- **`CURRENT_CONSENT_VERSION` is not bumped for connected apps (2026-10-29).**
  `CURRENT_CONSENT_TEXT_SHA256` covers only the two `data-consent-text` spans in
  `app/components/Legal/ConsentModal.client.vue`, and that file is unchanged, so
  the hash is unchanged and `consent-text-version.spec.ts` keeps passing. The
  new consent is collected on the OAuth approval screen, not by widening the
  gate, so nobody is re-prompted. The new Terms clause (`#connected-apps`) does
  not need a new Terms acceptance either: the feature is opt-in, and its
  approval screen is where the user meets it. The version would have to change
  if the modal wording ever named connected apps or MCP, or if the gate were
  made to cover them.
- **Six new scopes, still no consent version bump (2026-10-30).** UI parity
  added `files:read`, `settings:read`, `chats:write`, `files:write`,
  `settings:write` and `data:delete` (all permanent deletion, 11 resource
  scopes in all; `docs/mcp-server.md`). The gate record and
  its text are unchanged; the approval screen (`ScopePicker`, `ScopeLabel`,
  the legal paragraph naming files) and the Privacy Policy and Terms carry the
  new wording, including that deletions are permanent. Any client whose stored
  scope list is a strict subset of the current one gets the new scopes only as
  something it may *ask for* (the `/oauth2/authorize` upgrade,
  `server/utils/oauth/client-scope-upgrade.ts`); a user's consent row is not
  widened, so the consent page asks again for each new scope, and no existing
  approval includes `data:delete`. **Known limit:** consent is stored per scope
  name, so a tool added behind a scope the user already granted reaches the
  existing approval with no new prompt. That is why every deletion sits behind
  `data:delete` (a "Change" scope still has side effects: `update_chat`
  `memoryExcluded` removes extraction-only memory entries learned only from
  that chat, `revoke_chat_shares` removes share links, and edits replace old
  text), and why extensions of an existing scope must involve no deletion or
  spend, though overwrites are possible (so far `update_project` and
  `update_project_knowledge_item` under `projects:write`, and
  `list_shared_chats` and the share status under `chats:read`, whose share URL
  needs `chats:write` too). The Privacy Policy says this ("When a permission
  grows"). A future scope must keep the first rule: never extend a stored
  `oauth_consents` row without the user ticking the scope.
- **Three artifact scopes, no consent version bump (2026-11-09, A-8).**
  `artifacts:read`, `artifacts:write` and `artifacts:share` (MCP 3.0.0, 14
  resource scopes) follow the same rule: new scope names, so no existing
  approval reaches the artifact tools; the write and share scopes are unticked
  by default; deleting artifacts stays behind `data:delete`. `artifacts:share`
  is the only MCP path that publishes anything (public `/a/` links, at most 30
  days, always `noindex`, storage and the bridge off, 10 a day,
  deterministic personal-data warnings returned to the client). The Privacy
  Policy already names the three scopes (A-9), so no legal text, hash or
  notice changes here.
- **Two connector scopes, no consent version bump (2026-11-15, C-9).**
  `connectors:read` and `connectors:write` (MCP 4.0.0, 16 resource scopes)
  are new scope names, so no existing approval reaches the connector tools;
  `connectors:write` is unticked by default. The tools can add a connector
  switched off, turn tools off or back to ask, and delete connectors, never
  switch one on, sign in, take a key or allow a tool without asking. The
  Privacy Policy lists both permissions under "What a connected app can
  reach"; the revision hash in `legal-document-revisions.ts` moved with an
  extended note and the classification and notice id stayed as they were.
  Whether the pending notice should mention connectors is the owner's
  decision, together with the C-10 wording on connectors as recipients.
- **Two skills scopes, no consent version bump (2026-11-15, S-6).**
  `skills:read` and `skills:write` (MCP 5.0.0, 18 resource scopes) are new
  scope names, so no existing approval reaches the skill tools;
  `skills:write` is unticked by default. The tools list and read the user's
  own skills, add, change and rename them (always saved switched off with
  status `needs-review`, through the same validation, license classifier and
  content scanner as an import), and `delete_skills` sits under `skills:write`
  (like `delete_connectors`) with its own hourly cap. They never switch a
  skill on, set it to Auto, give it a command, share it or import it from a
  link. The Privacy Policy lists both permissions and names the skills
  exception to "Delete your data"; the revision hash in
  `legal-document-revisions.ts` moved with an extended note, and the
  classification and notice id stayed as they were. Whether the pending
  notice should mention skills is the owner's decision.
- **Gate integration for connected clients (required, built).** The MCP
  server must treat a user whose gate status is not `current` like the in-app
  routes do: read nothing and change nothing for a connected client until the
  user consents again. Every MCP write tool is gated like its in-app twin
  (chats, projects, project instructions, knowledge notes, files, memory
  entries and settings; the route list above), and a memory write over MCP runs the never-store and
  sensitive-topic gate. Reading is not left open for connected clients: for
  the user, reading stays open because it only shows their own data; for an
  app it is a disclosure to a third party.
- **History of approvals.** `oauth_consents` shows the current approval only.
  Whether revoking deletes the row or marks it decides whether the proof of an
  earlier approval survives. Follow the convention above: log every grant and
  revocation to Axiom under `attributes.legalConsent` (action `oauth-granted`
  or `oauth-revoked`, with client id and scopes), so the history is
  provable for as long as the Axiom retention lasts. Open until built.
- **Account deletion and restore.** `oauth_consents`, `oauth_access_tokens`
  and `oauth_refresh_tokens` reference `users` with no `ON DELETE`, so they are
  not in the cascade list in `.claude/rules/database.md`. The account-deletion path must remove
  them explicitly, or the Privacy Policy sentence "your approvals and tokens
  for connected AI apps" under "Deleting your account" is false. After a D1
  restore, revoked approvals and tokens come back like revoked sessions do
  (`docs/d1-restore-reconciliation.md`): wipe `oauth_access_tokens`,
  `oauth_refresh_tokens` and `oauth_consents` with the sessions.
- **Where the connected-app text lives.** Privacy Policy `#connected-ai-apps`
  (plus rows in the legal-basis, recipients, retention and deletion sections),
  Terms of Use `#connected-apps`, one cookie row in the Cookie Policy, DPIA
  3.11 and risk rows 28 to 37, Art. 30 row 10a. Edit them together.

## Notifying users of changes

Engineer-drafted, not lawyer-reviewed. A change to a legal page is announced to
users when it is material. Three signals exist, and they are independent:

| Signal | Source of truth | Means | Effect |
| --- | --- | --- | --- |
| Last updated date | git commit date of the page (and of the registries it renders), `config/legal-updated-at.ts` | Cosmetic: something was committed | Date shown on the page, nothing else |
| `CURRENT_CONSENT_VERSION` | `server/utils/legal/consent.ts`, capped by the owner's approval in `/admin/legal` | The consent text changed in a way that needs a fresh agreement | Nothing until the owner approves that version in the admin area; then everyone re-confirms the consent gate (see "Consent records") |
| `LEGAL_NOTICES` | `shared/utils/legal-notices.ts` | A material change, announced in advance | An in-app banner and an entry in the public change history. An email only after the owner approves the notice in `/admin/legal` **and** `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` is on; both are off in production (see "Owner approval in the admin area") |

**Announcing a legal change is the owner's decision, made in the admin
area.** An agent never adds, schedules or changes a `LEGAL_NOTICES` entry or
raises `CURRENT_CONSENT_VERSION` without the owner's approval in chat for that
exact change (`.claude/rules/legal.md`),
and a merged entry emails nobody, and a bump to a higher version asks nobody
again, until the owner approves it in `/admin/legal`. The in-app banner and the
change history entry of a notice need no such approval: they show from its
`publishedAt`.

**Who decides materiality: the author of the change, forced by CI.**
`shared/utils/legal-document-revisions.ts` records, per document, the hash of
its current markdown body, a `classification` (`material` or `minor`), the
`noticeId` for a material one and a one-line `note`.
`tests/unit/content/legal-revisions.spec.ts` hashes every `content/legal/*.md`
with `scripts/legal-revision-hash.mjs` and fails when the hash differs from the
record, so no text change merges without a decision. It also fails when a
`material` record names a notice that is not in `LEGAL_NOTICES` or does not
list that document. The failure message prints the new hash.

**The hash covers only the markdown body.** The frontmatter (`title`,
`description`, `summary`, `updatedAt`) is excluded and line endings are
normalized, so a date change and the git-derived date never trigger the gate.
The lists generated from registries (`::account-email-list`,
`::legal-change-history`) are directives in the body, so growing
`shared/utils/account-emails.ts` or `LEGAL_NOTICES` never moves a hash and a new
account email needs no notice (the spec asserts the directives are present and
the generated text is not typed by hand). Known gap: a substantive edit made
only in a frontmatter `summary` or `description` is not seen by the gate;
mirror any such change in the body.

### Materiality checklist (WP260 rev.01 paras 29 to 31)

Material, so a `LEGAL_NOTICES` entry is required:

- a new purpose of processing;
- a new recipient, provider or processor, or a new transfer to a third country;
- a change of legal basis;
- a longer retention period;
- a change in which rights users have, or how to exercise them;
- a change of controller or contact;
- in the Terms: new obligations or restrictions on users, fees or
  monetization, changes to liability, grounds for termination or suspension,
  or dispute rules.

Minor, so record the new hash as `minor` with a note:

- typos, grammar, formatting, rewording and clarifications that do not change
  what Besidka does;
- renamed UI paths in descriptions;
- describing an opt-in feature already covered by the existing purposes and
  recipients;
- generated content (the `::account-email-list` and `::legal-change-history`
  directives).

When unsure, treat it as material: an unneeded notice costs one email, a missed
one costs trust and may breach the duty below.

### Owner approval in the admin area

Built in BES-396 after the incident of 2026-11-15: three Privacy Policy
notices that agents had scheduled in code emailed every user three times in
one morning, and users asked to unsubscribe. Production then set
`NUXT_LEGAL_NOTICE_SWEEP_ENABLED=false` (#906, #909), every user got a
`skipped` delivery row for those three notices (`E_OWNER_STOPPED`, and
`E_RECIPIENT_UNSUBSCRIBED` for the user who asked), and the owner decided
that **legal notice emails stay off until there are many more users**, and
that only the owner approves a notice email or a consent version, in the
admin area.

**Notice emails need two switches.** The sweep emails a notice only when
both hold:

1. `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` is on in the Worker (off in production,
   and the sweep never runs in development). It is read strictly: only the
   boolean `true` or the string `'true'` turn it on, and anything else,
   including the string `'false'`, leaves emails off; and
2. the notice has an active approval in `legal_notice_approvals`, made in
   `/admin/legal` (**Legal** tab), whose stored hash still matches the
   notice in code. The hash covers the id, documents, the three dates, the
   short-notice reason, `alreadyAvailable` and the summary, so editing an
   approved notice in code stops its emails (the page shows "Changed after
   approval") until the owner approves it again.

The dates still apply on top: an approved notice is emailed only from
`sendFrom` until `effectiveAt`, and a notice already in effect cannot be
approved.

**An approval covers the number the owner confirmed, no more.** Once the
deliveries sent or in flight since the approval reach its
`recipientEstimate`, the notice stops (logged as `exhaustedNoticeIds`), so a
user who signs up earlier, verifies later or is retried never gets an email
without a new approval. The page shows "Approved for N, sent M".

**Every send is re-checked.** After a recipient is claimed and before the
email goes out, the sweep checks in one round trip that the approval is
still the active one, that the user has not opted out and that the confirmed
number is not exceeded. A withdrawal stops the next send of that notice, and
an opt-out skips that user, even in the middle of a tick. A withheld claim
is removed, or a retried one goes back to `failed` with its attempt
refunded (`E_APPROVAL_WITHDRAWN`, `E_APPROVAL_EXHAUSTED`,
`E_RECIPIENT_OPTED_OUT`, counted as `withheldCount`). The sweep
logs `unapprovedNoticeIds` and `changedNoticeIds` and stops with
`no-approved-notice` when nothing in its window is approved; if the approvals
cannot be read it stops with `error` and sends nothing.

**The confirmation states the number of recipients.** The page shows, for
each notice, the sent, skipped and failed counts and how many users the sweep
would email right now (`countLegalNoticeRecipients`, the same rule the sweep
selects with: verified, created before `publishedAt`, no `sent` or `skipped`
row, not opted out). For the three incident notices that number is 0, because
every user already has a `skipped` row. The approve request carries the
number the owner confirmed, and the server refuses it with 409 when the count
changed in between.

**Consent versions.** The version users are asked for and recorded under is
the lower of `CURRENT_CONSENT_VERSION` and the newest version in
`legal_consent_version_approvals` (`getEffectiveConsentVersion()` in
`server/utils/legal/consent.ts`). With no row it is the baseline
`2026-11-a` (`BASELINE_APPROVED_CONSENT_VERSION` in
`server/utils/legal/consent-version.ts`): `CURRENT_CONSENT_VERSION` was set to
that value in #531 and never changed, so every stored consent carries it, and
introducing the gate changed nobody's status. The migration seeds nothing.
Only the version currently in code can be approved, and only when it is newer
than the approved one. The approved version is cached in KV
(`legal:consent-version:approved`, 1 hour) and per isolate (1 minute); a
failed read keeps the last known value, so a storage outage never lets a
code bump take effect. When an isolate has never read it and both KV and D1
fail, Besidka does not guess: recording a consent answers 503, a stored
consent between the baseline and the code version still counts as current
(nobody is asked again because of the outage), and the memory extraction and
backfill sweeps skip the tick. The consent route reads the effective version
once and uses that value for both the 409 check and the record. Known limit: a bump in code still ships
the new consent wording to first-time users at once, recorded under the old
approved version until the owner approves the new one.

**Opt-outs.** `legal_notice_email_optouts` holds accounts that never get a
legal notice email; they still see the in-app banner. The owner adds or
removes one in `/admin/legal` (search by email or name). There is no
self-service switch. The published Privacy Policy still says the only way to
stop these emails is to delete the account; an opt-out the owner records on
request is more than the policy promises, but align the wording when the
policy is next revised.

**Audit and access.** Every approval, withdrawal, consent version approval
and opt-out change writes a `feature_audit_log` row (actions
`legal-notice.approve`, `legal-notice.withdraw`,
`legal-consent-version.approve`, `legal-notice-opt-out.add`,
`legal-notice-opt-out.remove`; user ids only in the target column) and an
Axiom line under `attributes.legalAdmin`. The routes under
`/api/v1/admin/legal/` are admin-only (`requireAdmin`, which requires a
verified email and 2FA), writes are same-origin only, and the writers refuse
any actor other than the admin UI, so MCP cannot reach them
(`docs/mcp-server.md`, "What MCP does not do"). The tables have no foreign
key to `users`: `purgeUserData` deletes the user's opt-out and nulls their id
as an approver. A D1 restore can revive a withdrawn approval; see
`docs/d1-restore-reconciliation.md`, runbook step 2c.

### How the email is delivered

The email half is sent by the `legal-notice-sweep` cron job
(`server/utils/legal/notice-sweep.ts`, `server/plugins/legal-notice-sweep.ts`),
which is off by default and sends only notices the owner approved (see
above). It mails every
verified account without an opt-out created before `publishedAt`, from
`sendFrom` until
`effectiveAt`, 25 a tick and 300 a day at most, renders the email once per
notice per tick, and records each delivery in
`legal_notice_deliveries` (one row per user and notice; kept until the account
is deleted, as proof of notice; see `docs/legal/art30-record.md`, row 20).
`docs/email.md` ("Legal change notices") has the claim, retry and error-code
rules. Two consequences for whoever publishes a notice:

- The daily cap means the last recipient is mailed about `users / 300` days
  after `sendFrom`, and the notice period that user actually gets is shorter by
  that much. Check the verified-user count against the daily cap before
  choosing `sendFrom` and `effectiveAt`. The registry spec requires
  `effectiveAt` to be at least `sendFrom` plus 30 days plus a 3-day buffer
  (14 plus 3 with `shortNoticeReason`), so the cap must clear the user count in
  those 3 days, or the buffer must be widened by hand. A delivery that still
  lands inside the notice period (less than 30 days, or 14 with a reason,
  before `effectiveAt`) is counted as `lateDeliveries` in the sweep's wide event.
- An account created after `publishedAt` is not mailed: it signed up to the new
  text. That is why `publishedAt` must not come before the deploy that ships
  the new text (see "How to add a notice").
- After the send window closes, list the rows that did not end up `sent` (the
  SQL is in `docs/email.md`, "Legal change notices") and decide what to do with
  each: a `failed` row with `attempts = 3` is a user who was never told.

### Why, and how long

- **GDPR Art. 12 to 14 and WP260 rev.01 paras 29 to 31.** Changes to a privacy
  notice must be communicated, and material changes (a new purpose, recipient or
  transfer) must be actively notified in good time before they take effect,
  not only published on the page.
- **Polish Civil Code art. 384(1) (KC art. 384¹).** A change to a template
  contract in a continuing relationship, which is what the Terms are, binds
  the user only if they were told and could end the relationship by the
  stated date. That is why the Terms clause tells the user they can delete their
  account before the change takes effect. Not checked against commentary.
- **DSA Art. 14(2)** asks providers to inform users of significant changes to
  their terms. Besidka follows the DSA notice rules voluntarily (see the
  2026-10-28 review), so this is adopted by choice, not an obligation we
  concede.
- **30 days, 14 for law or security.** `effectiveAt` must be at least 30 days
  after `publishedAt`. With `shortNoticeReason` set (a change required by law or
  needed for security) 14 days is enough, and the reason is stated in the
  notice. The registry spec enforces both, and also `effectiveAt >= sendFrom +
  30 days + 3 days` (14 + 3 with a reason), because emails arrive from
  `sendFrom` and, with the daily cap, over a few days after it. A notice stays
  "active" (banner) until 14 days after it takes effect.
- **Whom the notice reaches.** The in-app notice and the page publish first
  (`publishedAt`); emails go out from `sendFrom`, to verified accounts that
  exist at `publishedAt`. An account that signs up later agrees to the new text
  and is not mailed. The three Changes clauses and the account-email list in the
  Privacy Policy say exactly this, in the same words.
- **Legal basis (decided 2026-10-30).** Mainly Art. 6(1)(b): the Terms are the
  contract, and a change to a template contract binds the user only once it was
  delivered (KC art. 384¹). Art. 6(1)(c) where Art. 13(3) or 14(4) requires
  telling the user before a new purpose. Art. 6(1)(f) for the rest, with the
  right to object (Art. 21). The Privacy Policy legal-basis row and
  `docs/legal/art30-record.md` row 20 carry the same wording.
- **No unsubscribe link.** The email is a legal notice about the service, not
  marketing, like the security notices. The policies say so. Do not add a
  marketing-style unsubscribe link, and keep the email free of promotion. The
  owner can still record an opt-out for a user who asks (see "Owner approval
  in the admin area").

### In-app banner dismissal

Dismissing the banner is stored per account, not per browser: the notice id is
added to `user_settings.dismissed_legal_notice_ids` (a nullable JSON list, ids
only, no timestamp, no SQL default) through `PATCH /api/v1/profiles/settings`
with `dismissLegalNoticeIds`. The server accepts only ids that exist in
`LEGAL_NOTICES`, merges them with the stored list and dedupes. The settings read
returns `dismissedLegalNoticeIds`, which `useUserSetting` loads for every signed-in
page, and the banner stays hidden until that state is loaded, so there is no
flash on sign-in. The point is that a dismissal follows the user across
browsers, the installed PWA, preview URLs and devices. The answer is a UI
choice of the same kind as the push prompt answer: same purpose, basis and
retention (until the account is deleted).

- If loading the settings fails, the banner stays hidden for that page load
  (fail closed). The email still delivers the notice.
- Dismissals of different notices from two devices at the same moment are
  last-write-wins, because the merge is a read followed by a write. That is
  harmless while one notice is active at a time. Revisit it if two can be
  active together.
- **Two active notices (decided 2026-11-08).** `2026-11-experimental-features`
  (published 2026-11-15) overlaps `2026-11-legal-notices` (active until
  2026-12-18). The banner shows only the newest active notice, so from
  2026-11-15 an account that never dismissed the older banner sees the newer
  one instead, and dismissing it does not bring the older one back. Accepted:
  the older notice's email went out from 2026-10-31, the sweep keeps walking
  every notice in its send window oldest first, and both stay in the change
  history. The dismissal race above stays harmless because the two ids are
  dismissed through separate banners, never together. A component test pins
  the newest-wins behavior with the real registry.
- **Three active notices (decided 2026-11-08).** `2026-12-artifacts`
  (Privacy Policy and Terms) is published at 2026-11-15T07:00Z, one hour after
  `2026-11-experimental-features`, so that both take effect on 2026-12-19, the
  day the feature rollout gate opens, and one date covers the experimental
  features and the artifacts rollout. The cost: the experimental-features
  banner is replaced by the artifacts banner after one hour, not weeks. Accepted
  for the same reasons as above: both emails go out (oldest notice first), both
  entries are in the change history the banner links to, and the artifacts
  banner covers the Privacy Policy too. The second cost is the email volume:
  two notices share the 300-a-day cap from 2026-11-15, so check the verified
  account count first. If it is over about 500, the artifacts emails can land
  less than 30 days before 2026-12-19 (`lateDeliveries`). `sendFrom` cannot
  move earlier (the registry is ordered by `publishedAt`), so move
  `effectiveAt` later instead and hold any `artifacts.*` rollout by hand until
  then.
- **Four active notices (decided 2026-11-11).** `2026-12-code-and-documents`
  (Privacy Policy and Terms) is published at 2026-11-15T08:00Z, after
  `2026-12-artifacts`, and takes effect on 2026-12-19 as well. It adds a third
  email to every verified account and shares the 300-a-day cap from
  2026-11-15: the last notice must land by about 2026-11-19, which leaves about
  3.6 sending days, so the limit is about 360 verified accounts across three
  notices. Check the verified account count before 2026-11-15; if it is higher,
  move `effectiveAt` later (`sendFrom` cannot move earlier) and keep the
  `documents*` and `code-execution*` flags at `internal` until then. The
  banner shows only the newest notice, and every email still goes out.

Nothing is written to browser storage for it. The older key
`legal-notice:dismissed:<user id>:<notice id>` is deleted on load by the
`legal-notice-legacy-cleanup.client` plugin and is never read, so it is never
uploaded: the Cookie Policy told users these keys are never sent to the server.
Users who dismissed the banner before this change see it once more.

### How to add a notice

1. Edit the page(s) under `content/legal/`.
2. Run `pnpm run legal:hash` and `pnpm vitest run tests/unit/content/legal-revisions.spec.ts`.
   The spec tells you which document changed.
3. Decide with the checklist above. Minor: set the document's `hash` to the new
   value, `classification: 'minor'`, drop any `noticeId` and write a one-line
   `note`. Stop here.
4. Material: **stop and tell the owner.** Only the owner adds a notice, and
   only the owner approves its email in `/admin/legal`. With the owner's
   approval in chat for that exact notice, add an entry at the end of
   `LEGAL_NOTICES` in
   `shared/utils/legal-notices.ts` with a unique `id` (`YYYY-MM-name`),
   `documents`, `publishedAt` (when the in-app notice appears; it must be at
   or after the deploy that ships the new text, because anyone who signs up
   between the deploy and `publishedAt` accepted the old text and is not
   emailed), `sendFrom` (emails start no earlier, at or after `publishedAt`),
   `effectiveAt` (at least 30 days after `publishedAt`, and at least 30 days
   plus 3 days of buffer after `sendFrom`; 14 and 14 plus 3 with
   `shortNoticeReason`). Check the verified-user count against the daily cap
   before choosing the dates. Add `alreadyAvailable: true` when the features
   are live before `effectiveAt`. Then write 3 to 6
   plain-English `summary` bullets in the policy's first-person voice that say
   what changes and what it means for the user. Then set each affected
   document to the new hash, `classification: 'material'` and that `noticeId`.
5. The text goes live with the deploy, but the notice must be published
   (`publishedAt`) before `effectiveAt - 30 days`. Write the page so it is
   accurate from the day it ships and say in the notice when each change
   applies if that is later.
6. The entry alone emails nobody. The owner approves the email in
   `/admin/legal` after reading the stated number of recipients, and the
   sweep switch must be on as well.
7. Raise `CURRENT_CONSENT_VERSION` separately, only if the consent text
   itself changed (see "Consent records"), and only with the owner's
   approval. The bump takes effect when the owner approves the version in
   `/admin/legal`.

## How legal text reaches production

A repo edit to `content/legal/*.md` reaches the production `CONTENT_DB` with no
manual step. Every link of the chain is in the repo:

1. **Collection.** `content.config.ts` defines the `legal` collection with
   `source: 'legal/*.md'`.
2. **Storage.** `nuxt.config.ts` sets `content.database` to
   `{ type: 'd1', bindingName: 'CONTENT_DB' }`. `wrangler.jsonc` binds
   `CONTENT_DB` to `besidka-content` in `env.production`, and to
   `besidka-content-preview` in the local config and in
   `env.production.previews` (every PR preview shares that one database).
3. **Build.** `pnpm run build` makes Nuxt Content render each collection into a
   SQL dump with a checksum, bundled into the Worker (`#content/manifest`).
4. **Deploy.** `.github/workflows/production.yml` runs on every push to `main`.
   Its `paths-ignore` skips root `*.md`, `docs/**` and similar, but **not**
   `content/**`, so a commit that touches `content/legal/*.md` builds and
   deploys. A docs-only commit does not deploy.
5. **Import.** On the first query to a collection in each Worker isolate,
   `@nuxt/content` (`runtime/internal/database.server.js`,
   `checkAndImportDatabaseIntegrity`) compares the checksum stored in
   `CONTENT_DB` (`checksum_legal`) with the one in the new build. If they
   differ it deletes the rows that left the dump, runs the new statements, and
   drops and recreates the table only when the collection structure changed. No
   migration command is involved. The three pages are route-cached for one hour
   under a key that contains the build id (`docs/static-page-cache.md`), so a
   deploy starts with an empty cache and the new text is served as soon as the
   import finishes.

Consequences and hazards:

- **Text and gate ship together.** The legal text and the consent gate that
  refers to it are in the same build, so they go live in the same deploy. Do not
  split them across deploys.
- **Studio goes through git.** Studio at `/_studio` publishes through a
  pull request into `main` (`docs/landing-studio.md`), so it takes the same path
  and cannot bypass the repo. A Studio draft opened before a repo edit and
  published afterwards would commit Studio's copy of the file; how Studio
  resolves that against a newer commit is not documented in this repo, so treat
  it as an overwrite risk. Do not edit `content/legal/*.md` in the repo and in Studio at the same
  time. In dev, opening the editor rewrites the file into Studio's own
  serialization.
- **Previews share one content database.** `besidka-content-preview` is shared by
  all PR previews and the long-lived `main` preview, so concurrent PRs that
  carry different legal text swap the stored text back and forth, one checksum
  at a time. The text a preview shows is the text of whichever build ran the
  last import.
- **An old Worker version can re-import old text.** `docs/security-audit-2026-10.md`
  ("Content DB re-import") records that a superseded Worker version with a live
  URL can re-import its older content into `CONTENT_DB`. The risk is accepted
  and tied to the `preview_urls` decision. After a legal-text deploy, check the
  live pages, not only the green deploy.
- **Runbook line.** After the deploy that carries a legal-text change, open the
  three pages on `https://besidka.com`, and check the `Last updated` date, the
  privacy address and the anchors the app links to
  (`/privacy-policy#sensitive-information-in-your-chats`,
  `/privacy-policy#transfers-outside-the-eu`, `/privacy-policy#memory`). If old
  text is still served, request the page again (the import runs on the first
  query per isolate) and re-check. Do not edit `CONTENT_DB` by hand.

## Independent controller vs. processor classification

The recipients table classifies a party as an **independent controller**
whenever Besidka has no contract governing what that party does with the
data — true for AI providers, search providers, AI gateways and the TypeSafe
AI checks alike, since in every one of those categories the user
supplies their own key or account to the recipient directly. A party is a **processor** only when
Besidka itself holds a data-processing agreement with it, which today is
true solely for Cloudflare-as-host and Axiom. This is the same test applied
across all three "new recipient" categories in `privacy-policy.md`, not a
per-category judgment call.

**In an organization Besidka itself is the processor** and the organization is
the controller ("2026-12-29 Organizations" below). The providers and services
that the organization chooses are its recipients under its own accounts, not
sub-processors of Besidka. Cloudflare is the sub-processor.

TypeSafe AI is the one recipient whose own paperwork says something different,
so the wording is fixed here and must be the same in the Privacy Policy,
`docs/legal/dpia.md` (section 3.7a) and `docs/legal/art30-record.md` (row 11a,
section 6.1). Towards Besidka, TypeSafe AI, Inc. is an independent controller
and there is no contract between them. Its data processing agreement is its
contract with its own account holder, the user for the key they add, under
which it acts as that account holder's processor; for the transfer to the
United States it relies on the Standard Contractual Clauses (Decision (EU)
2021/914, Module 2, controller to processor) and the UK Addendum, and Besidka
is not a party to it. It is not certified under the EU-US Data Privacy
Framework. Nobody should describe it as Besidka's processor or as a joint
controller.

## Why no postal address is published

This is load-bearing. Do not "tidy" the identity block without reading it.

The identity block above deliberately omits a postal address. That is only
defensible while the service generates no revenue at all:

- Ustawa o świadczeniu usług drogą elektroniczną (UŚUDE) Art. 5(2) is the only
  provision that would force a natural person to publish `miejsce zamieszkania
  i adres`. It applies to a `usługodawca`, defined in Art. 2 pkt 6 as someone
  providing the service while conducting, even incidentally, `działalność
  zarobkową lub zawodową` — gainful, not merely `gospodarcza`. With structurally
  zero revenue the gain-orientation element fails, so UŚUDE Arts. 5 and 8 do not
  attach. Failing Art. 5 is fineable under Art. 23.
- GDPR Art. 13(1)(a) prescribes no form for contact details; WP29 WP260 rev.01
  lists a postal address only in an illustrative "preferably / e.g." list. A
  monitored email plus the country of establishment satisfies it, and naming the
  country is what identifies the competent authority for Art. 13(2)(d).
- DSA Arts. 11 and 12 both require reachability `by electronic means`; an email
  address satisfies both. Art. 12(2) preserves existing ECD duties, it does not
  import an address duty onto someone outside their scope.

Consequences of monetizing in any form (ads, sponsorship, donations, a paid
tier, data monetization):
1. The activity becomes `zarobkowa`, so UŚUDE Art. 5(2) attaches and a postal
   address MUST be published.
2. The operator may become a `przedsiębiorca` (KC Art. 43-1), which creates a
   `konsument` counterparty (KC Art. 22-1) and pulls in the abusive-clause
   regime (KC Art. 385-1 to 385-3) and UOKiK's jurisdiction. Directive
   2019/770's data-as-consideration route can reach the same result.
3. The same Art. 2 pkt 6 test now also decides whether the Polish DSA
   implementing act's fines can reach the operator (see "2026-10-28 compliance
   review: decisions").

So: before adding any monetization, revisit this file, the Privacy Policy and
the Cookie Policy.

The ordered checklist for monetizing (business form, virtual office address,
tax, VAT and merchant of record, consumer and subscription law, DMCA agent,
legal text, consent bump, and the repo files to change) is
`docs/legal/monetization-readiness.md`. Owner decision 2026-10-28: nothing of
the kind is published for now.

## Status of the underlying research

The above rests on primary sources (Dz.U. 2024 poz. 1513 for UŚUDE; WP29 WP260
rev.01 for GDPR Art. 13; the verbatim text of DSA Arts. 11–12). Two honest gaps:
Polish doctrinal commentary on Art. 2 pkt 6 is paywalled and was not read, and no
case law was found in open sources on whether a free hobby site is a
`usługodawca`. The strongest part of the argument does not depend on either — UŚUDE
Art. 23 is a penal provision tried under *wykroczenia* procedure, so stretching
`zarobkowa` to reach a zero-revenue operator and fine them would be extensive
interpretation *in malam partem*.

The conclusion is also conditional on the operator having **no paid self-employed
activity**. Salaried employment does not count (the employer conducts that
activity, not the operator). Paid freelance or B2B side work would reopen it.

`.github/FUNDING.yml` was removed for this reason — it advertised Patreon, Ko-fi
and Buy Me a Coffee under the `besidka` name. Gain *orientation* is the test, not
gain received, so an open donation channel breaks the analysis even at zero
lifetime income.

## 2026-10-28 compliance review: decisions

Engineer-drafted, not lawyer-reviewed. The full record of the review (six
launch risks, extra findings, sources, owner follow-ups) is
`docs/legal/compliance-review-2026-10.md`. The three pages were edited the same
day and `updatedAt` is `2026-10-28`. No new purpose or recipient was added, so
`CURRENT_CONSENT_VERSION` and the consent modal are unchanged and nobody is
re-prompted.

- **Share defaults are OFF (privacy by default, GDPR Art. 25(2), EDPB
  Guidelines 4/2019 paras 56-58).** A new share starts with search indexing,
  files and generated images, message metadata, author name and avatar, and
  branching ("let others copy") all off. The link duration still starts at
  "never"; the user can pick an expiry. This is a UI default only
  (`ShareModal.client.vue`). Existing shares keep their saved settings. The
  SQL column defaults stay `DEFAULT true` on purpose: changing them rebuilds
  `chat_shares` on D1, and `DROP TABLE` there cascades to `chat_share_files`
  (see the migration warning in `.claude/rules/database.md`). They are harmless because the
  share route writes every flag explicitly. See "The visibility-flag
  migrations (closed)" in `docs/d1-restore-reconciliation.md`. Do not "fix"
  the SQL default without that plan.
- **Share author avatar goes through besidka.com.** When the author shows their
  avatar, `server/api/v1/shared/[slug]/avatar.get.ts` serves it as a
  same-origin proxy, so a viewer's browser no longer contacts Google or GitHub
  (no viewer IP or Referer reaches them) and the raw avatar URL is never sent
  to viewers.
- **Fonts and icons are self-hosted.** Nunito and Atkinson Hyperlegible Mono and
  the icons are served from besidka.com. The Iconify API fallback is disabled
  (`docs/nuxt-icon-collections.md`). The browser never contacts Google Fonts or
  the Iconify API. After the avatar proxy, the only third-party loads are
  Cloudflare Turnstile (auth pages, no consent, security) and Cloudflare Web
  Analytics (only after consent). The Cookie Policy's "two third-party scripts,
  both from Cloudflare" is accurate and must stay so.
- **Cloudflare is named as an independent controller for Turnstile signals.**
  Cloudflare's Turnstile Privacy Addendum says Cloudflare uses the signals for
  its own purposes as a controller on legitimate interests. The Privacy Policy
  now says so next to the (compulsory) addendum link. Keep both.
- **Age is confirmed at sign-up, not only in the app.** The email sign-up
  checkbox reads "I am 18 or over and agree to the Terms of Use and Privacy
  Policy", and a notice next to the Google and GitHub buttons on sign-up and
  sign-in says continuing confirms 18+ and accepts the Terms and Privacy
  Policy. The in-app gate still records `age_confirmed_at`; the sign-up
  confirmation is not stored separately. No date-of-birth field anywhere, on
  purpose: it would be new data and would not prove age (COPPA is an
  actual-knowledge standard, and a general-audience 18+ service is outside it).
- **Email list corrected.** The Privacy Policy said "exactly two kinds of
  email". The service sends: address verification, password reset, new-email
  confirmation, account-deletion confirmation, and security notices (password
  changed, sign-in method connected or disconnected, 2FA on or off, backup codes
  regenerated, account email changed, passkey added or removed). All are
  transactional or relationship messages, never marketing. The notices are
  listed with a legitimate-interests basis (Art. 6(1)(f)). A new email kind
  means editing that section, the legal-basis row and Art. 30 row 20.
- **DSA: stop self-labeling as an "online platform".** The Terms said "I host
  user content and treat myself as an online platform". It now says Besidka
  hosts content users choose to publish and voluntarily follows the DSA
  notice-and-action rules (Arts. 11, 12, 14, 16, 17, 18), with the existing
  email process, the Art. 16(2) report elements and statements of reasons. The
  sentence claiming micro-enterprise exemption was dropped from the public text
  and the analysis is kept here instead (over-claiming in user-facing text is a
  risk, under-claiming is not).
  - *Is Besidka an information society service at all?* Directive 2015/1535
    Art. 1(1)(b) covers services "normally provided for remuneration". A free,
    non-commercial service run by a private individual with no revenue has a
    strong but untested argument that it is not one (CJEU C-291/13 Papasavvas
    and C-484/14 Mc Fadden on the remuneration element). Untested means untested.
  - *The Polish act.* The implementing act is the ustawa of 4.9.2026 amending
    the ustawa o świadczeniu usług drogą elektroniczną (Dz.U. 2026 poz. 1296,
    in force about 6.11.2026). The President of UKE is the Digital Services
    Coordinator. Its fines attach to a `usługodawca`, and UŚUDE Art. 2 pkt 6
    defines that as someone acting in `działalność zarobkowa lub zawodowa`.
    This is the **same Art. 2 pkt 6 test as in "Why no postal address is
    published"**, so a non-gainful individual very likely falls outside the
    fining regime. Worst case for a zero-turnover provider is capped at EUR
    6,000 (art. 22zzo ust. 4). Not read: Polish commentary on the act, no case
    law yet.
  - *Even if the DSA applies.* A natural person is at most a micro enterprise,
    exempt from Arts. 15 and 19 to 28 except Art. 24(3).
  - Monetization breaks all of this at once: the "no revenue" premise carries
    the postal-address conclusion, the DSA fining conclusion and the
    non-`przedsiębiorca` position. Revisit this file before adding any.
- **DMCA / copyright.** The Terms have a "Copyright complaints" section (after
  illegal-content reporting): notice elements from 17 U.S.C. §512(c)(3)(A),
  removal and notice to the user, and a way to say a removal was a mistake
  (reply to the statement of reasons or write to the contact address). The
  §512(g)(3) counter-notice procedure is not offered and no US safe harbor is
  claimed; the user's name and contact details go to the complainant only with
  the user's consent. The Terms also have a repeat-infringement rule (material
  repeatedly removed on copyright notices: sharing restricted, account
  suspended or terminated, a statement of reasons each time) and a false-notice
  warning. The Privacy Policy has a "Reports and notices about content"
  section, a legal-basis row (Art. 6(1)(c)/(f)) and a retention row: 12 months,
  24 months for the note on a copyright removal (compliance review, follow-ups).
  - **Decided 2026-10-28 (owner): no DMCA designated agent, no US safe harbor
    claimed; revisit only if a JDG is opened.** The §512(c)(2) safe harbor
    needs a registered designated agent.
    Registration is at dmca.copyright.gov through Login.gov, $6 per designation,
    renewed every 3 years. Under 37 CFR 201.38(b)(1)(i) the **service
    provider's own physical street address** must be on the public record (a
    P.O. box only under the (b)(1)(ii) exception, with a personal-safety waiver via
    poboxwaiver@copyright.gov),
    while the **agent's** address may be a P.O. box or a third-party agent.
    The owner will not publish a home address, so registering would break the
    no-postal-address position above. The copyright notice procedure in the
    Terms stays as published, written to be complete without agent details;
    nothing in the text names an agent or a registration. DSA Art. 6
    notice-and-takedown is the primary shield. Register when a business
    address exists (`docs/legal/monetization-readiness.md` section 4.7), then
    add the agent to the Terms.
- **Owner decision 2026-10-28: no monetization, donations or earning
  intentions are published.** Same reason as the DMCA decision: monetizing
  would require a published address (UŚUDE Art. 5) and a business form, and
  the owner cannot open a JDG at present. What would have to happen first is
  in `docs/legal/monetization-readiness.md`.
- **Owner decision 2026-10-28: existing shared chats keep their saved
  settings.** There is no bulk change to their indexing or other flags; the
  new OFF defaults apply to new shares only. Most existing shares were made
  by the owner (user id 1).
- **Cloudflare rate limit extended (2026-10-28).** The rate-limit rule "API
  flood limit" now also covers `/api/v1/shared/`, which includes the share
  avatar proxy (compliance review 2.2, follow-up 8).
- **Not changed.** The consent gate, `CURRENT_CONSENT_VERSION`, the consent
  modal, the cookie banner categories.

## 2026-11-15 connectors (C-10, BES-257): decisions

Engineer-drafted, not lawyer-reviewed. The Privacy Policy gained the section
"Connectors you add" and a few edits elsewhere, and the Terms gained a
"Connectors" section and four small edits, from the input list of
`docs/legal/prechecks/connectors.md`. The records are Art. 30 rows 10b and 10c
(`docs/legal/art30-record.md`), DPIA section 3.15, risk rows 73 to 87 and
residual items 28 to 33 (`docs/legal/dpia.md`), and two rows each in the
breach runbook (`docs/legal/breach-runbook.md`, sections 2.2, 2.5 and 3).

- **Materiality: material, not announced.** Under the checklist above the
  change is a new purpose (the model calls tools on third-party services), a
  new recipient category (any remote MCP server the user names, in a country
  Besidka cannot know), a new transfer (Art. 49(1)(a), per connector) and, in
  the Terms, new duties (own the account you give a connector, a call you
  approve is your action) and a longer list of what Besidka is not liable for.
  The tool-call log (90 days) and the registry copy are new retention and a
  new store. Both documents are `material`.
- **No notice was added, on purpose.** An agent never adds or schedules a
  `LEGAL_NOTICES` entry (`.claude/rules/legal.md`), so no notice id, date or summary for connectors exists
  anywhere in the repository. The revision record in
  `shared/utils/legal-document-revisions.ts` cannot say "material, notice
  pending", so the two records moved to the new hash and kept their existing
  `material` classification and `noticeId` (`2026-12-code-and-documents`), with
  a note that says the connectors text is **not** described by that notice. Read
  the note, not the id. `/admin/legal` shows notices, not this record, so the
  reused id approves nothing about connectors. Since the merge of `main` on
  2026-11-22 both records carry `2026-11-support-requests`, the notice for
  support requests, which describes neither connectors nor skills; the same
  rule applies.
- **Merging publishes the text.** The pages go live with the next deploy and
  content import, before any notice. Policy "Changes to this policy" promises a
  notice at least 30 days before a material change takes effect, so the owner
  should decide on the notice before merging the `content/legal/` files, or
  accept that the text is published first and the notice follows (the features
  stay at `internal`, so nothing it describes reaches users first). As of
  2026-11-22 both facts stand: the owner decided on 2026-11-16 to update the
  texts without notice emails, and the `connectors` flag is `internal` in
  `shared/utils/features/registry.ts`.
- **What the owner decides.** Whether and when to announce connectors, in
  `/admin/legal`. The pre-check suggests the id `2026-12-connectors`, 30 days
  between `publishedAt` and `effectiveAt`, and five summary bullets (the new
  feature, what is sent where, the consent per connector, the 90-day log, the
  registry copy). Do not publish it while `2026-11-legal-notices` is still the
  active banner (until 2026-12-18) unless the last-write-wins dismissal limit
  above is accepted. Check the verified-user count against the daily email
  cap first. The `connectors` flag stays at `internal` until the notice takes
  effect, because anyone who signs up after a notice is published agrees to
  the new text and everyone before it has the 30 days the policy promises.
- **`CURRENT_CONSENT_VERSION` is unchanged (`2026-11-a`).** The two sign-up
  boxes keep their wording. The connect-time consent is a separate record with
  its own version (`CONNECTOR_CONSENT_VERSION`), the same pattern as the
  connected-apps approval. Revisit only if the sign-up wording is ever
  extended to name connectors, which would re-prompt everyone.
- **The consent step is a per-connector consent, not "user initiation".** The
  ticket asked whether a user's own choice of server is enough for the transfer
  rules. It is not: Besidka's server sends the call, so Besidka is the exporter,
  and a user choosing the recipient does not move that role (EDPB 05/2021,
  footnote 15 and Example 4; pre-check, "The user's-own-act alternative").
  The consent is Art. 49(1)(a), one tick with the Art. 9(2)(a) consent, naming
  the host, asked again on a changed origin or issuer. The weakness (the
  country is unknown, the transfers repeat, EDPB 2/2018) is disclosed in the
  policy and left to the owner and counsel (DPIA section 6, item 28). The screen
  itself is C-7, which already carries these criteria, so no new note for C-7
  was needed.
- **Third parties in tool results: Art. 14(5)(b), not the household
  exemption.** Besidka does not read results and cannot know whose data they
  hold. The Privacy Policy section is the notice. The household exemption
  (Recital 18) covers the user, not the operator.
- **Two sentences describe things that are not merged.** The connected-app
  scopes `connectors:read` and `connectors:write` belong to C-9 (PR #920), which
  edits the same policy list and the same revision record, so whichever of the
  two merges second must rerun `pnpm run legal:hash` and combine the notes. The
  sentence on Besidka's own tools belongs to BES-394 (PR #919, chat exposure).
  Neither needs a policy change if it is delayed, because both sentences say
  the same recipients apply.
- **Registry erasure runbook.** A maintainer's removal request is handled by
  adding the SHA-256 of the registry name to the KV key
  `connectors:registry:erasures` (a JSON list of hashes, `docs/connectors.md`
  section 8.7) and deleting the row in `mcp_registry_servers` by name. The next
  sync keeps the entry out. Answer within a month (Art. 12(3)).
- **No change to the Cookie Policy.** No cookie or browser storage was added.
  The icon is a same-origin image and the connect flow uses a full-page
  redirect. If C-7 stores any UI state in the browser, check it.

## 2026-11-16 Phase 4 legal batch, connectors and skills: decisions

Engineer-drafted, not lawyer-reviewed. This batch extends the connectors text
of 2026-11-15 to what was built since on the umbrella `feat/connectors-page`
(PR #923: C-6 tool modes, C-7 page, C-14 directory, C-15 modes and Auto
connectors) and writes the skills baseline that S-7 (BES-294) never landed,
plus the skills work merged on `main`: TypeSafe AI skill screening (SS-8,
SS-9), the eighth TypeSafe AI role `skillSelection` (S-14), scripts in the
user's Anthropic workspace (S-5) and project skills (S-15). Records: Art. 30
rows 4, 10b, 10c, 10d (new) and 11a, section 6.1; DPIA sections 3.7a, 3.15
(i) and 3.16 (new), data-flow rows 5a and 25 to 29, risk rows 88 to 96,
residual items 33 to 36.

- **Owner decision, 2026-11-16: no notice emails.** The legal texts are
  updated without notice emails. No `LEGAL_NOTICES` entry is added or changed,
  `CURRENT_CONSENT_VERSION` and `CONNECTOR_CONSENT_VERSION` are unchanged,
  `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` is untouched and no approval is recorded.
  Only the texts and the hashes in `shared/utils/legal-document-revisions.ts`
  change.
- **WP260 result: material, recorded and not acted on.** Against the
  checklist above:
  - *New purpose:* yes. S-5 copies skill files to the user's Anthropic
    workspace to run scripts; `skillSelection` picks a skill from the message;
    skills as a whole (store and follow user-imported instructions) were never
    described before.
  - *New recipient or transfer:* yes. GitHub (United States) receives the
    address of a skill import; the user's Anthropic workspace holds a copy of
    a skill; TypeSafe AI receives two new data sets (skill text, and the
    message with skill names and descriptions). Auto connectors widen the
    chats a connector can reach and send server-written tool text to the
    chat's provider (the same recipient, so not a new one on its own).
  - *Longer retention:* yes, new stores: skills with up to 20 versions, the
    30-day connector tool snapshot, the 30-day TypeSafe AI chunk score cache
    and per-version marks, the 45-day GitHub update-check state.
  - *Change of basis, rights, controller:* no.
  - *Terms:* yes, new obligations on users (the skills section, see below).
  Minor on their own: the per-tool modes (they describe approvals the policy
  already covered), project skills (the same text to the same provider) and
  the anonymous directory requests (no user data). When unsure the checklist
  says material, and several items are clearly met.
- **Revision record.** The Privacy Policy record moves to the new hash and
  keeps its `material` classification and its existing `noticeId`, with a note
  that the Phase 4 text is not described by that notice. The Cookie Policy is
  unchanged, so its hash stays; the Terms record moves as described below.
- **Terms of Use: written, material.** A new "Skills" section (the
  right-to-use promise for "create, paste or import", no review by Besidka,
  scripts under the provider's terms like any code run there, private skills
  and no marketplace, the power to disable a skill with a statement of
  reasons, reporting), a "What you may not do" item for skills built to harm
  or to get around safeguards, skills and the Anthropic copy in the "Your
  content" license, and a skill check under "Content moderation". These are
  new obligations on users, so the Terms change is material under the
  checklist; its revision record moves to the new hash with the same note
  pattern as the Privacy Policy.
- **Third parties in skills: Art. 6(1)(f) with Art. 14(5)(b).** Authors of
  imported skills and people named in skill files get a paragraph in the
  Privacy Policy ("Other people in a skill"), on the same reading as people in
  connector results and registry maintainers. Recorded in
  `docs/legal/prechecks/skills.md` (addendum 2026-11-16).
- **Daily GitHub check: Art. 6(1)(f).** It runs only for skills on a branch or
  release tag (commit-pinned skills are skipped) and is not a request the user
  makes each time, so the basis is legitimate interests (telling the user the
  source changed), with the right to object, not the contract.
- **Connector consent wording.** The consent screen text (pinned by
  `CONNECTOR_CONSENT_TEXT_SHA256` on `feat/connectors-page`) does not mention
  the modes. It stays accurate (it names the host, what is sent and the
  transfer), and the mode buttons sit on the same step, but a sentence such as
  "In Auto, the model may use this connector in any chat when it decides it
  is needed" would close DPIA residual item 34. Changing the text needs a
  `CONNECTOR_CONSENT_VERSION` bump, which re-asks every connector, so it is the
  owner's call.
- **Public copy that read wrong** (not legal pages):
  `content/key-guides/typesafe-ai-api-key.md` and `content/guides/memory.md`
  said every TypeSafe AI check is on once the key is saved; Skill selection is
  off by default. Both pages were corrected in this PR.
- **No change to the Cookie Policy.** No browser storage was added by the
  connectors page, directory, modes or the skills screens (checked by grep
  across `app/` on `main` and on `feat/connectors-page` for `localStorage`,
  `sessionStorage`, the VueUse storage helpers and `usePreferenceStorage`
  keys).

## 2026-11-29 Google user data (G-10, BES-299): decisions

Engineer-drafted, not lawyer-reviewed. The Privacy Policy and the Terms of
Use each gained a section "Google Drive, Gmail and Calendar", from the input
list of `docs/legal/prechecks/google.md` and the shipped behavior in
`docs/google.md` (merged into `main` on 2026-11-28). Records: Art. 30 rows 33
and 34 and a section 6.1 Google row (`docs/legal/art30-record.md`), DPIA
section 3.17, risk rows 103 to 110 and residual items 37 to 43
(`docs/legal/dpia.md`).

- **WP260 result: material.** Against the checklist above:
  - *New purpose and data source:* yes. Google Drive files the user picks,
    and Drive, Gmail and Calendar read and written by tools on the user's
    request, are a new source and new purposes.
  - *New recipient:* Google as the source of the data and as the receiver of
    the writes the user approves (drafts, events, files and folders). No new
    recipient for the Google content itself: it goes only to the chat's
    provider or gateway under the allow-list, or to a connector after the
    Google egress ask, both already described.
  - *Longer retention:* new stores (connections and encrypted tokens, the
    own client secret, Drive copies under the file retention setting, the
    24-hour store for a paused reply, references in chats).
  - *Change of basis, rights, controller:* no.
  - *Terms:* yes, new obligations for own-client users (the project, its
    consent screen and its compliance with Google's terms are theirs; the
    naming rule; the revocable license to point the client at besidka.com).
- **Notice approved by the owner (2026-11-29).** The owner approved, in
  chat on 2026-11-29, the combined notice `2026-12-google-connectors-skills`
  for the Privacy Policy and the Terms of Use: Google, plus the connectors,
  skills and Besidka tools text live since #922 that no notice covered.
  `publishedAt` and `sendFrom` are `2026-11-29T20:00:00Z`, `effectiveAt`
  is `2027-01-02` (the earliest date the 33-day rule allows), and
  `alreadyAvailable` is true. It is an in-app banner and a change-history
  entry only: no email approval exists in `/admin/legal` and
  `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` stays off. If the text deploys after
  `publishedAt`, all three dates move together. Both revision records now
  name this notice. `CURRENT_CONSENT_VERSION` is unchanged.
- **`CURRENT_CONSENT_VERSION` is unchanged (`2026-11-a`).** No consent-modal
  text changed. The Google consent is Google's own consent screen plus
  Besidka's pre-consent text on the Connectors page and the per-call
  approvals.
- **The Limited Use sentence was fetched verbatim on 2026-11-29** from
  Google's two pages: the Workspace user data and developer policy (page
  "Last updated 2026-09-03"), which gives the sample sentence "The use of
  information received from Google Workspace scopes will adhere to the Google
  User Data Policy, including the Limited Use requirements.", and the Google
  API Services User Data Policy (last updated 2024-02-15), which has no
  mandatory sentence. The Privacy Policy uses the Workspace sample verbatim,
  adds a second sentence for the other Google APIs, and lists Google's
  Limited Use items in plain words (use only for prominent user-facing
  features; transfers only for those features with consent, for security, to
  comply with law, or in a merger after explicit consent; no human reading
  except with the user's agreement for specific data, for security or by law;
  no aggregation; no ads, no sale to advertising platforms, data brokers or
  information resellers, no creditworthiness or lending; no model training,
  not even a personalized model). Restricted-scope verification requires the
  privacy policy to "disclose the manner in which your application accesses,
  uses, stores, or shares Google user data"; the section is written to meet
  that. The Workspace policy also asks for "user help documentation that
  explains how users can manage and delete their data"; until a help page
  exists, the subsection "Managing and deleting your Google data" is that
  documentation.
- **MCP snapshot question: keep the exclusion** (pre-check row 5). A
  user-authorized MCP app is a third party with unknown training terms, so
  Google copies, Google-derived items and the text of flagged chats stay out
  of MCP. Only `list_google_connections` (status, never email or content)
  and `disconnect_google` exist; the Privacy Policy list of connected-app
  permissions now names both.
- **Third parties: Art. 6(1)(f) with Art. 14(5)(b).** Senders, recipients,
  guests and people named in documents get the paragraph "Other people in
  your mail, files and calendar", on the same reading as connector results
  and skill authors. No Art. 9(2) condition covers their special categories,
  and the text says so (DPIA item 39).
- **Shipped behavior that differs from the ticket**, written as shipped:
  the user's own chat search still finds flagged chats (only the assistant's
  lookups of other chats skip them, `docs/google.md` 5.3 "Decisions"); a
  connector can receive Google content after the egress ask; deep research
  is a disclosed gap; an opted-in share shows the assistant's replies and
  files made in the chat; an admin or MCP switch-off of the Google flags
  ends the own-client connection but keeps the stored client (only the
  user's Labs opt-out deletes it, BES-486); the revoke page is
  myaccount.google.com/connections.
- **Cookie Policy: one bullet, minor.** After review, the list of things
  that happen off this site gained a bullet: opening the Google Drive
  picker loads Google's script and window, where Google may use its own
  cookies under its own policy. Recorded `minor` under the checklist
  ("describing an opt-in feature already covered by the existing purposes
  and recipients"): Besidka sets no new cookie or storage, and the purpose
  and recipient are in the Privacy Policy, whose record is `material`.
  `app/` was searched on 2026-11-29 for
  `localStorage`, `sessionStorage`, `useStorage`, `useLocalStorage`,
  `useSessionStorage`, `usePreferenceStorage`, `indexedDB` and
  `document.cookie` in every file that mentions Google, Drive or the Picker.
  The Google composables and components use none; the save state of "Save
  to Google Drive" lives in `useState` (memory only), and the hits in shared
  files (`chat.ts`, `chat-input.ts`, `auth.ts`, `user-setting.ts`) are
  existing keys unrelated to Google. The Picker loads
  `https://apis.google.com/js/api.js` and Google's own iframe only when the
  user opens it; whether Google sets cookies there is **unverified** (Google's
  own window, under Google's terms), and the Privacy Policy says only that
  the browser loads Google's script and window.
- **Owner and counsel items from the independent review:**
  - *Third parties and transfer consent.* For a chat with Google data,
    connectors rest on the user's Art. 49(1)(a) consent, which cannot cover
    other people in the Google content. The Privacy Policy says so openly.
    Owner decision 2026-11-29: Qwen is removed from the Google allow-list
    (code in #1178), so the gap now concerns connectors only. The owner
    also approved a combined notice on 2026-11-29; its registry entry is
    added separately. DPIA item 43.
  - *Art. 9(2)(a) consent version.* The chat consent `2026-11-a` predates
    Google as a source. Its text and version are not changed here. Options
    for the owner: a sentence in the Google connect pre-consent text that
    the chat consent also covers sensitive data brought in from Google, or
    a `CURRENT_CONSENT_VERSION` bump (owner only, re-prompts everyone).
  - *Third parties' role.* The Privacy Policy frames Besidka's duties for
    third parties on the reading of CJEU C-136/17; whether that holds for a
    tool operator is a counsel question (DPIA item 39).
  - *Own-client setup.* Google documents a "Personal" user type for a
    client used only by its creator (no verification, no user cap, no
    7-day token expiry, no unverified screen). The public text mentions it
    only neutrally; setup details stay in the in-app guide.
- **Still open, outside this change:** the breach runbook's Google lines
  (`docs/google.md` section 10.9 has the wording), the help page, the Limited
  Use statement on the Google connection page itself, and the BES-478
  acknowledgement checkbox and kill-switch wording.

## 2026-11-30 Text gaps, independent review and the release of phases 1 to 3: decisions

Engineer-drafted, not lawyer-reviewed. Phase mapping: the program phases were
renumbered on 2026-11-30 (old 4 = new 3, old 3 = new 4), so "Phase 4" and
"4a/4b/4c" in the entries above mean new Phase 3 and 3a/3b/3c.

- **Text gaps closed** (PR "legal: describe Besidka tools, Office attachments
  and built-in commands"). The Privacy Policy gained "Besidka's own tools in
  your chats", "Office files you attach" and a "Built-in commands" subsection;
  the Terms gained "Besidka's own tools" and one bullet on estimates.
- **Independent review.** A separate reviewer on the strongest model read the
  drafts against the code and found statements the code does not deliver
  ("nobody else", web search withheld on every route, per-link consent for
  links a tool makes, the provider receiving results "with the rest of your
  history"). They were corrected in the same series, together with the Office
  section, a legal-basis row, DPIA row 87 (residual Medium) and the runbook
  (2.8 scope and evidence, 2.9, new 2.10).
- **Materiality (WP260).** Besidka tools: the existing notice
  `2026-12-google-connectors-skills` announces them, but its summary says the
  tools "read or change" data while the text also covers deleting, public
  artifact links and Always allow; whether it understates them is the owner's
  decision. Office attachments and the built-in commands: minor (existing
  purposes, no new recipient or retention). The "step by step, first me and
  testers" sentences removed for the release, and the "For everyone" bullet in
  "Experimental features": minor (a limit on availability is lifted; no
  processing, basis or right changed), flagged because that section is
  announced by `2026-11-experimental-features`.
- **Owner decision, 2026-11-30 ("Everything now").** Phases 1 to 3 open to
  every account now, before the notice dates, quietly (banner only, no emails):
  through the registry default (`releasedFeature()`), not the rollout gate,
  because nobody is selected. Not released: `artifacts.share` (BES-429),
  `artifacts.storage` and `artifacts.llm-bridge` (they need the consent bump,
  owner only; both opened on 2026-12-26, below), `skills.scripts` (S-5 live check; opened on 2026-12-25, below). The notices
  `2026-12-artifacts` and `2026-12-code-and-documents` still carry the
  effective date 2026-12-19 for their rules; the draft diff that marks them
  `alreadyAvailable` and corrects two summary sentences is shown to the owner
  and **not applied**. `CURRENT_CONSENT_VERSION` and
  `CONNECTOR_CONSENT_VERSION` are unchanged; the BES-446 wording options are in
  the shared notes, an owner decision.

## 2026-11-30 Google files as Office copies and Run code (BES-519): decisions

Engineer-drafted, not lawyer-reviewed. Owner decision of 2026-11-30, code on
`feat/google-office-files-ec5ae6` (`docs/google.md` sections 5.2 and 12;
`docs/chats/code-execution.md`, "Google files"). Privacy Policy text: "Files
you pick", "Tools the model uses", "Where Google data goes", "Chats that hold
Google data", "What Besidka never does in your Google account", "Running
code", "Office files you attach" and the Running code transfer paragraph.
Records: Art. 30 row 34, M14 and the code execution paragraph of section 6.1;
DPIA 3.17, risk rows 64, 103 and 105, new row 113, item 25; the help
page `docs/help/google-data.md`.

- **What changed.** Google Docs, Sheets and Slides are copied as .docx, .xlsx
  and .pptx exports, with the earlier text copy only when the export is not
  possible. Run code is offered in a chat that holds Google data when that
  data is only Drive files the user attached; the files attached to that
  message go to the code sandbox of the same provider, as any attachment. Run
  code is still not offered once a Google tool returned content. A save the
  model makes with the user's approval can convert an Office file to a Google
  file and place it in the folder of a picked original (the Save to Google
  Drive button never converts).
- **WP260 result: likely material, the owner decides.** It loosens a published
  protection (the policy said Run code is not offered in a chat that holds
  Google data) and adds a new place Google data goes: the provider's code
  sandbox, at the same provider, with that provider's retention (Anthropic
  container data up to 30 days, no delete). No new recipient or country, no
  new basis, and no longer retention in Besidka. The revision record says
  "likely material". No `LEGAL_NOTICES` entry, no consent version change and
  no approval were added: whether to announce it is the owner's decision in
  `/admin/legal`.
- **New residual risk (DPIA row 113).** Text in an attached file that someone
  else shared can steer the model into writing code in the sandbox. Anthropic
  says its sandbox is offline; OpenAI and Google do not state it; Besidka
  never turns network on where it can choose.
- **No exception to "never writes into a shared folder".** A file saved next
  to its original goes into that folder only when Drive says the user owns
  it, it is not shared, not on a shared drive and open to new files; the save
  reads the folder before the write and otherwise uses My Drive. A first
  draft stated an exception for this placement (DPIA row 114); it was removed
  with the check, so the published line stands as before.
- **Checked after an independent review (2026-11-30).** The Save to Google
  Drive button never converts: it posts only `{ storageKey }`
  (`app/composables/google-drive-save.ts`), so only a save the model makes
  with the user's approval can turn an Office file into a Google file, and
  the Privacy Policy says so. Run code receives only the Drive files attached
  to that message (an upload at Anthropic and OpenAI, inline at Google), and
  listing or reading a Drive file the user picked in Besidka, in this chat or
  another, does not turn it off. The sandbox network position, as checked on
  2026-11-30: Anthropic documents its sandbox as having no internet access;
  OpenAI's and Google's documentation do not say.
- **Not verified against the provider.** The OpenAI and Google sandbox network
  status.

## 2026-12-14 Voice input (BES-23): decisions

Engineer-drafted, not lawyer-reviewed. Research in the project files
(`bes-23/research/03-legal.md`).

- **Not Art. 9 biometric data.** A recording is personal data, but voice
  becomes biometric data under Art. 9 only when it is processed to identify a
  person (Art. 4(14), Recital 51, EDPB 02/2021). Besidka asks only for a
  transcript: no speaker identification, voiceprints, diarization or
  inference from the voice. Keep it that way; adding any of these needs a new
  review.
- **Basis.** Contract, Art. 6(1)(b), at the user's request each time. Special
  categories the user says are covered by the existing chat consent
  (Art. 9(2)(a), `2026-11-a`), because dictation is input for a chat sent to
  the same providers. `CURRENT_CONSENT_VERSION` stays unchanged.
- **Providers.** OpenAI and Google direct keys only. Not through gateways,
  not for xAI, DeepSeek, Moonshot AI, Qwen or Anthropic. The Art. 49(1)(a)
  transfer consent names messages, files, chat excerpts and memory, not
  recordings, so Qwen needs a voice-specific transfer step first.
- **Storage.** No recording is stored: each phrase lives in Worker memory for
  one request. The usage record (seconds, phrases, characters, model,
  estimated cost) is stored with the sent message.
- **Logging.** The request line never holds audio, transcript, context or
  language. The language goes to Axiom only as daily totals per language
  and model, with no user, request or dictation id, and with the sums
  rounded up (owner decision, 2026-12-14: language statistics in Axiom, no
  user data). They are pseudonymous, not anonymous: on a quiet day the
  request lines can tell whose dictation a total mostly shows, so the
  Privacy Policy does not call them unlinkable. The first build
  shipped one hour-rounded event per phrase; the review found it could be
  joined back to the request line, so it became daily totals before release.
- **Just-in-time notice.** The first use with each provider shows where the
  recording goes, with a link to `/privacy-policy#voice-input`, and recording
  starts only on its Start button. The acknowledgement is stored per
  provider in `user_settings.voice_input`.
- **Classification (WP260).** Privacy Policy: material (a new data
  category). Terms of Use: minor (clarifications of the provider-terms,
  output-accuracy and other-people's-data duties, and the transmission
  license). Cookie Policy: minor (`chat_input_backup` wording only; no new
  key).
- **Notice `2026-12-voice-input` (owner approved, 2026-12-14).** The owner
  approved the exact three-bullet text in chat and chose a banner only: an
  in-app banner and a change-history entry, no email approval in
  `/admin/legal`, `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` stays off. `publishedAt`
  and `sendFrom` are `2026-12-14T15:00:00Z`, `effectiveAt` is `2027-01-17`
  (33 days), and `alreadyAvailable` is true because the `voice-input` flag is
  released to everyone with the deploy. If the text deploys after
  2026-12-16, all three dates move together so the real lead stays at least
  30 days. The `privacy-policy` revision now names this notice.
  `CURRENT_CONSENT_VERSION` is unchanged.
- **Notice `2026-12-feedback` (owner approved, 2026-12-14).** Feedback and
  ratings (BES-603). The owner approved the three-bullet text in chat and, on
  a decision card, releasing the `feedback` flag to everyone at once with a
  banner only: no email approval in `/admin/legal`,
  `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` stays off. `publishedAt` and `sendFrom`
  are `2026-12-14T21:00:00Z`, `effectiveAt` is `2027-01-17` (33 days), and
  `alreadyAvailable` is true. The `privacy-policy` revision now names this
  notice; the Cookie Policy change (Turnstile on the feedback form) is minor.
  `CURRENT_CONSENT_VERSION` is unchanged.

## 2026-12-14 Voice input for every provider (BES-608): decisions

Engineer-drafted, not lawyer-reviewed.

- **Providers.** Voice input now also runs on direct xAI, DeepSeek and Qwen
  keys and on voice models under the user's own Vercel AI Gateway, OpenRouter
  and Cloudflare AI Gateway accounts (Cloudflare over its REST API on the
  user's token, never Besidka's binding or bill). "Automatic" picks only a
  direct provider, never a gateway.
- **Separate voice consent (owner decision D1).** The Art. 49(1)(a) chat
  consent names messages, files, chat excerpts and memory, not recordings.
  DeepSeek, Qwen and every transfer-list vendor reached through a gateway
  (`resolveTransferConsentProviderId()`) need their own voice consent,
  stored as `voice_<provider>` in `provider_transfer_consents`
  (`getTransferConsentKey(provider, 'voice')`). The chat consent never covers
  voice and the voice consent never covers chats. Deleting a DeepSeek or Qwen
  key withdraws both. The route answers 403 `TRANSFER_CONSENT_REQUIRED` with
  `purpose: 'voice'`, and the client asks before the microphone opens.
- **Privacy Policy text.** The owner approved the exact text on 2026-12-14
  (project file `bes-23/privacy-608-draft.md`). A user who picks DeepSeek or
  Qwen also sees the voice consent before the first recording.
- **Notice `2026-12-voice-input-providers` (owner approved, 2026-12-15).**
  The owner approved the exact three-bullet text on a decision card and
  chose a banner only: an in-app banner and a change-history entry, no email
  approval in `/admin/legal`, `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` stays off.
  `publishedAt` and `sendFrom` are `2026-12-15T09:00:00Z`, `effectiveAt` is
  `2027-01-18` (owner approved on a second card, so the lead with the
  delivery buffer is at least 33 days), and `alreadyAvailable` is true. If
  the text deploys after 2026-12-17, all three dates move together so the real lead stays at
  least 30 days. The `privacy-policy` revision now names this notice.
  `CURRENT_CONSENT_VERSION` is unchanged.
- **Records.** Art. 30 row 4a and DPIA section 3.18 and risk 123.

## 2026-12-24 Connector consent text (BES-446): decisions

Engineer-drafted, not lawyer-reviewed.

- **Text.** The owner approved two exact sentences on 2026-12-24, and one
  checkbox stays. Risks of a server outside the EEA (EDPB 2/2018, p. 7:
  consent under Art. 49(1)(a) must be informed of them): "There you may not be
  able to enforce your data protection rights, and public authorities may be
  able to access the data." Auto mode: "In Auto mode, the AI can use this
  connector in any chat without you turning it on there first."
- **Everyone with a connector agrees once more.** `CONNECTOR_CONSENT_VERSION`
  is `2026-12-a`. Until the user agrees, nothing is sent to that server. The
  sign-in and the tool settings stay.
- **Not chosen.** Three separate checkboxes (sensitive data, transfer,
  storage), and leaving the text as it was.
- **No announcement.** No email, no `LEGAL_NOTICES` entry, no change of the
  Privacy Policy. `CURRENT_CONSENT_VERSION` is unchanged.
- **Records.** Art. 30 change log, DPIA section 6, item 34.

## 2026-12-25 Custom deep research (BES-289): decisions

Engineer-drafted, not lawyer-reviewed. Pre-check:
`docs/legal/prechecks/research.md`.

- **Text.** Privacy Policy, "Deep research with your search key": what the
  model and the search provider get, what is kept, the background task and
  people named in sources. Terms: background costs on the user's keys, no
  research on private persons without a lawful reason, the search provider's
  own rules for its results.
- **Published before the release on purpose.** The flag `research.custom` is
  `internal`, and the text says what the code does.
- **Provider terms.** The owner accepted the open questions about the Brave
  and Exa terms on 2026-12-24 instead of waiting for their answers. Result and
  page text is never stored. Reports can be shared like any chat, against the
  advice of the pre-check.
- **Exports (BES-274).** A report can be saved as a document or an artifact.
  Such an artifact can get a public link like any artifact: the engineer reads
  the decision about shared chats as covering it, because the link shows the
  same report. The owner was not asked about it separately. The export makes no
  new recipient or purpose, so its paragraph in the Privacy Policy is minor.
- **Material, not announced.** A new purpose is material (WP260), so the hash
  is recorded as `material`. No `LEGAL_NOTICES` entry was added, because
  nobody can use the feature yet. The entry came with
  the release (BES-503, below).
  `CURRENT_CONSENT_VERSION` is unchanged.
- **Records.** Art. 30 row 5a, DPIA 3.20 with its risk rows and residual item,
  breach runbook 2.2.

## 2026-12-25 Deep research with Anthropic's web search (BES-714): decisions

Engineer-drafted, not lawyer-reviewed. The owner asked for the feature and
gave standing approval for the legal text of this work (2026-12-24).

- **Text.** The Privacy Policy section is now "Deep research on a chat model".
  It and the Terms say that Anthropic can run the searches on the user's
  Anthropic key, that its results cannot be screened, and that the cost limit
  is approximate there.
- **Search companies of Anthropic.** Its list of subprocessors names Brave
  Search, TurboPuffer and Parallel Web Systems for web search (read
  2026-12-25). The Privacy Policy says so and links to the list.
- **What comes back** also holds short quotes and encrypted page text. Besidka
  stores neither.
- **Minor.** The recipient is the provider that the user picked for the run
  anyway, and it gets nothing new. The purpose and what Besidka keeps are
  unchanged. The feature is still `internal`.
- **The notice of the release** (BES-503) has to name this search too.
- **Records.** Art. 30 row 5a, DPIA 3.20.

## 2026-12-25 Deep research with the search of every direct provider (BES-725): decisions

Engineer-drafted, not lawyer-reviewed. The owner asked for the change under the
same notice and gave standing approval for its legal text (2026-12-24).

- **Text.** The Privacy Policy names two ways. Anthropic, OpenAI, Google, xAI and
  Qwen search inside the answer of the model: Besidka gets queries and addresses
  back, cannot screen the results, and the cost limit is approximate. DeepSeek
  and Moonshot AI have a separate search service: the server sends each query and
  gets extracts back, as with Brave or Exa, and TypeSafe AI screens them when the
  user left that check on. The Terms say who bills and where the limit is
  approximate.
- **Minor.** The queries go to the provider that the user picked for the run. It
  gets the same request, results and notes anyway, so there is no new recipient,
  purpose, basis, country or retention. The transfer consent for DeepSeek and
  Qwen gates the start as before.
- **The notice `2026-12-deep-research`** says "the built-in search of the model's
  provider" instead of naming Claude and Anthropic. Its dates do not change, and
  no email goes out. `CURRENT_CONSENT_VERSION` is unchanged.
- **Google's terms.** Grounding with Google Search asks an app to show Google's
  Search Suggestions with a grounded answer. Besidka does not, in a chat or in a
  report. A known gap, told to the owner on 2026-12-25. Besidka does not open
  Google's redirect links and keeps no interim results after the run.
- **Records.** Art. 30 row 5a, DPIA 3.20.

## 2026-12-26 Deep research reads the end of the chat (BES-741): decisions

Engineer-drafted, not lawyer-reviewed. It rests on the owner's standing approval
of legal changes (2026-12-24).

- **Text.** The Privacy Policy said that the rest of the chat is not sent. A
  follow-up question then lost its subject. Now the model that the user picked
  gets the text of up to 8 of the last messages, about 6,000 characters, only to
  write one sentence that says what the request is about. Only that sentence
  goes on to the questions, the plan, the searches and the report. The
  assistant's replies among these messages can repeat files, memory or connector
  results, and the policy says so. A copy of these messages stays in R2 until
  the run ends, like the working notes.
- **Search queries** can name what the request points to. The prompt asks for
  nothing else from the chat. Code checks the sentence for the private names that
  the model lists, not the queries, and the policy says that this does not catch
  everything.
- **Requests before the start card.** The questions were one request outside of
  the estimate and the limit. Now they are one or two, because questions in the
  wrong language are asked for again (BES-742), and two to four small ones inside
  a chat. The policy and the Terms say so.
- **Hosted research agents** work the same way. In a chat with Google data they
  get no earlier messages, because their searches leave the allow-list. This
  makes the known gap (DPIA item 38) smaller.
- **Named in the notice `2026-12-deep-research`.** Recipient, purpose, basis,
  country and retention are the same as for a chat message, but the change
  loosens a limit that the policy had published. The notice is a day old and
  takes effect on 2027-01-28, so its text names the change. Its dates do not
  change, and no email goes out. `CURRENT_CONSENT_VERSION` is unchanged.
- **Records.** Art. 30 row 5a, DPIA 3.20 and item 38.

## 2026-12-25 Log lines of deep research (BES-718): decisions

Engineer-drafted, not lawyer-reviewed. The owner asked for the metrics and gave
standing approval for the legal text they need (2026-12-24).

- **Text.** "Operational logging" in the Privacy Policy gets a line about deep
  research. Some of these facts were in the logs before and had no line.
- **What is new in the logs.** One line for each ended run: outcome, provider,
  gateway, model, size, search provider, number of sources, searches and page
  reads, time, estimated cost, error code. Besidka already stores all of it
  with the job. Never the request, a query, a page or the report.
- **Named because they were in the logs already.** The cost limit of the user,
  the number of clarifying questions, the format of an export.
- **Error messages of a provider.** The code of a run logs the error name, the
  code and the HTTP status, not the message, because a provider can repeat the
  request in it. One path is left: a start or the clarifying questions that a
  provider refuses answer the user with the provider's own reason, and the
  request log keeps the error of that answer. The policy says so instead of
  promising more than the code does.
- **Voice chats.** The reports of a running call now name the provider and the
  model, which the policy says already.
- **Minor.** Same purpose (keeping the service working), basis (Art. 6(1)(f)),
  recipients (Cloudflare and Axiom) and retention (30 days). No
  `LEGAL_NOTICES` entry and no consent version bump.
- **Records.** Art. 30 row 15.

## 2026-12-25 Deep research opens to everyone (BES-503): decisions

- **Notice `2026-12-deep-research`.** On 2026-12-25 the owner asked in chat to
  open the feature, which includes this notice. The final wording was posted to
  the owner before the merge and rests on the standing approval of legal
  changes of 2026-12-24. A banner and a change-history entry only: no email
  approval in `/admin/legal`, `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` stays off.
  `publishedAt` and `sendFrom` are
  `2026-12-25T15:00:00Z`, `effectiveAt` is `2027-01-28` (33 days with the
  buffer), and `alreadyAvailable` is true.
- **It names** the user's own keys, the background run, the estimate and the
  cost limit, the recipients (the picked model, Exa, Brave, Anthropic), what
  is kept, and the new rule of the Terms about private persons.
- **The page texts did not change.** Both revisions now name this notice.
  `CURRENT_CONSENT_VERSION` is unchanged.
- **Off until the user turns it on in Labs**, because it spends their keys.
- **Records.** The status in Art. 30 row 5a and DPIA 3.20.

## 2026-12-25 No push on a device in use (BES-724): decisions

- **Minor change of the Privacy Policy**, section "Push notifications": a
  ready response or research report is announced only to browsers where Besidka
  is not on screen, a browser with Besidka on screen renews its last-open time
  every 15 seconds, and the generic text and link are stored for a few seconds
  until the open page shows them.
- **Why minor.** The last-open time was already stored, one value per
  subscription is kept, and the text and link are the ones the push already
  carried. Purpose, basis (consent), recipients and the 60 days are the same.
- **No `LEGAL_NOTICES` entry, no `CURRENT_CONSENT_VERSION` bump, no approval.**
  The text rests on the standing approval of legal changes of 2026-12-24.
- **Records.** Art. 30 row 19. How it works: `docs/push-notifications.md`,
  "Devices in use".

## 2026-12-25 Voice chats (BES-702): decisions

Engineer-drafted, not lawyer-reviewed. The owner gave standing approval for
the legal changes that voice chats need (2026-12-24).

- **Text before release.** The Privacy Policy section "Voice chats" and the
  Terms go live while the `voice-chat` flag is `internal`. The section says
  that voice chats open to accounts step by step.
- **What is new compared with voice input.** The sound goes from the browser
  straight to OpenAI, so OpenAI sees the IP address and Besidka never holds
  the sound. The microphone stays open for the whole call. OpenAI also gets
  text of the chat (the last messages, the answers to read aloud and the rest
  of an answer the user interrupts), also when the chat model is of another
  provider. Besidka keeps a record of each call (`voice_calls`).
- **Google data.** A chat that holds Google data may start a voice chat,
  because OpenAI is on the allowed list. OpenAI then gets text made from that
  data, also when it is not the provider of the chat. "Where Google data
  goes", Limited Use and Transfers in the Privacy Policy name it.
- **A call without a chat** (started on the new chat page and ended before the
  first question) keeps `chat_id` null, so its record stays until the account
  is deleted. The retention table says so.
- **Not Art. 9 biometric data**, for the reasons of voice input above.
- **Basis.** Contract, Art. 6(1)(b), at the user's request each time, after a
  first-use notice that the start route checks. Special categories: the chat
  consent `2026-11-a`, because it names the AI providers whose keys the user
  adds. `CURRENT_CONSENT_VERSION` stays unchanged. OpenAI needs no transfer
  consent.
- **Provider facts**, read on 2026-12-25 in OpenAI's "Your data" page: no
  training on API data unless the account opts in; `/v1/live/sessions` has abuse-monitoring logs of 30
  days and application state only for a stored session. Besidka sends
  `store: false`.
- **Classification (WP260).** Material once users can open the feature. No
  user can open it now, so the text ships without a `LEGAL_NOTICES` entry.
  **The change that opens the flag must add the notice** (banner and
  change history, no email) with dates by "How to add a notice" and this text:
  - "Voice chats. You can now talk with the assistant out loud with your own
    OpenAI key. See the Privacy Policy."
  - "Your voice goes straight from your browser to OpenAI, together with the
    last messages of the chat and the answers during the voice chat, also when
    your chat model is of another provider. Besidka never receives the sound."
  - "The microphone stays open until you mute it or end the voice chat, so it
    can pick up people near you. Your voice is never used to identify you."
- **Records.** Art. 30 row 4b, DPIA section 3.21 and risks 131 and 132.

### Google as a second voice provider (BES-703, 2026-12-25)

- **New recipient of voice chats, no new recipient of Besidka.** The user can
  pick Google (Gemini Live 1) with their own Gemini key. The sound, the last
  messages of the chat and the answers then go to Google in place of OpenAI.
  Google is already a recipient of chats and of voice input, so there is no new
  country, purpose or basis, and `CURRENT_CONSENT_VERSION` stays unchanged.
- **Never a silent switch.** Without a choice OpenAI is used when it has a
  key. The first-use notice is asked for each provider and names what Google
  may do with a free key.
- **Google data.** Google Gemini is a recipient only with a key confirmed as
  paid. The guard runs at the start of a call, with each spoken question, and
  before the Google tools are offered in a call.
- **Provider facts**, read on 2026-12-25 in the Gemini API docs: Live sessions
  require `store: false`; the state of a session is in memory for at most 24
  hours and one hour after the last connection.
- **Not told to users by a notice.** The flag is still `internal`. The notice
  for the release (text above) must then say "with your own OpenAI or Google
  key" and "straight from your browser to that provider".

### xAI and Vercel AI Gateway for voice chats (BES-711, 2026-12-25)

- **New recipients of voice chats, no new recipient of Besidka.** The user can
  pick xAI (Grok Voice 3.0) with their own key, or OpenAI's GPT-Live under
  their own Vercel AI Gateway account. Both are already recipients of chats and
  of voice input, so there is no new country, purpose or basis, and
  `CURRENT_CONSENT_VERSION` stays unchanged.
- **Two companies with a gateway.** Vercel passes the call on to OpenAI. The
  first-use notice names both. A gateway is used only for a voice model picked
  under it, never by default.
- **Direct connection.** The sound goes over an encrypted WebSocket from the
  browser to xAI or Vercel. Besidka exchanges the key for a short-lived token;
  the browser never gets the key.
- **Google data.** xAI is on the allowed list. Vercel is refused in a voice
  chat, because a live session cannot ask for zero data retention.
- **Provider facts**, read on 2026-12-25: xAI keeps API requests and answers 30
  days for abuse checks, does not train on them without permission, and stores
  no voice sound with zero data retention (docs.grok.com, security FAQ and
  voice page); it watermarks the voice. Vercel deletes prompts and answers after
  the request and sends `store: false` upstream, which "alone does not
  establish zero data retention" (AI Gateway docs, ZDR and GPT-Live pages).
- **Not told to users by a notice** in this change, because the flag was still
  `internal`.

### Voice chats open to users (BES-708, 2026-12-25)

- **The notice** `2026-12-voice-chats` (banner and change history) ships in the
  change that turns the `voice-chat` flag to `releasedFeature`. It names
  OpenAI, Google, xAI and Vercel AI Gateway, and the short notes on how the
  work goes (BES-722), and replaces the draft above. `publishedAt` and
  `sendFrom` are `2026-12-25T20:00:00Z`, at or after the deploy. If the change
  goes live later, both move. `effectiveAt` is `2027-01-31`, which leaves 33
  days until the end of 2026-12-28.
- **One banner.** The app shows only the newest notice, so this one replaces
  `2026-12-deep-research` hours after that one was published. Accepted, as with
  the artifacts notice: both features are off until the user turns them on in
  Labs, and both entries are in the change history that the banner links to.
- **No email.** The owner does not approve one in `/admin/legal`: the feature
  is off until the user turns it on in Labs and confirms the first-use notice,
  so nobody's data reaches a voice provider without both steps.
- **Policy text.** "Voice chats" no longer says that accounts get them step by
  step. It says that they are off until the user turns them on in Labs.

### Progress notes in voice chats (BES-722, 2026-12-25)

- **What.** While the user waits, the browser sends the voice provider short
  notes, so that the voice can say how the work goes: the kind of step
  ("searching the web", "working with the calendar"), counts and the seconds
  waited. Never a search query, a name of a file, app or person, an address, or
  a result (`app/utils/voice-chat/progress.ts`, with a test for this).
- **Minor (WP260).** The provider already gets the end of the chat and every
  answer. Same recipient, purpose, basis, country and retention.
- **Google data.** The kind of a Google step and its count reach only a voice
  provider that may get Google data, because no other call offers those tools.

## 2026-12-26 Read aloud (BES-704): decisions

Engineer-drafted, not lawyer-reviewed. The wording rests on the owner's
standing approval of legal changes of 2026-12-24.

- **Text before release.** The Privacy Policy section "Read aloud" and the
  Terms go live while the `read-aloud` flag is `internal`.
- **Two ways.** The voice of the device reads without sending anything: the
  app uses only voices with `localService`, because Chrome also lists online
  voices of Google. A voice of a provider gets the text of the one reply the
  user chose, from the server, on the user's own key.
- **New flow, no new recipient of Besidka.** The provider of the voice can be
  another one than the provider of the chat, so it gets a reply that, for
  example, Anthropic wrote. The first-use notice names the recipient, the
  route checks that it was accepted, and it is asked for each provider and
  gateway. All recipients, ElevenLabs behind a gateway among them, are already
  named for chats or voice input.
- **Never a silent choice of a gateway, DeepSeek or Qwen.** Without a choice
  only Google, OpenAI and xAI are used, in this order, and else the device.
- **Transfer.** DeepSeek and Qwen need the transfer consent of the chats. The
  voice consent of voice input covers recordings of the user, and none exist
  here. No Moonshot AI voice exists.
- **Google data.** The recipient check of a message runs for the voice too.
  DeepSeek, Qwen and every gateway are refused in such a chat, because the
  speech requests cannot ask for zero data retention.
- **Basis.** Contract, Art. 6(1)(b), at the user's request each time. Special
  categories: the chat consent `2026-11-a`. `CURRENT_CONSENT_VERSION` stays
  unchanged. No voice of the user is processed.
- **AI Act, Art. 50.** The user presses "Read aloud" on a reply of an AI, the
  notice and the policy say that the voice is made by AI, and the sound is
  not offered as a file.
- **Classification (WP260).** Material once users can open the feature. No
  user can open it now, so the text ships without a `LEGAL_NOTICES` entry.
  **The change that opens the flag must add the notice** (banner and change
  history, no email).
- **Records.** Art. 30 row 4c, DPIA section 3.23 and risk 137.

### Voice chats without a live voice model (BES-704)

- **What.** The voice input model hears the user, the chat model answers and the
  read aloud voice speaks. It is used when no key of the user has a live voice
  model, or when the user picks it.
- **What differs from a live voice model.** The sound of the user goes through
  the Worker, like dictation, and no earlier messages go to the voice services.
  So the Privacy Policy has a section of its own for it.
- **No new recipient, purpose, basis or consent.** The first-use notice names
  both companies. It has an acknowledgement of its own and also saves those of
  dictation and read aloud. The server checks all three at the start, and that
  of the company with each phrase and part.
- **Transfer.** The phrases need the voice consent of DeepSeek or Qwen, the
  answers their chat consent.
- **Google data.** The provider of the read aloud voice passes the recipient
  check at the start, with each spoken question and with each part. The voice
  input provider gets only what the user says, as in dictation.
- **Classification.** It needs the flag `read-aloud`, which is internal. The
  change that opens that flag announces both in one `LEGAL_NOTICES` entry.

## 2026-12-26 Brave and Exa search text (BES-685): decisions

Engineer-drafted, not lawyer-reviewed. The wording rests on the owner's
standing approval of legal changes of 2026-12-24.

- **Retention row.** "How long I keep things" names the text of Brave and Exa
  results in a reply that waits for an approval or for its next round: up to 24
  hours in KV after the reply last stopped (`tool-approval:result:<id>`,
  `server/utils/tool-approval/transient-results.ts`, live since BES-317). Before,
  only the general row about pending approvals covered it.
- **"The search provider you choose"** now says what a request holds (the query
  and settings of the search), what the model can put into a query, and what is
  stored with the reply (query, title, address, date and cost, not the text).
- **Correction: a search after a private read.** "Where the results go" still
  said that Brave and Exa are refused after the model read Besidka data, and
  that Anthropic's own search stays available. Since BES-630 (2026-12-15) the
  user's setting "Search after reading your data" decides: Needs approval by
  default, with the exact query on the card. The policy now says so, and names
  the exceptions: data which Besidka put into the prompt itself and the text of
  a skill do not count as a read, and a user who switches Tool approvals off in
  Labs gets no card at all (DPIA row 124).
- **Logs.** The line about searches adds the search level and the price of an
  Exa search, which the request log already held.
- **Exa search level.** The policy says that Exa gets the level the user
  picked. This is true also after an approval and in a later round only since
  the fix of BES-746, which goes live before this text.
- **Why minor.** Same recipients, purpose, basis, country and retention.
  Against it: the old text promised a refusal, so a published protection became
  weaker, and BES-519 called a similar case likely material. It is still minor:
  with Tool approvals on (the default), such a search leaves only after the user
  approves its query or chose Always allow, where a warning says what it means.
  With Tool approvals off there was no guard before BES-630 either, so for those
  users only the text was wrong, not the data flow. No `LEGAL_NOTICES` entry, no
  `CURRENT_CONSENT_VERSION` bump, no approval in `/admin/legal`.
- **Deep research** was compared with the code and its search part needs no
  change: up to 40 queries, for Exa also up to 60 page addresses, no stored text.
- **Summary and Terms of Use.** Both said that the model writes the query from
  the message or the prompt. It can also use other text of the chat, so both say
  so now. Minor, the same reason.
- **Records.** Art. 30 row 5.

## 2026-12-25 Google edits and skill scripts open to everyone (BES-739): decisions

- **What opens.** `google.docs-edit` and `skills.scripts` become
  `releasedFeature`. The owner asked for it in chat on 2026-12-25.
- **Notice `2026-12-google-edits-skill-scripts`** (banner and change history).
  It rests on the owner's standing approval of legal changes of 2026-12-24.
  `publishedAt` and `sendFrom` are `2026-12-26T00:00:00Z`, `effectiveAt` is
  `2027-01-31`, and `alreadyAvailable` is true. If the change goes live more
  than a day later, all three move.
- **Why a notice.** `2026-12-google-docs-edit` speaks of suggestions in a Doc
  only. The Sheets edits, Always allow on the user's own client (BES-651) and
  the skill change in a chat with Google data (BES-652) were recorded as not
  announced. Skill scripts have one clause in
  `2026-12-google-connectors-skills`.
- **One banner.** The app shows only the newest notice, so this one replaces
  `2026-12-voice-chats`. Accepted, as with the notices before it.
- **The page texts did not change.** They already describe both features.
  `CURRENT_CONSENT_VERSION` is unchanged and no email is approved.
- **Switches.** Skill scripts spend the user's Anthropic key, so they stay off
  until the user turns them on in Labs. The Google edits spend nothing: their
  Labs switch is on, but works only once the user turns on Google Drive there.
  Each tool can also be set to Blocked.
- **Records.** Art. 30 row 10d, DPIA 3.16, 3.17 and risk 92.

## 2026-12-28 Default models of the site (BES-797): decisions

Engineer-drafted, not lawyer-reviewed. The wording rests on the owner's
standing approval of legal changes of 2026-12-24.

- **What changes.** An admin can set the model that dictation, voice chat, read
  aloud and background work use for a person who picked none. So the provider for
  such a person can be another one than before, always one they have a key for.
- **Text.** The Privacy Policy names the site's default before the old order in
  Voice input, Voice chats, Read aloud and the memory recipients.
- **Told first.** The first-use notices of voice input, voice chats and read
  aloud are per provider, so a new default asks again before anything is sent.
  The server checks those of voice chats and read aloud, and the app that of
  voice input, as before. The transfer consents for DeepSeek and Qwen still
  apply. Read aloud has no site default from these two.
- **Never while a page is open.** The server uses the model that the page shows,
  so a change by an admin does not move a recording that is under way.
- **Classification.** Minor: same recipients, purpose, basis and retention, and a
  saved choice never changes. No notice, no consent version bump.

## 2026-12-29 Organizations (BES-769): decisions

Engineer-drafted, not lawyer-reviewed. The wording rests on the owner's
standing approval of legal changes of 2026-12-24.

- **Roles.** The organization is the controller of what is in its space. Besidka
  is its processor (Art. 28), and stays the controller for accounts, sign-in,
  consents, security, logs, abuse limits, reports and the admin area. Members
  cannot decide alone what happens in a space of a company, so the older model
  (Besidka as the only controller) does not fit there.
- **The Art. 28 contract is a section of the Terms** ("Data processing for an
  organization"), not a separate page or a file to sign. Art. 28(9) allows an
  electronic form. The page that creates an organization says above the button
  that the person accepts it for the organization. The proof is the
  organization row and the owner's membership with their times, so no column
  was added. If the text changes in a way that matters, that is a legal notice
  as for the rest of the Terms.
- **Private content of members.** The contract says that the organization gives
  no instruction to show it to owners or admins, and that a member who asks for
  a copy or the deletion of their own private content is answered directly.
  This keeps the rule of the product: an admin never sees the text of a chat.
- **Sub-processors: Cloudflare, and Axiom named beside it.** AI providers,
  gateways, search providers, TypeSafe AI, connectors, Google, the identity
  provider and the monitoring service are chosen by the organization, which
  holds the account there. They are not processors of Besidka, as in the
  section "Independent controller vs. processor classification". A new
  sub-processor needs 30 days of notice to the owners.
- **`CURRENT_CONSENT_VERSION` is unchanged.** In an organization the
  organization needs its own basis under Art. 6 and Art. 9. An employee can
  rarely give free consent to an employer, so the texts do not present the
  consent in the app as the basis of the organization. The consent gate and the
  transfer consents still run for each person, as a safeguard and for the
  personal space. An owner who saves one account for everyone gives an
  instruction for the organization, not a consent for the members.
- **One section with a rule, and short pointers.** The Privacy Policy has a
  section "Organizations" that goes first for data in an organization. Other
  sections got a pointer only where their sentence would be wrong there ("your
  own key", "only you").
- **Joining is always said before.** Connecting a company account in Profile,
  Security also makes the person a member, so its dialog says that and what
  owners and admins see (review of this change). The Terms promise it for every
  way to join.
- **Saved progress of a colleague's artifact** stays while its author shares
  that artifact or any chat in the organization, because a shared chat can show
  the artifact. The policy says this wider period, which is what the sweep does.
- **Fixed in passing.** The voice chat record names whose key it used, and the
  email list names the four emails about organizations.
- **Classification (WP260).** Material once users can open organizations. No
  user except the site admin can now, so the text ships without a
  `LEGAL_NOTICES` entry, as for "Read aloud". **The change that opens the
  `organizations` flag must add the notice** (banner and change history), and
  must check these two sentences: "At first, only accounts I choose can create
  an organization or join one" in the Privacy Policy and its twin in the Terms.
- **Draft of that notice.** Title: "Organizations". Text: "People can now use
  Besidka together in an organization. It brings its own keys, and it is
  responsible for the data in its space. Its owners and admins see your name,
  email address, role and how much you use its keys, never your private chats.
  The Terms now have the rules for organizations and the data processing terms.
  Nothing changes for your personal space."
- **Not covered.** Keys that the site pays for (BES-809) are a separate change
  with its own legal text.
- **Records.** Art. 30 rows 37 to 39 and section 5a, DPIA section 3.24 and risks
  138 to 143, breach runbook section 5.3.

## Not legal advice

The whole legal package is engineer-drafted and has not been reviewed by a
lawyer: the three pages, the consent gate copy, the DPIA (`docs/legal/dpia.md`)
and the Art. 30 record (`docs/legal/art30-record.md`). They were drafted from
requirements analyses and primary-source reading, not by counsel. The items most
worth a Polish `radca prawny`'s eye are the address conclusion above, the
Art. 9 special-category position (including that refusing the consent blocks
sending), and the Art. 49(1)(a) transfer consent for repeated transfers to
China and Singapore. See `docs/legal-memory-sensitive-data.md`.

## 2026-12-26 Saved progress and AI requests of artifacts open to everyone (BES-740): decisions

- **What opens.** `artifacts.storage` and `artifacts.llm-bridge` become
  `releasedFeature`. The owner asked for it in chat on 2026-12-25.
- **What stays closed.** `artifacts.share`. The owner decided on 2026-12-25 that
  public links open to everyone only after they have their own domain and
  Cloudflare account (BES-743, DPIA row 54). The sentence "At first, only
  accounts I invite" stays in the Privacy Policy and the Terms.
- **Two separate first-use consents** (pre-check A-12, owner item 2, option C),
  not a wider account consent. The account consent `2026-11-a` does not name
  what an artifact saves or sends, and `2026-12-artifacts` promised that both
  features start only after a consent to a text that names them. Option A would
  have stopped sending for every user until they answered. The texts are in
  `shared/utils/artifact-consent.ts` with their own version. See
  `docs/artifacts.md`, "Consents for saved progress and AI requests".
- **Withdrawal.** Each one on its own in Profile → Security → Privacy & consent.
  Withdrawing the consent for saved progress deletes everything saved, because
  that consent was the reason to keep it.
- **Gateways.** The policy said that an artifact uses only a key for a provider
  added directly. It can now also use a gateway model the user picks, never
  for an artifact made from Google content.
- **Notice `2026-12-artifact-progress-ai`** (banner and change history).
  It rests on the owner's standing approval of legal changes of 2026-12-24.
  `publishedAt` and `sendFrom` are `2026-12-26T08:00:00Z`, `effectiveAt` is
  `2027-02-01`, and `alreadyAvailable` is true. If the change goes live more
  than a day later, all three move. The app shows only the newest notice, so
  it replaces `2026-12-google-edits-skill-scripts`. Accepted, as before.
- **`CURRENT_CONSENT_VERSION` is unchanged** and no email is approved.
- **Records.** Art. 30 rows 29, 30, 31 and M12, DPIA 3.13 and risks 50, 52, 54
  and 59.

## 2026-12-26 Suggestions in shared Google Docs (BES-554): decisions

- **What changes.** The assistant can add suggestions to a picked Google Doc
  that is shared, belongs to someone else or is on a shared drive. The owner
  asked for the ticket in chat on 2026-12-26. The flag is `google.docs-edit`,
  open to everyone since BES-739.
- **Why a notice.** The Privacy Policy and the notices
  `2026-12-google-docs-edit` and `2026-12-google-edits-skill-scripts` said
  that only Docs the user owns and has not shared are changed. Now other
  people see what is written, so the change is material.
- **Notice `2026-12-google-shared-doc-suggestions`** (banner and change
  history). It rests on the owner's standing approval of legal changes of
  2026-12-24. `publishedAt` and `sendFrom` are `2026-12-26T14:00:00Z`,
  `effectiveAt` is `2027-02-02`, and `alreadyAvailable` is true. If the change
  goes live more than a day later, all three move. The app shows only the
  newest notice, so it replaces `2026-12-artifact-progress-ai`. Accepted, as
  before.
- **No Always allow.** The tool asks every time on both clients, so nothing
  reaches other people without the user's approval of the exact text.
- **`CURRENT_CONSENT_VERSION` is unchanged** and no email is approved. The
  Terms of Use do not change.
- **Records.** Art. 30 rows 33 and 34, DPIA 3.17 and risks 101, 105 and 133,
  pre-check rows 13, 14 and 18.

## 2026-12-26 Read aloud and voice chats without a live voice model open to everyone (BES-704): decisions

- **What opens.** `read-aloud` becomes `releasedFeature`. It also opens voice
  chats on dictation and read aloud, which need this flag.
- **Notice `2026-12-read-aloud`** (banner and change history). It rests on the
  owner's standing approval of legal changes of 2026-12-24. `publishedAt` and
  `sendFrom` are `2026-12-26T19:15:00Z`, `effectiveAt` is `2027-02-03`, and
  `alreadyAvailable` is true. If the change goes live more than a day later,
  all three move. The app shows only the newest notice, so it replaces
  `2026-12-google-shared-doc-suggestions`. Accepted, as before.
- **No Labs opt-in for read aloud.** A reply is read only after the user chooses
  Read aloud, like dictation (BES-23 D13), and a provider gets a text only
  after the first-use notice. Labs has a switch to turn it off. Voice chats
  keep their opt-in.
- **The page texts did not change.** They already describe both.
  `CURRENT_CONSENT_VERSION` is unchanged and no email is approved.
- **Records.** Art. 30 rows 4b and 4c, DPIA 3.23.

## 2027-01-02 Voice chats without a Labs opt-in (BES-702): decisions

Engineer-drafted, not lawyer-reviewed. The owner asked for this change on
2027-01-02 and approved the change of the Privacy Policy and the merge without
reading the wording.

- **What changes.** The `voice-chat` flag is declared `spend: 'none'` and
  `optIn: 'none'`, like `voice-input` and `read-aloud`. The start button shows
  for every account. Who had turned voice chat off in Labs keeps it off.
- **Why.** A voice chat starts only when the user presses its button, and needs
  a saved key.
- **The first-use notice stays.** Before the first voice chat with a provider it
  says where the voice goes, and the start route refuses a call without it. The
  button alone does not tell the user that, nor that the microphone stays open.
- **Policy text.** "How a feature reaches your account" said that a feature on
  the user's keys never switches on by itself. It now names voice input, voice
  chats and read aloud as the exceptions. Voice input and read aloud were missing
  there since they opened. "Voice chats" and the summary no longer say that
  voice chats are off until the user turns them on.
- **Minor (WP260), a close call.** No item of the materiality checklist applies:
  same purpose, basis, recipients, countries, retention and rights, and nothing
  is sent without the same press and notice. But the text takes back a promise about the Labs
  switch, so the owner may still want to announce it.
- **No notice was added.** The owner gave no approval for a `LEGAL_NOTICES`
  entry. `CURRENT_CONSENT_VERSION` is unchanged and no email is approved.
- **Records.** Art. 30 row 4b, DPIA 3.21.
