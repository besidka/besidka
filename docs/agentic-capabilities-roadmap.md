# Agentic capabilities roadmap

Renumbered 2026-11-30: old 4 (connectors, Google, skills) is now 3; old 3 (research) is now 4.
Older dated notes in this file and in other docs use the new numbers.

2026-12-01: phases 0 to 3 are live for all users (see #1202); open items are listed under 'Open after phases 0 to 3'

2026-12-26: phase 5 is live too. Phases 6 and 7 wait until the first stable
version is out. What comes before it: `docs/stable-version-plan.md`.

Status: **phases 0 to 5 live** (plan written 2026-11-08). This
file is the source of truth for the program. The Linear project
"Agentic capabilities" (P-BES-3) holds the tickets, and the Linear document of
the same name points here once the docs sync has mirrored this file. Every
ticket that merges updates the status table in section 2. **Order amended on
2026-11-13 (S-0):** 3c (skills and commands) moves ahead of Phase 4, because
the owner deferred deep research on 2026-11-12. **Order amended again on
2026-11-21:** Phase 3b (Google) now runs before Phase 4 (custom research), and
nothing else starts until 3b is finished. The status table in section 2 was
refreshed on 2026-11-22 against `main`; the 3b row was updated on 2026-11-23
against the umbrella branch and on 2026-11-28 after the merge.

## 1. Goal

Grow Besidka toward claude.ai-class capabilities (artifacts, documents, deep
research, connectors, skills, Google Drive) while keeping three properties:

- **BYOK.** Heavy work runs on the user's own provider and search keys or in
  their browser, never on the host's money.
- **About $0 for the host** in production (cost model in section 5).
- **Host-portable.** Cloudflare today; a VPS, Vercel or AWS later. Platform
  specifics stay behind small interfaces (`JobRunner`, `BlobStore`, P0-5).

Rule for every phase: **maximize MCP coverage except chatting and spending
the user's keys.** Listing, sharing, access lists, artifacts, documents from a
supplied spec, and connector and skill management go into MCP. Starting a
research run or anything else that spends a key does not
(`docs/mcp-server.md`, "What MCP does not do").

## 2. Phases and status

| Phase | Scope | Linear | State |
|---|---|---|---|
| 0 Foundation | Per-user feature access, admin, rollout and A/B, Labs, shared side panel, chat context panel, larger file manager | BES-224 | **Live.** Feature access tables (#741), Labs page (#755), shared side panel (#748), chat context panel (#749), larger file manager (#733), scheduled rollouts and the notice-gated rollout switch (#762), the pre-check and records (#731, #754), the owner approval for legal notices (#911). Since #1202 the released flags resolve through the registry default, not through the rollout gate. Open: P0-10 (Flagship adapter) waits on Flagship GA. Not verified: P0-15 (launch content) |
| 1 Artifacts | Sandboxed HTML/React/SVG/Mermaid/Markdown artifacts, versions, per-viewer storage, LLM bridge on the viewer's key, public shares | BES-225 | **Live for all users since 2026-11-30 (#1202):** `artifacts`, `artifacts.react`, `artifacts.mcp`. Built: runtime (#751), store (#764), chat tools (#765), panel (#767), code blocks (#768), viewer storage (#769), LLM bridge (#770), public links and reports (#771), MCP tools (#772), History tab (#773), evals and rollout plan (#778, `docs/artifacts.md`), the Besidka look (#784), legal (#763). **Live for all users since 2026-12-26 (BES-740):** `artifacts.storage` and `artifacts.llm-bridge` (with a separate first-use consent for each, and gateway models in the bridge). **Held back:** `artifacts.share`, until public links have their own domain and Cloudflare account (BES-743, owner decision 2026-12-25). The percentage rollout planned from 2027-01-04 is not used for the released flags. Not verified: A-13 (launch content) |
| 2 Documents | PDF, DOCX, XLSX, PPTX from a validated JSON spec (hybrid renderer); provider-native code execution | BES-226 | **Live for all users since 2026-11-30 (#1202):** `documents` (with `.pdf`, `.docx`, `.xlsx`, `.pptx`, `.mcp`), `files.office`, `code-execution`, `code-execution.files`. Run code still needs the Labs opt-in, because it spends the user's key. Built: spec package (#833), renderer Worker (#836), `create_document` (#846), documents over MCP (#847), Office text extraction and attachments (#851, #852), provider-native code execution (#840), Run code as reasoning steps and Office output cards with Preview, Download and Save to Google Drive (#1215), legal (#835). **Held back:** `code-execution.skills` (not available). Not verified: D-11 (launch content) |
| 3a Connectors | User-brought remote MCP servers (OAuth client, approvals, registry search) | BES-229 | **Live for all users since 2026-11-30 (#1202):** `connectors`, `connectors.oauth`, `connectors.registry`, `tool-approvals`, and `besidka-tools` (which needs the Labs opt-in). Built: tables and catalog (#893), SSRF-safe fetch (#894), OAuth client (#896), chat tools (#897), approvals and grants (#904, #912), official registry mirror and search (#917), audit pruning (#918), MCP management tools (#920), Connectors page (#923), battle-test fixes (#987), legal C-10 (#922); `tool-approvals` and `besidka-tools` (#915, #919). **Held back:** `connectors.native` (C-11, BES-261, the native MCP path). Open: C-15 (BES-418, durable background runs), under "Open after phases 0 to 3". Not verified: C-13 (launch content) |
| 3b Google | Drive Picker with `drive.file`, built-in Drive tools, BYO Google OAuth client for Gmail and full Drive, Calendar | BES-230 | **Live for all users since 2026-11-30 (#1202):** the four `google.*` flags (`google.drive`, `google.byo`, `google.gmail`, `google.calendar`), each still behind the user's Labs opt-in. Merged on 2026-11-28 (umbrella #1015); the Google Cloud project is in production (`docs/google.md` section 4.5). The own Google client is open to every user (#1178). Built: the Drive Picker with `drive.file`, also in the installed iPhone app (#1171); Gmail search, read and draft (never sent); Calendar list, free and busy and create event without guests; Drive search and write tools (folder, file, rename, move, save), which ask for approval; per-chat service switches, per-tool Blocked or Always allow, the data guard by model provider; created-file cards, a preview and Download. **Google Sheets, Docs and Slides arrive as real .xlsx, .docx and .pptx files**, work with Run code, and save back to Drive (#1207, BES-519 step 1). Run code shows as reasoning steps, Office files get output cards, and the built-in `google-sheets`, `google-docs` and `google-slides` skills ship (#1215). The Google files guide is public (#1209, #1211). Legal: G-10 (#1176), breach runbook lines (#1199), the Limited Use line on the connection pages (#1200). Decided 2026-11-28: no Partner Marketing Hub request (BES-479), the key stays a Worker secret, no stricter injection mitigation for Always allow. **Google Docs and Sheets edits in place** (`google.docs-edit`) are open to everyone since 2026-12-25 (BES-739). **Open:** BES-519 step 2 (a Blocked, Ask or Always allow setting for content a Google tool read) and Google brand verification of the consent screen (pending on 2026-11-28, not rechecked). Not verified: G-12 (launch content), iOS Safari and PWA checks. Design: `docs/google.md` |
| 3c Skills and commands | Agent Skills for any model: write one in the app, start from a template, or add one by archive (zip, `.skill`), pasted text, GitHub link or MCP; versions (20 kept), slash commands, MCP tools to create, edit, rename and delete; scripts in provider containers (Anthropic only, behind `skills.scripts`) and sharing by link (S-13, later) | BES-231 | **Live for all users since 2026-11-30 (#1202):** `skills`, `skills.import-url`, `skills.commands`. Built: tables (#864), import and review (#865, #867, #869), editor and versions (#868, #870), runtime with Auto mode (#871), commands and the `/` picker (#888), MCP tools (#924), execution and intent (#925), review copy and corpus guard (#927), project skills (#929), TypeSafe AI screening and selector (#930, #934), scripts in Anthropic containers (#933), built-in Google Workspace skills (#1215); design in `docs/skills.md`. Legal: S-7 (BES-294) closed by #1201 and #1203. `skills.scripts` is open to everyone since 2026-12-25 (BES-739), off until turned on in Labs; checked with a real key on 2026-12-11. Not verified: S-9 (launch content); S-13 and S-2U are later |
| 4 Research | Custom deep research on any tool-calling model with Brave/Exa, 5 to 10 minutes, about 200 sources, Workflows orchestration | BES-227 | **Live for all users since 2026-12-25 (BES-503):** `research.custom` and `research.custom.max` (both need the Labs opt-in, because they spend the user's keys), `research.export`, `research.mcp`. Built: orchestrator Worker (BES-245), budget and estimate (BES-251), step engine (BES-255), background run and statistics (BES-263), UI and picker (BES-271), live runs (BES-284), legal (BES-289), export (BES-274), MCP tools (BES-279), Claude's own web search (BES-714), launch content (BES-310). Design: `docs/custom-research.md` and `docs/research-orchestrator.md`. History: `docs/deep-research.md` and `docs/deep-research-failed-attempt.md` |
| 5 Voice | Voice input, read aloud and voice chats on the user's own keys | BES-16, BES-23, BES-704 | **Live.** Designs: `docs/chats/voice-input.md` and the voice entries in `docs/README.md` |
| 6 Scheduled routines | Scheduled tasks that reuse artifacts, research, documents and connectors; background spend behind Labs opt-in | BES-790 | **Postponed until the first stable version** (owner, 2026-12-26) |
| 7 Browser agent | An agent that drives a browser, shown in the side panel | BES-791 | **Postponed until the first stable version** (owner, 2026-12-26) |
| Computer use | | not ticketed | Deferred indefinitely |

Launch content, 2026-11-30 to 2026-12-01 (all merged):

- Home page features and FAQ (#1212) and the comparison table (#1213).
- The shared `/help` page with a section per feature (#1214, noindex).
- Media: carousel slides (#1204, #1210), the home promo (#1206, #1216) and
  the 13 key guide videos (#1208).

Phase 0 tickets: P0-1 BES-232, P0-2 BES-234, P0-3 BES-236, P0-4 BES-238,
P0-5 BES-240, P0-6 BES-242, P0-7 BES-246, P0-8 BES-250, P0-9 BES-254,
P0-10 BES-258 (blocked on Flagship GA), P0-11 BES-262, P0-12 BES-266,
P0-13 BES-272, P0-14 BES-303, P0-15 BES-304.

Every track has a **compliance pre-check** ticket that gates its first
implementation ticket, and a **launch content** ticket at the end:

| Track | Pre-check | Launch content |
|---|---|---|
| Phase 0 | P0-14 BES-303 | P0-15 BES-304 |
| Phase 1 | A-12 BES-305 | A-13 BES-306 |
| Phase 2 | D-10 BES-307 | D-11 BES-308 |
| 3a | C-12 BES-311 | C-13 BES-312 |
| 3b | G-11 BES-313 | G-12 BES-314 |
| 3c | S-8 BES-315 | S-9 BES-316 |
| Phase 4 | R-11 BES-309 | R-12 BES-310 |

Pre-checks record their verdict in `docs/legal/agentic-capabilities-precheck.md`.
Phase 0's verdict is **GO with changes** (PR #731). The changes are already
in `docs/feature-flags.md` and the Phase 0 tickets.

### Open after phases 0 to 3

Status as of 2026-12-01. Titles come from Linear.

Product and legal decisions:

- **BES-519 step 2:** a Blocked, Ask or Always allow setting for content a
  Google tool read. Step 1 (real Office files, Run code, save back to Drive)
  is live (#1207), and so is editing Docs and Sheets in place (BES-538,
  BES-651, open to everyone since 2026-12-25, BES-739).
- **BES-418 (C-15):** durable background runs that survive a closed tab or app.
- **BES-261 (C-11):** provider-native MCP fast path for Anthropic and OpenAI.
  Blocks `connectors.native`.

Postponed bug and test tickets:

- **BES-444:** the connector read default relies on the server's own read-only
  label.
- **BES-493:** a signed-out session keeps answering for up to 5 minutes through
  the session cookie cache.
- **BES-509:** fresh sign-in before sensitive own-client Google steps.
- **BES-510:** about a quarter of `/_nuxt` asset requests on besidka.com answer
  503.
- **BES-511:** the registry icon route answers 404 for entries without an icon.
- **BES-474:** chat scroll measures the user message once, 150 ms after render;
  a slow device places a long reply wrong.
- **BES-463:** chat scroll spacer height changes that no trigger reports
  (in progress).
- **BES-421:** fix the stop-retry e2e cold-start failure and the Vitest crash on
  Node 24.18 (in progress).

### Execution order

1. Phase 0. P0-1 first; P0-9 and P0-12 in parallel; P0-11 side panel, then
   P0-13 chat context, before A-4 and any other panel consumer.
2. Two tracks in parallel: Phase 1 (A-1, A-2 and A-9 start together) and
   Phase 3a/3b (G-1 spike and G-2 owner tasks start at once).
3. Phase 2 (D-1 spike and D-7 code execution in parallel), then **3c**
   (S-0 first, then the stack "skills"; nothing in the first release waits for
   C-3 or C-6), then **3b (Google)**, then Phase 4 (R-1, R-2, R-3 and R-6 can
   start once Phase 0 lands; deferred by the owner on 2026-11-12). Phases 0
   to 2, 3a, 3b and 3c are on `main` (3b merged on 2026-11-28) and live for
   all users since 2026-11-30 (#1202, section 2).
   **Owner decision of 2026-11-21: nothing else starts until 3b is
   finished.**
4. Cross-phase joins: R-7 needs A-3 and D-3; G-5 save-to-Drive needs D-4;
   S-5 needs D-7. Phase 6 later reuses `DOC_RENDERER`, the orchestrator
   Workflow, artifacts and connectors.

## 3. Owner decisions (2026-11-07)

1. **Feature flags:** in-house evaluator now, OpenFeature-shaped, Cloudflare
   Flagship adapter later (Flagship public beta since 2026-05-26; pricing
   and Free-plan support unannounced). Design: `docs/feature-flags.md`.
2. **Artifact runtime:** a separate static Worker on `*.workers.dev`,
   `besidka-artifacts.chernenko.workers.dev`. Never a name that matches the
   auth wildcard `*-besidka.chernenko.workers.dev`. Follow-up option: a
   dedicated user-content domain.
3. **New MCP scope `artifacts:share`**, unticked by default. Shares created
   over MCP are always noindex, expire after at most 30 days, and have viewer
   storage and the LLM bridge off. This amends exclusion 2 of
   `docs/mcp-server.md` for artifacts only.
4. **Documents:** a hybrid renderer and one JSON-spec package. A lazy client
   chunk renders in chat; a separate `doc-renderer` Worker, reached through
   an RPC service binding, renders for MCP, research export and future
   schedules.
5. **Research overrides the "never on a general model" rule** in
   `docs/deep-research.md`. v1 failed because provider-executed search
   resolves inside one step; app-executed Brave and Exa tools loop correctly
   (`docs/deep-research-failed-attempt.md`). R-2 rewrites that rule.
6. **Gmail and full Drive only through a BYO Google OAuth client.** Drive
   uses the Picker with `drive.file` on Besidka's own client.
7. **Phase 3 connectors and Google run in parallel with Phase 1** after
   Phase 0.
8. **Side panel on the right.** The nav pill docks on the seam and keeps 5
   symmetric slots. Slot 5 is contextual: Chat context on chat pages, ⋯ More
   elsewhere.
9. **A chat context panel** (Outputs, Inputs, Used) instead of a sticky chat
   header.
10. **One native GitHub stack per feature or phase.** Each sub-issue is a
    layer, and the top layer is the feature's preview PR. Legal docs, spikes
    and owner tasks are plain PRs.
11. **Every UI change is verified** in the built-in browser, light and dark,
    at 1440, 768 to 1024 and 375 px. Mobile-affecting changes are also
    checked in the iOS Simulator in Safari and as a home-screen PWA, on the
    PR preview.
12. **No new OAuth client for Drive** (2026-11-07). Drive reuses the
    existing Google clients. A separate Google Cloud test project exists only
    to test the BYO client mode.

## 3a. Owner decisions (2026-11-13), skills and commands

Recorded by S-0. The full design is `docs/skills.md`, and the legal addendum is
in `docs/legal/prechecks/skills.md`.

1. **Order:** 3c (skills and commands) comes ahead of Phase 4. Deep research
   was deferred by the owner on 2026-11-12.
2. **Sharing (S-13):** built later as the last optional stack. Authored and
   open skills only, signed-in viewers, 7 days by default and 30 at most, with
   its own legal notice. The name `skills:share` is reserved in the docs only. S-6
   does not register a scope that has no tools. The scope joins MCP 4.0.0 if
   S-13 is ready before S-6 merges, and otherwise ships with S-13 as its own
   major bump (coordinator decision).
3. **Skills authored in the app** are saved enabled with no license tick
   (class `authored`). Imports, updates, MCP writes and share copies stay
   disabled until the user enables them in the app.
4. **Runtime before C-6:** S-3 and S-12 ship before C-6, under an interim rule.
   Activating a skill never adds a tool; the tools that spend are offered only
   when the user picked them for that message; and while a skill is active,
   `generate_image` is limited to one call per send. The approval card comes
   with C-6.
5. **Ways in:** skills can be added by archive (`.zip` or `.skill`) and by
   GitHub link. MCP has separate actions to create, edit (update), delete and
   rename skills, plus optional sharing.
6. **Commands are skills** with two user-set columns, not a separate entity.

## 4. Decisions made in planning

- **No columns on `users` and no foreign key to `users`** in new tables
  (`research_jobs` precedent). `purgeUserData` deletes rows explicitly. The
  Better Auth admin plugin is rejected (it adds `users` columns).
- **Admin area at `/admin/*`**: role-gated, noindex, robots-disallowed, and
  reached from an admin-only Search popup row. Users get a `/profile/labs`
  tab for the features they can access and their opt-ins.
- **Rollout percentage and the global kill switch are UI-only, never MCP.**
  An injected agent could flip a feature for everyone. MCP may change access
  for one user (`docs/mcp-server.md`, exclusion 6).
- **Anything that spends the user's keys in the background needs an explicit
  opt-in, default OFF** (existing owner rule).
- **Workflows live in a separate orchestrator Worker**, deployed twice
  (`besidka-research`, `besidka-research-preview`), with callbacks into the app
  that carry a one-job token (`docs/research-orchestrator.md`). A preview binding to a Workflow runs the deployed Workflow's code
  against its own bindings, and Nitro cannot export a `WorkflowEntrypoint`.
- **Money-spending Workflow steps use `retries.limit: 0` plus claim rows.**
  The default of 5 retries would bill the user's key repeatedly.
- **`DOC-001` (durable jobs) in `docs/chats/files-generation-tickets.md` is
  superseded** by a lightweight `documents` status row and the service
  binding. Durable orchestration comes from the Phase 4 Workflows when
  needed (`docs/documents.md`).
- **New scopes instead of reusing old ones:** `artifacts:read`,
  `artifacts:write`, `connectors:read`, `connectors:write`, `skills:read`,
  `skills:write` (and the name `skills:share`, reserved in the docs only on
  2026-11-13). Reusing `chats:read` or `files:write` would silently extend
  existing grants to the new resources, because consent is stored by scope
  name. `admin:features` and `artifacts:share` are new scopes too. Each new
  scope is a major MCP version bump; ship `admin:features` and
  `artifacts:share` together as 2.0.0 if the timing allows, else 2.0.0 and
  then 3.0.0. The planned scope table is in `docs/mcp-server.md`.
- **Public artifact viewers who are not signed in** get in-memory state only.
  Storage and the LLM bridge need sign-in (the sandbox's opaque origin has
  no identity).
- **Deleting a chat keeps its artifacts** in an Artifacts library (cleanup
  nulls `originChatId`). Deleting the account removes them.
- **Brave-only users get snippet-only research** (no full page reads, which
  use Exa `/contents`). A raw-fetch `read_url` can later reuse the C-3
  SSRF-safe fetch wrapper.
- **Flag keys are dotted namespaces:** `artifacts.*`, `documents.*`,
  `code-execution.*`, `research.*`, `connectors.*`, `google.*`, `skills.*`.
- **Ticket titles use the commit types** and the Linear `Type` labels (feat,
  fix, chore, docs, test, ci). Spikes are `chore(...)`, legal docs are
  `docs(legal)`.
- **Adopted from the parallel research (2026-11):**
  - connectors: a CIMD-first OAuth client, PKCE and state held in KV, a
    refresh lock, a scope downgrade check, at most 40 tools per request, a
    tool-call audit log, presets (GitHub, Notion, Linear, Atlassian), and
    the registry only as a cached "search to add";
  - artifacts: a protocol compatible with MCP Apps, and an optional
    provider-native MCP fast path;
  - Drive: the `setFileIds` grant chip and URL auto-detection,
    snapshot/live/link semantics, no folder picking, Drive content hidden in
    shared chats, Save to Drive, and Google tools on REST instead of the
    official Drive MCP;
  - BYO client guidance to publish "In production";
  - skills: unzip limits and proprietary-skill licensing;
  - an encryption-key rotation note for self-hosters.
- **Rejected:** Google Testing mode for the family (7-day token expiry), the
  Cloudflare Agents SDK `MCPClientManager` as the core (Durable Object
  lock-in), the Better Auth `admin` plugin, and a custom full-Drive browser
  on Besidka's own client (restricted scopes).

## 5. Cost model (host vs user)

| Feature | Host (production) | User (BYOK) |
|---|---|---|
| Feature flags and admin | About 0: one D1 read per gated request, KV config cache | none |
| Artifacts | About 0: the static-assets Worker is free; R2 under 10 GB is free | 3k to 10k output tokens, about $0.01 to $0.15; bridge calls on the viewer's key, capped |
| Documents | Under $0.0001 CPU per document in the renderer Worker; client rendering is free | Spec tokens, about $0.01 to $0.20 |
| Code execution | 0 | Anthropic: 1,550 free container-hours per org per month, then $0.05/h; OpenAI about $0.03 per session; Gemini tokens |
| Research (max preset) | About $0.001 per run (about 40 Workflow steps; 500k steps per month are free on Paid) | Search about $0.20 to $0.50, plus tokens from about $0.20 (Flash) to $2 to $4 (Sonnet) |
| Connectors | About 0: outbound fetch, KV tool-list cache | Whatever the remote server charges |
| Skills | About 0: R2 text | Tokens for loaded skill bodies |
| Google Drive | 0 with the Picker and `drive.file` (no CASA); Calendar needs the free sensitive-scope verification | 0 |
| Gmail and full Drive | 0: runs on the user's own BYO Google OAuth client, so no CASA | 0 (Google API quotas on their project) |

Prices were researched in November 2026. Check them again before relying on
them.

## 6. Assumptions and the ticket that verifies each

| Assumption | Verified in | Result |
|---|---|---|
| The Worker runs on **Workers Paid** | P0-1 | **Yes, by three indicators, checked 2026-11-08** (section 6.1) |
| Flagship pricing and Free-plan support (blocks P0-10) | P0-10 | Open |
| A preview Workflow binding runs the deployed Workflow's code; `retries: 0` and `terminate()` behave as documented | R-1 | Open |
| Library Worker compatibility, bundle size, CPU, Cyrillic PDF | D-1 | Open |
| Drive Picker: app id = project number, reuse of a server-issued token, per-file grant persistence, shared drives, iOS Safari and PWA popup | G-1 | Open |
| Whether Better Auth encrypts stored OAuth tokens (Besidka uses its own Google store anyway) | G-3 | Open |
| Calendar scopes are sensitive, not restricted | G-2 | Open |
| Google's official Workspace MCP works with `drive.file` alone | G-7 (later) | Open |

### 6.1 Workers Paid: finding

Checked on 2026-11-08 with read-only commands only (`wrangler whoami` and
`wrangler d1 time-travel info`; no deploy, no change):

1. **D1 Time Travel goes back further than Free allows.**
   `wrangler d1 time-travel info besidka --env production --timestamp=2026-10-20T12:00:00Z`
   returned a bookmark for a point 19 days earlier. The Free plan keeps 7
   days of Time Travel; Workers Paid keeps 30. A timestamp 48 days back was
   refused with "Please provide a timestamp within the last 30 days". That
   message may come from the CLI rather than from the account's plan, so
   this indicator supports the conclusion but does not prove it alone.
2. **Email Sending is bound in production** (`send_email` binding `EMAIL` in
   `wrangler.jsonc`, `env.production`), and Email Sending needs Workers
   Paid (`docs/email.md`).
3. **The Worker bundle is above the Free plan's 3 MB limit**
   (`docs/mcp-server.md`, "Worker size").

Conclusion: **the production Worker is on Workers Paid.** It was not read
from the billing page of the dashboard: the CLI token has no billing scope.
If the plan ever drops to Free, the bundle size, Email Sending, the 30-day
Time Travel window in the restore runbooks, and the cost model above all
break. Account: the one `wrangler whoami` lists for this repo.

## 7. Cross-cutting conventions (every ticket)

- **Feature flag wiring:** registry entry, then `requireFeature` on every
  route, job and tool, then `useFeature` on the client, then a Labs opt-in
  if it spends keys. Details: `docs/feature-flags.md`, section 10.
- **MCP rule pack:**
  - flat `server/mcp/tools/*.ts` files with `withMcpPrivateTool`
    (`server/utils/mcp/private-tool.ts`), and logic in
    `server/utils/mcp/private/*.ts`;
  - exactly one scope per tool, and a new scope for anything that deletes,
    spends or publishes, unless an existing write scope already covers that
    resource (precedents: `delete_connectors` and `disconnect_google` under
    `connectors:write`, `delete_skills` under `skills:write`);
  - a scope lives in `shared/utils/mcp-oauth-scopes.ts`,
    `server/utils/mcp/tool-scopes.ts` and
    `app/components/OAuth/ScopeLabel.vue` (plus `ScopePicker.vue`, the
    connected-apps page and the Privacy Policy);
  - `DESTRUCTIVE_TOOLS` in `tests/unit/server/utils/mcp/tool-scopes.spec.ts`;
  - descriptions end with `Requires signing in (<scope>).`;
  - run `pnpm run mcp:surface`;
  - bump the version in `config/mcp-server.ts`, `server.json`,
    `plugins/besidka/plugin.json` and
    `plugins/besidka/.cursor-plugin/plugin.json`;
  - update the tables in `docs/mcp-server.md`;
  - never use the toolkit's per-tool `enabled` guard.
- **D1:** only `CREATE TABLE`, `CREATE INDEX` and nullable `ADD COLUMN`, with
  defaults in app code. Grep the migration for `DROP TABLE`. Apply to
  preview first, with a Time Travel bookmark. Add every new table to
  `docs/d1-restore-reconciliation.md` and to the account purge.
- **Workers:** at most 6 simultaneous connections; capture bindings before a
  fan-out; no `useEvent()` in background code; evlog only, no console.
- **Legal** (the agent's job, not the owner's):
  - the track's compliance pre-check before building;
  - Art. 30 and DPIA rows for each new personal-data category;
  - a Privacy Policy edit and `pnpm run legal:hash`;
  - the WP260 materiality check;
  - AI Act Art. 50 marking where content is generated;
  - WCAG 2.2 AA for every new surface
    (`docs/legal/agentic-capabilities-precheck.md`, section 3).
- **Telemetry:** Analytics Engine `blob1` is the event name and holds no user
  ids. Axiom data goes under `attributes.*`.
- **Tests:** register every new spec in `scripts/test-affected-check.mjs`.
  Run `pnpm run format && pnpm run typecheck` before calling a ticket done.
- **Docs:** a CLAUDE.md "Project Docs" entry for each new doc, and an update
  to the status table in section 2. Docs mirror to Linear on merge
  (`scripts/linear-docs-sync.mjs`; a new file gets its Linear document and
  map entry automatically). Linear rejects document content above 250,000
  characters, so a doc longer than 240,000 characters syncs as
  "<title> (part N of M)" documents split at its top-level headings, with an
  array of part ids in the document map (branch `data/linear-docs-map`) and
  every part linked from the Docs index; `node scripts/linear-docs-sync.mjs
  --dry-run` prints the plan without a key. Long docs need no manual splitting.
- **Monorepo:** `pnpm-workspace.yaml` gains `packages/*` and `workers/*`.
  `.github/workflows/production.yml` gets a `deploy-satellites` job that
  runs before `deploy`. Satellite Workers deploy from `main` only, so their
  layers merge before consumers rely on them.
- **Chat context section:** every feature that produces or consumes
  something in a chat (A-4 artifacts, D-4 documents, R-6 research, C-5
  connectors, S-3 skills, G-4 Drive files) registers its section in the
  P0-13 context panel and in the aggregate endpoint, as part of its own
  ticket.

## 8. UX and UI principles

Besidka's design is minimal. There is no left history sidebar. A floating
vertical nav pill sits on the right (`app/components/Sidebar.client.vue`;
bottom bar below `sm`), with a centered chat column (`max-w-4xl`), the "+"
tools menu (`docs/chats/chat-input-tools-menu.md`) and bubbles. New features
must fit this without bloating it.

- **One shared side panel** (`UiSidePanel`, P0-11) hosts every "view a
  result" surface: artifacts, document previews, research reports,
  connector approvals, MCP Apps and later the browser agent.
  - At lg and up it opens on the right. The chat column shifts left and the
    nav pill docks on the seam as the divider. The panel can be resized (the
    width is remembered per device as a consent-gated Preferences key) and
    expanded to full width. Esc closes it, and focus is trapped only at full
    width.
  - At md it overlays the chat at about 70% width, with a scrim.
  - Below md it is a full-screen bottom sheet with the chrome of the model
    picker and tools sheets (`docs/chats/model-picker.md`), swipe-down to
    close, and the iOS keyboard rules (`docs/chats/ios-keyboard.md`).
  - Opening is always explicit, except that the first artifact of a
    streaming generation may open it once per chat. The chat never jumps
    scroll position.
- **The nav pill keeps 5 symmetric slots:** Home, User menu, New chat
  (center), Search, and slot 5. Seven is the hard maximum.
  - Slot 5 is contextual. On owned chat pages it is the **Chat** button with
    a count badge, which opens the Context panel; branch, share and memory
    exclusion move into that panel's header. On shared chat pages it opens a
    read-only Context panel. Everywhere else it stays ⋯ More.
  - Changed on 2026-12-29 (BES-869): the Chat button takes the place of Home,
    and ⋯ is on every page. See `docs/ui/sidebar-and-search.md`.
  - On chat pages, pin sidebar and cookie settings move into the User menu.
    This is an owner-directed exception to the "Security and API Keys only"
    rule for that dropdown.
  - Connectors, Skills, Labs, the Artifacts library and Admin never get pill
    slots. They live in profile tabs, the "+" menu and Search popup rows.
- **Chat context panel** (P0-13): a header with the title, project, cost,
  branch, share and memory exclusion, and the sections **Outputs**,
  **Inputs** and **Used**, each hidden when empty. Data comes from
  `GET /api/v1/chats/[slug]/context`, derived from persisted message parts
  and chat metadata, with no new tables.
- **Inline first, panel second.** Results appear as compact cards in the
  message, and the panel is the detail view.
- **Composer.** New capabilities are rows or tiles in the existing "+" menu,
  never new permanent buttons, and stay hidden until usable.
- **File manager** (P0-12): grow the modal on desktop to about `max-w-5xl
  h-[85vh]` and keep the bottom sheet on mobile. Tabs: All, Uploaded,
  Generated by AI, Google Drive.
- **States.** Every new surface designs its empty, loading and error states.
  Skeletons are honest, with no fake percentages. Use DaisyUI components
  only, and badges with daisyUI modifiers only.
- **Definition of done for UI:** checked in the built-in browser in light and
  dark at 1440, 768 to 1024 and 375 px, with screenshots attached to the PR
  through `gh pr create/edit --attach` (never committed). Mobile-affecting
  changes also need the iOS Simulator in Safari and as a home-screen PWA, on
  the PR preview. Accessibility follows WCAG 2.2 AA
  (`docs/legal/agentic-capabilities-precheck.md`, section 3.2).

## 9. PR strategy

Per `docs/stacked-prs.md` ("Native stack"):

- **One stack per feature track, never one stack for the whole plan.**
  - Phase 0 has two stacks: **0a** P0-2, P0-3, P0-4, P0-5, P0-6, P0-7, P0-8
    (flags, admin, MCP), and **0b** P0-11, P0-13 (UI shell).
  - Then one stack each for Phase 1, Phase 2 (with D-7 and D-8 code
    execution as their own stack), Phase 4, 3a, 3b and 3c.
- **Each Linear sub-issue is one stack layer:** one small PR with a
  conventional-commit title, because `gh stack merge --squash` puts one
  commit per layer on `main`.
- **Plain PRs** for independent tickets: legal docs, spikes, owner console
  tasks, P0-1, P0-9, P0-12, P0-14 and the launch-content tickets.
- **Previews.** Only the top layer builds and deploys `pr-<n>`, and that PR
  is the feature's preview PR. Lower layers check UI on the local dev server.
  The final light, dark and iOS checks run on the top layer's preview.
- **Short-lived stacks.** Run `gh stack sync` after `main` moves. A D1
  migration lands in the lowest layer that needs it.
- **Merges are done by the owner** (`gh stack merge --squash`).
- **Amended 2026-11-22 for 3b (Google): an umbrella, not a native stack.**
  The parent branch `feat/google-connectors` has one long-lived PR into
  `main` with the preview `pr-<n>`. Children branch from the parent and are
  opened with `--base feat/google-connectors`; they get no CI, and the parent
  builds everything. The G-10 legal ticket is a plain PR to `main`, and the
  G-12 launch content is a plain PR after the owner takes `google.drive`
  beyond `internal`. Child one owns every D1 migration. See
  `docs/stacked-prs.md` and `docs/google.md`.

## 10. Roadmap phases 5 to 7

Phases 6 and 7 are postponed until the first stable version is out (owner,
2026-12-26, `docs/stable-version-plan.md`).

- **Phase 5, voice (live):** speech in and out on the user's own provider keys.
  Linear issues: BES-16, BES-23, BES-704.
- **Phase 6, scheduled routines:** tasks that run on a schedule and reuse
  the research Workflow, `DOC_RENDERER`, artifacts and connectors. Every
  routine spends keys in the background, so it requires a Labs opt-in and a
  cost cap.
- **Phase 7, browser agent:** an agent that drives a browser, shown in the
  side panel. It needs its own compliance pre-check (third-party sites,
  credentials).
- **Computer use:** deferred indefinitely.

## 11. References

- Design of the flag system: `docs/feature-flags.md`.
- Compliance pre-checks and the accessibility decision:
  `docs/legal/agentic-capabilities-precheck.md`.
- MCP rules and planned scopes: `docs/mcp-server.md`.
- Stacks: `docs/stacked-prs.md`. Previews: `docs/cloudflare-previews.md`.
- Restore: `docs/d1-restore-reconciliation.md`.
- Existing research: `docs/deep-research.md`,
  `docs/deep-research-failed-attempt.md`.
- Existing document plans: `docs/chats/files-generation-plan.md`,
  `docs/chats/files-generation-tickets.md`.
- Linear: project P-BES-3, https://linear.app/besidka/project/agentic-capabilities-6f32acc85522
