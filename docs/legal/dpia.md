# Data protection impact assessment (DPIA): Besidka

> Phase numbers renumbered 2026-11-30: old Phase 4 (4a connectors, 4b Google, 4c skills) is now Phase 3 (3a, 3b, 3c); old Phase 3 (custom research) is now Phase 4. This record keeps the numbers used when it was written.

> **Engineer-drafted. Not reviewed by a lawyer.** This is a reasoned position
> by the person who built the service. It is not legal advice. The questions
> most worth a Polish `radca prawny` are listed in section 7.

| Field | Value |
|---|---|
| Controller | [OWNER NAME], a natural person, Poland |
| Service | Besidka, a non-commercial, open-source, bring-your-own-key AI chat |
| Version | 1.18, 2026-11-30 (BES-519, owner decision of 2026-11-30: Google Docs, Sheets and Slides are copied as .docx, .xlsx and .pptx exports, Run code is offered with Drive files the user attached, a save can convert an Office file to a Google file and place it in the original's folder: section 3.17 (a) and (e), risk rows 64, 103 and 105, new row 113, item 25; corrected after an independent review the same day: the Save to Google Drive button never converts, the Run code input is only the files attached to that message, the fallback conditions, the sandbox network wording, the minimization note); 1.17, 2026-11-30 (text gaps closed in the Privacy Policy and Terms: Besidka's own tools, Office files you attach, the built-in commands; risk row 87 corrected (no memory entries, residual Low to Medium after the independent review). Phase mapping: the program phases were renumbered on 2026-11-30, old 4 = new 3 and old 3 = new 4, so "Phase 4", "4a", "4b" and "4c" in this record mean new Phase 3, 3a, 3b and 3c); 1.16, 2026-11-29 (AI Act Art. 50(2) decision: keep image generation for every provider and accept the residual risk, no code change: risk row 65 and section 6 item 24; D-2 status corrected to merged); 1.15, 2026-11-29 (Google user data, G-10, BES-299: new section 3.17, risk rows 103 to 110, section 6 items 37 to 43; rows 101 and 102 name the own client as owner-only until BES-478); 1.14, 2026-11-28 (merge of `main` into the Google umbrella: the Google risk rows, Drive writes and Always allow for the own-client Google tools, are now 101 and 102 because rows 73 to 100 belong to the connector, skill and memory batches; row 100 gains the Google guard; the Google rows were not versioned before); 1.13, 2026-11-24 (merge of `main`: Always allow for `memory_write`: section 3.3, risk rows 6, 24 and 100; numbered 1.11 on `main`, renumbered here because 1.11 and 1.12 are already taken by the connector and skill batches); 1.12, 2026-11-16 (Phase 4 legal batch: new section 3.16 skills; section 3.7a skill screening and the eighth role `skillSelection`; section 3.15 item (i); data-flow row 5a and rows 25 to 29; risk rows 88 to 96; section 6 items 34 to 36 and an update to item 33); 1.11, 2026-11-15 (connectors, C-10: new section 3.15, data-flow steps 20 to 24, section 4 rows, risk rows 73 to 87, section 6 items 28 to 33, section 7 question); 1.10, 2026-11-12 (Office attachments, BES-370: data-flow row 16); 1.9, 2026-11-11 (documents and provider code execution: new section 3.14, data-flow steps 15 to 19, `create_document` in section 3.11 and risk row 37, risk rows 61 to 72, section 6 items 24 to 27, DPF re-check in item 5; 1.8, 2026-11-08: artifacts: new section 3.13, data-flow steps 10 to 14, section 4 rows, risk rows 49 to 60, section 6 items 20 to 23; 1.7, 2026-11-08: feature access, gradual rollouts and experiments: sections 3.9, 3.10, 3.11, new 3.12, 4, new 4.1, risk rows 38 to 48, section 6 items 16 to 19; 1.6, 2026-10-30: a project can turn background extraction on or off for itself: sections 3.4, 3.5, 3.11 and 4; 1.5, 2026-10-30: approval cleanup now waits 30 days without use instead of a day, and an unreadable approval fails closed: section 3.11; 1.4, 2026-10-30: the user can remove an app's permissions, approval cleanup sweep: section 3.11, risk rows 33, 36 and 37; 1.3, 2026-10-30: connected apps reach files and settings and can change and delete: section 3.11, flow row 7, risk rows 36 and 37; 1.2, 2026-10-29: connected AI apps over OAuth and MCP, section 3.11 and risk rows 28 to 35; 1.1, 2026-10-28: share defaults off, avatar proxy, self-hosted fonts and icons, copyright and report handling, risk rows 25 to 27) |
| Next review | On any material change (section 8), and at least every 12 months |
| Sibling document | `docs/legal/art30-record.md` (record of processing activities) |

**State assessed.** This DPIA assesses the release that ships the consent gate
(version `2026-11-a`), the Art. 49(1)(a) transfer consent, the memory feature
and the rewrite of the Privacy Policy, Terms of Use and Cookie Policy of
2026-10-26. The Status column in section 5 says what is `built` in this release
and what is still `planned`. Where a measure is "planned", read the risk as
**open** until it ships. The conclusions hold only while the consent gate and
the transfer consent stay in place. Do not publish text that claims a consent
the app does not collect.

**Added 2026-10-29.** Section 3.11 and risk rows 28 to 35 assess connected AI
apps (Besidka as an OAuth 2.1 authorization server for its MCP server at
`https://besidka.com/mcp`). That release has been in production since
2026-10-29 (#588), so rows 28 to 34 are `built` (their `[U]` items stay open)
and row 35 stays `planned` until it is verified. Rows 36 and 37 (2026-10-30)
are `built` on `feat/mcp-ui-parity` and count as shipped only when that branch
is deployed. The consent gate text and `CURRENT_CONSENT_VERSION` are
unchanged.

**Added 2026-10-30.** Connected apps can now also read files and settings and,
with separate write scopes, rename, move and branch chats, update projects and
knowledge, create and rename text files and change a short list of settings,
and with the separate `data:delete` scope delete chats, messages, projects,
knowledge, files and memory and reset memory (section 3.11, risk rows 36 and
37). No new recipient or purpose, and nothing that spends the user's API keys.
The step that matters for the risk is that deletions are permanent. Corrected the
same day: section 3.11 and rows 28 to 34 are `built` (in production since
2026-10-29), and row 33 no longer holds, because disconnecting stops an app on
its next call.

**Added 2026-10-30 (permission removal).** A user can now remove an
app's permissions in Profile → Connected apps, and the removal applies on the
app's next call (section 3.11, risk rows 33, 36 and 37). It can only take a
permission away; giving one needs the app's own approval flow. The hourly
cleanup job also deletes approvals that have no live token and have gone 30 days without use. No new recipient,
purpose or data, and the residual ratings do not change. Built on
`feat/connected-apps-scopes`, not yet deployed.

**Added 2026-10-30 (per-project automatic updates).** A project now has its own
automatic-update setting (`inherit`, `on`, `off`) that beats the account
switch "Generate memory from chats" (section 3.4). `on` is a second, explicit
opt-in to background extraction on the user's own key, narrowed to one project,
with its own forward-only stamp (`projects.memory_auto_update_enabled_at`).
No new purpose, recipient or data category, and no change to the consent gate
or `CURRENT_CONSENT_VERSION`. A connected app can set a project only to
`inherit` or `off`, never `on`, and cannot turn project memory back on while
the project is disabled and set to `on`, so nothing in section 3.11 gains a way
to spend the user's key.

**Added 2026-11-08 (feature access, rollouts and experiments).** Phase 0 of
the agentic capabilities program adds per-account feature access: roles and
grants set by the controller, gradual rollouts and non-spending variants
assigned from a hash of the user id, opt-ins for features that spend the
user's keys, an objection switch, an audit log and exposure telemetry
(section 3.12, the legitimate-interests assessment in section 4.1, risk rows
38 to 48). The tables, evaluator, telemetry, `/admin` and the audit sweep are
built on the Phase 0 stack (PRs #741 to #753, not yet merged); the Labs page,
the opt-in and objection writers (P0-7) and the MCP admin tools (P0-8) are
planned. It is a new purpose on a new legitimate interest, so the Privacy
Policy change is material: notice `2026-11-experimental-features`, effective
2026-12-19. No special-category data, no new processor, and no change to the
consent gate or `CURRENT_CONSENT_VERSION`.

**Added 2026-11-08 (artifacts).** Phase 1 adds artifacts: AI-written HTML,
React, SVG, Mermaid and Markdown that run in a sandboxed frame on a separate
origin, with versions, public links, per-viewer storage, AI calls on the
viewer's own key, an in-app report form and takedowns (section 3.13, risk rows
49 to 60, section 6 items 20 to 23). Only the runtime Worker is built; the rest
is planned in A-1 to A-8. New purposes and new obligations in the Terms, so the
Privacy Policy and Terms change is material: notice `2026-12-artifacts`,
effective 2026-12-19. No new processor and no new third-country recipient
(esm.sh dropped). `CURRENT_CONSENT_VERSION` unchanged; the consent text does
not name viewer storage or the bridge, so since 2026-12-26 each has a separate
first-use consent (section 6, item 20).

**Added 2026-11-11 (documents and provider code execution).** Phase 2 adds
two things (section 3.14, risk rows 61 to 72, section 6 items 24 to 27).
First, documents: the chat model, or a connected client over MCP, makes a
PDF, Word, PowerPoint or Excel file from a JSON spec; the browser renders it,
the server renders it as a fallback in a second Worker, and every file is
validated and marked before it is stored. Second, provider code execution:
when the user turns it on for a message, the attachments and the model's code
go to the sandbox of the user's own Anthropic, OpenAI or Google account, and
Besidka deletes what it uploaded and downloaded after the turn. Both sit
inside existing purposes (files, "answer the user's message"), existing
recipients and the existing legal basis, so no new processor, no new transfer
and no consent change. Provider code execution is offered for those three
providers only; xAI, DeepSeek, Moonshot AI, Qwen and every gateway model are
excluded, so the Art. 49(1)(a) consents do not change. The shared package D-2
is merged on `main` (PR #833); everything
else is planned. The flags `documents`, `documents.*`, `code-execution`,
`code-execution.files` and `code-execution.skills` stay at stage `internal`,
and must not reach `beta`, until this section is merged, the code that builds
each planned control has shipped, and the Privacy Policy and Terms have been
re-checked against that code (they describe the intended behavior in the
present tense) with the provider pages re-read on the day. The Terms of Use change is material by owner decision of 2026-11-11: a new
prohibited use for code and a mirror of the providers' usage rules. The
Privacy Policy change is recorded as material on the cautious reading (the
provider-side retention is a fact users did not have), so one notice,
`2026-12-code-and-documents`, covers both, effective 2026-12-19 (section 6,
items 25 and 26). `CURRENT_CONSENT_VERSION` is
unchanged.

## 1. Why a DPIA is required

Article 35 of the GDPR requires a DPIA when processing is likely to result in a
high risk. It has no exemption for small or non-commercial operators. A
household user is exempt for their own use, but Besidka provides the means for
that use, so the GDPR applies to Besidka (GDPR Recital 18).

**UODO list.** The Polish supervisory authority published its list in
Komunikat Prezesa UODO of 17 June 2019 (M.P. 2019 poz. 666). It says that
processing that meets at least two of its criteria will, as a rule, need a
DPIA.

| UODO criterion | Met | Why |
|---|---|---|
| 4. Special categories or highly personal data | Yes | An AI chat history is a web service for purely personal activities. Users type health, belief and family matters into it. The list names this kind of service as an example |
| 10. Innovative use of technology | Yes | An LLM assistant with memory and automatic extraction |
| 8. Comparison, evaluation or inference from several sources | Arguably | Background extraction reads many chats and builds one profile. Import adds a second source |
| 1. Processing with negative effects for the person | No | Nothing is decided about anyone. See Art. 22 below |

Criteria 4 and 10 are enough on their own. The chats alone meet the rule, so a
DPIA was already due for chat storage before memory existed. This document
covers both.

**EDPB cross-check.** The Article 29 Working Party guidelines WP248 rev.01
(endorsed by the EDPB) list nine criteria and use the same two-criteria rule.
Besidka meets:

- evaluation or scoring (profiling): background extraction (or a project set to
  On) records preferences, interests and work;
- sensitive data or data of a highly personal nature: chats;
- innovative use or new technological solutions: LLM memory.

It probably does not meet: automated decisions with legal effect, systematic
monitoring, large scale (one operator, small user base, no stated count),
matching datasets, vulnerable data subjects (adults only, 18+).

**Further factors that raise the risk.** Content is sent to third-country
providers. Some of those have no adequacy decision (section 6).

**Profiling and Art. 22.** Generating memory from chats is profiling under
Art. 4(4). It is not an Art. 22 decision. Nothing is decided about the user.
Memory only changes what a model knows when it answers the same user.

**Prior consultation (Art. 36).** Needed only if high residual risk remains
after the measures. With the measures in section 5 in place, the residual risk
is medium. No prior consultation is planned. The consent gate and the transfer
consent are built in this release; this conclusion does not hold if either is
removed.

## 2. Scope and context

- **Controller.** One person. No employees, no DPO, no EU representative, no
  joint controller. No revenue and no advertising.
- **Processor for organizations.** For what is in the space of an organization,
  the organization is the controller and Besidka its processor (section 3.24).
- **Data subjects.** Users (adults, 18+). Third parties named in chats, files
  and project knowledge.
- **Model.** Bring your own key. The user supplies a key for an AI provider, an
  AI gateway or a search provider. Besidka's server sends the request. Besidka
  does not train models and does not sell data.
- **Processors.** Cloudflare (Workers, D1, KV, R2, Images, email sending, web
  analytics, Turnstile; for its own use of Turnstile signals Cloudflare is an
  independent controller under its Turnstile Privacy Addendum) and Axiom (logs). Besidka has a data-processing
  agreement with these two only.
- **Independent controllers.** The AI providers, gateways and search providers
  the user picks, and TypeSafe AI when the user saves a TypeSafe AI key
  (section 3.7a). The user holds the account with them. Besidka has no
  contract with them. Also the maker of every AI app a user connects over OAuth
  (section 3.11), which Besidka does not choose either.
- **Out of scope here.** Cookie consent records, push, email, campaign
  attribution and analytics. They have their own rows in the Art. 30 record and
  carry no special-category content. Handling of content reports, copyright
  notices and disputes of removals is row 14a of the Art. 30 record; its one risk
  for people is row 27 below.

## 3. Systematic description of the processing

### 3.1 Chat storage

- **Purpose.** Run the chat service: keep the conversation, show it again,
  send the history to the model on each message.
- **Data.** Messages (text, reasoning, tool calls and results, sources), file
  attachments, chat titles, project assignment. Free text, so it can hold any
  category of data, including special categories (Art. 9) and, by accident,
  criminal-offense data (Art. 10).
- **Where.** D1 (`DB`) for rows. R2 (`DATA_BUCKET`) for files. Cloudflare does
  not pin either to the EU. The Privacy Policy says "EU and US".
- **Recipients.** The provider or gateway the user chose for each message.
  Cloudflare as processor.
- **Retention.** Until the user deletes the chat, project or account. Files
  expire after 30 days by default (user can change it). D1 Time Travel keeps
  point-in-time backups for up to 30 days.
- **Basis.** Contract (Art. 6(1)(b)). For special categories, explicit consent
  (Art. 9(2)(a)), asked once in the app (section 3.8).

### 3.2 Chat search

- **Purpose.** Let the user find old chats, and let the assistant look up
  earlier chats when that helps an answer.
- **How.** A full-text index (SQLite FTS5, table `message_search`) over the
  user's own messages. The model can call `search_chats` and `read_chat`. The
  current chat is excluded. Excerpts are at most about 3,000 tokens. In a
  project that does not use account memory, only that project's chats are
  searched.
- **Recipients.** Excerpts go to the provider or gateway of **the chat the user
  is in**. That can be a different company from the one that answered the
  original chat.
- **Control.** The `chatSearchEnabled` switch (on by default, "Search and
  reference chats" on the Memory page).
- **Retention.** Nothing new is stored. The index follows the messages.
- **Basis.** Contract (Art. 6(1)(b)).

### 3.3 Memory entries

- **Purpose.** Remember lasting facts and preferences across chats and add
  them to later messages.
- **Data.** Title, one-line description, text, category (`profile`,
  `preferences`, `areas`, `topics`, `people`), scope (account or project),
  origin (`user`, `tool`, `extraction`, `import`), source chat ids, timestamps.
  Caps: 30 account entries, 15 per project, 4 KB per entry, 1.5 KB for the
  always-injected `profile` and `preferences`.
- **How it is written.** Only by the user (Memory page), by the assistant when
  the user's current message asks for it (`memory_write` and `memory_forget`,
  which must quote a substring of the user's current message; the quote check
  does not prove that the user asked, see risk row 100), by background extraction (section 3.4), or by an explicit run
  (Refresh, Update now, Build from past chats, Import, and the "tell Besidka
  what to remember" box from #543: one model call on the user's key proposes
  changes, which the user reviews and applies; the text is redacted for
  never-store items and not stored). A chat the user excludes from memory
  (#542) is never read for memory.
- **How it is used.** A short index (profile and preferences text plus one line
  per other entry) is added to each message. The assistant can read a full
  entry with a tool.
- **Approval of tool writes.** With the `tool-approvals` flag, a `memory_write`
  or `memory_forget` after the message used web search, files or other chats
  asks the user first by default. Since 2026-11-24 the user can set each of the
  two tools to Blocked or Needs approval on the Memory page, and
  `memory_write` also to Always allow; with Always allow no prompt appears
  after such content. `memory_forget` has no Always allow, because it is an
  irreversible delete with no undo: after such content a forget still asks, and
  its card offers Allow once only. Blocked holds without the flag; a stored
  Always allow counts only while tool approvals are active. Same purpose, data
  and recipients. See risk row 100 and `docs/memory-architecture.md`, section
  3.21.
- **Where.** D1 table `memory_entries`.
- **Recipients.** The provider or gateway of the chat. Cloudflare as processor.
- **Retention.** Until the user deletes the entry, resets memory, deletes the
  only chat a generated entry came from, deletes the project (project
  entries) or deletes the account.
- **Basis.** Contract (Art. 6(1)(b)).

### 3.4 Background extraction (opt-in)

- **Purpose.** Save lasting facts and preferences from chats without the user
  asking each time.
- **Opt-in.** Off by default. The user switches on "Generate memory from
  chats" (or sets a project to On, below). The app records
  `memory_extraction_enabled_at`. Nothing runs in the background before that.
  Enabling it never reads old history by itself.
- **Per-project opt-in.** Each project has an automatic-update setting:
  `inherit` (the default, follows the account switch), `on` or `off`. `on` is a
  second explicit opt-in: the user sets a project to On in the app, behind a
  confirm, and only that project's chats are then read in the background on
  the user's own key, even while the account switch is off. The app records
  `projects.memory_auto_update_enabled_at` as that project's own cut-over, and
  the sweep reads a project chat only when its last activity is after the
  applicable cut-over (the later of the account stamp, while the account
  switch is on, and the project stamp). `off` stops it for the project and
  clears the stamp; `off` back to `inherit` restamps, so messages written
  while it was off are never read; `on` back to `inherit` keeps the stamp. The
  stamp is also restamped when project memory is turned back on, and, for
  projects set to `on`, when account memory is turned back on. Memory
  turned off in the account settings, a disabled project and the consent gate
  still block everything. Account chats are not affected.
  History is read only through the explicit "Build memory from past chats"
  action, which shows a cost estimate first and has hard ceilings (200 chats
  and 4 million tokens per run).
- **How.** A scheduled sweep picks chats that have been idle for about ten
  minutes. It sends the new part of the chat to the memory model **on the
  user's own key**. By default the memory model is "Same as chat". The user can
  pick another model, which then receives the chat text. User messages are the
  input. Assistant text is context only. Files, tool results, web results and
  reasoning are never sent.
- **Before sending.** Never-store items (card numbers, keys and the like) are
  removed from the input.
- **After the model answers.** Every proposed entry passes the compliance gate
  (section 3.7) before it is saved.
- **Profiling.** Yes (Art. 4(4)). Not an Art. 22 decision.
- **Recipients.** The memory model's provider or gateway. Cloudflare.
- **Retention.** As memory entries. Run records: the last five runs per user.
- **Basis.** Consent (Art. 6(1)(a)), given by the account switch or by a
  project's `on`. Switching it off, or setting the project to `off`, is
  withdrawal. The user
  chooses whether to keep or delete what it already generated (built, #544:
  the prompt in `app/components/Profile/Memory/Controls.vue` and
  `POST /api/v1/memory/entries/delete-extracted`).

### 3.5 Project memory

- **Purpose.** Give a project a shared summary of what its chats established.
- **Data.** Project-scope memory entries. Legacy projects may still carry the
  older single summary text (`projects.memory`). It is migrated lazily into one
  entry on first read. The old column stays in place.
- **How.** The same paths as section 3.3 and 3.4, plus the explicit
  **Refresh** button on a project. Nothing runs in the background for a project
  unless the extraction opt-in is on, for the account or for that project
  (section 3.4), and only for users with current consent.
- **Background refresh is gone in this release.** Production before this release
  refreshed project memory after every answer, on a key picked in a fixed
  provider order, without an opt-in. In this release the client no longer posts
  a project-context refresh after each answer: a search of `app/` finds only the
  explicit Refresh handler in `app/pages/chats/projects/[id].vue`, which calls
  `POST /api/v1/projects/<id>/memory/refresh`. The summaries written before
  this release may already hold special-category data (section 6).
- **Recipients.** As section 3.4.
- **Retention.** Deleted with the project.
- **Basis.** Contract for explicit runs. Consent for background runs.

### 3.6 Project knowledge

- **Purpose.** Let the user attach files, notes and folders to a project as
  reference material for that project's chats.
- **Data.** Original files, text extracted **in the user's browser**, notes, a
  search pack, and a database row per item. The server stores the text and does
  not extract it from the original. A linked folder's name stays in the
  browser only.
- **Reading a scan or an image with a model (BES-219, 2026-12-26).** A scanned
  PDF or an image has no text to extract. Only when the user presses the button
  for one file, the browser turns its pages into JPEG pictures and sends them
  through the server, up to four in a request, to the model the user picked for
  it. The sheet names the model, the recipient and the expected cost first. The
  model writes down the text and describes the pictures, and the user's project
  stores that as the text of the file (extractor `transcribed`). It goes through
  the same injection screening as other knowledge. Besidka never stores the page
  pictures and logs neither pictures nor text, only counts, tokens and ids. A
  rate-limit counter in KV expires after one hour. The text can have mistakes;
  the sheet says so, shows the text and lets the user read the file again.
- **How it is used.** Added to messages in that project in full when it fits
  the model's budget. Otherwise the assistant gets search and read tools.
- **Where.** R2 (`DATA_BUCKET`) under keys derived on the server from the
  session user and a verified project. D1 for metadata.
- **Recipients.** The provider or gateway of the chat. For a scan or an image
  the user has read, the provider or gateway of the model picked for that
  reading, which can be another one than the chat's: always on the user's own
  key, a gateway only when a gateway model is picked, and no fallback to another
  model. The same consent checks as for a chat run first. Cloudflare.
- **Retention.** Until the user removes the item, deletes the project or
  deletes the account. Linked files do not expire while linked.
- **Outside the compliance gate.** Knowledge is user-supplied material, like a
  chat attachment. The Art. 9 classifier and the never-store list do **not**
  run on it. A medical PDF the user adds is stored and sent like any file. It is
  covered by the chat consent (section 3.8), not by the memory gate. The only
  check that reads it is the optional TypeSafe AI injection screening
  (section 3.7a), which looks for hidden instructions, not for sensitive data.
- **Basis.** Contract (Art. 6(1)(b)). Explicit consent for any special category
  inside the files.

### 3.7 Compliance gate (classifier and never-store detectors)

- **Purpose.** Keep what should not be in memory out of memory.
- **How.** Server code (`server/utils/memory/compliance.ts`), on every write
  path: Memory page, assistant tool, extraction, import, "tell Besidka what to
  remember" (apply) and the one-time About-me migration. It is code, not a
  prompt. The model's own refusal is not treated as a control.
  - **Never-store detectors.** Card numbers (Luhn), IBAN, PESEL, tax and
    passport numbers, API keys and tokens, JSON Web Tokens, passwords and
    credentials, private keys. Narrow detectors for precise home address,
    immigration or residence status and criminal history.
  - **Sensitive-topic classifier.** Fixed word and pattern rules, not a model.
    English, Ukrainian, Polish and Russian. Covers the Art. 9
    categories (health, religion or belief, political opinion, racial or ethnic
    origin, sex life or orientation, trade-union membership, genetic and
    biometric data) and two extra topics (ongoing legal disputes, drugs). There
    is no opt-in and no setting that allows them.
- **Result.** The write is refused (HTTP 422) or the extracted entry is
  dropped. Never-store items are checked first and win.
- **Data processed.** The text being saved. Nothing is retained. Logs hold
  counts and category ids only.
- **Basis.** Legitimate interests (Art. 6(1)(f)) as a safeguard under Arts. 25
  and 32. Because it reads text that may be sensitive, the consent text names
  it (Art. 9(2)(a)).
- **Known limit.** It can miss unusual wording (section 6).

### 3.7a TypeSafe AI Jev checks (optional, per-role toggles)

- **Purpose.** Catch special-category data and never-store values the rules
  in 3.7 miss, and reject entries a model wrote that are not supported by the
  user's own text (the memory check). The same key also powers seven more
  assistive checks, listed in the table below.
- **When.** Only for a user who saved a TypeSafe AI key (Profile → API Keys
  → Smart checks). Saving the key is the opt-in; deleting it stops every
  check. Each check also has its own toggle in a "TypeSafe AI checks" section
  on that tab. All are on after the key is saved; a role is on unless the
  user switched it off. The exception is `skillSelection` (S-14), which is
  off until the user switches it on, also when the settings are `null`
  (`JEV_OPT_IN_ROLE_IDS`), because it spends the key on ordinary sends. Only on
  paths already behind the consent gate.
- **How (memory check).** `server/utils/memory/jev-check.ts`. The rules in
  3.7 run first. Only entries they allow are sent, with never-store values
  removed, plus, for model-written entries, a short excerpt of the user's
  text (also redacted, and dropped if the rules would refuse it). Jev can
  only add a refusal. Model pinned to `jev-1.14.0`; threshold 0.5.
- **Shared client.** All roles call one client in `server/utils/jev/`. The
  per-role setting is `user_settings.typesafe_roles` (nullable JSON, null =
  all on except `skillSelection`). Timeouts: 800 ms on the send path, 2.5 s in the background, 1.5 s
  for the share check. Role ids (`JEV_ROLE_IDS` in
  `shared/utils/jev-policy.ts`): `memoryChecks`, `autoWebSearch`,
  `extractionPrefilter`, `injectionScreening`, `rerank`, `sharePiiCheck`,
  `pastChatRetrieval`, `skillSelection`; the table below has one row for
  each. Skill screening (SS-8) is not a role of its own: it runs under
  `injectionScreening` and its toggle.
  Thresholds come from a synthetic eval run on 2026-10-26 and are re-tuned on
  real traffic.
- **Recipient.** TypeSafe AI, Inc., United States, independent controller
  towards Besidka on the user's own account, described like the BYOK model
  providers (no contract between Besidka and TypeSafe AI). Its DPA is its
  contract with its own account holder (the user, for the key they add),
  under which it acts as that account holder's processor; that is why it
  relies on the SCCs Module 2 (controller to processor) and the UK
  Addendum, and Besidka is not a party to it (delta audit finding 12,
  2026-10-26). Not on the EU-US Data Privacy Framework. The DPA marks
  sensitive-data safeguards "N/A", keeps data "as long as necessary" and has
  no SLA. Its privacy policy says it does not train on input.
- **Failure.** Every role is assistive and fails safe to the behavior
  without the key on a missing key, 401, 403, 429, 529, a network error or a
  timeout. The direction differs by role and is in the last column of the
  table: `memoryChecks` falls back to the gate alone, `autoWebSearch` and
  `pastChatRetrieval` fall toward searching, `extractionPrefilter` toward
  generating memory, `rerank` keeps the original order, `injectionScreening`
  treats undecided text as unscreened (for a skill, the review lists the
  parts not checked), `sharePiiCheck` only warns, and `skillSelection` changes
  nothing, so the model picks from the catalog as without the key.
- **Retention at Besidka.** The prompts are not stored. Two KV markers exist:
  the re-screening queue entry of `injectionScreening` (user, project and item
  ids, plus an attempt counter; 14 days) and the Auto web search first-message
  marker (`auto-web-search-first-message:<chat>:<message>`, holds the outcome
  only; 1 day). For skills: the chunk score cache (scores under a SHA-256 of
  the chunk, no text, per user, 30 days), the import-stage result (no text,
  the stage's remaining hour) and the marks of a stored version (line ranges
  and scores, no text, naming file paths; no expiry: normally deleted with
  the version, best effort, and always by prefix in the account purge, which
  fails and stays retryable if that delete fails).
- **Data in logs.** Counts, scores, statuses and latency under
  `attributes.<role>Jev` (the memory check keeps `memoryJev`), never text.

| Role | Purpose | When | Data sent | On failure |
|---|---|---|---|---|
| `memoryChecks` | Second opinion before a memory entry is saved | Each entry the rules allowed | Entry text with never-store values removed, plus a short redacted source excerpt | Rules alone; add-only, so it can never allow what the rules refused |
| `autoWebSearch` | Decide whether a web search is needed | Only in the Auto web search mode, each message, unless a URL, a domain or a recency phrase ("today", "latest") already decides it without a Jev call | The message and the last three turns, with never-store values removed | Search as usual |
| `extractionPrefilter` | Skip the memory model when nothing is worth remembering (saves the user's cost) | Before memory is generated from a chat: opt-in extraction, backfill from past chats, project Refresh. Never for extract-now or import | Chat text with never-store values removed, in chunks of up to about 8,000 tokens | Unsure or unavailable: generate memory as usual |
| `injectionScreening` | Flag hidden instructions in third-party text | Project knowledge files and notes; Brave and Exa results (title and snippet) fetched through Besidka; skills (SS-8, BES-390), automatically when an import, update or needs-review screen opens, never from the pick list, MCP writes, the editor, an in-app save or a restore | That text in chunks of up to about 2,000 tokens, with never-store values removed. For a skill: the description, `SKILL.md`, references, other text, scripts and license files in that order, at most 12 calls a request and 48 a review, five constant questions per chunk, skill text only in the state key `text`; add-only marks, no "clean" verdict | Text used unscreened: search results are kept; a project file or note is stored ready and queued in KV (ids only, no text, kept 14 days, at most 5 failed attempts) and screened again by the hourly sweep, only while the user's consent is current and the key and check are still on; a flag holds a file for review or leaves a result out of context and never deletes anything |
| `rerank` | Order search candidates by relevance and leave out clearly irrelevant ones while enough relevant ones remain | Past-chat and project-knowledge search | The query and excerpts of about 300 tokens each, up to 30 per search, with never-store values removed | Original order |
| `sharePiiCheck` | Warn about personal data before publishing | When the share window opens or its files toggle changes, before a public share link is created; only with current legal consent | The chat text being shared, with never-store values, emails and phone numbers removed, in chunks of up to about 25,000 tokens | Generic reminder next to the built-in detector warnings; never blocks sharing |
| `skillSelection` | Pick at most one of the user's own Auto skills for a message (S-14, BES-380), the only way an Auto skill reaches a model without tool calling | Opt-in, off by default. Only with the `skills` flag, when the user did not attach or type a skill, not on a resume, and only when a local BM25 prefilter over the names and descriptions of the user's Auto skills finds a candidate (at most three); otherwise no call | The message (never-store redacted, at most 4,000 characters) and each candidate's name and description (300 characters, never-store redacted) in state keys `skill_<i>`, never in a question. Rides in the Auto web search call when that call is made, else one call of its own; at most one call per send | Nothing changes; the pick applies to that send only and is never stored as an active skill |
| `pastChatRetrieval` | Pre-search past chats for sends where the chat search tools are not registered (models without tool calling) | Each such message, only while "Search and reference chats" is on, unless a listed phrase ("last time", "we discussed") already starts the search without a Jev call | The message and the last three turns, with never-store values removed | No key or role off: no pre-search. Jev unsure or unavailable: the search runs anyway, so a failed call sends nothing extra to TypeSafe AI |

### 3.8 Consent gate, version 2026-11-a

- **What.** A modal shown before the next message to every signed-in user whose
  record is missing, withdrawn or older than the current version. It covers
  email, Google, GitHub and passkey sign-ups and existing users.
- **Two boxes, never combined, neither pre-ticked.**
  1. The user is 18 or over and accepts the Terms of Use (required).
  2. **Explicit consent** (Art. 9(2)(a)) to store the sensitive information the
     user chooses to include in chats, projects and files, to send it to the
     providers, gateways and search providers whose keys the user added (for
     chats, project memory and memory), and to the automatic check before text
     is saved to memory. It is a separate box from the Terms (Art. 7(2)).
- **One version.** `CURRENT_CONSENT_VERSION = '2026-11-a'`. A user is `current`
  only when the Terms version and the consent version both equal it. Changing
  the version asks everyone again. A `2026-10-a` text was never shipped, so no
  user consented to it.
- **Enforcement.** The server refuses to send a message (HTTP 403) when consent
  is missing, withdrawn or outdated. The extraction sweep, extract-now,
  backfill, project memory refresh and import skip or refuse users without it.
  Withdrawing cancels a running backfill job. A UI-only gate would not be
  enough, because consent must come before the processing. Because the consent
  covers storing, new content is refused too (owner decision 2026-10-26):
  file uploads, project knowledge and notes, project instructions, memory
  entries, "tell Besidka what to remember" and chat branching. Reading,
  exporting and deleting stay open. The full route list is in
  `docs/legal.md`, "Consent records". Consent is read once per request, so an
  answer already streaming when the user withdraws is still saved.
- **Rollout.** Every existing user starts as `missing`. Until each one
  consents, the background extraction and backfill pause for that user.
- **Receipt.** Per-user timestamp and text version on `user_settings`:
  `terms_accepted_at`, `terms_version`, `age_confirmed_at`,
  `sensitive_content_consent_at`, `sensitive_content_consent_version`,
  `sensitive_content_consent_withdrawn_at` (additive columns, no table
  rebuild). This also closes the gap for OAuth sign-ups. The receipt is not in
  `CONSENT_DB`, which stays pseudonymous and isolated (`docs/legal.md`,
  "Consent records").
- **Withdrawal.** In **Profile → Security → Privacy & consent**, which also
  shows the date and version consented to and allows re-consent. After
  withdrawal the app stops sending new messages and stops background memory
  work. The user can still read, export and delete everything. Withdrawal keeps
  the earlier timestamps.
- **If the user refuses.** They cannot send messages. This is the main
  judgment call (section 6, item 1). The owner decided it on 2026-10-26.
- **Status.** **Built** in this release: `server/utils/legal/consent.ts`,
  `server/api/v1/profiles/consent/` (`index.get.ts`, `index.post.ts`,
  `withdraw.post.ts`), the migration
  `.drizzle/migrations/20261026144709_legal_consent/migration.sql`,
  `app/components/Legal/ConsentModal.client.vue`,
  `app/components/Profile/Security/PrivacyConsent.vue` and
  `app/composables/legal-consent.ts`.

### 3.8a Transfer consent (Art. 49(1)(a))

- **Purpose.** Give DeepSeek (China), Moonshot AI (Singapore, as Besidka calls
  it) and Qwen (Singapore) a transfer tool, since there is no adequacy decision
  and no contract.
- **How.** A one-time dialog when the user adds a key for one of these
  providers, and again before the next send through an existing key. It names
  the country and says there is no adequacy decision. The user ticks an explicit
  consent box.
- **Refusal.** That provider cannot be used to send, and is not used for memory
  work. The key stays stored.
- **Withdrawal.** In Profile → Security → Privacy & consent. Deleting the
  DeepSeek, Moonshot AI or Qwen key withdraws that consent too. The
  gateway-vendor and `router` consents have no key of their own, so only the
  Privacy & consent page withdraws them.
- **Scope.** Owner decision 2026-10-26: it also applies to models reached
  through Vercel AI Gateway, OpenRouter or Cloudflare AI Gateway whose id names
  one of these vendors (`deepseek/`, `moonshotai/`, `alibaba/`, `qwen/`,
  also behind OpenRouter's `~vendor/` aliases). Models a gateway runs itself
  (Cloudflare's `@cf/` ids) are exempt. Extended the same day (delta audit
  finding 5): gateway-only consents for Z.ai (`z-ai/`, `zai/`; Singapore),
  MiniMax (`minimax/`; Singapore entity, US storage), ByteDance
  (`bytedance/`, `bytedance-seed/`; Malaysia or Indonesia), and, mapped to
  China defensively, Tencent (`tencent/`), Xiaomi (`xiaomi/`), Meituan
  (`meituan/`), StepFun (`stepfun/`), inclusionAI (`inclusionai/`), TeleAI
  (`xingchen-agi/`) and Dots Studio (`dots-studio/`); and one generic
  `router` consent for OpenRouter meta-routers (`openrouter/`) and
  `@preset/` model strings, which can send a request to a provider in any
  country. See `docs/legal.md`.
- **Receipt.** `provider_transfer_consents` (JSON) on `user_settings`: per
  provider `consentedAt` and `withdrawnAt`. Deleted with the account.
- **Status.** **Built** in this release: `server/utils/legal/consent.ts`,
  `server/api/v1/profiles/consent/transfers/index.post.ts` and
  `transfers/withdraw.post.ts`, `app/components/Legal/TransferConsentModal.client.vue`.
- **Known weakness.** The EDPB view that consent is inappropriate for ongoing
  transfers (section 6, item 4).

### 3.9 Logging

- **What.** Structured request logs (evlog wide events) sent to Axiom, dataset
  `besidka-prod`, plus an audit dataset and a consent dataset.
- **Memory fields.** Only counts, outcome labels, origin, the category ids of a
  refused item, the model and provider used, and technical error labels. Never
  the text of memory, a chat, a file or anything imported. Fields live under the
  `attributes` map (see `docs/axiom-map-fields.md`).
- **Consent fields.** `attributes.legalConsent` holds the action (`granted`,
  `withdrawn`, `transfer-granted`, `transfer-withdrawn`), the text version and, for a transfer, the
  provider name, with the user id.
- **Feature access fields (built on the Phase 0 stack).**
  `attributes.features[flag]` (`value`, `variant`, `reason`) only for
  hash-based rollout and variant decisions, never the bucket;
  `attributes.featureAccess` for every feature-access write (action, flag,
  target user id, effect, expiry, actor kind, client id; the opt-in and
  objection writers add `optedIn` and `objected`, planned with P0-7) and for
  admin reads (`admin.read`, resource, result count). Ids only: never an
  email, a name, a grant reason or the admin search text, which the request
  observability hook also strips from the logged path of every
  `/api/v1/admin/` route. These lines are the replay ledger after a D1
  restore (section 3.12).
- **Processor.** Axiom, under its data-processing agreement. Retention of
  `besidka-prod`, `besidka-audit-prod` and `besidka-consent-prod` is 30
  days each (dataset setting, AWS us-east-1, read on 2026-11-08).
- **Basis.** Legitimate interests (Art. 6(1)(f)): keeping the service working
  and secure.
- **Verified against the code on 2026-10-26.** `attributes.memoryCompliance`
  (`origin`, `blocked` counts per never-store kind, `blockedTotal`, and
  `sensitive.categories`), `attributes.chatSearch` (`stage`, `operator`, `hits`,
  messages read, `truncated`), `attributes.memoryModel` (`scope`, `source`,
  provider, gateway and model ids, skipped labels), `attributes.memoryExtraction`
  (chat, message and character counts, ops proposed, applied and dropped,
  models, token usage), `attributes.memoryBackfill*` and
  `attributes.projectMemoryRefresh` (counts and phases), and error names and
  status codes. None carries entry, chat, search or import text.

### 3.10 Data flow in one view

| Step | From | To | Data | Control |
|---|---|---|---|---|
| 1 | Browser | Worker | Message, files, settings | Session auth, TLS, server-side consent check |
| 2 | Worker | D1, KV, R2 | Rows, cache, files | Cloudflare at rest, ownership checks in SQL |
| 3 | Worker | Provider or gateway | Message, history, memory index, excerpts, knowledge. When the user has a scan or an image of a project read (BES-219), its pages as pictures, to the model picked for that reading | User's own key; transfer notice and consent where needed; page pictures not stored |
| 4 | Worker | Search provider | Query the model writes | Only if the user turned search on, user's own key |
| 5 | Worker | Memory model | New chat text (opt-in) | Never-store redaction, then gate on output |
| 5a | Worker | TypeSafe AI (only with a TypeSafe AI key, per enabled check) | Candidate memory entries the gate allowed, redacted, plus a short redacted source excerpt; chat text for the pre-filter, the share check and Auto web search; project knowledge, Brave or Exa results and the text of a skill under review for injection screening; query and excerpts for re-ranking; recent turns for past-chat retrieval; the message and up to three skill names and descriptions for skill selection (opt-in) | Per-role toggle; gate first for memory; flagged text never sent; add-only for memory; every role fails safe |
| 6 | Worker | Axiom | Counts and ids | No memory or chat text |
| 7 | AI client (pulls) | Worker (MCP server) | Token, then the chats, projects, knowledge, files, memory and settings the user approved; for write scopes, new values (names, instructions, notes, text files, memory entries, settings) and which items to move or delete | OAuth 2.1 with PKCE, scopes ticked per client, 15-minute tokens, per-user ownership in SQL, consent gate, never-store and sensitive-topic gate on memory writes. The client is an independent controller the user chose |
| 8 | Worker | Workers Analytics Engine | `feature_exposure`, flag, variant, reason for hash-based decisions | No bucket, path or user id (C1). Pseudonymous while a cohort is tiny |
| 9 | Admin browser, or the controller's AI client (planned) | Worker (`/api/v1/admin/`, MCP `admin:features`) | Searches by email prefix or name; grants, roles and rules; for MCP, user ids and grants | Admin only (env secret or `user_roles`, verified email, TOTP in production), 404 for everyone else, same-origin writes, audit row and Axiom ledger line per write, reads logged without search text; MCP returns ids only (C9) |
| 10 | Worker | R2 `artifacts/`, D1 artifact tables | Artifact versions, links, viewer storage, reports (planned, section 3.13) | Ownership in SQL, R2 key derived on the server, takedown and legal hold columns |
| 11 | Viewer's browser | Runtime origin (Cloudflare, built) | Request for the runtime page and vendored libraries; IP address and User-Agent as in any request | Sandboxed frame, header CSP, no third-party host; self-navigation tripwire (wired by A-4) |
| 12 | Besidka page | Runtime frame (`postMessage` channel) | Artifact source, theme, viewer storage values, bridge answers | Opaque origin; the frame's code is the author's, so anything given to it can leave by self-navigation (risk rows 51, 52) |
| 13 | Worker | Viewer's direct provider (planned, A-6) | The artifact's prompt, after the viewer confirms it | Viewer's own key, consent gate and transfer consent, caps, nothing stored |
| 14 | Visitor or reporter | Worker, privacy mailbox (A-7) | Report form: name, email, reason, details; Turnstile for signed-out reporters; receipts and statements of reasons by email | Rate limit, no IP stored, a person decides |
| 15 | Browser, then Worker | R2 `documents/`, D1 `documents`, then the rendered file in R2 and `files` | The document spec the model wrote (text, tables, slide text, sheet cells, references to the user's own images), the title, then the rendered file (planned, D-4, section 3.14) | The user's own send and key, ownership in SQL, spec bounds and strict keys, `validate()` before anything is stored, the file counts in the 20 MB quota |
| 16 | Worker | `besidka-doc-renderer` (same Cloudflare account, service binding, no public route; planned, D-3) | The spec and the owner's image bytes, only when the browser cannot render; the rendered bytes come back. **Office extraction (for every stored Office file, generated documents included; uploads are accepted behind the flag `files.office`):** the bytes of an uploaded or generated DOCX, XLSX or PPTX, when the file is stored or first sent, so the renderer can read its text; the Markdown comes back and is stored as the file's text derivative (activity row 3). The renderer keeps nothing and logs sizes and codes only, never the text | No bindings to user data, no public route, no spec text, title or asset bytes in its logs (test), nothing kept after the call |
| 17 | AI client (pulls) | Worker (MCP `create_document` under `files:write`; built, D-5) | Content the client supplies, rendered into a private file | Same scope and approval screen as row 10a, no provider key, no AI assertion unless the client declares `aiGenerated`, per-user rate limits and quota |
| 18 | Worker | Anthropic, OpenAI or Google (planned, D-7) | With "Run code" on: the message's attachments (uploaded to the provider's sandbox for the turn, up to 10 files and 20 MB), the model's code and the files the code creates; Google inline | The user's own key, off per message, one-time confirmation, direct providers only, Besidka never enables sandbox network (Anthropic documents none; OpenAI and Google do not say), deletion after the turn, price note |
| 19 | Provider sandbox | Worker, then R2 and `files` (planned, D-7) | Output files the container made, downloaded with the user's key and stored as the user's files | Type allowlist, size caps, magic bytes, `validate()` for Office and PDF, image marking, visible AI label |
| 20 | Worker | Remote MCP server the user added (planned screen, built server path, section 3.15) | The tool call the model wrote (arguments can hold any chat content) and the user's access token or header. Never a Besidka token or an API key | Per-connector consent (Art. 49(1)(a) and 9(2)(a)) enforced on the server, approval policy, `safeFetch`, caps; the server is an independent controller the user chose |
| 21 | Remote MCP server | Worker, then the chat in D1 | The result text, stored as a tool part, framed as untrusted data | Result and call caps, memory write lock, never fed to memory, search or shares |
| 22 | Worker | The chat's provider or gateway | The result, as part of the history | The user's own key and the existing provider consent; no new recipient |
| 23 | Worker | D1, KV (connector tables) | Encrypted credentials, tool settings, consent columns, tool-call log (HMAC, no content); pending approval (exact arguments, 24 hours) in KV | Encryption as for keys, ownership in SQL, 90-day prune, explicit purge on account deletion |
| 24 | Worker (cron) | D1 `mcp_registry_servers`, from the registry host | Registry names (maintainer usernames), titles, descriptions, remote addresses | No user data sent; local search for signed-in users; erasure list of hashes |
| 25 | Worker | The chat's provider or gateway (built on `feat/connectors-page`, C-15) | With every send of an account with Auto connectors: one catalog line per Auto connector (key, user-visible title, host, tool count; no server-written text). For connectors that are opened, Always on or switched on in the chat: server-written tool names and descriptions, and the definitions of loaded tools | The user's own key and the existing provider consent; no new recipient; catalog capped at 6 KiB and sanitized; `use_connector` records connector taint |
| 26 | Worker | Servers listed in the connector directory (built on `feat/connectors-page`, C-14) | Anonymous icon fetches and, when a user opens an entry's details, MCP `initialize` and `tools/list` without credentials | No user data, token or cookie; `safeFetch`; results cached in KV for all users (icon 7 days, probe 1 day); rate limits per user and per host |
| 27 | Worker | The chat's provider or gateway (built, section 3.16) | The skill catalog (names and descriptions of enabled, model-invocable skills) on each send; the text of an activated, attached, invoked, pinned or selected skill; other skill files the model reads | The user's own key and the existing provider consent; no new recipient; untrusted framing, memory write lock, writes ask while a skill is active |
| 28 | Worker | GitHub (`api.github.com`, `codeload.github.com`; built, section 3.16) | The repository address, ref and path the user gave, on import and in the daily update check | Allowlisted hosts only, no redirect followed, no account or chat data, no Besidka-wide token |
| 29 | Worker | The user's Anthropic workspace (built, flag `skills.scripts`, section 3.16) | The files of a skill the user allowed scripts for (renamed when the name holds `claude` or `anthropic`), then attached to the code execution container | Disclosure dialog, Labs opt-in, per-chat consent (Allow once or in this chat), direct Anthropic with Run code only, deletion on toggle-off, skill delete and account purge (best effort) |

### 3.11 Connected AI apps (OAuth 2.1 and MCP) -- built

- **Purpose.** Let a user work with their own Besidka data from an AI client
  they choose (a chat assistant, a coding tool) through the MCP server at
  `https://besidka.com/mcp`. Besidka is the authorization server (Better Auth
  `@better-auth/mcp`), the MCP server is the resource server. Sending chat
  messages through MCP, and so spending the user's API keys, is **not** part
  of this release.
- **Flow.** The client registers itself (dynamic client registration, no
  account needed), sends the user to a Besidka screen, and the signed-in user
  approves a set of scopes. Authorization code with PKCE. Access tokens last
  15 minutes (JWT); refresh tokens rotate on use and last 30 days at most.
- **Scopes.** Read: `chats:read` (list, search and read chats, list shared
  chats), `projects:read` (projects, instructions, project knowledge items),
  `memory:read` (memory entries), `files:read` (the file list, storage use and
  the text of text files), `settings:read` (display preferences and memory
  switches, and which models memory uses and whether automatic extraction is
  on). Write: `chats:write` (rename, pin, move and branch chats, exclude a chat
  from memory, stop a share), `projects:write` (create, update and archive
  projects, edit instructions, add and edit knowledge items), `memory:write`
  (add and edit memory entries), `files:write` (create text files, rename
  files), `settings:write` (display preferences, favorite models, sidebar
  pinning, the memory and chat search switches), and `data:delete` (all
  permanent deletion: chats, messages, projects, knowledge items, files, memory
  entries, memory reset). 11 resource scopes, each write scope its own tick and
  unticked by default. The share URL of a chat is returned only to a token that
  also has `chats:write`; `chats:read` shows whether a chat is shared, its
  expiry and what it shows. 32 private tools in all (`docs/mcp-server.md`).
  `create_file` text is stored as a file without the prompt-injection screening
  that project notes get; an agent can read it back with `read_file`, so treat
  it like any text an agent reads (risk row 31). `create_document` (built, D-5) also sits under `files:write`: it renders a PDF, Word, PowerPoint or Excel file from content the client supplies and stores it as a private file (section 3.14). It spends no key and publishes nothing, so it fits the recorded rule that an extension of an existing scope involves no deletion or spend (risk row 37).
- **Left out on purpose.** Anything that spends the user's keys (sending,
  memory import and extraction, backfill, project memory refresh, title
  generation, the share personal-data check, deep research), creating or
  updating a public chat share, "Allow anyway" on a flagged knowledge item,
  settings that authorize spend or change the data recipient (automatic
  memory extraction, memory models, TypeSafe AI roles), setting a project's
  automatic memory updates to On (a connected app may only set `inherit` or
  `off`, which can only reduce what the background sweep reads), and API keys,
  sessions, consents, push, email, password, 2FA, passkeys and account
  deletion. Reasons and revisit criteria: `docs/mcp-server.md`, "What MCP does
  not do (and why)".
- **Deletion.** The delete tools are permanent, as in the app: no trash, no
  per-user undo. Guard rails: destructive tools carry `destructiveHint` so
  a client asks the user first; `delete_project` needs the exact project name
  (`confirmName`) and `reset_memory` needs `confirm: true`; batches are capped
  (25 chats per call, 100 files or knowledge items, 90 share revocations);
  deleting a chat or message and branching are skipped or refused for a chat
  that is generating a reply (best effort, not a lock); every deletion needs the
  separate `data:delete` scope; deletes are limited to 20 calls an hour and
  writes to 30 a minute. D1
  Time Travel (30 days) exists for disaster recovery of the whole database and
  is not used to undo one user's deletions.
- **Data subjects.** Users. Third parties named in the chats, projects and
  memory that a client can read.
- **Data stored.** `oauth_clients` (name, redirect URIs, and whatever metadata
  the client sent when it registered; no user id for an unauthenticated
  registration), `oauth_consents` (user id, client id, scopes, timestamps),
  `oauth_access_tokens` and `oauth_refresh_tokens` (user id, client id, scopes,
  expiry, revocation), and `jwks` (signing keys; the private key is encrypted
  by Better Auth with the auth secret by default). Schema:
  `server/db/schemas/oauth.ts`.
- **Recipient.** The AI client and the company behind it, an independent
  controller that Besidka does not choose and has no contract with. The user
  chooses it and directs the disclosure. Whether the client runs in the EEA
  is unknown to Besidka.
- **Basis.** Contract, Art. 6(1)(b), at the user's request each time a client
  is connected, as for the BYOK sends. For special-category content in what
  the client reads: explicit consent, Art. 9(2)(a), given **on the approval
  screen**, per client and per scope. The existing consent gate does not cover
  it, because its text names the providers, gateways and search providers whose
  keys the user adds (section 3.8). The `oauth_consents` row is the Art. 7(1)
  record for the approval and is **not** a copy of the gate record in
  `user_settings` (`docs/legal.md`, "Consent records"). Security, rate limiting
  and disabling an abusive client: legitimate interests, Art. 6(1)(f). Judgment
  calls: section 6, items 12 and 13.
- **Gate integration (required).** A connected client reads or changes nothing
  while the user's consent under section 3.8 is not `current`. Every MCP write
  tool is gated like its in-app twin (chats, projects, project instructions,
  project knowledge notes, files, memory entries, settings: the list in
  `docs/legal.md`). Memory writes through
  MCP run the same never-store and sensitive-topic gate as any other memory
  write path (3.7).
- **Retention.** Access tokens 15 minutes. Refresh tokens until they expire (30
  days at most) or are revoked. Consents until the user disconnects the client or deletes the
  account, or, once no live refresh or access token exists for the user and
  the client and the consent has gone 30 days without use or change (its `updated_at`,
  which every verified `/mcp` call refreshes at most every 15 minutes, because
  JWT access tokens are not stored), until the hourly `oauth-grant-sweep` job
  deletes it. Owner-less client registrations (every
  unauthenticated registration) are deleted once they are older than 7 days
  and no consent or token references them; a registration with a user id would
  not be swept, and the current flow creates none **[U]**. Expired access
  tokens and refresh tokens expired or revoked for a day are deleted by the
  same job (`server/plugins/oauth-grant-sweep.ts`).
- **Narrowing.** Profile → Connected apps also lets the user remove single
  permissions (`PATCH /api/v1/profiles/connected-apps/[clientId]/scopes`). It
  only removes resource scopes from the consent, never adds one, and never
  writes an empty list (the user disconnects instead). Tokens keep the scopes
  they were issued with, so what an app can do is the token's scopes
  intersected with the current consent on every call
  (`resolveEffectiveMcpScopes`, `server/utils/mcp/auth.ts`), and a removal
  applies on the app's next call. Adding a permission goes through the app's
  own OAuth flow and the approval screen. A consent row whose scope list cannot
  be read fails closed: the app's effective scopes are empty, so it keeps only
  the tools that need no scope until the user approves it again, and the
  request logs `consent_unreadable`. Duplicate connections of the same app are grouped, with a
  "Disconnect older" action the user triggers and nothing in use is revoked
  automatically; only an idle approval is deleted by the hourly sweep, and a
  connection with no live token that has not been used for 30 days is not
  listed.
- **Revocation.** Profile → Connected apps. Disconnecting deletes the consent
  and the tokens, and the app stops on its next call: every `/mcp` call checks
  that the user exists, the client is enabled and a live `oauth_consents` row
  exists (`resolveMcpPrincipal`, `server/utils/mcp/auth.ts`), so a JWT access
  token that is still unexpired is refused at once (risk row 33).
- **Logs.** `attributes.mcp`: client id, tool name, scope, status, timing and
  the user id; never chat, memory or project text (`docs/axiom-map-fields.md`).
- **Cookies.** The OAuth flow rides on the existing Better Auth session cookie
  and signed query parameters. The only cookie the OAuth provider adds is
  `better-auth.session_token.oauth_logout_confirmation` (signed, `HttpOnly`,
  300 seconds), set only when a client with end-session enabled asks to sign
  the user out. Listed in the Cookie Policy.
- **Status.** **Built** and in production since 2026-10-29 (#588): the OAuth
  provider, the scopes, the approval screen, the Connected apps page, the gate
  integration and the write tools. The 2026-10-30 additions (files, settings,
  deletion tools, a separate `data:delete` scope, 11 scopes) are built on `feat/mcp-ui-parity`.
  Permission removal, the duplicate grouping and the consent sweep are built on
  `feat/connected-apps-scopes`, not yet deployed. The items
  marked `[U]` (token hashing at rest, account-deletion
  cleanup of OAuth rows, client registrations that carry a user id) are still to
  be verified.
- **Admin scope `admin:features` (planned, P0-8).** A twelfth scope with
  three tools, `list_feature_flags`, `list_feature_access` and
  `set_feature_access`, for the controller's own AI client (section 3.12).
  The consent page never shows it to a non-admin, and the server strips it
  from a non-admin's request, so no user can grant it. No tool returns another
  user's email, name or grant reason: `list_feature_access` returns numeric
  user ids with their grants, and `set_feature_access` accepts an email or a
  user id and echoes only the id (pre-check C9). Writes change one account at
  a time; rules, rollout shares, variants and the kill switch are UI-only.
  Every write goes through the same writer as `/admin`, with actor kind
  `mcp` and the client id. `list_my_features` (the user's own features)
  sits under the existing `settings:read`. The maker of the controller's
  client is a recipient chosen by the controller (Art. 30 record, row 27 and
  section 6.4), not a user-directed disclosure like the rest of this section.
  The Privacy Policy does not describe it yet: before the first production
  use, the client is named there with its country and safeguard, under its
  own material notice.

### 3.12 Feature access, rollout and experiments -- built, Labs and MCP planned

- **Purpose.** Decide per account which experimental features are available:
  release a feature to the controller and named testers first, then to a share
  of accounts; compare variants of features that do not spend the user's keys;
  and require the user's own opt-in before a feature spends their API keys.
  Design: `docs/feature-flags.md` (on the Phase 0 stack). Compliance
  pre-check: `docs/legal/agentic-capabilities-precheck.md`, section 4 (PR
  #731); its design changes are cited here as C1 to C15.
- **Data stored.** Five D1 tables with no foreign key to `users` and no column
  on `users` (`server/db/schemas/features.ts`): `user_roles` (user id, `admin`
  or `tester`, granted-by id), `feature_flag_rules` (flag, enabled, rollout
  share in basis points, allowed roles, variant weights, random 16-byte salt,
  updated-by id), `feature_grants` (user id, flag, allow or deny, forced
  variant, expiry, free-text reason up to 200 characters, granted-by id),
  `feature_opt_ins` (user id, flag, latest opt-in and opt-out times; the
  reserved key `experiments` with an opt-out time is an Art. 21 objection,
  C3) and `feature_audit_log` (actor id, actor kind `ui`, `mcp` or `env`, MCP
  client id, action, flag, target user id, flat `before` and `after` with the
  target id, the setting and the reason only, C5).
- **Evaluation.** A pure function (`server/utils/features/evaluate.ts`); the
  first step that decides wins: flag unknown, off; kill switch
  `NUXT_FEATURES_DISABLED`, off for everyone including admins; host mode or a
  missing binding, off; rule disabled, off; signed out, registry default;
  deny grant; allow grant (with its forced variant); allowed role; gradual
  rollout; registry default. The rollout step is skipped while
  `NUXT_FEATURES_ROLLOUT_ENABLED` is false (default, C2) or when the user
  objected (C3); otherwise the account is in when the first 4 bytes of
  `sha256(flag:salt:userId)` modulo 10,000 fall below the rule's share. A
  variant comes from a second hash, only on rollout results and only for a
  registry entry with `spend: 'none'` (registry spec and writer check, C4).
  A child flag is off when its parent is off. The evaluator sees only the
  user id, roles, grants and opt-ins: no country, email domain, usage or other
  attribute (C14). A feature with `spend` other than `none` is **active**
  only with the user's own opt-in, and the route guard requires it by
  default.
- **Admins.** An admin is a `user_roles` admin row or an address in the
  `NUXT_ADMIN_EMAILS` secret, always with a verified email (C13), and in
  production also with TOTP enrolled (C13b). The UI and API assign and revoke
  only `tester` (C7), so the env secret, which holds only the controller, is
  the only source of the admin role. Known limits: TOTP enrollment is not
  proof that the session passed a TOTP challenge (passkey and OAuth sign-ins
  skip it), and a `CI=true` variable on a deployed Worker would drop the email
  and TOTP checks (`docs/feature-flags.md`, section 6).
- **Admin area (`/admin`).** Every route answers 404 to non-admins and 401
  when signed out; writes are refused unless same-origin; bodies are strictly
  validated; the writer refuses a rollout share above 0 or variants while
  `NUXT_FEATURES_ROLLOUT_ENABLED` is false (409), and the UI disables those
  controls. User search (email prefix or name substring, at least 3
  characters, 20 results), the grant list and the audit view show the
  admin the account emails and names, read live from `users`. Reads are
  logged without the search text (C15). The pages are `noindex` and
  disallowed in robots.
- **Client.** `GET /api/v1/features` returns `enabled`, `active` and
  `variant` for exposed flags, never the bucket or the reason, with
  `Cache-Control: private, no-store`. The state lives in the server-rendered
  payload and page memory only, never in cookies or browser storage (C11), so
  ePrivacy Art. 5(3) is not engaged by this feature.
- **Labs (planned, P0-7).** `/profile/labs` lists the features the user can
  use, with an opt-in switch (default off) for features that spend the user's
  keys and the switch "Include my account in gradual rollouts and
  experiments" (default on) with one sentence on the right to object, which
  brings Art. 21(4) to the user's attention. Neither switch is exposed over
  MCP. Copy says "experimental, may change or be removed" and no email or push
  announces Labs features (C12).
- **Exposure telemetry (C1).** Only for hash-based decisions (reason
  `ROLLOUT`, the only result with a hash variant), once per flag per request:
  Workers Analytics Engine gets `feature_exposure`, flag, variant and reason
  (no bucket, path or user id); Axiom gets `attributes.features` on the wide
  event, which already carries the user id. Grant, role, default and
  anonymous results are never recorded, and the `/api/v1/features` listing
  records nothing.
- **Retention.** Roles and grants until revoked or the account is deleted (an
  expired grant stops applying, its row stays). Opt-ins and objections for the
  account's lifetime. Audit rows 365 days, deleted by the hourly
  `feature-audit-sweep` job (C6), and anonymized on account deletion (C5).
  Axiom lines 30 days. Analytics Engine about three months. Account deletion
  runs `purgeUserFeatureAccess` as the last step before the `users` row is
  deleted.
- **Who sees what.** The controller, as the only admin, sees every account's
  email and name in the admin area. A user sees only their own features. The
  controller's AI client (planned) sees user ids and grants only.
- **Restore.** A D1 Time Travel restore brings back withdrawn opt-ins (a
  feature could then spend a user's key again without consent), objections,
  revoked roles and grants and old rules, and rolls back the audit table with
  them. The replay source is the Axiom ledger, opt-outs and objections first,
  then role revocations, deny grants and grant revocations, then rule changes
  (`docs/d1-restore-reconciliation.md`, "Feature access", C8). Axiom keeps
  30 days, which matches the Time Travel window, so export the window from
  Axiom before restoring to an old bookmark. Limit: the rule ledger line
  holds only `enabled` or `disabled`, and a grant line no forced variant, so
  a changed rollout share, allowed roles, variants or forced variant cannot
  be rebuilt from Axiom; logging the full rule patch is a follow-up for
  P0-6. Until P0-7, an objection arrives by email and is written by hand;
  the email in the privacy mailbox is its record outside D1.
- **Release gate (C2).** Production keeps `NUXT_FEATURES_ROLLOUT_ENABLED`
  false until the notice `2026-11-experimental-features` takes effect on
  2026-12-19 **and** the Labs objection switch with its ledger line (P0-7)
  is in production, because the policy promises that switch before any
  rollout starts. Until then, features are granted only to the controller and to
  named testers who were told individually what is recorded and how to
  object.
- **Basis.** Section 4 and the assessment in section 4.1.

### 3.13 Artifacts -- runtime built, everything else planned

Phase 1 of the agentic capabilities program (parent BES-225, tickets A-1
to A-8, A-11, A-14). Compliance pre-check: `docs/legal/prechecks/artifacts.md`
(A-12); its track rows are cited here as P1 to P15. Only the runtime Worker
(A-2, #751) is built and deployed; the rest is planned. Read every measure
below as `planned` unless it says `built`.

- **(a) Owner content.** The chat model writes an artifact with the
  `create_artifact` and `update_artifact` tools on the user's own send and key
  (A-3; at most 3 writes a turn), or a connected client writes it with
  `artifacts:write` (A-8). Kinds: HTML, React, SVG, Mermaid, Markdown.
  Content is stored in R2 under `artifacts/<userId>/<artifactId>/v<n>`, at most
  512 KB a version, 50 versions an artifact, and artifact bytes count against
  the user's one storage limit (`docs/storage.md`); metadata in D1
  (`artifacts`, `artifact_versions`: title, kind, origin chat and message,
  `createdVia`, sizes, SHA-256, optional `modelId`), with no foreign key to
  `users` or `chats` (A-1). Messages store only a reference part
  (`data-artifact`: id, version, kind, title), never the content. Up to three
  referenced artifacts, 30,000 characters each, go to the chat's provider as
  user data in the system prompt (A-3). Retention: until the user deletes the
  artifact or the account; **chat deletion keeps the artifact** (origin chat
  id nulled, shown as "Chat deleted" on the Artifacts page, A-11); versions
  are never pruned. Account purge deletes R2 objects first, then rows, and
  skips rows and objects under a legal hold (P3). Basis: contract; special
  categories under the chat consent, read as covering artifacts built in a
  chat (section 6, item 20).
- **(b) Runtime isolation.** Built (A-2): a separate Worker origin, assets
  only, no bindings, configured in one place
  (`NUXT_PUBLIC_ARTIFACTS_ORIGIN`; production
  `besidka-artifacts.chernenko.workers.dev`, same Cloudflare account, owner
  decision 2026-11-08). The frame is `sandbox="allow-scripts"` (opaque
  origin, no cookies or storage), and the document carries a header CSP:
  `default-src 'none'`, scripts and styles only from itself, `connect-src
  'none'`, `form-action 'none'`, `frame-src 'none'`, `base-uri 'none'`,
  `webrtc 'block'` (not enforced by Chromium or WebKit today; WebRTC is also
  removed from the frame), `frame-ancestors` limited to Besidka hosts; plus
  `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex`. Libraries are
  vendored on that origin (React, ReactDOM, Recharts, lucide-react, Sucrase,
  Pele for Mermaid text, marked, DOMPurify); an unknown import fails in the
  frame and makes no request. **esm.sh is not used** (P5): no third party
  receives the viewer's IP address. A license scan fails the build on a
  license outside the allowlist, and `THIRD_PARTY_NOTICES.txt` is served from
  the runtime origin (P6). **Limit (P10):** a sandboxed frame can still
  try to navigate itself (`location.href`) to any address, with data in the
  URL; the page that replaces the runtime is not under its CSP. Two layers
  (`docs/artifacts-runtime.md`): **(1) primary:** every page that embeds
  artifacts sends `Content-Security-Policy: frame-src <artifactsOrigin>`,
  which the A-2 e2e spec shows blocks the self-navigation before its request
  leaves, in Chromium and WebKit, including targets that never fire `load`
  (a 204, a download); A-4 adds it to the chat and shared-chat pages, and
  **A-7 must add it to `/a/**` and the admin report drawer** (its
  `routeRules` set only `frame-ancestors 'none'` today); **(2) fallback:** the
  host treats any second iframe `load` as navigation and destroys the frame
  (built in `packages/artifacts-protocol`), and logs
  `attributes.artifacts.runtimeNavigation` with ids only. Without the
  `frame-src` header the URL and whatever the new page sends while it loads
  leave before the tripwire fires, and a 204 target is never detected.
  Firefox was not tested. No document may claim that the frame "cannot send
  data out" or that credential collection is impossible.
  A-14 (planned) adds a clipboard write from the frame, text only and only
  after a recent user gesture in the parent, and a full-screen request; no
  new network access.
- **(c) Viewer storage (A-5).** Per artifact and signed-in viewer
  (`artifact_storage`): opaque JSON written by the artifact's code, at most
  32 KB a value, 100 KB and 64 keys; 120 writes a minute for each viewer. On the
  owner's own artifacts only (since BES-506, 2026-11-29, links no longer allow it);
  link viewers and signed-out viewers get page memory only. Every storage
  route requires `getLegalConsentStatus === 'current'` (P8), and reading and
  saving also need the separate consent for saved progress (BES-740). Until
  then the values stay in the page's memory; on consent the open artifact's
  values are saved too, and the consent text says so. Never shown to the
  owner, the controller's UI or MCP; logs hold ids and byte counts. Besidka
  itself sends them to no model, but the artifact can read them and put them
  into a request (f) that the viewer allows, under the consent for AI
  requests. **Not end-to-end private:** the
  artifact's code receives the values in the viewer's browser and can send
  them out as in (b), so no text may say the author "cannot" see them. Values
  can be special-category data (a symptom tracker), so they need an Art.
  9(2)(a) consent: since BES-740 a separate one, asked at first use, with a
  text that names saved progress. Withdrawing it deletes all saved values.
  Retention: reset, withdrawal, artifact deletion, account deletion; for non-owner
  viewers also 30 days after the last active link ends and at once on
  takedown (default; owner item 4 of the pre-check may change it).
- **(d) Public links (A-7, A-8).** `besidka.com/artifacts/<token>`; the token
  is 32 random bytes, stored as a SHA-256 hash for lookup and encrypted
  (`useEncryptText`) so the owner can copy the link again. The token is the
  last path segment of the link (owner decision of 2026-11-11, replacing the
  fragment form `/a#<token>` of 2026-11-09, which hid the token from every
  request URL). The page request therefore carries the token in its URL and
  Cloudflare Workers Logs record it on Cloudflare's side; this is accepted on
  the same basis as `/shared/<publicId>` chat links (Cloudflare is the
  processor, access is account-only, retention is short, `observability`
  unchanged). The page answers `Referrer-Policy: no-referrer` and
  `Cache-Control: private, no-store`, so the `Referer` and shared caches do
  not carry it; link unfurlers that fetch the URL do see it, as for any
  secret-in-the-path link. The page sends the token to the API only in the
  `x-besidka-artifact-share` header, and sign-in returns to the link through
  a `sessionStorage` key and `next=/artifacts/return`, never a token in a
  `next` query. The pre-check's ban on the raw token in Besidka's logs is
  kept: wide events, browser-ingested events and report details redact every
  `/artifacts/<token>` form (plain, in a URL, in a query value,
  percent-encoded once or more) to `[token]`, and every other path under
  `/artifacts` answers a plain 404. **Residual risk, changed:** a token now
  exists in Cloudflare's request logs and in browser history for the
  lifetime of those records, where the fragment form kept it out of both
  the request and the logs; revoking or expiring a link makes a logged URL
  useless at once.
  At most 10 active links an artifact; expiry from 1 hour to never; latest or
  pinned version; links are view only since BES-506 (`storageAllowed` and
  `bridgeAllowed` are always off and no longer offered).
  `X-Robots-Tag: noindex, nofollow`, robots meta, not in the sitemap and not
  in `robots.disallow` (so the `noindex` is read); `Cache-Control: private,
  no-store`; `Referrer-Policy: no-referrer`; no Web Analytics beacon; logs
  carry the share id. Banner "AI-generated by a Besidka user, not reviewed by
  Besidka.", a line warning against passwords and payment details, and a
  Report button, all outside the frame. A deterministic PII check
  (`detectSharePii`) warns before publishing. Revoke is soft (`revokedAt`),
  so a taken-down link stays recorded. **Admins and grants only:**
  `artifacts.share` opens to everyone only after links have their own domain
  and Cloudflare account (owner decision 2026-12-25, BES-743; P11, risk row
  54). MCP links: separate unticked scope
  `artifacts:share` ("Publish artifacts as public links (up to 30 days)"),
  expiry 1 to 30 days required, storage and bridge forced off, the client id
  stored and shown to the owner as "created by connected app <name>", a daily
  cap (suggested 10, not fixed yet), PII warnings returned to the client.
  Artifacts inside a shared chat are readable by the chat's audience through
  a separate read-only route that honors takedown (A-4).
- **(e) Reports and takedowns (A-7, A-1).** Report form with name and email
  required except for `csam`; reasons `csam`, `terrorism`, `threat-to-life`,
  `phishing`, `copyright` (with the six notice elements), `privacy`,
  `illegal`, `harmful`, `other`; details 20 to 2,000 characters; good-faith
  box; Turnstile for signed-out reporters only; 5 reports an hour per user,
  or per IP keyed by an HMAC of the address (keyed with the existing
  encryption key, so KV never holds the address), expiring keys; no IP
  stored with a report. Receipts go only to the typed address of a
  signed-out reporter or the verified account email of a signed-in one, at
  most 3 per address per 24 hours, and name the content by reference id,
  never its title, so the form cannot be used to mail chosen text to a
  third party. Names refuse line breaks; share links pasted into the details
  are reduced to `/artifacts/[token]`. A user-scope takedown also writes a deny
  grant for `artifacts.share`. `threat-to-life`
  and `terrorism` set a priority and a subject prefix on the mailbox email.
  Emails: receipt to the reporter (DSA Art. 16(4)), decision with redress
  (Art. 16(5)), statement of reasons to the owner (Art. 17), sent no later
  than the takedown; templates in
  `docs/legal/content-incidents.md`. Admin actions: take down or reject a
  report with a 20 to 4,000 character statement; **take down by URL, token,
  artifact id or user without a report** (for a one-hour TCO order), at phone
  width, effective on the next request (no SWR cache), with an audit row.
  Takedown sets `takedownAt` on the artifact so `/a/`, the shared-chat route
  and the owner view all stop (410); it never deletes. `legalHoldUntil`
  preserves content and report rows for six months under a TCO order (Art.
  6), or at an authority's explicit request; no voluntary holds (the
  runbook keeps CSAM only as disabled content, never copied). Report rows
  outlive the artifact: deleted 12 months after closing, 24
  for a copyright removal. Emergency fallback: the global `artifacts` rule
  off. Runbook: `docs/legal/content-incidents.md`.
- **(f) AI bridge (A-6).** `POST /api/v1/artifacts/[id]/complete` on the
  signed-in viewer's own direct provider key, or their gateway key when they
  pick a gateway model (never the default, and refused for an artifact made
  from Google content), on the owner's own artifacts only (since BES-506 a
  public link never gets it), never over MCP. The server runs
  `assertLegalConsent`, the separate consent for AI requests (BES-740) and the
  transfer-consent checks before any provider call. The modal shows the artifact title, "the
  author of this artifact wrote these prompts, not you and not Besidka", the
  provider and model, the full prompt (scrollable, up to 8,000 characters),
  the maximum cost, the remaining calls and that the viewer's provider terms
  apply; no "Don't ask again" through a share link (session-only for the
  owner's own artifacts). Caps: prompt 8,000 characters, system 2,000, output
  2,000 tokens; 30 calls an hour per viewer and artifact, 200 a day per
  viewer; 30-second abort; no tools, memory, history or web search. Nothing
  stored; logs `attributes.artifactBridge` with ids, model, provider, tokens,
  cost and duration. Besidka's server sends the request, so Besidka is the
  exporter as in section 3.8a, and the per-provider Art. 49(1)(a) consent
  applies. The key holder, not the author, carries the provider's usage-policy
  exposure for a prompt a stranger wrote (P7).
- **(g) MCP (A-8).** Scopes `artifacts:read` ("Read your artifacts and their
  share links"), `artifacts:write` ("Create and edit your artifacts"),
  `artifacts:share` (above); deletion through the existing `data:delete`
  (`delete_artifacts`, at most 20 ids, `confirm: true`, also removes links and
  viewer storage, never report rows or held content; since BES-581 also one
  version of one artifact with the links pinned to it). Content at most 200,000
  characters per create. No storage, bridge, report or takedown over MCP.
  Flags checked: `artifacts.mcp`, `artifacts`, `artifacts.share`,
  `artifacts.react`. The amendment to `docs/mcp-server.md` exclusion 2 is an
  owner-decided exception for artifacts only.
- **(h) AI Act marking.** Banner, in-app "AI-generated" badge,
  `<meta name="ai-generated" content="true">` on `/a/` and the shared-chat
  artifact view, a meta plus an HTML comment with the model id only in HTML
  exports, a comment in `.md` and `.svg` exports; `.jsx` and `.mmd` exports
  unmarked as source code. Details and open points:
  `docs/legal/compliance-review-2026-10.md`, section 3.2.
- **(i) Rollout.** `artifacts`, `artifacts.react` and `artifacts.mcp` are open
  to every account since 2026-11-30, `artifacts.storage` and
  `artifacts.llm-bridge` since 2026-12-26 (BES-740), at the owner's request in
  chat on 2026-12-25. `artifacts.share` stays `internal`. The bridge also needs the user's
  switch in Labs. Owner item 2 of the pre-check is closed with option C: two
  separate first-use consents, one for saved progress and one for AI requests,
  each withdrawn on its own in Profile → Security → Privacy & consent
  (`docs/artifacts.md`). Owner item 1: option C, the same Cloudflare
  account, for admins and grants only; option A before a wider opening: see
  risk row 54. Notices `2026-12-artifacts` and
  `2026-12-artifact-progress-ai`.

### 3.14 Documents and provider code execution -- planned, D-2 merged

Phase 2 of the agentic capabilities program (parent BES-226, tickets D-2 to
D-8). Compliance pre-check: `docs/legal/prechecks/documents.md` (D-10,
BES-307); its questions are cited here as Q1 to Q14. The shared package D-2
(`packages/doc-renderer`, `docs/chats/documents-spec-package.md`) is merged on
`main` (PR #833). Everything else is planned. Read every measure below as `planned` unless it says `built`. The
flags `documents`, `documents.pdf`, `documents.docx`, `documents.xlsx`,
`documents.pptx`, `code-execution`, `code-execution.files` and
`code-execution.skills` stay at stage `internal`, and must not reach `beta`,
until this section is merged, the code that builds each planned control has
shipped, and the Privacy Policy and Terms have been re-checked against that
code, with the provider pages re-read on the day and the date recorded here.

- **(a) Documents: four paths, one store.**
  1. *Client render (default).* The chat model calls `create_document` on the
     user's own send and key (D-4; at most 3 calls a turn). The server checks
     the spec against its bounds, writes it to R2 under
     `documents/<userId>/<documentPublicId>/spec.v<n>.json` and inserts a
     `documents` row. The browser fetches the spec (`private, no-store`),
     renders the file in a Web Worker on the user's device, validates it
     there, and uploads the bytes. The server validates them again and stores
     them as a private file.
  2. *Server render (fallback).* If the browser cannot render, the Worker calls
     `besidka-doc-renderer` through a service binding (D-3), which has no
     public route, no bindings to user data and logs no spec text, title or
     asset bytes (a test). Image bytes are read from R2 one at a time.
  3. *MCP.* A client with `files:write` supplies the content and Besidka
     renders it (D-5). No provider key is used. The content is the client's,
     so the file is marked as created by a connected app and not as AI output
     unless the client declares `aiGenerated`.
  4. *Provider container.* Files that a provider's code execution or skill
     made enter through `validate()` (part (b)).
- **(a1) What is stored.** The spec (any personal data the user discusses;
  strict keys, at most 200,000 characters, and 2,000,000 for a spreadsheet,
  100,000 cells, 60 slides, 20 images, about 200 pages), the `documents` row
  (owner, origin chat and message ids, format, **title**, status, render
  lease, spec key, size, file id, who rendered it, `createdVia`), and the file
  in R2 and `files`. No foreign key to `users` or `chats`, as for artifacts.
  The message keeps only a `data-document` reference part, never the spec. The
  chat's provider receives a short list of the chat's documents (title,
  format, id, up to 10) as part of the chat. Shared chats show the title only
  unless the share shows files.
- **(a2) Retention.** The spec and the file share one lifetime: the file's
  retention, 30 days by default or what the user set. Deleting the file
  deletes the spec object. **Deleting a chat deletes the files made in it and
  their specs**, unless the file is still referenced elsewhere (a file part in
  another chat, project knowledge); a branch copy holds only the document id
  and is not a reference. The ticket text said a deleted chat keeps its
  documents until the file expires; that is wrong for documents made in a chat
  and is corrected here and in the D-4 acceptance criteria. Where the file
  survives, the title and the origin chat id are cleared. A sweep removes rows
  with no file and no chat. A document made over MCP has no chat and lives
  until the file expires. Account deletion deletes the spec objects by prefix
  `documents/<userId>/` (batched R2 delete) and the rows. D1 Time Travel keeps the database row (title and ids) for up to 30 days;
  the spec and the file are in R2, which those backups do not cover.
  Spec objects are deleted by the paths `cleanupFilesOrphanedByChatDeletion`
  (single chat, single message and bulk chat delete), retention cleanup, bulk
  file delete and `purgeUserData`, with a test per path (D-4, planned).
- **(a3) Basis.** Contract, Art. 6(1)(b), as for files. For special
  categories the user includes: explicit consent, Art. 9(2)(a), the chat
  consent `2026-11-a`, which names chats, projects and files; files made in a
  chat are read as covered, the same judgment call as for artifacts (section
  6, item 20). A document a client supplies over MCP rests on the approval
  screen consent (section 3.11).
- **(b) Provider code execution (D-7) and Anthropic's document skills (D-8).**
  - *What goes where.* With "Run code" on for a message, the message's
    attachments are uploaded to the sandbox of the user's own provider for the
    turn (up to 10 files, 20 MB), and the provider receives the code the model
    writes and the files the code creates. Gemini takes the input inline.
    Besidka downloads the output files with the user's key, checks them (type
    allowlist, size caps, magic bytes), and stores them as the user's files.
    The message keeps a compact record of the code and its output (each cut
    to 32 KB), without provider file ids or encrypted payloads.
    Office and PDF outputs are stored only after `validate()` with a
    structural parse. Images are marked. `gif` is not marked by
    `markAiGeneratedImage`, so D-7 either removes it from the allowlist or
    stores it unmarked and logs that (Q10).
  - *Role and basis.* The provider is an independent controller on the user's
    own account, as in section 3.1 and row 4 of the Art. 30 record. Code
    execution is a processing operation inside the existing purpose "answer
    the user's message". The attachments already go to the provider under the
    chat consent. The Privacy Policy now says what the provider keeps.
  - *Providers.* Direct Anthropic, OpenAI and Google only. The server refuses
    the tool for xAI, DeepSeek, Moonshot AI, Qwen and every gateway model, so
    no Art. 49(1)(a) consent changes and no transfer is added. Adding another
    provider or a gateway needs a new review of this section, the Art. 30
    record (section 6.1) and the transfer consent first.
  - *Provider retention (read on 2026-11-07 for the pre-check, not re-read on
    2026-11-11).* Anthropic: code execution, the Files API and Skills are not
    zero-data-retention eligible; container data is retained up to 30 days;
    an uploaded file persists until it is deleted or expires and is visible
    to every key in the user's workspace; a deleted file "may persist in
    active Messages API calls"; expiry is not a guaranteed-deletion control;
    the pages do not say that a Files API delete reaches the container copy.
    OpenAI: a container is discarded after 20 minutes idle; the delete
    endpoint is verified; Files API objects stay until deleted; abuse logs up
    to 30 days; zero data retention for containers is unverified. Google:
    Files API files are deleted after 48 hours; on an unpaid key outside the
    EEA, Switzerland and the UK, content may be used and read by reviewers;
    sandbox retention and network access are not stated.
  - *What Besidka does.* When the stream ends Besidka deletes the files it
    uploaded, the output files the sandbox made that it downloaded and, at
    OpenAI, the container. If a send is cut off (a closed tab kills the Worker), uploads
    expire after one hour at Anthropic and OpenAI, and the OpenAI container
    after 20 minutes, so the object stays bounded. Files the Anthropic sandbox
    makes stay in the user's own Anthropic workspace until the user deletes
    them, and Anthropic container data (up to 30 days) has no delete API. It prefers inline input. It never enables sandbox
    network access and never sets an OpenAI `network_policy` (a test).
  - *Money.* The row shows the provider's price from config (rates live in
    `wrangler.jsonc`, like web search) and says that Anthropic bills attached
    files even when no code runs and that free hours depend on the user's
    organization. It is off for each message, with a one-time confirmation per
    provider. MCP has no route to it, because it spends the user's key.
  - *Skills (D-8).* Besidka references a fixed list of four Anthropic skill
    ids (`docx`, `pdf`, `pptx`, `xlsx`) on the user's own Anthropic key and
    bundles, vendors and redistributes none (an owner choice, not a legal
    need). The terms of the hosted skills are not stated in anything read, so
    the records and the UI say neither "proprietary" nor "open source" for
    them. Skills are not zero-data-retention eligible.
- **(c) Marking of AI output (Art. 50(2)); detail in
  `docs/legal/compliance-review-2026-10.md`, section 3.2.** Besidka is treated
  as the provider of the AI system (Commission Communication C(2026) 7702 of
  5.11.2026, para 11). Rendered documents are read as "text" (para 60); the
  JSON spec is out of scope as a machine-readable specification (para 68). The
  Commission guidelines do not name office or PDF formats, so this reading is
  the draft's own. D-2 (merged on `main`) writes the mark into every file
  it renders: OOXML `docProps/custom.xml` with `Iptc4xmpExt:DigitalSourceType`
  and `Iptc4xmpExt:AISystemUsed` (the model id only), and for PDF an
  uncompressed XMP stream with the same IPTC fields. No prompt, user id or chat
  id is ever written. `validate()` reports three states: `ai`, `channel-only`
  (MCP content the caller wrote) and `missing`. The server rejects or
  relabels `missing` files on the chat path. `stampDocument` adds the mark to
  a provider-made OOXML or PDF file without re-rendering (the PDF is rewritten
  with pdf-lib).
- **(d) Residuals the D-2 package records itself.**
  1. *PDF cross-reference table not modeled.* The PDF scan is structural and
     linear (names decoded, object streams inflated, `/URI` schemes checked)
     but ignores the cross-reference table, so a polyglot that hides an object
     where only a viewer's table points is not modeled. Files Besidka renders
     itself are not at risk; provider-made PDFs should go through
     `stampDocument`, which rewrites the file.
  2. *An orphan XMP stream reads as marked.* A PDF whose catalog does not
     point to the metadata stream, but which holds one, still reads as marked.
     This is a false positive for the mark, not for the security checks.
  3. *Cached formula values are not written.* The spec accepts `cached`
     values but the renderer does not write them, so a viewer that does not
     recalculate shows empty formula cells. This is an accuracy limit, not a
     security one (risk row 71).
- **(d1) Access and export (Arts. 15 and 20).** Documents are files, so they
  are in the user's file list and can be downloaded. The specs and the
  `documents` rows are included in an access or export request by email, like
  the other data in row 14 of the Art. 30 record.
- **(e) Third-party code.** Five renderer libraries and one font, all under
  permissive licenses, no veto (Q1). `THIRD_PARTY_NOTICES` is generated from
  the real client and Worker bundle graphs and compared by a test; legal
  banners survive the build; versions are pinned by a boundary test. No
  Node, DOM, network, `eval` or `new Function` code is allowed in the package
  source (a test). The font and every asset are same-origin, with no CDN
  (as risk row 26).
- **(f) Status.** Built and merged on `main` (PR #833): the spec, validator, renderers, provenance stamp, CSV escape helper
  (`escapeCsvCell`), notices collector and browser smoke. Planned: D-3 (the
  renderer Worker), D-4 (tool, routes, cards, deletion hooks, labels), D-5
  (MCP tool and label), D-6 (docs), D-7 (code execution), D-8 (skills).
  Whether CSV export ships in v1, and its Excel round-trip residual (OWASP:
  a leading apostrophe is not reliable after Excel re-saves the file), are
  open for D-2 and D-4 **[U]**.

### 3.15 Connectors (user-chosen remote MCP servers) -- built, connect screen (C-7, #923) and MCP tools (C-9, #920) on `main`

Phase 4a of the agentic capabilities program (parent BES-229, tickets C-1 to
C-13). Compliance pre-check: `docs/legal/prechecks/connectors.md` (C-12,
BES-311); its questions are cited as Q1 to Q14. Design and as-built notes:
`docs/connectors.md`. This section is the connectors half of the C-10 record
(BES-257). Connectors are the **opposite direction** of section 3.11: a
connected app reaches Besidka, a connector is a service Besidka reaches for
the user. The flag `connectors` stays at stage `internal` (admin and grant
only) and must not move past it before this section is merged, the connect
screen (C-7) exists, the Privacy Policy and Terms text is live and the owner has
decided how to announce it (section 6, item 33).

- **(a) Purpose.** Let the model in a chat use tools on remote MCP servers the
  user adds: four text presets (GitHub, Notion, Linear, Atlassian), any
  Streamable HTTP server by address, or an entry found in the registry copy
  (row 10c of the Art. 30 record). Besidka's Worker is the MCP client. It signs
  in on the user's behalf (OAuth with PKCE and a client metadata document, a
  dynamic registration fallback, or a pasted header or key; GitHub is
  token-only in v1), lists the server's tools and offers them to the chat's
  model. Besidka never sends a Besidka token or an API key of the user to a
  connector.
- **(b) Flow of data.**
  1. *Add* makes no network request: only a syntax check and a row that is
     switched off and signed out. A connector added by a connected app (C-9)
     is created the same way, takes no credentials and cannot be switched on
     by the app.
  2. *Connect* (in the app only): discovery (a request with no chat content),
     the consent screen (C-7, planned), then sign-in. The browser visits the
     server's own sign-in page only for OAuth.
  3. *A send:* the model writes the tool call, and its arguments can hold
     anything from the chat. The Worker checks consent, the tool's definition
     hash and the approval policy, then sends the call with the user's access
     token or key. The server sees a Cloudflare address.
  4. *The result* comes back as text, is framed to the model as untrusted data
     and is stored in the chat message as a tool part. It then goes on to the
     chat's provider or gateway with the rest of the history (the recipient of
     rows 3 and 4; no new recipient). It never becomes a memory entry, never
     enters chat search and is not part of a share (tool parts are dropped).
  5. *Besidka's own tools* (BES-394, the Labs flag `besidka-tools`; the chat
     exposure was merged after this paragraph was written, see risk row 87) return data built from the user's own
     account to the chat's model. Same rule: the result goes to the provider
     of that chat and to nobody else, so it adds no recipient. Their
     permissions and approvals use the same policy.
- **(c) Data stored.** See row 10b of the Art. 30 record: connector rows with
  an encrypted URL, encrypted credentials, tool settings with definition
  hashes, per-chat settings and grants, the consent columns, the tool-call log
  (HMAC of the arguments, sizes, outcomes; no arguments or results), pending
  approvals in KV for 24 hours (the exact arguments of a call waiting for an
  answer), a cached icon for up to 7 days and an encrypted OAuth state for 10
  minutes. The ticket's working assumption that "no content of tool calls is
  stored beyond the chat message" is true of the database and the log, but not
  of the 24-hour KV record of a pending call.
- **(d) Roles.** Each remote server and its company is an independent
  controller chosen and instructed by the user, like the AI provider the user
  chooses. Besidka transmits on the user's instruction and is the exporter for
  Chapter V. The registry operator receives no user data.
- **(e) Basis and consent.** Art. 6(1)(b), at the user's request for each
  connector (section 6, item 29). Art. 9(2)(a): a separate consent per
  connector, bound to the origin, in the same tick as Art. 49(1)(a) for the
  transfer, naming the host (and the issuer host when different), asked again
  when the origin, the issuer or `CONNECTOR_CONSENT_VERSION` (`2026-12-a`)
  changes. The sign-up consent (`2026-11-a`) is unchanged and does not cover
  connectors. The server enforces the consent before any authenticated
  request (error `CONNECTOR_CONSENT_REQUIRED`) and withdrawal switches the
  connector off. **The consent step is decided: yes, a per-connector consent.**
  The ticket asked whether user initiation alone suffices. It does not
  (pre-check, "The user's-own-act alternative": EDPB 05/2021 footnote 15 and
  Example 4; a processor sending on instruction is itself an exporter), so no
  follow-up note for C-7 is needed beyond its existing acceptance criteria.
- **(f) Third parties.** Tool arguments and results can name other people. The
  user's Art. 9(2)(a) consent covers the user's own data only, and the screen
  and the policy say so. Besidka's basis for their data is Art. 6(1)(f)
  (storing in the user's own chat what the user brought in); no Art. 9(2)
  condition covers their special categories, which is stated openly as an
  accepted residual. Informing those people is impossible or
  disproportionate (Art. 14(5)(b), an exemption from informing, not a basis): Besidka does not read results and cannot
  know whose data they hold; the household exemption is **not** relied on,
  because it covers the user, not the operator (Recital 18, as in section 2 of
  the Art. 30 record). The Privacy Policy section is the notice.
- **(g) Registry copy.** Maintainer usernames inside registry names, kept as
  described in row 10c (risk row 80).
- **(h) Status.** Built: tables and store (C-2), the URL validator and
  `safeFetch` (C-3), OAuth and encrypted tokens (C-4), connector tools in the
  send (C-5), approvals, resume and remembered grants (C-6), the registry copy
  (C-8), the 90-day audit prune, icons (BES-395). Built on a branch and not
  merged: the MCP management tools (C-9, PR #920, scopes `connectors:read` and
  `connectors:write`). Planned: the Connectors page, consent screen and tool
  review (C-7), the OpenAI-run path (C-11, off by default, `connectors.native`
  unavailable), and the Anthropic path (not built in v1, NO-GO). Read every
  UI measure below as `planned` until C-7 ships.
- **(i) Update 2026-11-16 (Phase 4 legal batch).** Built on the umbrella
  branch `feat/connectors-page` (PR #923, not merged): the Connectors page,
  consent screen and tool review (C-7), per-tool modes Always allow, Needs
  approval and Blocked with defaults by kind (C-6, `docs/connectors.md`
  section 7.11), the directory with featured entries, icons and anonymous
  tool probes (C-14, sections 10.2 and 10.3), the tool index and connector
  modes Manual, Auto (the default, also for connectors added before modes)
  and Always on (C-15, sections 6.2 and 6.3). What this changes here:
  - *Which chats.* An Auto connector can be used in any chat without the
    per-chat switch: the model sees a catalog line and opens it with
    `use_connector`. An off switch in a chat always wins. The consent screen
    shows the mode buttons, so the user chooses the scope at the same time
    as consenting; the consent wording itself (pinned by
    `CONNECTOR_CONSENT_TEXT_SHA256`) does not name the modes.
  - *What the provider receives.* Data-flow row 25: catalog lines on every
    send (no server-written text since the #943 security review) and the
    server-written tool text of connectors in use. The same recipient as
    row 4, so no new recipient, but server-written text now reaches the
    prompt of chats the user never switched the connector on in, once the
    model opens it (risk row 88).
  - *What is stored.* The 30-day tool snapshot in KV
    (`connectors:catalog:<id>`, no chat content), the mode column and the
    per-chat off row.
  - *Directory.* Data-flow row 26: anonymous requests to third-party
    servers that carry no user data (risk row 89).
  - *Approvals.* Within one send, a connector call after content from
    another source asks unless the user granted the tool: since the owner
    decision of 2026-11-20 (`docs/connectors.md` section 7.12) a tool set to
    Always allow, the always-ask tier included, or allowed in the chat runs
    unasked after another source, and the default Always allow of a plain
    read does too, except in the always-ask tier (accepted cross-connector
    risk, risk row 97). Content from the tool's own connector is not foreign
    (own-source exemption, section 7.11). The body of an imported
    skill taints the send; the skills catalog alone does not (commit
    5a84b94d on `feat/connectors-page`). A plain read defaults to Always
    allow and runs unmarked; a run under an explicit grant is marked.
    Open-world reads now ask until set to Always allow.

### 3.16 Skills and commands -- flag `skills`, open to everyone since 2026-11-30; scripts behind `skills.scripts`, open to everyone since 2026-12-25 (opt-in in Labs)

Phase 4c of the agentic capabilities program (BES-231). Compliance pre-check:
`docs/legal/prechecks/skills.md` (S-8, BES-315) and its addendum of
2026-11-13. Design and as-built notes: `docs/skills.md`. Art. 30 row 10d.
The legal ticket S-7 (BES-294) never landed as its own PR; this section is
the skills half of the Phase 4 legal batch (PR #922, 2026-11-16).

- **(a) Purpose.** Let the user's chosen model follow instructions the user
  wrote or imported (Agent Skills format), and let the user run a skill as a
  `/` command.
- **(b) Flow of data.**
  1. *Create or import.* The editor and templates (class `authored`, saved
     switched on), an archive, pasted text, a GitHub link, or MCP
     (`skills:write`, a new skill saved switched off and `needs-review`, a
     change waiting until the user accepts it, in Besidka or in a question
     the app shows, BES-659). An import is
     staged for one hour, reviewed and committed switched off. A rule
     scanner and the license classifier run in the Worker with no model call.
  2. *GitHub.* Data-flow row 28: the ref lookup at `api.github.com` and the
     zip at `codeload.github.com`, plus a daily update check for GitHub
     skills; a newer version waits as a pending version for review.
  3. *Optional TypeSafe AI screening* (SS-8, SS-9): section 3.7a,
     `injectionScreening`, when a review screen opens.
  4. *A send.* Data-flow row 27: the catalog of model-invocable skills, then
     the text of a skill the model activates, the user attaches or invokes,
     the project pins as Always load (S-15), or `skillSelection` picks
     (section 3.7a). Skill text is framed as untrusted; while a skill is
     in a send the memory write lock is preset, and while the body of an
     imported skill is in the send every connector call asks unless the
     user granted the tool (owner decision 2026-11-20, risk row 97; the
     catalog alone does not taint, commit 5a84b94d).
  5. *Scripts* (S-5). Data-flow row 29: the skill's files go to the user's
     own Anthropic workspace, only after a disclosure dialog, the Labs
     opt-in and a per-chat consent through the C-6 policy (rule 10, Allow
     once or in this chat, bound to the hash of the skill set).
- **(c) Data stored.** Art. 30 row 10d: skills, up to 20 versions, files in
  R2 by content hash, per-chat and per-project settings, provenance, license
  details, finding counts, the Anthropic copy's ids, KV staging and update
  state, the TypeSafe AI caches of section 3.7a.
- **(d) Roles.** The chat's provider or gateway receives skill text as part
  of the request (row 4, no new recipient). Anthropic holds the uploaded
  copy in the user's own workspace, under the user's agreement (independent
  controller, as in row 4). GitHub receives only the address the user typed,
  from Besidka's server. TypeSafe AI as in section 3.7a.
- **(e) Basis.** Art. 6(1)(b) at the user's request; Art. 9(2)(a) through the
  chat consent for special categories in skill text; Art. 6(1)(f) for third
  parties named in skill files, with Art. 14(5)(b) as the exemption from
  informing them (the same reading as connectors, section 3.15 (f)).
- **(f) Never public.** No share, public route, sitemap, markdown twin or
  agent-discovery file carries a skill; `filterPublicParts` drops skill
  activation and invocation parts. Sharing by link (S-13) is not built and
  needs its own addendum, rows and notice.
- **(g) Project skills (S-15).** A project pins up to 20 skills, 3 of them
  Always load. Same text, same provider, same purpose as project
  instructions: no new category or recipient. `set_project_skills` sits
  under `skills:write`; a pin loads only an enabled, ready skill.
- **(h) Terms of Use.** The pre-check's items are written in the same batch:
  a "Skills" section (the right-to-use promise for "create, paste or
  import", no review by Besidka, scripts under the provider's terms, private
  skills, the disable power with a statement of reasons, reporting), a "What
  you may not do" item, skills in the "Your content" license and a skill
  check under "Content moderation". See section 6, item 36.

### 3.17 Google connections (Drive, Gmail, Calendar) -- built behind internal flags

Phase 4b of the agentic capabilities program (BES-230). Compliance pre-check:
`docs/legal/prechecks/google.md` (G-11, BES-313), rows 1 to 19 and the
provider allow-list. Design and as-built notes: `docs/google.md`. Art. 30
rows 33 and 34. Public text: Privacy Policy "Google Drive, Gmail and
Calendar" and Terms of Use "Google Drive, Gmail and Calendar" (G-10,
BES-299, 2026-11-29).

- **(a) Purpose.** Let the user attach Google Drive files to a chat, and let
  the user's chosen model read and write in the user's own Google Drive,
  Gmail and Google Calendar on the user's request, through tools the user
  approves or set to Always allow. *Minimization note (BES-519):* an Office
  copy of a Google file carries every tab or slide, comments and author
  metadata that the old text copy did not. The model reads the text Besidka
  extracts from it, as for any Office attachment, but with Run code on the
  whole file goes to the provider's sandbox.
- **(b) Two modes.**
  1. *Besidka's client* (project `chernenko-chat`, published, brand
     verified 2026-12-23): identity scopes and `drive.file` only, plus the
     Drive Picker in the browser. The Picker gets a short-lived access token
     (never the refresh token), refused for any grant wider than identity
     and `drive.file`. A picked file (at most 5 a pick, 20 MiB each) becomes
     an ordinary file in the user's library with `external_source =
     'google'` (since BES-519 a Doc, Sheet or Slides file is exported by Google
     as .docx, .xlsx or .pptx and read like an uploaded Office file; only when
     the export is too large (Google's 10 MB limit or the storage the user has
     left), Google refuses it, it is not a valid Office file, or Office
     attachments are not available to the account, the earlier text copy is
     made: Markdown, a workbook map, text).
     Tools: list and read picked files, save a Besidka file to Drive (one
     file, up to 5 MB, user action or Allow once). The model's save, with the
     user's approval, can turn an .xlsx, .docx or .pptx into a Google Sheet,
     Doc or Slides file; the Save to Google Drive button (the user's own
     action) posts only the file and saves it as it is, never converted. The
     model's save can also put the new file in the folder of a Google file the
     user picked in Besidka, only when Drive says the user owns that folder,
     states that it is not shared (an absent value counts as not allowed),
     it is not on a shared drive and it is open to new files (read before the
     write; on Besidka's `drive.file` client that folder is usually not
     readable, so the file then goes to My Drive); otherwise the file goes to
     My Drive. It never deletes or shares.
     In-place edits (BES-538, BES-651, flag `google.docs-edit`, open to
     everyone since 2026-12-25): suggestions in, or a separately approved
     replace of, a picked Google Doc, and changed cells and number formats
     in a picked Google Sheet, only when Drive says at the moment of the
     write that the user owns the file, it is not shared and it is not on a
     shared drive. Every call asks on this client. The approved input
     (quoted and new text, cells with old and new values) stays in the chat
     like any tool input; the old content stays in Google's version
     history. On the user's own client the same tools can be set to Always
     allow, within the write limits.
     Suggestions in a shared Doc (BES-554, `google__docs_suggest_shared`,
     same flag): a picked Google Doc that is shared, belongs to someone else
     or is on a shared drive gets suggestions only, never a direct change or
     a replace, when Drive says the user can edit it or comment on it. Other
     people with comment or edit access see them with the user's name, and
     Google may email the owner. Every call asks, on both clients; Always
     allow does not exist for it. The quoted text in the approved input can
     be what other people wrote (risk 133).
  2. *The user's own client* (a Google Cloud project of the user's): the
     user pastes the client id and secret and ticks capabilities, none by
     default: `drive.readonly`, `drive` (needs the read box), `gmail.readonly`,
     `gmail.compose`, `calendar.events.owned` with
     `calendar.events.freebusy`, plus `openid` and `userinfo.email`. Its own
     redirect path (`/api/v1/google/byo/callback`), separate from sign-in and
     from Besidka's client. Tools: Drive search and read, Gmail search,
     thread read and draft, Calendar list, free/busy and create event, Drive
     list folder, create folder and file, rename and move.
- **(c) Flow.** Connect (OAuth with state and PKCE) → tokens encrypted in D1
  → per call: the user's approval (reads Allow once or in this chat, writes
  Allow once; Always allow per tool only for a call the own client runs,
  section 17.7 of `docs/google.md`) → Google API from the Worker → the body
  to the model in that turn only → references persisted. The first Google
  result, file or marked write sets the sticky chat flag
  (`chats.google_data_at`), and from then on every model call of the chat
  passes the recipient check (risk 103).
- **(d) Data stored.** `google_connections` (Google subject and email,
  granted scopes, encrypted access and refresh tokens, expiry, status); the
  own client id and secret as one encrypted `keys` value
  (`google-oauth-client`); Drive copies in R2 and `files`, under the user's
  file retention setting (30 days by default) and the storage allowance;
  references only in `messages.parts` (Drive id, cleaned name, link,
  modified time; Gmail thread id, link, date; Calendar event id, link, start
  day; free/busy: the window's first day); the approved input of writes in
  the chat; bodies of a turn paused for approval in KV for up to 24 hours;
  tool permissions and chat grants; Always allow claims (48 hours) and
  hourly counters; derived marks (`google_derived_at`) on artifacts,
  documents and files made in a flagged or tainted send; the share opt-in
  `chat_shares.google_opt_in_at`.
- **(e) Recipients.** The chat's provider or gateway, only if the allow-list
  accepts it (Anthropic, OpenAI, xAI; Gemini on a confirmed billing-enabled
  key; Vercel and OpenRouter with zero data retention; Cloudflare AI Gateway
  without payload logging; the own services of DeepSeek, Moonshot AI and Qwen
  (owner decision 2026-11-29, code in #1178) and self-searching models
  refused; Cloudflare
  Workers AI `@cf/` and `@hf/` models allowed through Cloudflare AI Gateway
  without payload logging, also when named after DeepSeek or Qwen, because
  they run on Cloudflare). A connector only after the Google egress ask.
  The code sandbox of the same provider (Anthropic, OpenAI, Google; Gemini on
  the confirmed key) when the user turns on Run code in a chat whose Google
  content is only Drive files the user attached (BES-519): only the Drive
  files attached to that message go there, as for any attachment (an upload at
  Anthropic and OpenAI, inline at Google), under the user's own key, deleted
  after the turn, with the provider-side retention of section 3.14 (b); the
  output is marked as made from Google content. Run code is not offered once
  a Google tool returned content in the chat; listing or reading a Drive file
  the user picked in Besidka, in this chat or another, does not count, and a
  Besidka read of a file or artifact marked as made from Google content turns
  it off for the later steps of that send (not on direct Anthropic, which
  keeps its tool declarations, and not into a new tool round, which rebuilds
  its state from stored `google__` results only).
  Google itself as the source and as the receiver of the
  writes the user approves, in the user's own account (independent
  controller). Cloudflare as processor. Not: memory, web search, TypeSafe
  AI, connected AI apps (MCP), public artifact links, project knowledge.
- **(f) Basis.** Art. 6(1)(b) for the user's own data at the user's request;
  Art. 9(2)(a) through the chat consent for the user's own special
  categories; Art. 6(1)(f) for third parties in mail, documents and events,
  with Art. 14(5)(b) as the exemption from informing them and the Privacy
  Policy section as the public notice. No Art. 9(2) condition covers third
  parties' special categories (risk 104).
- **(g) Retention and deletion.** Tokens and the connection until
  disconnect, end of Google access (`invalid_grant`, a revoke at Google
  noticed by the hourly sweep within about a day), loss of the own-client
  gate, or account deletion. The own client id and secret until the user
  deletes them, opts out of "Your own Google client" or "Google Drive" in
  Labs, or deletes the account; an admin or MCP switch-off ends the
  connection but keeps the stored client (BES-486, item 6). Drive copies
  until the file retention setting or the end of the Besidka-client
  connection they came through (`docs/google.md` 10.6), whichever comes
  first. References, approved write inputs and replies with the chat.
  Paused-turn bodies up to 24 hours.
- **(h) Status per ticket.** Built and merged into `main` on 2026-11-28
  (umbrella PR #1015): G-3 connections (BES-273), G-4 Picker and data guard
  (BES-278), G-5 Drive tools (BES-283), G-6 Drive tab (BES-288), G-7 own
  client (BES-290), G-8 Gmail and Drive search (BES-295), G-9 Calendar
  (BES-297), Drive writes (BES-460), Always allow (BES-465), the shared-item
  and fail-closed fixes (BES-467), created-file cards and download
  (BES-468), the picked-file tools on the own client (BES-486). All four
  flags (`google.drive`, `google.byo`, `google.gmail`, `google.calendar`)
  are `internal` with a required Labs opt-in; the own client is admin-only
  in code. **Planned:** BES-478 opens the own client to users through staged
  access (owner decision 2026-11-28, "users decide", pre-check row 1), with
  the user acknowledgement checkbox and the kill-switch wording; the Google
  lines of the breach runbook; the user help page that the Workspace policy
  asks for (the Privacy Policy subsection "Managing and deleting your Google
  data" serves until then); the Limited Use statement on the Google
  connection page.

### 3.18 Voice input (dictation) -- built behind `voice-input` (`internal`)

(a) **Purpose.** Turn the user's speech into text in the chat composer, on
the user's request each time. (b) **Flow.** The browser records only after a
tap on the mic or while Space is held; an AudioWorklet and a voice gate cut
phrases at pauses; each phrase (16 kHz WAV) goes through the Worker, once, to
the speech-to-text API the user picked (own direct OpenAI, Google, xAI,
DeepSeek or Qwen key, or a voice model under the user's own Vercel AI Gateway,
OpenRouter or Cloudflare AI Gateway account since BES-608), with the
language setting and the text already dictated in the same recording as a
hint; the text comes back into the message box and reaches the chat model
only when the user sends it. (c) **Stored.** No audio anywhere (D1, KV, R2,
browser storage, logs); the usage record (seconds, phrases, characters,
model, estimated cost) with the sent message; the settings in
`user_settings.voice_input`. (d) **Recipients.** The chosen provider or
gateway as an independent controller under the user's own account, the same
recipients as chats (Art. 30 row 4). A gateway is used only for a voice model
the user picked under it, and voice never switches to a provider the user did
not pick (BES-629).
DeepSeek (China), Qwen (Singapore) and the transfer-list vendors behind a
gateway need a separate voice consent, Art. 49(1)(a), stored as
`voice_<provider>` (owner decision D1, 2026-12-14); the chat consent never
covers voice (risk 123). (e) **Art. 9.** Not biometric processing: the voice is
never used to identify a person (no voiceprint, speaker identification,
diarization or inference). Special categories the user says are covered by the
chat consent. (f) **Measures.** The consent gate on the route, direct
providers only, memory-only audio, no identification, a 5-minute cap, a
visible recording state, stop on silence and on a hidden page, no Web Speech
API, logs with counts only and the language only in daily totals with no id
(per-phrase KV records with random keys, no id, 4-day TTL; review B1 of
2026-12-14 showed an hourly per-phrase event could be joined back to the
request line). The totals are rounded up (phrases to 5, seconds to minutes,
characters to 100) and treated as pseudonymous, not anonymous, like the
feature exposure events of Art. 30 row 18. Detail: `docs/chats/voice-input.md`.

### 3.19 Account administration in the admin area -- built (BES-614), not merged

(a) **Purpose.** Let the controller set storage plans, answer support
requests, find and stop abuse and choose testers. (b) **Flow.** The admin
area (admin role, verified email, 2FA) lists every account, 25 a page,
newest first, with a search over email, name or account number, and opens
one account in a side panel: account facts and sign-in methods, consent
states and the Terms version accepted, onboarding milestone days, the
storage plan and its use by category, roles, grants and opt-ins, legal
notice email state and the notice emails sent, counts of what the account
holds, and message stats (messages, replies, active chats, top 5 models by
replies, spend on the user's own keys rounded to cents) for 30 days or all
time. The controller can change the plan, the tester role and the legal
notice email switch. (c) **Stored.** Nothing new except the plan in
`storages`; plan changes go to the audit log (12 months) and the Axiom
ledger; reads log the page or the account number and a result count, never
the search text (30 days). (d) **Recipients.** None new (Cloudflare, Axiom).
(e) **Art. 9.** Not shown: no content, titles, memory categories or Google
data reach the page. (f) **Measures.** Art. 30 M16; detail in
`docs/admin-users.md`.

### 3.20 Custom deep research -- flag `research.custom`, open to everyone since 2026-12-25 (opt-in in Labs)

(a) **Purpose.** Answer a research request with many searches and a cited
report, on any chat model the user holds a key for. (b) **Flow.** The user
turns on Deep research and sends the request. The chosen model gets it to
write clarifying questions: one or two requests, or two to four inside a chat.
They are billed and are in no estimate, cap or statistic. The user may answer, and presses start on a card with the size,
the search provider, the estimate and the cost cap. With an unknown price the
card says so and the run has no cap, only its limits of searches, page reads
and time. The Worker `besidka-research` (a Cloudflare Workflow) only calls
`POST /api/v1/internal/research/step`; the app plans, searches with the
user's Brave or Exa key, reads pages through Exa, writes notes and then the
report. On a direct model the web search of its own provider can take the place
of Brave and Exa (BES-714, BES-725). Anthropic, OpenAI, Google, xAI and Qwen run
the searches of a part inside one model request, and TypeSafe AI cannot screen
their results. DeepSeek and Moonshot AI have a separate search service that the
app calls like Brave or Exa, with the same screening. Limits: 12, 24 or 40 searches, 20, 40 or 60 page reads, 9, 12 or 15
minutes. For a search inside the model request the number of searches is only
what the app asks for, so the model can run more. Pages that the model opens
itself are counted when the provider reports them, but have no limit of their
own. The cost cap is approximate, and time is the limit that always holds. The run goes on after the tab is closed; stop writes the report from
what is there, cancel ends it. (c) **Input.** The request and the
answers. Inside a chat also its end, only to write one sentence about the
subject: the text of up to 8 of the last messages, at most 6,000 characters
(BES-741). The assistant's replies among them can repeat files, memory or
connector results. Only that sentence goes to the questions, the plan and the
later steps, so that a search query holds no more than the request points to.
The prompt keeps private details out of it. The model also lists the names of
private people and customers, and code checks the sentence for them
(`server/utils/research/private-names.ts`). That is a partial check: a name that
the model does not list, an inflected form and any other private detail pass.
Never earlier messages, memory, project knowledge or files. (d)
**Stored.** Text of results and pages: never. Brief, end of the chat, plan,
notes and draft:
R2 `research/<jobId>/` until the run ends, leftovers older than 2 hours are
swept. Job facts and progress lines in D1 with the chat. The report is a chat
message and is used like any other one: chat search, later messages, and
memory with its TypeSafe AI pre-filter when the user turned those on. The Workflow keeps ids, the run's token and step names for at most 3
days. (e) **Recipients.** The chosen provider or gateway, Brave or Exa on the
user's account (Besidka sends them nothing when the provider of the model
searches; it then uses its own subprocessors, at Anthropic among them Brave
Search), TypeSafe AI when its
screening is on, Cloudflare. No new recipient of data from Besidka. (f) **Third parties.** Pages name people. Basis Art. 6(1)(f), and
Art. 14(5)(b) through the Privacy Policy; the prompts forbid collecting
personal details about private individuals and the Terms forbid such research
without a lawful reason. (g) **Google data.** The start is refused in a chat
that holds it. (h) **Measures.** `docs/custom-research.md`,
`docs/research-orchestrator.md`, `docs/legal/prechecks/research.md`.

### 3.21 Voice chat (two-way) -- flag `voice-chat`, on for every account, starts only on a press

(a) **Purpose.** Let the user talk with the chat model out loud, at the user's
request each time. (b) **Flow.** After a first-use notice the server creates a
live session with the user's own OpenAI, Google, xAI or Vercel AI Gateway key, as
the user picked (xAI and Vercel since BES-711: the server gets a short-lived
token and the browser opens the session with it); the sound then goes between the
browser and that provider or gateway over WebRTC or an encrypted WebSocket and never
reaches Besidka, so the provider also sees the IP address. The server sends fixed instructions, the starting language and
the end of the chat (text of at most 20 messages and 4,000 estimated tokens; no
files, tool results, memory or project instructions). The voice provider returns
the transcript; a question goes to the chat model as a normal message, and the
browser sends the answer to the voice provider to be read aloud (OpenAI also gets
the rest of an interrupted answer, unspoken) and, while the user waits, short
notes with the kind of step and counts (since BES-722), also when the chat model
is of another provider (risk 132). (c) **Stored.** No audio. The text as
messages of the chat; one `voice_calls` row per call (provider, gateway, model, voice,
session id, start, end, reason, seconds, token counts, estimated cost, and whether the key was the person's or the organization's), deleted with the chat
and the account, or only with the account when the call never got a chat; the settings in `user_settings.voice_chat`. (d)
**Recipients.** OpenAI, Google, xAI, or Vercel and behind it OpenAI, as independent
controllers under the user's own account, and the provider or gateway of the chat as for a typed message. A chat
with Google data passes the same recipient check as a message, for the voice
provider too (Gemini only with a key confirmed as paid, Vercel never,
because a live session cannot ask for zero data retention); that provider then gets
text made from that data, which the Privacy Policy names. (e) **Art. 9.**
Not biometric processing: no voiceprint, speaker identification, diarization or
inference. The presentation of the voice (female or male) is a choice about
the voice, not data about the user. Special categories the user says are
covered by the chat consent. (f) **Measures.** The button starts a call and nothing else
does; before the first call with a provider the user confirms the first-use
notice, which the server checks; the browser asks for the microphone; a Labs
switch turns the feature off (since 2027-01-02 it is on without a Labs opt-in,
which was a second confirmation before that notice). One call per user, a visible
state, mute, an end after silence, after 30 minutes, on leaving the chat and
after 30 s in the background; `store: false` where the provider has it (not xAI,
which keeps API data for 30 days); the key never reaches the browser; no approval by voice; logs with counts only. Detail:
`docs/chats/voice-chat.md`.

**Without a live voice model (BES-704).** For a user whose keys have none, or
who picks it: the phrases of the user go through the Worker to the voice input
model (section 3.18), all words go to the chat model, and the browser sends the
text of the answers, in parts of at most 600 characters, through the Worker to
the read aloud model (section 3.23) or reads them with a voice of the device.
Phrases and sound stay in Worker memory for one request. No earlier message goes
to either service. The `voice_calls` row has the provider `chained`, no session
id, and the sum of the estimated costs. Recipients, consents (the separate voice
consent for the phrases, the chat consent for the answers of DeepSeek and Qwen)
and the Google data check are those of 3.18 and 3.23. The first-use notice names
both recipients, and the server refuses a start without it, and a phrase or a
spoken part for a company that was not accepted. It also refuses both when the
call has ended, for example because another one replaced it. It is offered only while voice chat, voice input and read aloud are
all on for the account.

### 3.22 Tasks that go on in the background -- built behind `tool-approvals.background` (`internal`, opt-in in Labs)

(a) **Purpose.** Finish a long reply with connector, Besidka or Google tools
after the user closed the page. (b) **Flow.** The user turns the feature on in
Labs, sets a cost limit and sends a message. When the page leaves, the server
stores what is done, and a Cloudflare Workflow asks the app to run the next
rounds of the same reply. Each round goes through the normal chat route for the
user who owns the chat, with the same checks: consent, keys, tool permissions,
the Google data recipient check and the limits. (c) **Without the user
present.** Only tools that the user already lets run without asking can run. A
call that needs an approval ends the run and waits up to 24 hours. Nothing is
approved automatically. (d) **Limits.** 10 rounds, the user's cost limit for
each task (checked between steps, so the last step can pass it), 3 rounds when
the price of the model is not known, 3 tasks at a time. Stop works from every
device. (e) **Stored.** `chat_background_runs`: ids, states, the cost limit, the
origin and time zone of the page, the hash of a token, a short error; 30 days.
The Workflow keeps ids, the token and states for at most 3 days. (f)
**Recipients.** None beyond those of the chat itself. (g) **Notices.** A push
has a fixed text without a title or content. (h) **Before it opens to users:**
the Privacy Policy and the Terms must describe it. Detail:
`docs/chats/background-tasks.md`.

### 3.23 Read aloud (text to speech) -- flag `read-aloud`, open to every account

(a) **Purpose.** Read one reply of the assistant aloud, at the user's request
each time. (b) **Flow.** With a voice of the device the browser reads and
nothing is sent. With a voice of a provider the server takes the saved reply
from the database, leaves out code blocks, tables and files, and sends it in parts of
at most 600 characters to the provider or gateway the user picked, on the
user's own key, also when another provider wrote the reply (risk 137). The
request holds only the number of the part, never a text, so the route cannot
be used to speak anything else. (c) **Stored.** No sound. A usage record with
the message (model, route, characters, seconds, requests, estimated cost) and
the settings in `user_settings.read_aloud`. (d) **Recipients.** OpenAI, Google,
xAI, DeepSeek or Qwen, or a gateway and behind it Google, xAI or ElevenLabs, as
independent controllers under the user's own account. A chat with Google data
passes the same recipient check as a message; gateways are refused there. (e)
**Art. 9.** No voice of a person is processed. Special categories in the reply
are covered by the chat consent. (f) **Measures.** A first-use notice for each
provider, and for each company behind a gateway, that the server checks; the transfer consent for DeepSeek and Qwen;
no gateway, DeepSeek or Qwen without a choice; the device voice as a choice
that sends nothing; ownership of the chat checked; logs with counts only.
Detail: `docs/chats/read-aloud.md`.

### 3.24 Organizations -- built behind `organizations` (`internal`, site admin only)

(a) **Purpose.** Several people use Besidka in one space, usually the people of
a company, on the keys of the organization. (b) **Roles.** The organization is
the controller of what is in its space and Besidka its processor (Terms, "Data
processing for an organization"). Besidka stays the controller for accounts,
sign-in, consents, security, logs and the admin area. The organization decides
whether it needs a DPIA of its own; this one describes the product for it. (c)
**Data subjects.** Members, who are often employees, so the balance of power is
uneven. Also invited people and the people named in the content. (d) **What
owners and admins see.** Name, email address, role, join date, totals, and the
use of the organization's keys for each person and month for 13 months. Never a
chat, a title or a file name, unless it is shared with them. (e) **Sharing.**
Off until a person shares. Readers of a chat get a stored copy without tool
results. What goes into a shared project belongs to the organization and stays
after the person has left or deleted the account; a confirmation says so before
a project with files is shared. (f) **Recipients.** The providers, search
services, connectors, Google client, identity provider and monitoring service
that the organization chose, under its accounts. (g) **Art. 9.** The consent in
the app still runs for each person, but an employee can rarely refuse an
employer freely, so the organization needs its own basis and the texts say so.
(h) **Rights.** A member who asks for a copy or the deletion of their own private
content is answered directly, on a standing instruction of the organization.
Everything else goes to the organization. (i) **End.** A person who leaves loses
access at once. A deleted organization is closed at once and emptied by an
hourly job. Detail: `docs/organizations.md`.

## 4. Necessity and proportionality

**Purposes and bases.**

| Processing | Basis |
|---|---|
| Store chats, send them to the chosen provider | Contract, Art. 6(1)(b) |
| Special-category content the user chooses to include | Explicit consent, Art. 9(2)(a), in addition to the contract basis |
| Memory entries the user writes or asks the assistant to save | Contract, Art. 6(1)(b) |
| Chat search tools | Contract, Art. 6(1)(b) (judgment call) |
| Project knowledge | Contract, Art. 6(1)(b) |
| Background extraction | Consent, Art. 6(1)(a) |
| Explicit runs (Refresh, Update now, backfill, import) | Contract, Art. 6(1)(b) |
| Compliance gate | Legitimate interests, Art. 6(1)(f), plus the chat consent |
| TypeSafe AI checks the user leaves on | Contract, Art. 6(1)(b), because the user added the key and left the check on; for sensitive text, also the chat consent |
| Consent and opt-in records | Legal obligation to prove consent, Art. 6(1)(c) with Art. 7(1) (judgment call) |
| Transfers to providers with no adequacy decision | Explicit consent to the transfer, Art. 49(1)(a) (built) |
| Terms and age record | Legitimate interests, Art. 6(1)(f): proving the user agreed and is an adult |
| Connecting an AI app and giving it the data the user approved | Contract, Art. 6(1)(b), at the user's request (judgment call, section 6, item 13); for special-category content, explicit consent, Art. 9(2)(a), on the approval screen |
| Rate limiting, abuse handling and disabling a client | Legitimate interests, Art. 6(1)(f) |
| Feature access set by the admin (roles and grants, section 3.12) | Legitimate interests, Art. 6(1)(f) (section 4.1) |
| Gradual rollout and variant split, and the exposure telemetry | Legitimate interests, Art. 6(1)(f) (section 4.1). Not profiling. Objection through the Labs switch or by email |
| Opt-ins to features that spend the user's keys | Contract, Art. 6(1)(b), at the user's request |
| Objection records (`experiments` key) | Legal obligation, Art. 6(1)(c) with Art. 21 (judgment call, like the consent receipts) |
| Feature access audit log and the `featureAccess` log lines | Legitimate interests, Art. 6(1)(f) (section 4.1) |
| The controller's AI client with `admin:features` (planned) | Legitimate interests, Art. 6(1)(f), as for the admin area |
| Artifacts and their versions (section 3.13) | Contract, Art. 6(1)(b); special categories under the chat consent (section 6, item 20) |
| Public artifact links | Consent, Art. 6(1)(a), per link |
| Artifact viewer storage and AI calls on the viewer's key | Contract, Art. 6(1)(b), at the viewer's request; explicit consent, Art. 9(2)(a), a separate first-use consent for each of the two (section 6, item 20); for the bridge, Art. 49(1)(a) per provider or gateway vendor as for chats |
| Artifact reports, takedowns, preservation and notices to authorities | Legal obligation, Art. 6(1)(c), where EU or Polish law requires action (TCO orders and Art. 6 preservation; DSA Art. 18 if the DSA applies); otherwise legitimate interests, Art. 6(1)(f) |
| Frame navigation tripwire, report rate limits, Turnstile on the report form | Legitimate interests, Art. 6(1)(f): protecting visitors and the service |
| Adding a connector and giving it the tool calls the user approved (section 3.15) | Contract, Art. 6(1)(b), at the user's request for each connector (section 6, item 29); special categories, explicit consent, Art. 9(2)(a), per connector; the transfer, explicit consent, Art. 49(1)(a), per connector |
| Connector tool-call log (hashes and sizes, 90 days) | Legitimate interests, Art. 6(1)(f): investigating a stolen session or an abusive call (no content, so the intrusion is small) |
| Registry copy | Legitimate interests, Art. 6(1)(f); Art. 14(5)(b) for the maintainers |

**Why this is necessary.** Besidka cannot store and forward a chat while leaving
out the parts that happen to be health or belief. That would mean reading every
message, which is more intrusive. What the user types is the service. This is
the inseparability argument. It is the reason the explicit consent is required
to send messages. It is a judgment call (section 6, item 1).

**Why this is proportionate.**

- **Minimization.** Caps on entries and sizes. A never-store list that applies
  even on request. "Store the preference, not the reason." Bounded extraction
  input. No files, tool results or web results in extraction.
- **Opt-in where it profiles or spends money.** Extraction is off by default.
  There is no background model call on a user's key without an explicit opt-in.
  The opt-in is the account switch or, for one project, that project's `on`
  setting; the project's default is `inherit`, and a connected app cannot set
  `on`.
- **No secondary use.** No training, no advertising, no sale, no scoring.
- **TypeSafe AI checks.** Optional, tied to the user's own key, each with its own
  toggle. Each sends only the text that check needs and fails safe to the
  behavior without it. The pre-filter and the share check send the most text;
  both can be switched off alone.
- **Accuracy.** Memory can be wrong. The user can see, edit and delete every
  entry. The Terms say so.
- **Transparency.** Privacy Policy sections on sensitive information, memory,
  profiling and transfers. The Memory page states what is never kept.
- **Rights.**
  - Access and portability: Export JSON on the Memory page (entries and
    settings). It omits project knowledge and technical records. For
    everything else the user emails the published privacy address.
  - Erasure: per-entry delete, Reset, delete chat, delete project, delete
    account. Deleting a chat removes generated entries that came only from it.
    Entries the user saved stay, because the user asked for them.
  - Withdrawal: switch extraction off and set every project that is On to Account setting or Off, withdraw the chat consent, remove a key.
  - Backups: copies can survive up to 30 days in D1 Time Travel.
- **Alternatives considered.** Reading no chat text for memory at all (rejected:
  it removes the feature). A model-based classifier (rejected: it would send
  text to another model to decide whether to send it to a model). An opt-in for
  sensitive memory (removed from v1 by the owner on 2026-10-25, see
  `docs/legal-memory-sensitive-data.md`). An ephemeral chat mode (not built,
  would give users who refuse consent a real alternative).

### 4.1 Legitimate-interests assessment: feature access, rollouts and experiments

Written under Art. 5(2) for the Art. 6(1)(f) purposes of section 3.12. It
also supports the Privacy Policy statement of the interest (Art. 13(1)(d)).

**Purpose.** Three interests. (a) Releasing features safely: a feature that
fails reaches the controller, a few testers or a small share of accounts,
not everyone. (b) Learning which variant of a non-spending feature works
better. (c) Accountability and security of access changes (Arts. 5(2) and
32): who changed whose access, and the replay after a D1 restore. All three
are lawful, specific and present, because the Phase 0 code is built and every
later feature track ships behind it.

**Necessity.**

- Releasing to everyone at once loses (a). An opt-in-only beta in Labs is
  also offered, but a self-selected group says little about a release, so a
  random share is needed for (a) and (b).
- The assignment uses the user id only, through a salted hash, and is
  computed instead of stored. Without an identifier the assignment would
  change between requests, which breaks the feature it is meant to test.
- No attribute is used (C14). The exposure event drops the bucket, the path
  and the user id (C1). Audit rows and log lines carry ids, never emails or
  free text (C5, C8, C15).
- 12 months for the audit log covers one yearly review of this DPIA, and it
  matches the 12-month record for content reports (Art. 30 record, row 14a).
  30 days in Axiom matches the 30-day D1 Time Travel window, which is the
  period the restore replay needs.

**Balancing.**

- Data: an account id, flags and timestamps. No content, no special
  categories, no attribute of the person.
- Effect on the person: a feature earlier or later, or one of two variants
  of a feature that spends nothing. No price changes (there is none), no
  rights change, and a variant never changes what is spent on the user's keys
  (C4). A spending feature always needs the user's own opt-in. No Art. 22
  effect.
- Reasonable expectations: users of a free service with a Labs page can
  expect features to appear gradually, and they are told 30 days in advance
  by email and in the app before any rollout share or variant is switched on
  (C2).
- Risks: confusion from different screens, a tiny-cohort re-identification of
  exposure events (row 42), and admin access to emails (rows 38 and 44).
  Users are adults only (age gate).
- Safeguards: C1, C2, C3 (objection switch, on by default, with the Art.
  21(4) sentence), C4, C5, C6, C7, C8, C11, C12, C13, C13b, C14, C15.

**Result.** The interests are not overridden. For rollouts and variants, an
objection is honored without a balancing test: the evaluator skips those
steps for the user. A user who does not want a role or a grant set by hand
has it removed on request. For the audit log and the log lines, an objection
is assessed case by case under Art. 21(1): the controller keeps the record
only where it can show compelling legitimate grounds that override the
user's interests, rights and freedoms (for example, an open question about
who changed an access), or needs it for legal claims, and tells the user the
outcome.

**Why not another basis.** Contract (Art. 6(1)(b)) is weaker for rollouts
and experiments, because the EDPB treats service improvement as generally not
necessary for the contract (Guidelines 2/2019). Consent would make a random
share impossible to keep random. Opt-ins to spending features do rest on the
contract, because the user asks for the feature.

## 5. Risks and measures

Likelihood and severity use three levels: low, medium, high. **Residual** is
the level after the measures that are built. **Status** is `built` (in the
code) or `planned` (named in the legal-changes plan, not shipped).

| # | Risk to people | Likelihood | Severity | Measures | Status | Residual |
|---|---|---|---|---|---|---|
| 1 | Special-category data in chats is processed with no valid basis | High | High | One-time explicit consent, separate from the Terms, server-enforced, versioned receipt (`2026-11-a`); Privacy Policy rewritten to state the basis | built | Medium |
| 2 | The extractor infers special-category data and stores it as memory | Medium | High | Deterministic Art. 9 classifier on every write path; extraction input contains user messages only; extraction is opt-in; entries carry the source chat for deletion | built | Medium (classifier can miss) |
| 3 | Credentials, card or ID numbers, home address, immigration or criminal history reach memory or the extraction model | Medium | High | Never-store detectors with checksums on every write path; the same redaction applied to extraction input and import chunks; logs hold counts only | built | Low |
| 4 | Third parties' special-category data (for example a relative's illness) | Medium | High | Classifier rejects detectable cases in memory; Terms duty on other people's data; delete on request; advice text | built | Medium (chats cannot be filtered) |
| 5 | Criminal-offense data (Art. 10) in chats | Low | High | Never-store rule keeps it out of memory; advice to keep it out; delete on request | built | Medium (no lawful route exists, see section 6) |
| 6 | Text read from the web, a file or another chat steers the model into writing or deleting memory (prompt injection) | Medium | Medium | Web-search write lock set before the first step on any requested web search; lock after any non-memory tool result; `userRequestQuote` must be a substring of the user's current message (a mitigation, not proof that the user asked); external markdown images blocked at render; knowledge wrapped as data, never instructions. The lock holds unless the user set `memory_write` to Always allow (row 100); for `memory_forget` it holds in every case, because a forget has no Always allow | built | Low |
| 7 | One user reads another user's memory, chats or knowledge | Low | High | Ownership enforced inside the SQL statement, not after it; R2 keys derived on the server from the session user and a verified project; model-supplied ids resolve only inside the already scoped set; shared chats strip tool calls and use signed, expiring file tokens | built | Low |
| 8 | Chat content sent to DeepSeek (PRC) or Moonshot AI and Qwen (Singapore) with no adequacy decision and no contract | Medium | High | Provider choice is the user's; transfer notice in the Privacy Policy naming the country; explicit transfer consent (Art. 49(1)(a)) when a key is added and at the next send for existing keys; withdrawal per provider; refusal blocks sending to that provider and memory use | built | High, accepted and disclosed (section 6) |
| 9 | Chat content sent to US providers that may not be certified under the EU-US Data Privacy Framework | Medium | Medium | DPF list checked on 2026-10-26: Google LLC, Vercel Inc. and Cloudflare, Inc. are active participants (Cloudflare's status reads "Active - Re-certification under Review"); no entry found for Anthropic, OpenAI, xAI or OpenRouter under any name checked. The policy states the mechanism each publishes: SCCs under their own terms (Anthropic Ireland Limited, OpenAI Ireland Ltd and SpaceXAI LLC named in their terms; OpenRouter per its privacy policy). The policy says Besidka's server is the exporter | built (text); owner re-checks the list periodically | Medium |
| 10 | The provider keeps, reviews or trains on the content (free Gemini outside the EEA, Exa search queries) | Medium | Medium | Policy paragraphs per provider; advice to use paid keys; no training by Besidka | built (text) | Medium, outside Besidka's control |
| 11 | Production's project-memory summaries already hold Art. 9 data sent to a provider the user did not pick | Medium | High | The background refresh after every answer is gone from this release (only the explicit Refresh and the opt-in extraction remain, both behind the consent gate); disclosure; legacy blob passes never-store redaction on migration; user can edit or delete | built | Medium (the past cannot be cured) |
| 12 | Project knowledge files contain sensitive data and reach the model | High | Medium | Covered by the chat consent; panel says knowledge goes to the send's provider; optional client-side warning for credentials | partly built | Medium (no classifier on knowledge) |
| 13 | Consent cannot be proved, or was never given (OAuth sign-ups, existing users) | High | Medium | Per-user receipts for chat consent, Terms and age; gate for everyone; records kept while the account exists | built | Low |
| 14 | Memory is wrong, stale or reveals more than the user expects | Medium | Low | Visible, editable, deletable entries; "Saved to memory" chip with Undo; memory can be switched off per account and per project | built | Low |
| 15 | Spend on the user's key without consent | Medium | Low | Extraction off by default; no implicit history; backfill shows an estimate and has ceilings of 200 chats and 4 million tokens; explicit runs are billed to the user's key and say so | built | Low |
| 16 | Deleted data survives in backups, exports or shared chats | Medium | Medium | Time Travel backups roll off in 30 days and are stated in the policy; deletion cascades through chats, projects, files, memory and knowledge; R2 batch deletes; sweeper removes orphan objects; revoked shares stop access immediately | built | Low to medium |
| 17 | Storage abuse or runaway growth through uploads or knowledge | Low | Low | Per-user storage quota (20 MB default) counting files plus extracted knowledge text; per-project and per-user item caps; quota uses real body size, not the header | built | Low |
| 18 | Memory text leaks through logs | Low | High | Wide events carry counts, outcome labels, category ids and model names only; audit and consent datasets separate | built | Low |
| 19 | Account takeover exposes all chats and memory | Low | High | Better Auth, rate limits, Turnstile, optional TOTP and passkeys, encrypted API keys, sessions in KV | built | Low |
| 20 | The optional TypeSafe AI memory check sends candidate entries, which can hold special-category data the rules missed, to a young US vendor: out of stealth about six weeks (2026-09-15), its DPA marks sensitive-data safeguards "N/A", retention "as long as necessary", no SLA, not on the DPF (SCCs Module 2 and UK Addendum only) | Low | Medium | Only with a key the user saves; only entries the deterministic gate already allowed, redacted for never-store values; source excerpts redacted and dropped when the gate flags them; add-only, so an outage or a wrong answer can never let sensitive text in; fails open to the gate on 401, 429, 529, network errors and a 2.5 s timeout; model pinned; counts only in logs; disclosed in the Privacy Policy and on the keys page | built | Medium (vendor maturity and contract terms are outside Besidka's control) |
| 21 | The memory pre-filter sends whole chat transcripts, which can hold special-category data the user wrote, to a US vendor before memory is generated | Medium | High | Only with a key the user saves and a toggle left on; never-store values removed first; chunks of up to about 8,000 tokens; runs only when memory generation already runs behind the consent gate; unsure or unavailable means normal extraction; counts only in logs; the user can switch the check off alone; disclosed in the Privacy Policy | built | Medium (the transcript leaves Besidka to a vendor with weak contract terms, same as row 20) |
| 22 | Auto web search and the share check send chat text (message and recent turns; the chat being shared) to the vendor | Medium | Medium | Auto web search sends only in the Auto mode; the share check only when the user starts a share; both only with a key and a toggle; a failure means a normal search or a generic reminder; the share check warns and never blocks; counts only in logs; disclosed in the Privacy Policy | built | Low to medium |
| 23 | Injection screening sends project knowledge and third-party web text (Brave and Exa results) to the vendor | Medium | Medium | Only with a key and a toggle; project files are the user's own content already covered by the consent; web text is public; never-store values are removed before sending; results from a model's built-in search are never sent; Besidka stores no screened text for this check (the re-screening queue holds item ids only, 14 days); counts only in logs; whether this third-party text fits the consent wording is an open owner and counsel question (`docs/legal.md`) | built | Medium |
| 24 | Attacker-crafted content makes screening withhold legitimate results or files (false positive), or evades it (false negative). This includes text written against Jev itself, to make it flag a legitimate document or result | Medium | Low | Screening is an add-only signal, never the only defense: the memory write lock (set for every Brave or Exa search whatever the verdict, unless the user set `memory_write` to Always allow, row 100), the data-not-instructions wrapping and the memory gate in row 6 stay, and a clean verdict never relaxes any of them; a flag never deletes anything, so the worst a manipulated flag can do is ask the user to review a file (one "Allow anyway" click puts it back, and it is not screened again until its text changes) or leave one web result out of the model's context, with a note saying how many were withheld; a Jev failure keeps the file usable and the results in context; thresholds come from an eval and are re-tuned on real traffic; the toggle turns it off; results from a model's built-in search cannot be screened and rely on the other defenses alone | built | Low |
| 25 | A chat published by a share link exposes its content, third parties' data and the author's identity to anyone, and can be indexed or copied | Medium | High | Privacy by default (Art. 25(2); EDPB Guidelines 4/2019): every extra on a new share (search indexing, files and generated images, message metadata, author name and avatar, branching) starts **off**, the user switches on only what they want; indexing is its own opt-in; the link duration starts at "never" but the user can pick an expiry, and a share can be revoked; file access uses signed tokens that expire after 1 hour; tool calls are stripped; the optional TypeSafe AI share check and the built-in detector warn before publishing (row 22); the Terms and Privacy Policy say plainly that revoking cannot recall caches, archives or copies. The SQL column defaults stay `DEFAULT true` (changing them rebuilds `chat_shares` on D1 and cascades `chat_share_files`), which is harmless because the route writes every flag explicitly (`docs/d1-restore-reconciliation.md`). Shares created before 2026-10-28 keep their saved flags | built | Medium (a published link is public; copies cannot be recalled) |
| 26 | A visitor's IP address and browser details reach Google or GitHub (avatar host) or font and icon services just by opening a share page, or by using the app | Medium | Low | Fonts (Nunito, Atkinson Hyperlegible Mono) and icons are served from besidka.com and the Iconify API fallback is disabled; the share author's avatar, when shown, is delivered through a same-origin proxy (`server/api/v1/shared/[slug]/avatar.get.ts`, allowlisted to real Google and GitHub avatar URLs, answers cached privately for 5 minutes), so visitors to a **share page** do not contact Google or GitHub and the raw avatar URL is never sent to them; third-party scripts stay at two, both Cloudflare (Turnstile on auth pages, Web Analytics only after consent). **Residual:** inside the app a signed-in user's own avatar (`Chat/Message.vue`) is still loaded by their own browser from Google or GitHub, which receive that user's IP address; it is their own account and their own data, and the host is the one they signed in with | built for share pages, fonts and icons | Low |
| 27 | A user who disputes a copyright removal could have their name and contact details passed to the complainant; a false or abusive notice takes down a user's content | Low | Medium | The user's name and contact details are passed to the complainant only with the user's consent (Terms "Copyright complaints", Privacy Policy "Reports and notices about content"); no US DMCA agent is designated (owner decision 2026-10-28) and no US safe harbor is claimed, so nothing in the procedure requires forwarding; a notice needs its elements and an accuracy statement, a person decides, the user gets a statement of reasons and can challenge it, and the false-notice warning is stated; retention is until the matter is closed plus 12 months, and 24 months for the note on a copyright removal | built (text and procedure) | Low |
| 28 | An access or refresh token is stolen (leaky client, log, shared machine) and used to read chats, projects and memory | Medium | High | Access tokens last 15 minutes. Refresh tokens rotate on use and a replayed one is rejected (the library keeps a replay window). PKCE is required. Tokens are bound to the client and the scopes granted and carry only the MCP resource audience. The user can revoke in Profile → Connected apps. Tokens are never logged. Whether token values are stored hashed in `oauth_access_tokens` and `oauth_refresh_tokens` **[U]** | built (the `[U]` items stay open) | Medium |
| 29 | Over-broad consent: the user ticks every scope without understanding it, or a client later asks for more than the user expected | Medium | High | Eleven narrow scopes (five read, six write); write scopes unticked by default on a first connection (a repeat approval starts from what the same client already holds, and never ticks a write scope for a newly registered client, BES-654), each its own tick, and shown apart from read scopes, with the screen saying that write access can change or delete chats, projects, files, memory and settings; the screen names the client, shows the redirect host and says in plain words that chats, projects and memory can hold sensitive and third-party data and that approving is explicit consent to send it to that app; a client cannot widen scopes without a new approval; no `skip_consent` for dynamically registered clients **[U]**; the approval is recorded with scopes and time | built (the `[U]` items stay open) | Medium |
| 30 | A malicious or impersonating client registers itself (dynamic registration is open, no account) under the name of a well-known app and phishes consent, or registers redirect URIs it should not | Medium | High | Registration is rate limited per IP and capped; redirect URIs validated (https or loopback only); the screen shows the name as unverified, the redirect host and the registration date, never a client-supplied logo or link as proof; the user must be signed in with Besidka's own session; PKCE; Besidka can disable a client (`oauth_clients.disabled`) and revoke its tokens; the Terms allow it. A registered client cannot set `skip_consent` or `enable_end_session` without owner action **[U]** | built (the `[U]` items stay open) | Medium (a convincing name still works on a careless user) |
| 31 | An agent is steered by text it reads (a chat, a note, a web page in its own context) into writing bad instructions, notes or memory entries, or into deleting memory (rows 36 and 37 cover deletion and scope growth) | Medium | Medium | Write scopes are separate and off by default; writes are gated by the consent gate; memory writes pass the never-store and sensitive-topic gate (3.7); entry and size caps (30 account entries, 15 per project, 4 KB); entries created over MCP carry an origin that names the client so the user can find and remove them; the user can see, edit and delete everything; logs record client, tool and status for each write; the Privacy Policy warns the user | built | Medium |
| 32 | Rate limiting by IP address breaks for connectors that call from shared egress ranges of the AI vendor: one noisy user locks out all others, or one abusive user hides in the crowd | Medium | Low | Limits keyed by the user id from the token (120 private calls and 30 write calls a minute), not by IP; a separate per-IP limit only for the unauthenticated registration and authorization endpoints; counters in KV with the existing rate-limit helper; per-request result caps | built | Low |
| 33 | After the user revokes a client, its JWT access token keeps working until it expires | Medium | Medium | Closed by design: every `/mcp` call, reads and writes, checks in one D1 batch that the user exists, the client is enabled and a live `oauth_consents` row exists, so disconnecting (which deletes the consent and the tokens) stops the app on its next call. The 15-minute access lifetime only bounds a token whose consent row somehow survived, for example a failed delete; removing a single permission works the same way, because the scopes a call may use are the token's intersected with the live consent row; a lookup failure answers 503, not data. The Privacy Policy and Terms say the app stops at once | built | Low |
| 34 | Sensitive and third-party data reaches an AI client run by a company outside the EEA with no adequacy decision and no safeguard Besidka can provide; the characterization under Chapter V is unsettled | Medium | High | The user chooses the client and directs the disclosure; nothing reaches a client the user did not approve; the screen states that the app may be outside the EU and that Besidka has no contract with it, and the approval is meant to double as explicit Art. 49(1)(a) consent if the disclosure is a transfer; the Privacy Policy says the question is not settled; sending chat messages and API keys are out of scope for this release | built | Medium to high, accepted and disclosed (section 6, item 12) |
| 35 | OAuth records outlive the account: `oauth_consents`, `oauth_access_tokens` and `oauth_refresh_tokens` reference `users` with no `ON DELETE`, so they are not removed by the cascade | Medium | Medium | The account-deletion path must delete the user's OAuth rows explicitly before the user row, and the same for Time Travel restore reconciliation (`docs/d1-restore-reconciliation.md`). Must be verified before release **[U]** | planned | Low once verified |
| 36 | A connected app, or an agent steered by text it reads, deletes or overwrites the user's data (chats, messages, projects with their knowledge and project memory, files, memory entries) or changes settings, and the user cannot get it back | Medium | High | Every write scope is off by default and a separate tick; all permanent deletion sits behind its own scope, `data:delete`, which no existing approval holds and which a "Change" scope does not include, so an app that only needs to read, add notes or rename never holds a delete power; the consent screen says in words that write access can change or delete; every destructive tool carries `destructiveHint: true` so a client asks the user first (a unit test fails when the annotations and the tool map disagree); `delete_project` needs the exact project name as `confirmName` and `reset_memory` needs `confirm: true`; batches are capped (25 chats per call, 100 files, 100 knowledge items, 90 share revocations); deleting or branching a chat that is generating a reply is skipped or refused, on a best-effort basis (a check of the generation lease, not a lock); deleting a project keeps its chats; deletes are limited to 20 calls an hour and writes to 30 a minute per user, which slows a runaway agent but does not stop it from deleting within those limits; settings that spend the user's keys or change the data recipient cannot be changed (`docs/mcp-server.md`, "What MCP does not do (and why)"); the user can disconnect an app in Profile → Connected apps and the next call fails at once, or remove just `data:delete` or any other permission there and the next call is refused for that tool (the effective scopes are the token's intersected with the current approval). **Residual:** deletion is permanent, as in the app, and narrowing helps only a user who opens that page: an app the user never reviews keeps what it was given, and a consent row whose scope list cannot be read grants the app no scope until the user approves it again (it fails closed, so it is a damaged row, not a way round narrowing). A "Change" scope cannot delete those records directly but has side effects: excluding a chat from memory removes extraction-only memory entries learned only from it, stopping a share removes its link, editing replaces the old text (instructions, knowledge items, memory entries, file names, favorites) and switching project memory off resets its state. D1 Time Travel is disaster recovery for the whole database, not a per-user undo, and restoring it for one user would roll back every other user (`docs/d1-restore-reconciliation.md`). A client that does not ask before a call can still delete what its scope allows, within the caps. The Privacy Policy and Terms say deletions through an app are permanent | built on `feat/mcp-ui-parity`, not yet deployed | Medium, accepted and disclosed |
| 37 | Scope growth: a client registered before the write scopes existed may ask for them, and a stored approval could be read as covering them, so an app gains delete power the user never ticked | Low | High | Any client whose stored scope list is a strict subset of the current one may *ask for* the new scopes (the `hooks.before` upgrade on `/oauth2/authorize`, `server/utils/oauth/client-scope-upgrade.ts`: a stored list that is a strict subset of the current scopes is rewritten, anything else is left alone, a failure never blocks sign-in). The user's `oauth_consents` row is not widened: authorize sends the user to the consent page whenever a requested scope is not in their row, so the user ticks each new scope on the screen. A tool behind a scope the user did not grant answers `403 insufficient_scope`. An existing connection that never asks for the new scopes keeps working with what it had. **Residual:** consent is stored per scope name, so when a tool is added behind a scope the user already granted, the existing approval gets it with no new prompt. Deletion is closed off by `data:delete` (`delete_memory` moved there from `memory:write`, so existing connections lose it until the user ticks the new scope). What did reach existing approvals involves no deletion or spend, though overwrites are possible: under `projects:write`, `update_project` (rename, pin, archive, knowledge mode, project memory switch, and `memoryAutoUpdate` set to `inherit` or `off`, which is spend-free but can overwrite a project the user set to `on`) `update_project_knowledge_item`; and, under `files:write`, `create_document` (planned, D-5: a private file from content the client supplies, inside the 20 MB quota, no deletion or spend; the consent label changes from "Create text files and rename files" to one that names documents, a clarification that changes future consent screens only); under `chats:read`, `list_shared_chats` and share status (the URL needs `chats:write`). The Privacy Policy says this and tells the user to check Profile → Connected apps after such a change. Future extensions of an existing scope must involve no deletion or spend, though overwrites are possible. The user can remove permissions from an approval and never add them there; adding one goes through the app's own OAuth flow, because a token keeps the scopes it was issued with, so narrowing cannot be used to widen. A removed scope is asked for again on the approval screen if the app requests it, and the hourly sweep deletes approvals with no live token that were unused for 30 days, so a long-stale approval cannot silently cover a later authorization | built on `feat/mcp-ui-parity`, not yet deployed | Low to medium, accepted and disclosed |
| 38 | An admin account is taken over and the attacker reads every user's email and name through the admin search, the grant list and the audit view | Low | Medium | Admin only from the `NUXT_ADMIN_EMAILS` secret (or a hand-made `user_roles` row) with a verified email, and in production TOTP enrolled (C13, C13b); the UI cannot make a second admin (C7); reads logged with actor, resource and count (C15); Better Auth rate limits and Turnstile; owner action: enable TOTP before the first admin use | built on the Phase 0 stack | Low (TOTP enrollment is not a per-session challenge, passkey and OAuth sign-ins skip it) |
| 39 | An unauthorized or mistaken admin action: a cross-site request, the wrong account, or a feature switched off for everyone by accident | Low | Medium | `requireAdmin` first in every handler (404 otherwise); same-origin check on writes; strict schemas; confirmation before turning a feature off; one audit row and one Axiom ledger line per write; `NUXT_FEATURES_DISABLED` as the instant switch; rollout and variant writes refused while the env flag is off | built on the Phase 0 stack | Low |
| 40 | Text read by the controller's AI client steers it into granting or denying features (prompt injection) | Low | Medium | `admin:features` only for the admin account; per-account writes only, no rule, rollout or kill-switch change over MCP; write rate limit; `destructiveHint` so the client asks first; a spending feature still needs the user's own opt-in; audit rows with actor kind `mcp` and the client id | planned (P0-8) | Low once built |
| 41 | A variant or rollout raises what is spent on a user's key | Low | Medium | Variants only for `spend: 'none'` (registry spec and writer check, C4); a spending feature is active only with the user's own opt-in, which the route guard requires by default; no MCP path to opt-ins | built on the Phase 0 stack | Low |
| 42 | An exposure event in Analytics Engine is linked back to a person | Low | Low | No bucket, path or user id in the event (C1); exposure only for hash-based decisions; the Privacy Policy treats the events as pseudonymous personal data and does not call them unlinkable; Axiom lines with the user id are operational logs kept 30 days | built on the Phase 0 stack | Low (a cohort of one or two accounts stays identifiable to the controller, disclosed) |
| 43 | A D1 restore brings back a withdrawn opt-in (a feature spends a user's key again without consent), a lifted objection or a revoked role | Low | High | Axiom ledger (`attributes.featureAccess`) as the replay source, not the restored audit table; replay order opt-outs and objections first (C8, `docs/d1-restore-reconciliation.md`); Axiom keeps 30 days, the Time Travel window, so export it before restoring to an old bookmark; P0-7 must ship the `opt_in.set` and `experiments.set` ledger lines together with the writers, so no opt-in or switch-based objection exists without a ledger line; email objections before P0-7 keep the email as the record. Rule changes beyond on and off cannot be rebuilt from the ledger today (follow-up for P0-6) | built for admin writes; the opt-in and objection ledger lines ship with P0-7 | Low |
| 44 | A second person with the admin role sees every user's email, and the Privacy Policy's "only the controller" becomes false | Low | Medium | The UI and API assign only `tester` (C7); admin only from the env secret, which holds only the controller; the Privacy Policy says only the controller holds the admin role. Adding an admin needs Art. 29 instructions, a confidentiality commitment (Art. 32(4)), a Privacy Policy change and a new notice first | built on the Phase 0 stack | Low |
| 45 | Rollouts or experiments drift into profiling or unequal treatment (targeting by country, email domain or usage; per-user analysis of outcomes by variant) | Low | Medium | The evaluator sees only the user id, roles, grants and opt-ins (C14); the hash is random; Analytics Engine exposure events carry no user id. The Axiom `attributes.features` lines do sit on wide events with the user id, so per-user analysis by variant is technically possible for their 30 days: operating rule, never analyze them per user by variant, only in aggregate; adding attribute targeting or per-user outcome analysis reopens the pre-check and this DPIA | built on the Phase 0 stack (design rule and operating rule) | Low |
| 46 | Users are put into rollouts or experiments before the Privacy Policy notice takes effect, or before they can object in the app as the policy promises | Medium | Low | `NUXT_FEATURES_ROLLOUT_ENABLED` defaults to false and the writer refuses rollout and variant writes while it is false (C2); production may switch it on only from 2026-12-19 and only once the Labs objection switch (P0-7) is in production; until then grants go only to the controller and to testers told individually | built (code); operating rule for the controller | Low |
| 47 | Audit rows or log lines keep a deleted user's identity | Low | Low | Account deletion nulls the actor and target ids and removes user ids and the reason from `before` and `after` (C5, flat-JSON rule); the admin views read emails live, so they disappear with the account; Axiom lines stay 30 days, disclosed | built on the Phase 0 stack | Low |
| 48 | The maker of the controller's AI client receives other users' ids, a recipient and possibly a transfer that the records and the Privacy Policy do not cover | Low | Low | Ids and grants only, never emails, names or reasons (C9); before the first production use the owner names the client, records its terms and safeguard (Art. 30 record, section 6.4) and adds it to the Privacy Policy under its own material notice | planned (P0-8) | Low once recorded and announced |
| 49 | A user publishes personal data, someone else's content or special-category data in a public artifact (section 3.13 (d)) | Medium | High | Off by default, consent per link, `noindex` always, expiry and revoke, deterministic PII warning before publishing (A-7) and for MCP shares (A-8), Terms promise on third-party data and rights (A-9), Report button and form with a `privacy` category, takedown at artifact level (A-7) | built (A-7, A-8), not yet released; Terms built in A-9 | Medium (copies cannot be recalled) |
| 50 | A malicious artifact tries to spend the viewer's key, or to send more than the viewer meant | Medium | Medium | No bridge through any link (BES-506); off until the user turns it on in Labs; own artifacts and own keys only, a gateway only when picked; a first-use consent; a modal before the call with the full prompt, provider, model, maximum cost and remaining calls, and "the author wrote these prompts"; 30 calls an hour per artifact, 200 a day; output at most 2,000 tokens; no tools, memory or history; consent and transfer-consent checks before the call; Terms ban (A-6, A-9) | built (A-6, BES-740) | Low |
| 51 | An artifact navigates its own frame to an attacker's address, carrying data in the URL, or replaces itself with a fake sign-in or payment page (P10) | Medium | High | Opaque sandbox, CSP and no network (built, A-2); `frame-src <artifactsOrigin>` on every embedding page, which blocks the navigation before its request leaves in Chromium and WebKit (A-4 for chat and shared pages; A-7 added it to `/artifacts/**` and the admin drawer); second-`load` tripwire that destroys the frame as the fallback (built in the protocol package) and an id-only log line; banner and "never enter passwords or payment details" line outside the frame (A-7); A-3 tool instructions forbid navigation and credential forms; Terms ban and a `phishing` report category (A-9, A-7); e2e test of self-navigation in Chromium and WebKit (A-2) | built (A-2, A-4, A-7), not yet released | Low to medium (untested browsers such as Firefox, and any embedding page that lacks the `frame-src` header, fall back to the tripwire, which fires only after the first request has left and never for a 204 target) |
| 52 | Stored answers reveal a viewer's knowledge, health or beliefs, to the artifact's author or by inference (section 3.13 (c)) | Medium | Medium | Storage only for the owner's own artifacts (BES-506), a separate consent for saved progress before anything is stored, withdrawal deletes everything saved (BES-740), no owner, admin, model or MCP access, ids-only logs, reset button, purge 30 days after the last link ends and at once on takedown (A-5); Privacy Policy states the author's code receives the values (A-9) | built (A-5, BES-740) | Medium (the author's code can still send values out, risk 51) |
| 53 | Children use quizzes and public links, or an artifact is aimed at children | Medium | Medium | 18+ service; storage and the bridge need sign-in and a current consent record, which includes the age confirmation (A-5, A-6); Terms ban artifacts aimed at children under 13 and collecting visitors' personal data (A-9); signed-out visitors get page memory only and no cookie beyond the necessary ones | planned (A-5, A-6); Terms built in A-9 | Medium (whether user-published child-aimed artifacts make Besidka "directed to children" under COPPA is **[U]**) |
| 54 | Cloudflare suspends the account that also runs besidka.com after abuse reports against artifact links (P11) | Low to medium | High | `artifacts.share` grant-only (invited beta); kill switch (global `artifacts` rule off, UI only); no-report admin takedown; Cloudflare abuse-response steps in `docs/legal/content-incidents.md`; runtime origin configurable in one place. at most 25 active links and 10 new links a day for each account. Owner decision 2026-11-08: same Cloudflare account for now (pre-check option C), confirmed on 2026-12-25: links stay with admins and grants | built (A-7), not open to every account | Medium to high, accepted for admins and grants; option A (separate registrable domain and account, BES-743) before wider public sharing |
| 55 | A takedown misses a path (shared chat, owner view, export), or a one-hour TCO order is missed | Low | High | Artifact-level `takedownAt` honored by `/artifacts/<token>`, the shared-chat route and owner reads (A-1, A-4, A-7); no-report takedown by URL, token, artifact id or user at phone width, effective on the next request (A-7); phone alert on the privacy mailbox (owner item 3); runbook (A-9) | built (A-1, A-4, A-7), not yet released; owner item 3 open | Low once built and the alert is set |
| 56 | A leaked `NUXT_ENCRYPTION_KEY` plus a D1 read exposes every live artifact link (`token_encrypted`) | Low | Medium | Breach runbook: re-encrypt `artifact_shares.token_encrypted` on key rotation and bulk-revoke all artifact links as containment (A-9, section 2.5 and 2.6); lookup uses the hash only | runbook built (A-9); re-encryption job planned | Low |
| 57 | A connected client, possibly steered by text it read, publishes content it read through `artifacts:share` | Medium | Medium | Separate unticked scope; links expire within 30 days; storage and bridge forced off; PII warnings returned; the owner's list marks the link as created by that app; daily cap; revoke in the app (A-8) | built (A-8), not yet released | Medium (copies cannot be recalled) |
| 58 | Report records are deleted with the artifact or account, defeating the repeat-infringement rule, the retention promise and a TCO preservation duty | Medium | Medium | `deleteArtifacts` and the account purge never delete `artifact_reports`; a sweep deletes them 12 months after closing (24 for copyright); `legalHoldUntil` keeps held content and rows six months (A-1) | planned (A-1) | Low |
| 59 | Viewer storage or the bridge processes special-category data under a consent text that does not name them | High | Medium | A separate explicit first-use consent for each purpose with a text that names it (BES-740), checked on the server before a value is read or stored and before a request is sent, on top of the current account consent; withdrawal for each purpose; a version per text | built (BES-740) | Low |
| 60 | A D1 restore brings back revoked or taken-down artifact links, closed reports or deleted artifacts | Low | High | Takedowns and revocations logged with ids; replay steps in `docs/d1-restore-reconciliation.md` ("Artifacts"); R2 objects of deleted artifacts are gone, so reads return 410 | built (A-1, A-7 log lines), not yet released; runbook built (A-9) | Low |
| 61 | A generated or provider-made document carries active content (macros, external relationships, formula or DDE injection, PDF JavaScript, launch or open actions, Word field instructions, PowerPoint program actions) and harms whoever opens it (section 3.14) | Medium | High | `validate()` on every document before it is stored, and `render()` re-validates its own output: ZIP bounds, no macro, ActiveX, embedded or OLE parts, external relationships only to `https:` and `mailto:` links, no XML DOCTYPE or entity, tokenized formula allowlist, Word field reassembly (DDE, INCLUDETEXT and similar), PowerPoint `ppaction` checks, structural PDF scan (JavaScript, launch, embedded files, rich media, `/OpenAction`, `/AA`, URI schemes). Strict spec keys, string cells inert. Only validated bytes are persisted, served with `nosniff`. Provider-made PDFs go through `stampDocument` | built and merged (D-2, PR #833); wiring planned (D-3, D-4, D-7) | Low to medium: the PDF scan ignores the cross-reference table (section 3.14 (d)); the CSV and Excel round trip is open |
| 62 | A spec or a title outlives the chat or the file that made it (Art. 5(1)(e), Art. 17) | Medium | Medium | Spec and file share one lifetime; spec deletion hooked into chat, message and bulk chat delete, retention cleanup, bulk file delete and `purgeUserData`, one test per path; a branch copy is not a reference; title and origin chat id cleared where a file survives; sweep for rows with no file and no chat. The ticket statement that a deleted chat keeps its documents is corrected | planned (D-4); open until built | Low once built; the D1 backups hold the row (title, ids) up to 30 days |
| 63 | Files the user attaches linger at the provider after the turn, in a workspace others can see, or in a container (Anthropic container data up to 30 days, workspace-wide Files API visibility, OpenAI abuse logs up to 30 days) | Medium | Medium | Off for each message; one-time confirmation naming the provider; deletion of uploaded and downloaded files and the OpenAI container when the stream ends; one-hour expiry on Anthropic and OpenAI uploads and a 20-minute OpenAI container when a send is cut off; files the Anthropic sandbox makes stay in the user's own workspace until the user deletes them, and Anthropic container data has no delete API; inline input where the provider allows; Privacy Policy "Running code" paragraphs state what stays; a leaked provider key is in the breach runbook (Besidka's per-turn deletion limits what sits there) | planned (D-7); policy text built here | Medium, outside Besidka's control (a deleted Anthropic file may persist in active calls; no source says a delete reaches the container copy) |
| 64 | Code steered by text the model read (a file, a page) sends the user's data out of the sandbox | Medium | Medium | The provider runs the code, never Besidka; no network in Anthropic containers (Anthropic's own documentation); OpenAI's container network is not stated by OpenAI **[U]**; Besidka never enables network access or sets a `network_policy` (a test); only on a message where the user turned it on; Gemini sandbox network not stated **[U]**; since BES-519 also with Drive files the user attached in a Google chat (row 113) | planned (D-7) | Medium until the OpenAI and Gemini sandbox network status is known |
| 65 | AI output is misattributed or unmarked (Art. 50(2)): provider-made files without a mark, MCP content labeled as AI or not labeled, a mark that is stripped | Medium | Medium | IPTC mark and model id in every rendered file; three states (`ai`, `channel-only`, `missing`); server relabels or rejects `missing` on the chat path; MCP files say "Created by a connected app" unless `aiGenerated`; `stampDocument` for provider files; a published line on how to read the mark; no use of the Art. 111(4) grace for documents | marking built and merged (D-2, PR #833); labels planned (D-4, D-5) | Medium: one unsigned metadata layer, probably below what Art. 50(2) expects; stripped by re-saving, printing or copy-paste; no text watermark; an orphan XMP stream reads as marked; accepted by owner decision of 2026-11-29: no code change, no legal text change, no notice (section 6, item 24); revisit conditions in `docs/legal/compliance-review-2026-10.md`, section 3.2 |
| 66 | Anthropic's document skills are used outside what their terms allow, or an unreviewed skill id is used | Low | Medium | Fixed list of four ids on the user's own Anthropic key; nothing bundled, vendored or redistributed; neutral wording in the UI and the records (hosted terms unverified **[U]**); skills disclosed as not zero-data-retention eligible | planned (D-8) | Low |
| 67 | The renderer is used as a free compute service, through MCP or repeated sends | Medium | Low | Spec bounds, the 20 MB quota, render and upload rate limits per user (D-4: 10 and 20 a minute), the MCP write limit, a render lease with an attempt count, no public route on the renderer Worker | bounds built (D-2); limits planned (D-4, D-5) | Low |
| 68 | Unexpected provider spend from code execution | Medium | Low | Off for each message; one-time confirmation with the provider's price from config; the note that Anthropic bills attached files even when no code runs and that free hours depend on the user's organization; no MCP route to it | planned (D-7) | Low to medium: the user's own balance is unknowable |
| 69 | Third-party code in the client chunk or the renderer Worker: unmet license duties, external fetches, supply-chain drift | Low | Medium | Licenses read, no veto; notices generated from the real bundle graphs and compared by a test; legal banners kept; pinned versions and a package-boundary test; no network code in the package; same-origin assets and font (as row 26) | built and merged (D-2, PR #833); serving the notices file planned (D-3, D-4) | Low |
| 70 | Document content appears in renderer logs or error messages | Low | Medium | No spec text, title or asset bytes in Workers Logs (a test, D-3); `attributes.documents` and `attributes.codeExecution` hold formats, counts, bytes, durations and error codes only, never a title, spec text, code, output or file name; validator codes are stable strings with JSON paths, no values | planned (D-3) | Low; Workers Logs retention not checked **[U]** |
| 71 | A document with wrong content or empty formula cells is used without checking | High | Medium | Card and preview labels ("Preview from the document outline; download for exact layout"); the renderer does not write cached formula values, so non-recalculating viewers show empty cells; Terms wording that Besidka does not review generated documents or code results and that the user checks them (notice `2026-12-code-and-documents`, effective 2026-12-19, section 6, item 26) | behavior built (D-2); Terms wording in this change, effective 2026-12-19 | Medium |
| 72 | A D1 restore brings back `documents` rows whose file or spec object was deleted, or documents whose chat was deleted | Low | Medium | D-4 adds the table to `docs/d1-restore-reconciliation.md`; deleted objects are gone from R2, so reads fail closed; a sweep removes rows with no file and no chat | planned (D-4) | Low |
| 73 | Exfiltration after prompt injection: text in a tool result (a ticket, a web page, a Notion page) steers the model to send chat or connected-service data out through a write tool of the same or another connector, or to change data in a service | Medium | High | Every result framed to the model as data, not instructions; a tool the server labels read-only may run unasked, every other tool asks, with the real arguments shown (C-5, C-6); extra asks after any untrusted output in the send and when a second connector is called (F1, F2); an always-ask tier (the server's `destructiveHint`, and a name heuristic for delete, share, publish and similar); since the owner decision of 2026-11-20 a user grant (Always allow, the always-ask tier included, or Allow in this chat) runs the tool without these asks, and the default Always allow of a plain read does too except in the always-ask tier (accepted cross-connector risk, row 97); grants bound to the tool's definition hash; attachments count as untrusted for approvals; memory write lock after a result; per-send call, result and time caps; shares and branches drop tool parts. Injection screening is not applied to connector results in v1 (section 6, item 30) | built | Medium (approvals depend on the user reading the arguments and on which tools the user allowed, row 97) |
| 74 | Personal data is sent to a connector server in an unknown country with no adequacy decision and no safeguard Besidka can offer, on a consent that cannot name the country and covers transfers that repeat | Medium | High | Per-connector explicit consent (Art. 49(1)(a)) naming the host and the issuer host, asked again when the origin, issuer or consent version changes, enforced on the server before any authenticated request; the server sees a Cloudflare address, not the user's; no Besidka token or provider key is ever sent; the Privacy Policy section and Transfers paragraph say the question is not settled; no chat content and no token is sent until the user adds, signs in, consents and switches the connector on (one probe with neither runs when the user presses Connect, and the icon route may fetch the connector's icon anonymously) | built (server gate; screen C-7, #923) | Medium to high, accepted and disclosed (section 6, item 28) |
| 75 | Tool arguments and results hold other people's data, including special categories, that the user's consent cannot cover and that those people are not told about | Medium | High | The Privacy Policy and the consent screen say so in plain words, and the Terms add a duty for other people's data; Art. 14(5)(b) reasoning recorded in section 3.15 (f); results are not read by Besidka and never feed memory, search or shares; approvals let the user refuse a call, and per-tool switches (C-7) let the user block a tool; deleting the chat deletes the stored result and the kept images. The basis for third parties' data is Art. 6(1)(f), with no Art. 9(2) condition for their special categories, an accepted residual stated in the Privacy Policy; the policy gives a route to write to the privacy address | built (screen text and per-tool switches: C-7, #923) | Medium (chats and results cannot be filtered) |
| 76 | Connector credentials are stolen at rest (a D1 read together with the encryption key, or a leaked key alone) or from a log, and used against the user's accounts in other services | Low | High | Access and refresh tokens, header values, client registrations and the connector URL are AES-256-GCM encrypted columns (as risk row 56, with the same key handling: `docs/legal/breach-runbook.md`, section 2.5); a header value, a URL query or a token is never logged or returned; credentials are deleted on disconnect, connector delete and account deletion, with a best-effort revocation at the server first; atomic refresh writes. The OAuth callback URL (one-time code and state) is recorded by Cloudflare's own Workers logs, but the code is single use and bound to a verifier that never leaves the Worker | built | Low to medium (a leaked encryption key exposes every connector token, as for BYOK keys) |
| 77 | A lookalike or malicious server: the user adds an address that imitates a known service, or a server answers with harmful text | Medium | High | The host is shown in plain text on the consent screen and the consent is bound to the origin; a redirect to another origin stops and needs new consent; presets give no trust to a typed address; registry results are labeled as not reviewed by Besidka; a connector added by a connected app (C-9, row 82) starts off and signed out and its client is named ("Added by a connected app"); results are untrusted data (row 73) | built (C-7, #923) | Medium (a convincing address still works on a careless user) |
| 78 | Tool rug pull: a server changes a tool's description or schema after the user reviewed it, to steer the model or to do more | Medium | High | A definition hash per tool, taken at the first listing (trust on first use: no user review exists before C-7); a new or changed tool is hidden from the model and the connector is marked drifted until the user accepts the change on the review screen (C-7); "always" and "in this chat" grants are bound to the hash and no longer apply after a change; the hash covers what the model sees; a replayed approval is re-checked against the live definition | built (review and accept screen: C-7, #923) | Low |
| 79 | SSRF: a connector address, a redirect, an icon address or an OAuth endpoint makes the Worker reach Cloudflare or internal resources | Low | High | An address validator at add time and `safeFetch` on every connector, OAuth, icon and registry request: public internet only, no silent cross-origin redirect, no interpolation in addresses or headers, size and time caps; icons only as raster images checked by magic bytes, served from a same-origin route with a sandboxing CSP. The Workers limits (DNS rebinding cannot be fully closed in the runtime) are in `docs/connectors.md`, section 4.5 | built | Low to medium (the Workers residual in section 4.5) |
| 80 | Registry personal data: maintainers' usernames inside registry names are copied into the database without their knowledge | Low | Low | Only name, title, a 300-character description, the remote address and status are kept; no repository, website, icon or contact field; only signed-in users search it; removal on request through the privacy mailbox, kept out by a hash of the name; replaced hourly and in full daily; the Privacy Policy paragraph is the Art. 14(5)(b) measure | built | Low |
| 81 | The tool-call log becomes a record of activity that is kept too long or reveals content | Low | Medium | An HMAC keyed from `NUXT_ENCRYPTION_KEY` replaces the arguments (short arguments cannot be recovered from a plain hash); no results, URLs with queries, headers or tokens; 90 days with an hourly prune in batches; kept when a connector or chat is deleted so a stolen session cannot erase the trail, and deleted with the account; Axiom gets counts and ids only. The 90 days after a connector delete await the owner's confirmation (section 6, item 31) | built | Low |
| 82 | A connected app, or an agent steered by text it reads, adds connectors, widens what a connector may do, or deletes them | Medium | Medium | Separate scopes `connectors:read` and `connectors:write` (a new name, so no existing approval holds it; write unticked by default); an added connector is switched off, signed out, has no credentials, triggers no request, and at most five can wait; only the user can sign in and switch on, in the app after the consent screen; the tools never see credentials; `update_connector_tools` can only turn tools off or back to ask; delete needs a confirmation flag and revokes tokens first; the connector shows who added it | built (C-9, #920) | Low |
| 83 | A provider-run connector path (OpenAI `type: "mcp"` or Anthropic `mcp_servers`) sends the connector token and results to an extra recipient and bypasses Besidka's approval and audit | Low | High | Not built: the Anthropic path is NO-GO for v1 (beta, not covered by zero data retention, token handling unverified); the OpenAI path is behind `connectors.native` (unavailable, off by default), needs a per-connector opt-in that names OpenAI as an extra recipient, and audit and approval parity first. Enabling either needs a new review of this section and the Privacy Policy | not built | Low (nothing ships) |
| 84 | Consent fatigue: the user ticks one box that covers a transfer and sensitive data without reading it, for several connectors | Medium | Medium | One screen per connector in plain words, a real unticked checkbox, the host in plain text, bound to the origin, withdrawable per connector, versioned and recorded, asked again on change; the single tick for two named parts is a pre-check choice (owner item 1) | built (screen: C-7, #923) | Medium |
| 85 | A D1 restore brings back revoked connector credentials, withdrawn consent, removed grants and re-enabled connectors | Medium | High | `docs/d1-restore-reconciliation.md`, "Connectors": wipe `connector_credentials`, set every connector to disabled and needs-auth, reset grants, replay withdrawals and deletes from the Axiom `connectors` and `legalConsent` lines; KV approvals expire in 24 hours | built (a documented runbook) | Low once followed |
| 86 | Standing grants ("Allow in this chat", "Always allow") let a write run in a later message although an earlier message read untrusted text that is still in the history | Medium | Medium | Grants are bound to the definition hash; since the owner decision of 2026-11-20 they also lift the untrusted-output, cross-connector and always-ask rules inside one send (`docs/connectors.md` section 7.12; accepted cross-connector risk, row 97), and content from the tool's own connector is not foreign (own-source exemption, section 7.11); a run under a grant shows as "Ran without asking" with a Manage link; the chat panel lists and resets grants; the confirmation text states the residual; taint is not carried across sends by design (the owner asked for that behavior) | built | Medium, accepted (section 6, item 32) |
| 87 | Besidka's own tools in a chat (BES-394) return the user's own chats, files, projects and settings to the model (not memory entries), which may be steered to change, delete or publish them, and a tool set to Always allow does so without a prompt, also after outside text and on Anthropic routes where the provider web search is not withheld | Medium | Medium | Same provider and recipient as the chat (no new recipient); a Labs opt-in, a permission per tool (blocked, ask or allow; deleting, sharing and rewriting tools take "allow" only by the user's choice, with a warning line, since 2026-11-20) and the same approval policy as connectors; the chat exposure (PR #919) is merged; accepted by the owner on 2026-11-20 (Always allow is the user's choice), and a connector tool that runs later in the same message can receive what a Besidka tool read (the connector default grant path, see risk row 97); public artifact links a tool makes expire within 30 days and are marked as made by an app | built (Labs flag `besidka-tools`) | Medium (owner decision, accepted) |
| 88 | An Auto connector is used in a chat the user never switched it on in, so server-written tool text and tool calls reach a chat the user did not expect | Medium | Medium | Auto is shown and chosen on the consent screen and in the picker; an off switch in the chat always wins; the catalog line carries no server-written text; `use_connector` records connector taint, so later reads on another connector and every write ask unless the user granted the tool (a plain read on its default Always allow also runs; owner decision 2026-11-20, row 97); tools whose hash differs from the reviewed baseline are hidden or refused | built (#923) | Medium (the consent wording does not name the modes) |
| 89 | Directory browsing makes Besidka's server contact third-party servers (icons, anonymous MCP probes), which could be abused for SSRF or to track users | Low | Low | Only a directory id reaches the route, the stored address is used; `safeFetch`, magic-byte, size and SVG allowlist checks; no user data, token or cookie; results cached for all users so one user's browsing is not visible per request; per-user and per-host rate limits | built (#923) | Low |
| 90 | A malicious skill steers the model to exfiltrate data or act | Medium | High | Imports and new skills over MCP saved switched off for review; an update is never used until the user accepts it, in the app, by approving its whole text on a chat card (BES-656), or in a question a connected app shows, signed and bound to the user, the app and the exact versions, never for hidden text, a high finding or a new or changed script (BES-659); rule findings and the optional TypeSafe AI marks on the review screen; untrusted framing; memory write lock while skill text is in the send; every connector call asks while an imported skill's body is in the send, unless the user granted the tool (owner decision 2026-11-20, row 97); the C-6 policy | built | Medium |
| 91 | Hidden instructions or padding in skill files escape review | Medium | Medium | Plain-text viewer, findings for invisible characters, homoglyphs and long lines, optional add-only Jev marks with the parts not checked listed; no "clean" verdict | built | Medium (scanner bypasses are known) |
| 92 | Skill scripts run in the user's Anthropic workspace and the copy is visible to the whole workspace, not zero-data-retention, and kept until deleted | Medium | Medium | Anthropic only; disclosure dialog with these facts; Labs opt-in; per-chat consent bound to the skill set; deletion on toggle-off, skill delete and account purge; after a failed delete on toggle-off or skill delete the user is told the name of the copy and where to delete it (BES-445); key removal lists live copies | built, checked with a real key on 2026-12-11 (BES-582, BES-583) | Medium (a failed delete, also one without a key, leaves the copy in the user's workspace) |
| 93 | An import breaches a license or copyright | Medium | Medium | License classifier on the license file at the pinned commit; restricted licenses refused; an extra "I have the right to use this skill" tick for skills with no license; private storage only | built | Medium (classification is heuristic) |
| 94 | Skill selection sends the user's message and skill descriptions to TypeSafe AI on ordinary sends | Low | Medium | Opt-in role, off by default including `null` settings; a local prefilter so most messages send nothing; never-store redaction; at most one call, merged with Auto web search when that runs; fails to no change | built | Low |
| 95 | Skill text sent to TypeSafe AI for screening holds secrets or third-party data | Low | Medium | Runs only with the user's key and the screening toggle on; never-store redaction before chunking, hashing or caching; the cache keeps scores only; marks hold no text | built | Low |
| 96 | A D1 restore brings back a deleted or switched-off skill, switched on, or a stale Anthropic copy reference | Medium | Medium | `docs/d1-restore-reconciliation.md`, "Skills": switch restored skills off, replay deletes from Axiom, mark rows with missing blobs `broken` | built (runbook) | Low |
| 97 | Text one connector returns steers the model into sending private data to another connector through a tool the user always allowed (cross-connector exfiltration) | Medium | High | Default "ask" for every connector tool except a plain read, which starts at Always allow on the server's own read-only label (row 99); the read default never covers delete and share tools; a grant is bound to the tool definition hash and asks again when the server changes the tool; Blocked and the consent gate always come first; results are wrapped as data; per-turn call caps and rate limits; Besidka's MCP server can only reduce grants. Owner decision 2026-11-20: an explicit user grant now wins over the cross-source, untrusted-output and always-ask rules (`docs/legal/prechecks/connectors.md` row 13 measure 5, `docs/connectors.md`) | built | Medium (accepted by the owner for grants the user gives: the user chooses which tools run without asking; the label-based read default is row 99) |
| 98 | A support email exposes more than needed, or the debug block leaks message text, keys or other users' data | Low | Medium | The debug block is built from an allow-list (ids, statuses, counts, model names, connector hosts, flags), tested for absence of text, keys, tokens and URLs; connectors left out of the in-chat block; owner-only route with `no-store`; Privacy Policy tells users what the block holds and to leave out anything else; retention closed plus 12 months | built | Low |
| 99 | A connector tool runs without asking because the server labels it read-only, also after content from another source, although the user never chose that; a server that labels a tool read-only while it changes or sends data gets the same treatment | Medium | High | The read default needs `readOnlyHint: true`, no `destructiveHint`, no `openWorldHint` and no delete or share word in the tool's name or title (`isConnectorToolDefaultAllowed`); it never lifts the always-ask tier; it is bound to the definition hash, so a changed tool asks again; the user can set any tool to Needs approval or Blocked, per tool or per group; the Privacy Policy says the label is the server's word and cannot be verified. Besidka cannot check what a tool really does | built | Medium. Not recorded as accepted on its own: the owner's amendment of 2026-11-20 lists "a tool's read default" among the grants that win, and names as accepted residual risk only "cross-connector exfiltration through tools the user always allowed" (`docs/legal/prechecks/connectors.md`, row 13 measure 5). Owner to confirm |
| 100 | With `memory_write` set to Always allow, text from a web result or a file steers the model into saving a memory entry with no prompt, and the saved entry is sent to the model provider in later chats. The quote check proves only that the quote is a substring of the user's message, so a hijacked model can copy a real substring and the write then runs | Medium for users who opted in | Medium | Per-tool opt-in, off by default (both memory tools default to Needs approval; Blocked is available, and holds without the `tool-approvals` flag); `memory_forget` has no Always allow, so after web or file content a forget still asks and its card offers Allow once only; the sensitive-topic classifier and never-store detectors run on every save; a memory write after content from Google is denied by the approval policy itself (rule 15, reason `google-data`, in every mode, so Always allow never applies and no card appears), with the memory tools' own Google guard and a read of the chat's Google flag in the write path as second and third lines; the write lock is lifted for one call only, never for the message; 3-call budget per request; Undo chip for writes (not for forgets); a static warning alert in the settings card while Always allow is on and a visible warning under the Always allow button on the approval card; Manage link to `/profile/memory`; Axiom attribute `memoryToolPermissions` when the mode is set; not exposed over MCP; a D1 restore resets Allow to Ask; stored under the account and deleted with it. Weak points, stated plainly: the quote check does not bind what is written; a singleton category (`profile`, `preferences`) append reaches the always-injected entry; a write with an `id` overwrites an entry; the call budget is per request, so a message continued in more requests or long-task rounds (10 per message) can write more; the entry is visible and editable on the Memory page. No new purpose and no new recipient (section 3.3). Owner rule of 2026-11-20 that the user's grant wins over taint (`docs/connectors.md`, section 7.12) | built | Medium (accepted by the owner for users who opt in; engineer-drafted, not lawyer-reviewed; the Privacy Policy text is not changed, no notice was drafted or scheduled, and the owner decides whether a notice is needed) |
| 101 | Changing files in the user's own Google Drive through the own client (owner-only until BES-478 opens it to users through staged access) (BES-460, full `drive` scope, pre-check `docs/legal/prechecks/google.md` rows 16 to 18): the scope is broader than the feature (Google's permission also allows deleting and sharing), a model creates something the user did not mean (a mistake, or text read from a document, mail or web page that steers it, which with create file can be the content of a new file), or what it creates stays in the user's Drive | Low | High | Own client only, behind the admin, 2FA and `google.byo` gate, in its own unticked checkbox that needs the read box; Besidka's client and the Picker never ask for the scope; Besidka has no code that deletes, trashes, copies, shares or sets permissions, and a boundary spec fails if the request module gains one; every write asks each time (Allow once only, Enter never approves) and the card shows the exact request, unless the user set the tool to Always allow (BES-465, risk 102); a write may use only ids the chat produced, an unknown id is refused without asking; built (PR1): a create-folder parent in a shared drive or a shared folder is refused, re-checked live at execute; built (PR2, tightened by BES-467): rename and move touch only items the user owns and has not shared (an owned item shared with other people, or with an unknown sharing state, is refused with nothing sent, so a silent Always allow rename cannot show a new name to the people it is shared with), the source and target folders of a move must be owned, unshared, outside a shared drive and not in the trash, items of other owners and cross-drive moves are refused, all re-checked live at execute, and a rename or move is idempotent by state; built (PR3): create file takes model-composed content (a Google Doc from Markdown, a Google Sheet from CSV, a plain text file) that is checked by one validator before any approval card appears (no images, HTML or unsafe links in Markdown, no spreadsheet cell that Google Sheets would run as a formula, no invisible or direction-changing characters, at most 12,000 characters, 500 rows, 26 columns) and is shown in full on the card, and the upload is one multipart POST that a boundary spec pins; names are sanitized and framed as untrusted; a retry cannot create a second item (a stored id per approval for a folder or a text file, a lookup of the approval's hash property for a Doc or a Sheet, which Drive does not allow a client id for); logs hold counts and codes, never names, ids or content; the created item lives only in the user's Drive, the chat keeps the approved input (including, for a file, its content, which may contain text from other sources and which reaches Drive) and then references only (plus, for a rename or move, the Drive-originated old name and source and target folder names in the private approval part `driveNames`, at most 200 characters each, until the chat or account is deleted), and Disconnect revokes at Google; a picked Google Doc that is shared or not owned by the user gets suggestions only, which ask every time (BES-554, risk 133) | built for folders, rename, move and create file (PR1 to PR3), partly verified against a real Google account (the checks of 2026-11-24 settled the move and rename capabilities and the generated id; the checklist in `docs/google.md` 19.7 is otherwise open, Markdown import included) | Medium: a stolen token can do more than the code does (pre-check row 17); a Workspace default-sharing policy can make a new item visible in the organization; Besidka does not undo a mistaken creation (the user trashes it in Drive); whether a Worker secret is adequate key management for this scope is open (pre-check row 12); the card, preview and Outputs row of a created file (BES-468) show the approved input from the stored tool part and nothing is read from Drive to render them; the preview's Download menu reads that one file from the user's own Drive when the user picks a format and streams it to the user's browser through the Worker, and Besidka keeps no copy of it (no R2, D1 or KV copy, no model) |
| 102 | A tool of the own client (owner-only until BES-478 opens it to users through staged access) that the user set to Always allow (BES-465: Gmail search, thread read and draft, Calendar list, free/busy and create event, Drive search, found-file read, folder list, create, rename and move; BES-486: the picked-file list, read and save while the own client runs them) runs without asking, so text another person wrote in a mail, an event or a shared file steers the model into reading more of the user's mail, calendar or Drive, or into creating a draft, an event or a Drive item the user did not mean, with no card to stop it; the user may also forget the setting is on. This covers the Gmail and Calendar risks of the pre-check (rows 13, 14 and 19) | Low | High | Offered only for a call the own client runs (`isGoogleToolAlwaysAllowable` with the client that runs it): the own-client tools, and since BES-486 the three picked-file Drive tools (list picked, read file, save file) only while the own client runs them, on the same Google account as Besidka's Drive connection and with the Drive scope each needs; while Besidka's own client runs them they never take it and a stored `allow` reads as `ask`; per tool, never a service-wide default, set on the Connectors page with a warning line that names what the tool can do (reads: including text written by other people; a Calendar write: events may carry text from other content, such as an email, into the calendar where people who can see it can read it; a Drive write: Besidka does not rename or move an item that is shared with other people (BES-467), and Google's Drive permission also allows deleting and sharing; a Gmail write: a draft can be addressed to anyone and drafts are never sent; Besidka has no code that deletes, shares or sends); the user's grant wins over taint (owner's rule of 2026-11-20), so this is disclosed and not mitigated further; revocable at any time, cleared when the own client's connection is disconnected, loses access or is replaced by a different Google account (the clear is fail-closed at connect, BES-467: a failed delete refuses the connect, saves nothing and revokes the fresh grant, while disconnect and `invalid_grant` always finish and the next connect repeats the clear), and reset to ask by the manual step 2b of the D1 restore runbook (`docs/d1-restore-reconciliation.md`), not automatically by the restore itself; the chat step says "Ran without asking (Always allowed)" for every run; caps: 5 reads a tool and 10 writes a message, 30 writes an hour, and an extra call asks or is refused with a sentence the model reads; each write is claimed once per tool call (`tool_approval_claims`) so a replay cannot create twice; the data guard, recipient check, taint rules, per-chat service switches, Blocked, the admin, 2FA and `google.byo` gate at call time and the no-send, no-delete, no-share boundary are unchanged; mail, event and file text stays framed as untrusted; logs hold names, modes and counts only; Gmail has no send tool at all | built, specs with mocked Google calls only, not seen in a browser or against a real Google account | Medium: a model can still read or create more than meant inside the caps with no prompt (that is what the user chose); Google's position on a standing permission for an unverified own client is not stated (pre-check row 19, re-check if the own client is verified or opened to other users); Besidka does not undo a created draft, event or item |
| 103 | Google data reaches a provider or gateway that trains on API input, or keeps and lets people read it (Limited Use breach) | Medium | High | The sticky chat flag and the server-side allow-list (`shared/utils/google-data-policy.ts`) on every model call of a flagged chat: send, continuation, model switch, title, deep research and the artifact bridge; DeepSeek, Moonshot AI and Qwen refused (Qwen removed by owner decision 2026-11-29, code in #1178); Gemini only on a key the user confirmed is on a billing-enabled project (cleared when the key changes); gateways only with zero data retention (Vercel, OpenRouter) or payload logging off (Cloudflare), and never Gemini through a gateway; Workers AI models (`@cf/`, `@hf/`) only through Cloudflare AI Gateway, run by Cloudflare even when named after DeepSeek or Qwen (`GOOGLE_DATA_WORKERS_AI_RULE`); self-searching models refused; memory, web search and TypeSafe AI skipped, and code execution once a Google tool returned content (it stays offered when the only Google content is Drive files the user attached, BES-519, then to the sandbox of a provider on the same list); the picker greys refused models | built | Medium: the list rests on providers' published terms read on 2026-11-07 (xAI self-serve terms and Cloudflare AI Gateway training statement unverified); deep research runs the provider's own agent, whose searches leave the list (item 38); a D1 restore can clear the flag (`docs/d1-restore-reconciliation.md`) |
| 104 | Third parties' personal data, including Art. 9 data (a clinic's email, a medical event), in mail, documents and calendars is processed without their knowledge and with no Art. 9 basis | High | High | References-only persistence (no subject, sender, body, event title or schedule kept); bodies only in the turn, or 24 hours in KV for a paused turn; flagged chats excluded from memory and from other chats' lookups; Art. 6(1)(f) with Art. 14(5)(b) and the Privacy Policy section as the public notice; a contact route for people whose data is in a user's account | built | Medium: no Art. 9(2) condition covers third parties' special categories (item 39); approved write inputs and the assistant's replies can quote them and stay with the chat |
| 105 | Text in a mail, an event or a Drive file steers the model (prompt injection) into reading more, or into creating a draft, an event or a Drive item the user did not mean, or, with Run code on and a Drive file the user attached (row 113), into writing code that runs on that file | Medium | High | Untrusted framing of every Google result; per-call approval (reads once or in this chat, writes once each time); no tool that sends mail, invites guests, deletes, trashes, copies or shares; ids only from the chat's own results; the create-file validator; a converting save is refused when the Office file holds a formula or an external relationship that would make Google fetch from the internet (`checkOfficeConvertContent`), and a save next to an original goes only into a folder Drive states is the user's own and not shared; per-message caps (5 reads a tool, 10 writes) and 30 writes an hour; Google taint makes every connector call ask (egress ask) and every Besidka write ask; memory writes after Google content denied; Always allow is the user's own explicit, revocable choice with a warning line, and the user's grant wins over taint (owner decision 2026-11-28, risk 102); suggestions in a shared Google Doc, which other people see, have no Always allow and ask every time (BES-554, risk 133) | built | Medium (no screening such as Model Armor; accepted by the owner for Always allow) |
| 106 | A stolen Google token (or own client secret) discloses mail and files or, with `drive`, changes, deletes or shares them | Low | High | Tokens and the client secret encrypted with AES-256-GCM under `NUXT_ENCRYPTION_KEY`, a Worker secret (owner decision 2026-11-28: no KMS; this position covers every user's tokens once BES-478 opens the own client to users). Since BES-478 (#1178) the own client needs a verified email, the flags and the Labs opt-in but no longer 2FA, which came only from the admin gate: a stolen Besidka session of a connected user can use the own-client tools within their caps, but not widen that access: saving a client, connecting with Gmail or Drive write and setting Always allow on a write tool need a sign-in from the last ten minutes, and so does adding a passkey, so the session cannot make its own new sign-in (BES-509); no KMS (owner decision 2026-11-28: Cloudflare has none for Workers, Secrets Store is in beta, an external KMS still needs a credential in the Worker); tokens used only on the server; the only token that reaches a browser is the Picker's short-lived `drive.file` access token, refused for any wider grant; never logged; revoke on disconnect, `invalid_grant`, account deletion and client change; a revoke-all runbook for a breach | built, including the breach runbook's Google lines (`docs/legal/breach-runbook.md` section 2.8, BES-513, 2026-11-30) | Medium: a Worker secret may not be "equivalent" key management for restricted scopes in Google's view (pre-check row 12) |
| 107 | Copies of Google files stay in Besidka after Google access ends | Medium | Medium | Disconnect deletes copies before it answers; `invalid_grant` deletes them at detection; the hourly sweep deletes copies of users with no active copy connection and refreshes idle connections so a revoke made at Google is noticed within about a day; account deletion deletes them with the files; copies otherwise follow the file retention setting | built | Low ("within 24 hours" is a design target; crons do not run on previews) |
| 108 | A shared chat leaks Google content to anyone with the link | Medium | Medium | A share of a flagged chat needs an explicit opt-in that names the Google items; new Google content clears the opt-in and pauses the link; indexing forced off; tool parts dropped; picked files shown by name only and never granted; marked artifacts get no public link | built | Medium: replies and files made in the chat that quote Google content are visible once the user opts in (stated in the Privacy Policy) |
| 109 | A connected AI app (MCP) receives Google content and passes it to an unknown recipient | Low | Medium | `get_chat` replaces a flagged chat's text with a notice; `list_chats` ignores content matches in flagged chats; Google copies and marked files, artifacts and documents are hidden or answer not found; no Google tool over MCP; only `list_google_connections` (status, never email or content) and `disconnect_google`; the G-4 exclusion kept (pre-check row 5) | built | Low |
| 110 | Google acts against the public own-client model and suspends users' projects or Besidka's own project (sign-in and the Picker) | Low | High | Separate redirect paths for the own client, Besidka's Drive client and sign-in; the user's consent screen names the user and Besidka; a revocable license in the Terms; a kill switch per account and for everyone (flag and gate; the hourly sweep ends connections that fail the gate); the user acknowledgement that the project is theirs; owner risk call, decided "users decide" on 2026-11-28 | partly built (paths, gate and sweep built; acknowledgement checkbox, stored as `acknowledgedAt` with the encrypted client, and the kill-switch runbook built in BES-478, #1178, not merged at the time of writing) | Medium (owner risk call, item 41) |
| 111 | Text the user wrote in the skill editor, or a template, is trusted more than an import and is saved switched on, so a stolen session or a paste of someone else's text turns into standing instructions | Low | Medium | Class `authored` is set by the source (editor or template), never by the classifier, and an import never gets it; every skill passes the same findings highlights and the same TypeSafe AI checks the user switched on; the text goes only to the chat's provider (rows 2 and 3); the user can edit, switch off or delete it, and the breach runbook (2.9) disables a user's skills at once | built (`docs/skills.md` sections 3 and 10) | Low |
| 112 | A command (`/name`) puts a skill's full text into the next message, so a renamed or newly enabled skill fires when the user types a familiar name | Low | Medium | A command is a user-set column, never frontmatter; over MCP `rename_skill` disables the skill and marks it "needs review" (threat K15), so it never fires until the user re-enables it; running a command is the same send to the same provider as activating a skill (no new recipient); the three built-in commands run without a model and are described in the Privacy Policy | built (`docs/skills.md` sections 5.5 and 5.6) | Low |
| 113 | Text in a Drive file the user attached, often one another person shared with them, steers the model into writing code that reads other attached files or leaks them from the provider's sandbox, with Run code on in a chat that holds Google data (BES-519, owner decision 2026-11-30) | Medium | Medium | Run code is off until the user turns it on for a message, with the provider's confirmation; it is offered only while the Google content is files the user attached (not once a Google tool returned content, so no mail, search result or calendar text feeds it; listing or reading a Drive file the user picked in Besidka, in this chat or another, does not count; a Besidka read of a file or artifact marked as made from Google content turns Run code off for the later steps of that send, but not on direct Anthropic and not into a new tool round); only the Drive files attached to that message go, and only to the sandbox of Anthropic, OpenAI or Google, which must pass the Google allow-list (Gemini only on the confirmed key), under the user's own key, never a gateway; Anthropic's sandbox is offline by the provider's statement (docs read 2026-11-30); Besidka never turns sandbox network on where it can choose and never sets an OpenAI `network_policy` (a test); OpenAI and Gemini sandbox network is not stated by the provider **[U]**; the code's output files get the Google-derived mark (no public link, no project knowledge, hidden from connected apps, share opt-in) and the chat stays flagged (memory, web search, connector egress and Besidka writes as before); the user chooses to turn Run code on and can see the code | built (BES-519) | Medium until the OpenAI and Gemini sandbox network status is known; a stored-result check can miss Google tool content that left no stored part (a reply cut off before it was saved); deleting or regenerating the message that holds such a result turns Run code back on, and a file marked as made from Google content that the user brings in from another chat does not count |
| 114 | A recording picks up bystanders' voices and words, including their special-category data, and sends them to a provider without their knowledge | Medium | Medium | Recording only on a tap or a held key, visible recording state, 5-minute cap, stop on 20 s of silence and on a hidden page, no wake word, no storage by Besidka, the Terms duty and the Privacy Policy paragraph | built | Medium (cannot be filtered) |
| 115 | Voice is processed for identification or inference (speaker ID, diarization, emotion or health), which would be Art. 9 biometric processing without a basis | Low | High | Transcription endpoints only, no speaker references or diarization, transcribe-only requests, review rule in `docs/legal.md` | built | Low |
| 116 | The provider keeps or reviews the recording or, since BES-703, the sound of a voice chat (a free Gemini key outside the EEA, Switzerland and the UK) | Medium | Medium | Per-provider text in the Privacy Policy; the user picks the voice model (no "Automatic" since BES-629), and Gemini models carry the free-key note in the picker and in the first-use notice of a voice chat; inline audio only for Gemini | built | Medium, outside Besidka's control |
| 117 | Audio or transcripts leak through Besidka (logged, cached, retried from storage, or sent to Google by the browser's Web Speech API) | Low | High | Audio in Worker memory only; no body logging; no KV, R2 or IndexedDB copy; failed phrases kept in page memory only; no Web Speech API; logs hold counts; the language event has no id | built | Low |
| 118 | A user's feedback text or screenshot carries special-category data or other people's personal data (health, beliefs, names, faces, messages) to the owner (BES-603) | Medium | Medium | Notice on the form and in the Privacy Policy to crop or blur and leave such data out; screenshots re-encoded in the browser, sniffed and stripped of metadata on the server, served only through an owner-only admin route, never public and never in an email; at most 5 per feedback and only with a message; deleted 90 days after closing, at most 12 months after sending, and from the admin at any time (Delete screenshots); the mailbox copy holds text, stars and the given name, never screenshots, user id or email address; no consent box, the same accepted gap as support emails with attachments | built | Low |
| 119 | A prompt injection in a chat makes the model write chat content into feedback and send it to the owner through the `send_feedback` chat tool (BES-603) | Low | Medium | The tool is in the ask-every-time tier and the approval shows the exact text under "Text to send" with the stars in the summary; its description tells the model to use it only when the user asks and to add no personal details; text only, never a file; one a minute and ten a day per account; the user gets a receipt email with the text; the channel is stored as `chat-tool` | built | Low |
| 120 | Google user data reaches a person (the owner) through the feedback tool, against the Google Limited Use rules (BES-603) | Low | High | `send_feedback` is in `GOOGLE_SPREADING_BESIDKA_TOOLS`: never offered in a send that holds Google data, and refused with its own line if Google content arrives mid-send; MCP clients never see Google content (section 3.17) | built | Low |
| 121 | The admin list and user panel widen what an admin account takeover exposes: every account's email, name, plan, consent states and usage counts in one place (BES-614) | Low | Medium | Admin role from the env secret or a hand-made role row, verified email and 2FA (M11); counts and states only, never content, keys or Google data; reads logged with ids; responses `private, no-store`; every change needs an authenticator code typed in the same session in the last 10 minutes, with five wrong codes at most per session (BES-615); reads do not | built | Low |
| 122 | A plan change deletes or shortens the life of a user's files without warning (BES-614) | Low | Medium | A lower plan never touches existing files: a smaller allowance only blocks new files, a shorter retention applies to new files only; expiry is only ever extended; the form states both before saving | built | Low |
| 123 | Voice recordings go to DeepSeek (China) or Qwen (Singapore), directly or through a gateway, where authorities may access them and the user cannot enforce EU rights (BES-608) | Medium | Medium | A separate explicit voice consent, Art. 49(1)(a), before the first recording to that provider, with the risks named in the dialog; the server refuses a phrase without it (403 `TRANSFER_CONSENT_REQUIRED`, purpose voice) and the client asks before the microphone opens; the chat consent never covers voice; withdraw on Privacy & consent or by deleting the key; DeepSeek and Qwen are used only when the user picks them (no "Automatic" since BES-629); no audio stored by Besidka | built | Medium (the derogation's known weak point for repeated transfers, as for chats, item 28) |
| 124 | After the model reads the user's memory, project knowledge, past chats or a connector in a message, it puts some of that data into a web search query sent to Brave, Exa or the model provider's search, possibly steered by text from a page or file it read (BES-630) | Medium | Medium | A per-user setting "Search after reading your data" in Chat tool permissions: Needs approval by default (the card shows the exact query before a Brave or Exa search runs; the provider's own search stays off after such a read), Always allow only by the user's choice with a warning line, Blocked keeps the earlier refusal; after a Google read the search is always refused; outside Always allow the provider's own search is taken out of every later step on every route (on Anthropic an earlier search of the same request is kept only as a text note of its query and result links; the OpenRouter web plugin is switched off per step); Brave and Exa get only the query on the user's own key, the same recipients as any search (rows 22 and 87); with the `tool-approvals` flag or the Labs opt-in off there is no guard on a web search after a private read, as before BES-630 (residual risk for users without that opt-in) | built | Low (Needs approval), Medium (Always allow, user's choice) |
| 125 | A user builds a dossier on a private person with custom deep research | Low | High | The prompts of the plan, the notes and the report forbid collecting personal details about private individuals; the Terms forbid such research without a lawful reason, next to the stalking and doxxing ban; no input from memory or past chats; the notes serve one run only; no profiles of people named in sources. The report itself is a normal chat message and can feed memory when the user turned that on | built | Medium, a model can ignore its instructions |
| 126 | Special-category or other personal data of third parties in web pages ends up in the notes or the report | Medium | Medium | Page text only in memory of a step; notes in R2 until the run ends; the report is the user's own chat content and is deleted with it; objection and erasure through the Privacy Policy contact for public shares | built | Medium |
| 127 | A web page carries instructions for the model of a run (prompt injection) | Medium | Medium | Closed tool set: search and read only, no write tool, no connector, no memory, no Google data in the run; sources framed as untrusted; optional TypeSafe AI screening of results and pages; only addresses that came from the run's own search results can be read | built | Low |
| 128 | A run spends on the user's keys after the tab is closed | Medium | Medium | Started per run on a card with the estimate and the cap, after one request for clarifying questions; with an unknown price no cap, only limits of searches, page reads and time, and for a search inside the model answer only the time limit is exact; reservation before each call and a reserve for the report; time limit; Cancel ends the spending, Stop still pays for the report; a paid step never runs twice, though the plan, the report and a rate-limited search can send one more request inside their step; a push notification at the end when the user allowed it | built | Low, a provider that reports no cost cannot be counted |
| 129 | The search provider's terms limit storing or sharing its results (Brave, Exa) | Medium | Low | Result text is not stored; the report keeps links and short quotes; the user's own agreement applies, said in the Terms; risk accepted by the owner on 2026-12-24 without waiting for the providers' written answers | built | Medium, accepted |
| 130 | The internal step route is called by someone else, or a D1 restore revives a finished run | Low | Medium | Random token per run, only its hash stored; the route checks the job's state and step; a lost run ends after one hour; the evidence prefix is swept | built | Low |
| 131 | The open microphone of a voice chat picks up bystanders' voices and words for the whole call and sends them to the voice provider without their knowledge (BES-702) | Medium | Medium | A start only by the user after a first-use notice; a visible state and a mute button; an end after silence, after 30 minutes, on leaving the chat and in the background; nothing stored by Besidka as sound; the Terms duty and the Privacy Policy paragraph | built | Medium, the user controls the room |
| 132 | A voice chat gives the voice provider text of a chat with another provider, which the user may not expect (BES-702) | Medium | Medium | The first-use notice names it, and the server refuses a call without it; only text parts of the last messages and the answers during the call, no files, tool results or memory; the Google data recipient check; the user's own key of a provider they picked | built | Low to medium |
| 133 | A suggestion in a shared Google Doc shows other people something the user did not mean to show them: a mistake of the model, text of the chat (a mail, memory, another file), or text that a prompt injection placed there (BES-554, pre-check rows 13, 14 and 18) | Medium | Medium | A tool of its own (`google__docs_suggest_shared`), so an earlier choice of Always allow for the user's own Docs never reaches a shared one; every call asks, Allow once only, on both clients, and a stored "allow" reads as asking; the card shows the full old and new text and warns that other people will see it; suggestions only (`writeMode: SUGGEST`), never a direct change or a replace; new text with invisible or direction-changing characters (Unicode tags, variation selectors, fillers) is refused before the card appears, so text cannot be hidden from the card that way; only a file the user picked, checked live in Drive (not in the trash, comment or edit access); at most 20 changes a call; the owner or an editor can reject each suggestion; no document text in results or logs | built | Medium: the user can approve without reading, people with access may see a suggestion before it is rejected, and Google may email the owner |
| 134 | A tool changes or sends something while the user does not watch (BES-418) | Medium | Medium | Only tools that the user set to run without asking; every other call ends the run and waits for the user; off until the user turns it on; Stop from every device; the chat shows every call; a call that was cut is marked as unknown and is not repeated by the server | built | Low to medium |
| 135 | A task spends more on the user's key than they expect after they left (BES-418) | Medium | Low | A cost limit for each task ($2 at the start), at most 10 rounds, 3 rounds without a known price, 3 tasks at a time, a push at the end; the limit is checked between steps, and the text of the setting says that the cost can be a little higher | built | Low |
| 136 | The internal step route is called by someone else, runs for the wrong user, or a D1 restore revives a run (BES-418) | Low | High | Random token per run, only its hash stored; the user comes from the stored row; the route checks the state and claims each round once; the same 404 for every refusal; the restore runbook ends active runs; a sweep settles lost runs after 20 minutes | built | Low |
| 137 | Read aloud gives the provider of the voice the text of a reply that another provider wrote, which the user may not expect (BES-704) | Low | Medium | The first-use notice names the recipient and the server refuses a request without it; only the reply the user chose, no other message, file, tool result or memory; the Google data recipient check; a free voice of the device that sends nothing | built | Low |
| 138 | An employer watches how each person works through the usage figures or the monitoring export (BES-765, BES-849) | Medium | Medium | Months and totals in the app, no text, title or time of day; the export names each request with its time, and the page of the organization names its host to every member; both are told before a person joins; the Terms bind owners and admins to employment and data protection law | built | Medium (the organization decides how it uses them) |
| 139 | A person expects private chats to be readable by nobody, and an owner or admin reads them | Low | High | No route returns them; the membership and the author are part of each query; an owner can delete what a former member left but never open it; the contract excludes such an instruction | built | Low |
| 140 | Whoever runs the identity provider of a company signs in as a member and reaches the personal space (BES-767) | Low | High | An existing account is never linked by itself; the person connects it signed in; the pages and the Privacy Policy warn first; the link ends when the person leaves; the Terms forbid the use | built | Medium |
| 141 | A person cannot take back a file, note or memory entry that they put into a shared project (BES-818, 823, 824) | Medium | Medium | A confirmation before a project with files is shared; the join pages, the Privacy Policy and the Terms say that it stays; the name goes with the account; people with "Can edit" can delete it | built | Low to medium |
| 142 | One account for everyone shows members more than they may see in a service, or a member's chats feed it without their consent (BES-822) | Medium | Medium | An owner or admin agrees for the organization after a text that asks them to tell people; the connector shows whose account it uses; each member can turn it off; the Terms ask for no more access than everybody may have | built | Medium |
| 143 | The organization does not inform its members or has no basis for its processing | Medium | Medium | The join pages list what it sees and link to the Privacy Policy; the Terms make informing people a duty of owners and admins; the processor tells the organization when an instruction breaks the law | built | Medium (not in Besidka's hands) |

## 6. Residual risks

These remain after the measures. None is solved by code. Each is disclosed in
the Privacy Policy or should be.

1. **The required consent may be called bundled.** Sending is blocked without
   the explicit consent. The necessity argument is inseparability. A regulator
   could still say a real alternative is missing. The fix is an ephemeral chat
   mode, which is not built. Decision: accept for now.
2. **The classifier can miss things.** It uses fixed rules. It can miss names,
   slang and unusual wording. A miss means special-category data in memory. The
   policy says so, the user can delete entries, and the chat consent names the
   check. Decision: accept.
   The optional TypeSafe AI checks (section 3.7a) are a second, add-only
   signal. They can also miss things, and the injection screening can flag
   legitimate text or miss crafted text (risk 24). Decision: accept.
3. **Criminal-offense data (Art. 10) in chats.** Art. 10 allows such processing
   only under official authority or where the law authorizes it. Consent does
   not cover it. Every free-text chat service carries this. Mitigation is
   after the fact: memory never stores it, and a chat that contains it is
   deleted on request. Decision: accept and disclose.
4. **Repeated transfers to China and Singapore.** DeepSeek stores data in the
   PRC. Besidka calls Moonshot AI and Qwen at Singapore endpoints. There is no
   adequacy decision for either, and Besidka has no contract that could add
   safeguards. The only tool left is explicit consent after informing the user
   of the risks (Art. 49(1)(a)), which is built (section 3.8a). The EDPB consent
   guidelines record the view that consent is inappropriate for transfers that
   happen on an ongoing basis, and per-message chat traffic is ongoing. A
   commentator reads the GDPR differently. This was not re-verified, because the
   EDPB guidelines on Art. 49 could not be fetched. The stronger options are to
   block these providers for EEA users or remove them. Owner decision,
   2026-10-26: keep the providers and rely on the per-user consent. Decision:
   accept and disclose; revisit if a supervisory authority or counsel
   objects.
5. **DPF status of the US providers, checked 2026-10-26.** The official list
   (dataprivacyframework.gov, read through the participants endpoint the page
   uses) shows Google LLC (participant 5780), Vercel Inc. (6847) and
   Cloudflare, Inc. (5666) as active under the EU-US DPF. Cloudflare's status
   text is "Active - Re-certification under Review". It shows no row, active or
   inactive, for Anthropic, OpenAI (OpenAI OpCo, LLC and OpenAI Ireland Ltd),
   xAI (X.AI, xAI and SpaceX names; X Corp. is a different company) or
   OpenRouter. For those four the Privacy Policy relies on the mechanism each
   publishes, the Standard Contractual Clauses under its own terms; OpenRouter
   has no public DPA, so it is cited per its privacy policy. Besidka itself has
   no contract with them (bring your own key), so whether the Transfers section
   describes Besidka's own transfers or the user's provider relationships is
   a counsel question. The list changes daily, a differently named parent or a
   later certification would be missed, and the xAI pages were tagged "previous
   version". Owner action: re-check periodically, and update the policy if a
   status changes. Searched again on 2026-11-11 through the same endpoint:
   Google LLC (5780) and Cloudflare, Inc. (5666) are active, and there is
   still no entry for Anthropic or OpenAI under the names searched.
6. **Project knowledge is outside the gate.** Files the user uploads are not
   classified. Sensitive data in them is covered only by the chat consent.
7. **Production's earlier project memory.** Summaries written before any
   consent existed may hold special-category data. Decision: leave, or redact
   on first refresh. The memory release's legacy pass removes never-store items
   but not sensitive topics from that text.
8. **Joint controllership for the sending step.** A regulator could treat
   Besidka and the provider as joint controllers for the transmission. The
   argument is weak, because the user picks the provider, but it is untested.
   Besidka could not get Art. 26 arrangements from the providers.
9. **Consent records are deleted with the account.** That means no proof after
   deletion. Accepted for simplicity.
10. **TypeSafe AI checks and the consent wording.** The consent text names
    recipients by category (the AI providers whose keys the user adds, for
    chats, project memory and memory). Whether screening third-party web
    results and project files, and sending whole transcripts for the
    pre-filter, still fit that wording is an open owner and counsel question
    (`docs/legal/memory-legal-changes-draft.md`). Decision: ship, keep every
    check switchable, revisit with counsel.

11. **Published shares cannot be recalled.** Even with every extra off by
    default (risk row 25), a share is readable by anyone with the link, and
    copies, caches and archives outlive a revocation. Disclosed in the Terms
    and the Privacy Policy. Nothing more can be done in code.

12. **Chapter V for connected AI apps is unsettled.** Under EDPB Guidelines
    05/2021 a transfer needs an exporter that is subject to the GDPR and
    discloses personal data to an importer in a third country. Here the
    importer is a client the user chose. The client, not Besidka, initiates the
    call, and Besidka cannot name the client's country, so it cannot name a
    safeguard. Against that, Besidka's server does transmit the data, and the
    Art. 30 record already treats Besidka as the exporter for provider sends
    that the user directs. The Privacy Policy therefore does not claim that
    no transfer rule applies. It says the user directs the disclosure, that
    Besidka has no safeguard to offer, and that the approval, after the stated
    warning, is also meant as explicit consent under Art. 49(1)(a). The EDPB
    view on consent for ongoing transfers (item 4) applies here too, and the
    country is not even known. Decision: accept and disclose; ask counsel.
13. **Art. 6(1)(b) for an optional connection.** The connection is an optional
    feature, and the EDPB reads "necessary for the contract" narrowly (EDPB
    Guidelines 2/2019). The position taken is that connecting an app is
    something the user asks for as part of the service Besidka offers, so the
    disclosure is performance of that contract. A regulator could say the
    safer basis is consent, Art. 6(1)(a). The approval screen is built to meet
    the Art. 7 standard in any case: specific per client and per scope,
    unticked write scopes, a clear record, and withdrawal by disconnecting.
    Art. 9(2)(a) consent is given on that screen and is a separate record from
    the gate (`docs/legal.md`). Decision: ship on 6(1)(b), keep the screen
    consent-grade, ask counsel.
14. **A client cannot be made to erase.** What a client already read stays with
    the client and its maker, outside Besidka's reach. Disclosed in the
    Privacy Policy. Nothing can be done in code.
15. **Open dynamic client registration.** The interface accepts registrations
    without an account, which is what the MCP clients in common use expect.
    A name can be faked (risk row 30). Mitigation is a warning on the screen,
    limits and the ability to disable a client, not verification of the client.
    Decision: accept.

16. **Bucketing is not profiling.** Section 3.12 treats a salted hash of the
    user id as a random assignment that evaluates no personal aspect (WP251
    rev.01), so it is not profiling. If an authority read Art. 4(4) more
    broadly, the practical position would not change: the basis is
    legitimate interests, the objection switch exists and there is no Art. 22
    effect. Decision: accept.
17. **Material notice for rollouts.** Staged rollout could be read as part of
    running the service rather than a new purpose. The project rule says to
    treat it as material when unsure, so rollouts wait for the 30-day notice.
    Decision: accept the delay.
18. **TOTP enrollment, not a per-session challenge.** An admin who signs in
    with a passkey or OAuth is not asked for the TOTP code (risk row 38).
    Stronger than the law requires, weaker than a step-up check. Decision:
    accept for v1; revisit if a second admin is ever added.
19. **Expired grants are kept.** A grant past its end date stops applying
    but its row, with the free-text reason, stays until it is revoked or the
    account is deleted. It keeps the admin's view of who had what, and the
    reason is short and written without names. Art. 5(1)(e) would favor
    deleting it; the change is already in the audit log for 12 months.
    Decision: accept for v1; a sweep that deletes expired grants is a
    follow-up candidate.
20. **The account consent does not name artifacts (closed, BES-740).** The
    Art. 9(2)(a) consent `2026-11-a` names "chats, projects and files".
    Artifacts the model builds in a chat are read as covered, because they are
    made from that chat; that is a judgment call. Saved progress and AI
    requests are not covered by any reading, so since 2026-12-26 each has a
    separate first-use consent with a text that names it (option C of the
    pre-check, owner item 2). `CURRENT_CONSENT_VERSION` was not bumped.
21. **A frame may still send data out (risk 51).** The `frame-src` header
    blocks self-navigation in the engines tested (Chromium, WebKit); in other
    browsers, or on a page that misses the header, the tripwire limits a
    malicious artifact to one request, not zero. Decision: accept, disclose
    plainly (Privacy Policy "Where artifacts run", the banner line), and
    never claim that the frame cannot send data out.
22. **Same Cloudflare account for public artifacts (risk 54).** An abuse
    report against an artifact link can reach the account that runs the whole
    service. Decision (owner, 2026-11-08, confirmed on 2026-12-25): accept for
    admins and grants with the kill switch; separate before wider sharing
    (BES-743).
23. **The DSA and TCO may apply after all.** The argument that Besidka is not
    "normally provided for remuneration" (`compliance-review-2026-10.md`,
    section 3.1) is untested, and public artifact links make Besidka look more
    like a hosting service that disseminates to the public. The notice process,
    statements of reasons, Art. 18 path, one-hour removal and six-month
    preservation are therefore built as if both applied. Decision: accept the
    argument, follow the rules.

**Overall.** With the consent gate, the transfer notice and consent, and the
removal of the ungated background refresh in place (all built in this release),
the residual risk is medium. It is not high enough for prior consultation under
Art. 36. Without them it is high. Review this conclusion if any of them
changes.

**Connected AI apps (2026-10-29, extended 2026-10-30).** Rows 28 to 34 are `built` and in production, row 35 is `planned`, and rows 36 and 37 are `built` on `feat/mcp-ui-parity`. With the measures named there, the overall conclusion stays medium, with
row 34 (the Chapter V question) as the one that stays medium to high and is
accepted and disclosed. If the gate integration (section 3.11) or the
approval-screen consent wording is missing at release, row 34 and the Art. 9
position are high and the release should not ship. Row 36 stays medium
because deletion cannot be undone; it is accepted because every delete power is
a separate, unticked scope and the app asks the user first. If a write scope
ever becomes default-on or a delete tool loses its cap or confirmation, treat
row 36 as high. Review before release, and
again after the first month of real use.

**Feature access (2026-11-08).** Rows 38 to 48. With the measures marked
built, and rows 40, 43 and 48 completed by P0-7 and P0-8, the overall
conclusion stays medium; nothing here raises it. Row 43 is medium until the
opt-in ledger ships, because a restore could revive a withdrawn opt-in; do not
release a spending feature to users before P0-7 is in production.

**Artifacts (2026-11-08, updated 2026-12-26).** Rows 49 to 60. All measures of
section 3.13 are built. The overall conclusion stays medium. Three rows carry it: row 51 (self-navigation, low to medium,
accepted and disclosed; medium if `/a/` ships without `frame-src`), row 54 (one Cloudflare account, medium to
high, accepted only for admins and grants) and row 59 (consent, low with the
separate first-use consents). If `artifacts.share` opens to everyone on the same
account, treat row 54 as high and review this DPIA first. Reviewed on
2026-12-26 for the opening of `artifacts.storage` and `artifacts.llm-bridge`
(BES-740).
24. **Art. 50(2) for documents and for chat text.** Rendered documents are
    read as text (guidelines para 60) and carry one unsigned metadata layer.
    That is probably below what Art. 50(2) expects (the Code of Practice asks
    for two layers; paras 86 and 87 accept metadata alone only in narrow closed
    cases), the same position as for xAI and Qwen images
    (`docs/legal/compliance-review-2026-10.md`, section 3.2). Provider-made
    files may lack a mark, MCP files are channel-only, and the mark is stripped
    by re-saving. This draft does not rely on the Art. 111(4) grace for a new
    output type, because no source says it reaches one. Assistant text in the
    chat has a visible label and no machine-readable mark at all. **Decided
    2026-11-29 (owner delegated, option 1 of 3):** keep image generation for
    every provider and accept the residual risk, for images, documents and chat
    text, with no code change. Verified the same day: no path Besidka controls
    strips a provider mark from AI output, and the Cloudflare zone has Polish,
    Mirage, Image Resizing and WebP off (details in
    `docs/legal/compliance-review-2026-10.md`, section 3.2). The Terms and the
    Privacy Policy already describe this behavior, so there is no legal text
    change and no notice. Besidka's status as a "provider" under Art. 50(2) is a
    conservative reading. Revisit when a provider starts or stops C2PA, Besidka
    gets a signing certificate, a Workers-compatible watermark appears, the
    Commission publishes guidance or an Art. 50(7) code of practice or an
    Art. 40 standard appears, anyone challenges the marking (then switch off
    image generation for xAI, Qwen and gateways first), a provider's
    code-execution PDF or Office file carries C2PA or a signature (`stampPdf`
    and `stampOoxml` would break it), a new path re-encodes AI output, or
    gateway passthrough is verified. A visible "created with AI" line in
    documents is optional (guidelines para 71) and is not planned.
25. **Provider-side retention for code execution is outside Besidka's
    control.** Besidka deletes what it uploads, downloads and creates, but
    Anthropic container data is kept up to 30 days, a deleted Anthropic file
    may persist in active calls, OpenAI abuse logs run up to 30 days, OpenAI
    zero data retention for containers is unverified, Google's sandbox
    retention is not stated, and the network access of the OpenAI and Google
    sandboxes is not stated either (Anthropic documents none). The same holds
    for the Drive files attached to a message when Run code runs in a Google
    chat (BES-519, row 113); the Privacy Policy "Running code" and Google
    sections say so. The Privacy Policy says so for each provider. **Materiality was a judgment call:** this is a
    retention fact users did not have before, near the checklist item "a
    longer retention period", but it is the provider's retention and Besidka
    keeps nothing longer than file retention. The pre-check expected minor; the
    checklist says to treat an unclear case as material and a Terms notice goes
    out anyway, so the Privacy Policy is recorded as material and covered by
    notice `2026-12-code-and-documents`. The provider pages were read on 2026-11-07 and not
    re-read on 2026-11-11.
26. **Terms of Use: the mirror of provider prohibitions (decided 2026-11-11).**
    The owner decided on 2026-11-11 ("Yes, add to Terms") to mirror the
    providers' usage rules for code (Anthropic's Usage Policy from 2026-11-12,
    OpenAI's from 2026-11-20). This is option A of pre-check owner item 1, against the recommendation. The
    Terms now forbid code run or written through Besidka, including with Run
    code, from attacking systems: no malware, no denial of service or
    botnets, no bypassing security controls without authorization, no attacks
    on critical infrastructure. They say that the provider's usage policy
    applies directly to code run on the user's key. In the same change the
    Terms say that documents and code results are not checked by Besidka and
    must be checked by the user, extend the AI-mark paragraph to documents
    (what is written, the model id and no personal details, that it can be
    missing or stripped, how to read it), and state that Anthropic's document
    skills run under the user's own Anthropic agreement and are not licensed
    or distributed by Besidka (no word "proprietary"). New user restrictions
    are material under the WP260 checklist, so notice
    `2026-12-code-and-documents` (Privacy Policy and Terms) is published 2026-11-15, sent
    from 2026-11-15, and takes effect 2026-12-19. No sourced duty makes
    Besidka a flow-down party, so this is a choice, not a requirement. The
    earlier notice effective 2026-12-04 is unchanged.
27. **Validator and renderer residuals.** The PDF scan ignores the
    cross-reference table; an orphan XMP stream reads as marked; cached
    formula values are not written; the Excel round trip of CSV export is open;
    provider-made PDFs are only as safe as `stampDocument`'s rewrite. None of
    these is solved by this record. Decision: accept for the `internal` stage
    and re-assess before a flag reaches `beta`.
28. **Chapter V for connectors, and consent for transfers that repeat.**
    Besidka's server sends each call, so Besidka is the exporter (EDPB
    05/2021, footnote 15 and Example 4; the user's-own-act argument does not
    hold for outbound calls, pre-check Q2). The only tool is an explicit consent
    under Art. 49(1)(a) per connector. The EDPB reads derogations restrictively
    (Guidelines 2/2018) and doubts consent for transfers that repeat, and the
    country is not known, so the screen can name the host but not the country.
    Options in pre-check owner item 1: (a) accept and disclose, as for DeepSeek,
    Moonshot AI, Qwen and connected apps; (b) presets only in v1; (c) block
    connectors for EEA users. Decision: (a), recommended by the pre-check and
    consistent with the 2026-10-26 transfer-consent decision, **owner to
    accept**; counsel question open.
29. **Basis and joint-controller risk.** Art. 6(1)(b) for an optional feature
    carries the same weakness as item 13. Separately, a regulator could treat
    Besidka and the server as joint controllers for the transmission itself
    (CJEU C-40/17, Fashion ID, by analogy), the same weakness as item 8.
    Decision: ship on 6(1)(b) with a consent-grade screen, state the
    independent-controller position in the Privacy Policy, ask counsel.
30. **No injection screening of connector results in v1.** The TypeSafe AI
    screening role covers Brave and Exa results and project files; it is not
    applied to connector results. The approval policy (rows 73 and 86) is the
    measure. Revisit when a connector result can feed a no-approval path.
    That condition is met since 2026-11-20: a tool the user allowed, or a
    read on its label-based default, runs without asking after connector
    results (rows 97 and 99). The revisit is the owner's.
31. **Tool-call log kept 90 days after a connector delete.** The pre-check asks
    the owner to confirm 90 days, kept after delete (alternatives: 12 months or
    delete with the connector). Built as 90 days kept, deleted with the account.
    **Owner to confirm.**
32. **Cross-send grants.** A grant runs its tool in a later message even if an
    earlier message read untrusted text that is still in the history. Accepted
    on the owner's request; stated in the confirmation text (row 86). Since
    2026-11-20 grants also skip these asks inside the same send (row 97).
33. **Materiality and announcement.** Merging the text publishes it: the pages
    are live from the next deploy and content import, before any notice.
    The Privacy Policy and Terms changes for
    connectors are judged **material** under the WP260 checklist (a new
    purpose, a new recipient category in unknown countries, a new transfer, new
    Terms duties): `docs/legal.md`, "2026-11-15 connectors". They are **not**
    announced. No `LEGAL_NOTICES` entry exists for them and the recorded notice
    on the revision record is `2026-11-support-requests` (since the merge of
    `main` on 2026-11-22; before it, `2026-12-code-and-documents`), which
    does not describe connectors. Announcing is the owner's decision, made in
    `/admin/legal`, and the pre-check asks that it not coincide with the active
    `2026-11-legal-notices` banner before 2026-12-18. `CURRENT_CONSENT_VERSION`
    is unchanged; `CONNECTOR_CONSENT_VERSION` is separate. The pre-check
    advised keeping the connectors flag at `internal` until a notice takes
    effect; the flag is `internal` in `shared/utils/features/registry.ts`.
    **Update 2026-11-16 (owner decision):** the Phase 4 legal texts
    (connectors and skills) are updated without notice emails. No
    `LEGAL_NOTICES` entry is added and no consent version is bumped. The
    WP260 result (material, item 36 and `docs/legal.md`) is recorded and not
    acted on. Whether the `connectors` and `skills` flags may leave
    `internal` without a notice is the owner's decision.
34. **Server-written text in every chat through Auto connectors.** Once the
    model opens an Auto connector, its tool names and descriptions reach the
    provider of a chat the user may never have meant to use it in (risk row
    88). The catalog itself carries none, and the off switch wins. **Closed
    2026-12-24 (BES-446, owner decision):** the connector consent now says
    that in Auto mode the AI can use the connector in any chat, and names the
    risks of a server outside the EEA; every connector asks again.
35. **Skill copies outside Besidka's reach.** A failed account purge, or a
    removed Anthropic key, leaves a skill copy in the user's own Anthropic
    workspace; Besidka cannot delete it then and the Privacy Policy tells the
    user to use the Anthropic Console. The upload path is not yet checked
    with a real key (owner key capped until 2026-12-01).
36. **Skills in the Terms of Use, and materiality.** The pre-check's Terms
    items (the right-to-use promise, the disable power with a statement of
    reasons, skills as reportable content, the run-code rules for scripts)
    are written in this batch and are new user duties, so the Terms change is
    material too. The Privacy Policy changes for skills are material under
    WP260 (a new purpose with S-5, new recipients GitHub and the user's
    Anthropic workspace, new retention) and the eighth TypeSafe AI role is a
    new purpose; see `docs/legal.md`, "2026-11-16 Phase 4 legal batch".
37. **Google features and materiality.** The Privacy Policy section "Google
    Drive, Gmail and Calendar" and the Terms section of the same name (G-10,
    2026-11-29) are judged **material** under WP260 (a new data source and
    purposes, Google as a source and as recipient of writes, new stores and
    retention, new duties for own-client users). No `LEGAL_NOTICES` entry is
    added and `CURRENT_CONSENT_VERSION` is unchanged; announcing is the
    owner's decision (`docs/legal.md`, "2026-11-29 Google user data").
38. **Deep research in a flagged chat.** The provider's own research agent
    searches the web with queries it writes from the request; the
    allow-list checks the provider but not those searches (risk 103). In a
    flagged chat it gets no earlier messages (BES-741), only the request and
    the answers, which can still repeat Google content.
    Disclosed in the Privacy Policy. Custom deep research (3.20) does not
    start in such a chat, so the gap concerns only the hosted research
    models and stays open while they are offered.
39. **Third parties' special categories in mail and calendars.** No Art.
    9(2) condition applies; references-only persistence and memory
    exclusion reduce, not remove, it (risk 104). Disclosed openly. The
    Privacy Policy frames Besidka's role on the reading of CJEU C-136/17
    (GC and Others): Besidka does not select, read or analyze such data,
    processes it only at the user's instruction, and its duties apply within
    what it can do, chiefly acting on a request; the right to object (Art.
    21) is named. Counsel question.
43. **Third parties and the Art. 49(1)(a) consent.** For a chat with Google
    data, a connector rests on the user's explicit transfer consent. That
    consent cannot cover other people named in the Google content, and
    Besidka has no other Chapter V tool for them. The Privacy Policy says so
    openly and points users to EU, adequacy or SCC providers. Owner decision
    2026-11-29: Qwen (Singapore) is removed from the Google allow-list (code
    in #1178, `shared/utils/google-data-policy.ts`), so the gap now concerns
    connectors only (behind the egress ask).
40. **Key management for restricted scopes.** The token key is a Worker
    secret, not an HSM or KMS (risk 106). Owner decision 2026-11-28: keep
    it. Revisit if Google's review or a Workers KMS changes the answer.
41. **Public own client.** No Google text permits or forbids a hosted
    service running many users' own clients (pre-check row 1). The owner
    decided on 2026-11-28 that users decide; BES-478 opens it through
    staged access. If Google objects, the kill switch ends it, and Besidka's
    own project may still be at risk (risk 110).
42. **Always allow without screening.** A tool set to Always allow runs
    after text other people wrote, with no prompt and no injection screening
    (risks 102 and 105). Accepted by the owner on 2026-11-28; disclosed in
    the Privacy Policy, the Terms and the warning line.
44. **Voice input and other people.** No consent of the user covers
    bystanders a recording picks up (risk 114). Art. 14(5)(b) and the
    household reading as for connector results and Google content (items 39
    and 43). Accepted and disclosed in the Privacy Policy and the Terms.

45. **Custom deep research and people in sources.** A public page can name
    anyone, and the instruction not to collect details about private persons
    binds a model only as far as it follows it. Run-scoped notes, no page
    text and no profiles reduce the risk; the report is a normal chat message
    and can feed memory when the user turned that on. A shared report can publish such data:
    the user promises a lawful basis when sharing, and a person can write to
    the privacy address. The pre-check advised against public shares of
    reports with quotes; the owner accepted that risk on 2026-12-24.
    Materiality: judged material; no `LEGAL_NOTICES` entry is added and
    `CURRENT_CONSENT_VERSION` is unchanged. A notice is needed
    before the flag leaves `internal` (BES-503); its date and form are the
    owner's decision.

## 7. Consultation

- **Data subjects.** Not consulted. The service has no panel of users. Feedback
  comes through the issue tracker and the privacy email.
- **Counsel.** Not consulted. No budget. The single most useful question for a
  `radca prawny`: is a required explicit-consent box for free-text storage
  acceptable to UODO, given that no alternative is offered? Next: is Art.
  49(1)(a) consent usable for repeated transfers to China and Singapore?
  For connected AI apps (section 3.11): is a user-directed disclosure to an AI
  client of the user's choice a transfer by Besidka under Chapter V at all, or
  only a disclosure by the user; may it rest on Art. 6(1)(b) or does it need
  consent under Art. 6(1)(a); and is an approval screen the right place for
  the Art. 9(2)(a) consent when the existing gate wording names only the
  providers whose keys the user adds. For feature access (section 3.12): is
  Art. 6(1)(f) the right basis for staged rollout, and is an objection
  record rightly kept under Art. 6(1)(c)? For artifacts (section 3.13): is a
  free, non-gainful service a `usługodawca` and so within the Polish DSA and
  TCO penalty rules; who receives a DSA Art. 18 notice in Poland; and does a
  user-published, child-aimed artifact make Besidka a service "directed to
  children"? For connectors (section 3.15): is a per-connector Art. 49(1)(a)
  consent acceptable for ongoing transfers to servers in unknown countries,
  and is Art. 14(5)(b) enough for other people's data that comes back in tool
  results?
- **DPO.** None. Not required for one person with no systematic large-scale
  monitoring.
- **Processors.** Cloudflare and Axiom DPAs. Keep dated copies in a private
  folder (not the public repository).

## 8. Sign-off and review

| Item | Value |
|---|---|
| Prepared by | Engineer draft, 2026-10-26 |
| Approved by | [OWNER NAME], controller |
| Date approved | [DATE] |
| Residual-risk decision | [OWNER: accept the residual risks in section 6, items 1 to 33] |
| Counsel reviewed | No |

**Review this DPIA when:**

- a new memory origin, provider or gateway is added, or a provider endpoint
  region changes;
- code execution is offered for another provider or any gateway (section
  3.14);
- a connector preset or a provider-run connector path (C-11) is added, the
  consent screen text changes, or the `connectors` flag moves past `internal`
  (section 3.15);
- the consent text, version or flow changes;
- the classifier categories or the never-store list change;
- the retention rules, storage locations or processors change;
- a complaint, breach or authority request touches this processing (the breach
  procedure is `docs/legal/breach-runbook.md`);
- any other material change to the processing.

Otherwise review at least every 12 months. Keep the previous version in git
history.

### Open placeholders

This list covers this DPIA and `docs/legal/art30-record.md`.

- **[OWNER NAME], [DATE] and the residual-risk decision** in the sign-off table
  above, and the controller name in the Art. 30 record.
- **Axiom.** Confirm that Axiom's DPA is accepted on the plan in use. The
  retention of all three datasets is 30 days (read on 2026-11-08, Art. 30
  record, row 15). That retention
  also bounds the consent history: the database keeps only the latest grant
  and withdrawal, and every earlier grant, withdrawal and transfer consent is
  provable only from the Axiom `legalConsent` events.
- **Brave and Exa DPF status.** Not part of the 2026-10-26 check. The Art. 30
  record still marks them **[U]** and the Privacy Policy states no transfer
  mechanism for them. To check, use the same approach as for the other US
  providers: `https://www.dataprivacyframework.gov/list` is a single-page app
  that reads the participants endpoint `https://dpfapi.azurewebsites.net/api/participants`.
  Fetch that export, and search both the organization names and the covered
  entity names, active and inactive rows, for the legal entity named in Brave's
  and Exa's own privacy policy or terms. If one is active, note its
  participant id and the "EU-U.S. Data Privacy Framework" status. If neither
  is listed, read the provider's privacy policy or DPA for its stated
  mechanism (usually SCCs) and cite that. Record the check date here and in
  the Art. 30 record, not on the public page, and update the Privacy Policy's
  "Transfers outside the EU" section with the mechanism only.
- **The controller's AI client for `admin:features`.** Before the first
  production use (P0-8), name the client and record its country, its terms
  for the plan in use and the transfer safeguard (Art. 30 record, section
  6.4; risk row 48), and add it to the Privacy Policy with its own
  material notice.
- **xAI.** Its documents read on 2026-10-26 were tagged "previous version", so
  re-read the current DPA and confirm the entity name (SpaceXAI LLC) and SCCs.

## 9. Sources

Primary text and guidance:

- GDPR (Regulation (EU) 2016/679), Arts. 4(4), 6, 7, 9, 10, 13, 22, 25, 26, 30,
  32, 35, 36, 49 and Recital 18:
  https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679
- Komunikat Prezesa UODO z 17 czerwca 2019 r. (M.P. 2019 poz. 666), the list of
  processing that requires a DPIA:
  https://eli.gov.pl/api/acts/MP/2019/666/text/O/M20190666.pdf
- WP29, Guidelines on DPIA (WP248 rev.01), endorsed by the EDPB:
  https://ec.europa.eu/newsroom/article29/items/611236
- WP29, Guidelines on automated decision-making and profiling (WP251 rev.01):
  https://ec.europa.eu/newsroom/article29/items/612053
- EDPB, Guidelines 05/2020 on consent under Regulation 2016/679:
  https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf
- EDPB, Report of the work undertaken by the ChatGPT Taskforce (23 May 2024):
  https://www.edpb.europa.eu/system/files/2024-05/edpb_20240523_report_chatgpt_taskforce_en.pdf
- EDPB, Guidelines 2/2019 on the processing under Art. 6(1)(b) in the context of
  the provision of online services (the narrow reading of "necessary for the
  contract"; not re-read when this was drafted).
- RFC 7591 (OAuth 2.0 Dynamic Client Registration) and the OAuth 2.1 draft
  (PKCE, rotating refresh tokens); not re-read when this was drafted.
- EDPB, Guidelines 05/2021 on the interplay between Art. 3 and Chapter V:
  https://edpb.europa.eu/system/files/2023-02/edpb_guidelines_05-2021_interplay_between_the_application_of_art3-chapter_v_of_the_gdpr_v2_en_0.pdf
- Court of Justice, Meta Platforms and Others v Bundeskartellamt, C-252/21:
  https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62021CJ0252
- Court of Justice, GC and Others v CNIL, C-136/17 (operator duties scale with
  its responsibilities, powers and capabilities):
  https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62017CJ0136
- Data Privacy Framework list (checked 2026-10-26):
  https://www.dataprivacyframework.gov/list
- Gemini API Additional Terms of Service: https://ai.google.dev/gemini-api/terms
- OpenAI Data Processing Addendum: https://openai.com/policies/data-processing-addendum/

Not re-read when this was drafted, so check before relying on the detail: the
two Court of Justice judgments (paragraph numbers in particular), WP248 and
WP251 (taken from earlier research). The EDPB guidelines on Art. 49
derogations (2/2018) were unreadable on 2026-10-26 and were read on
2026-11-08 (pp. 4, 5, 7 and 8) for `docs/legal/prechecks/connectors.md`. The DPF
list was read on 2026-10-26.

Repository documents:

- "Legal pages: what to change now" research note, 2026-10-26 (working copy
  `legal-changes-now.md`, not in the repository): the P0 to P2 list, the
  consent gate copy, the residual list.
- `docs/memory-architecture.md`: sections 3.1 to 3.17 and the decision log.
- `docs/project-knowledge-design.md`: sections 9 and 10.
- `docs/legal-memory-sensitive-data.md`, `docs/legal/memory-legal-changes-draft.md`.
- `docs/legal/prechecks/documents.md` (D-10), `docs/chats/documents-spec-package.md`
  (merged on `main`, PR #833), provider pages read
  on 2026-11-07 (listed in the Art. 30 record, section 8), Commission
  Communication C(2026) 7702 (5.11.2026), DPF list searched on 2026-11-11.
- `docs/legal/prechecks/connectors.md` (C-12), `docs/connectors.md` (as built
  to C-8, the audit prune and BES-395), EDPB Guidelines 2/2018 on Art. 49
  derogations:
  https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_2_2018_derogations_en.pdf
- `docs/mcp-server.md`, `server/db/schemas/oauth.ts` and the Better Auth
  `@better-auth/mcp` and `@better-auth/oauth-provider` packages (flow, token
  lifetimes, the one cookie it sets), read 2026-10-29.
- `docs/legal.md`, `docs/files.md`, `wrangler.jsonc`, `providers/*.ts`,
  `docs/providers/alibaba.md`, `docs/providers/moonshotai.md`,
  `docs/providers/deepseek.md`.
