# Documentation index

One entry per document: what it covers, the decisions it records and when to
read it. It is long, so search it instead of reading it whole:

```bash
grep -n -i 'voice' docs/README.md
```

Add an entry here in the same change that adds a document.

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
  entry points (Help page form, the sidebar "⋯" card, the search popup, the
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
  protocol, VAPID key management/rotation, subscription lifecycle, no push to
  a device in use (presence reports), service worker behavior, platform quirks
  (iOS/desktop), delivery troubleshooting
- `docs/chats/shared-pwa-handoff.md` - Opening shared chats inside the
  installed PWA (push handoff + cold-start tap navigation)
- `docs/chats/shared-chat-parts.md` - Which message parts a visitor of a
  shared chat gets: the list of public part types, the provider notes that are
  taken off, what the switch for message details adds (BES-854)
- `docs/chats/background-tasks.md` - Tasks with connectors or tools that go on
  after the tab or the app is closed (BES-418, flag
  `tool-approvals.background`): how a reply is handed over, the 18-second
  deadline, the cost limit, approvals and pushes, why a step never runs twice,
  Stop from another device, the sweep, what is needed before it opens to users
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
- `docs/chats/voice-chat.md` - Two-way voice chat (BES-702, flag
  `voice-chat`, released with a Labs opt-in): the live voice layer over the chat model from the
  picker, the `voice_calls` table and the one-open-call lock, the start,
  usage, end and turns routes and their check order, what goes to the voice
  provider, the female and male voice setting per provider, seconds and cost,
  cleanup, voice chats on dictation and read aloud for keys without a live
  voice model (BES-704), and what is not built yet
- `docs/chats/split-answers.md` - Why Claude cuts an answer with web search into
  many text parts, `joinSplitAnswerText` that puts them back together, what
  keeps two texts apart, and who must call it (BES-851)
- `docs/chats/read-aloud.md` - Read aloud (text to speech for a reply,
  BES-704, flag `read-aloud`): the voice of the device or a provider
  voice on the user's key, the catalog of 8 routes and why no OpenAI `tts-1`
  model is in it, how a reply is cut into parts, the speech route and its check
  order, OpenAI over a Realtime socket, playback and its iOS unlock, cost on
  the message, and what is not built
- `docs/chats/context-panel.md` - The chat context panel: the Chat button that
  takes the place of Home on owned and shared chat pages, with an outputs
  badge, Branch, Share, memory exclusion and Send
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
- `docs/ui/bubble-spacing.md` - The owner rule for the space inside every chat
  bubble: 16 px to each edge and 24 px between any two blocks, set by the bubble
  (`bubble-blocks`) and not by the blocks, how a block names its empty line or
  row height, tap rows (`chat-row`), and the spec that measures combinations
- `docs/ui/remove-vs-delete.md` - The owner rule for the words Remove
  (recoverable) and Delete (irreversible) in labels, tooltips, function and
  tool names, and `UiCountdownButton`, the 5-second countdown confirm button
  with cancel on the same focused button that every Remove or Delete button
  uses instead of a confirmation dialog
- `docs/ui/dropdown-menus.md` - Small `<details class="dropdown">` menus:
  how they close with a pointer and a keyboard (`useDropdownKeyboard()`),
  where they open, and why to check them in full Chrome.
- `docs/ui/tooltips.md` - Hints: `v-tooltip` (one shared daisyUI tooltip in
  the top layer, so modals and overflow containers never clip or cover it,
  flip and viewport shift, `data-tooltip` for tests, `aria-description`), when
  `UiButton` or the CSS `tooltip` class is enough, the dark-theme tooltip color
  in modals, and why the native `title` attribute is never used for a hint
- `docs/ui/early-input.md` - Text entered into a form before hydration: why
  Vue drops it, the `v-early-input` directive that keeps it in `UiFormInput`,
  `UiFormCheckbox` and `UiFormOtp`, and why an early two-factor code waits for
  the button
- `docs/ui/sidebar-and-search.md` - The sidebar, its two cards (user menu and
  ⋯) and the search popup: why the sidebar is always symmetric, what stands
  where, how a page or an action is found by name, where to add a new page
  (BES-869)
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
- `docs/documents.md` - Documents overview (Phase 2, BES-298): how a PDF,
  DOCX, PPTX or XLSX is made, what replaced DOC-001 to DOC-005, the rules to
  keep, and links to the three detailed documents below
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
  assets with `cache: 'reload'`, toasts below the legal banner, the KV
  archive that keeps the chunks of every production build for 30 days
  (BES-606), why Speed Brain is off (BES-510), and the check after a change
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
- `docs/custom-research.md` - Custom deep research on any model with the
  user's Brave or Exa key (BES-227): job columns, the step rows that stop
  double spending, limits for 60, 120 and 200 sources, the cost estimate, the
  steps of a run, its cost share for each segment, sources and quotes, export
  of a report to Word, PDF or an artifact (BES-274), the web search of the
  model's own provider for users without a search key (BES-714, BES-725), the log event of each ended run and
  its Axiom dashboard (BES-718)
- `docs/research-orchestrator.md` - The `besidka-research` Worker (BES-245): a
  Cloudflare Workflow that keeps a custom deep research run going after the
  tab closes, why it holds no research logic, one attempt for steps that spend
  money, the per-job token instead of HMAC, allowed origins, retention, deploy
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
  rule for adding a new prefix, why `thesvg` stays excluded, why every
  interface icon is in the client bundle through a source scan and its chunk is
  preloaded (BES-833, with measurements), the local
  `google-brand` custom collection (Google's official 2026 Drive, Docs, Sheets,
  Slides, Gmail and Calendar SVGs: source URLs, SHA-256 list, the one added `viewBox`, why the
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
  (dynamic OG images, `nuxt-schema-org`, `/uk`, sitemap `lastmod`;
  `llms.txt` moved out, it now ships), the separate sitemap of opted-in shared
  chats, the off-page checklist, and the SWR/buildId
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
  KV), and how sign-in credentials stay out of request logs (evlog
  redaction, `redact_query_string`, `Referrer-Policy`, the reset link), and
  the Axiom monitors that alert the owner (sign-in, stopped logs, 5xx, cron)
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
- `docs/providers/keys.md` - Which saved key a request uses (BES-758): the one
  resolver in `server/utils/keys/resolver.ts`, the scope (user and space), the
  kinds of keys, what it refuses, the files that may still touch the `keys`
  table and the test that guards the list, and how to add a provider or a
  space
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
  saved artifact, consent for saved progress), the offer to save progress, the owner
  resolver, the four routes (reset is `DELETE storage`, not `reset.post`),
  limits (64 keys, 100 KB, 32 KB per value, key pattern, 120 writes/min),
  the per-artifact write queue and error-code mapping, Reset saved progress,
  and the hourly non-owner purge (30 days after the last share ended,
  takedown, deleted artifact)
- `docs/artifacts/llm-bridge.md` - The artifact LLM bridge (A-6):
  `window.besidka.complete(prompt, { system, maxOutputTokens })` on the
  viewer's own direct provider key or a gateway they pick, who gets it
  (signed in, flag plus Labs opt-in, own chat), the first-use consent, the confirmation modal (full prompt and system text,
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
- `docs/stable-version-plan.md` - What comes before the first stable version
  (Linear P-BES-5, owner order of 2026-12-26): organizations with shared keys,
  roles, spaces, email domain and single sign-on; site keys and default models;
  color themes;
  self-hosting through Nuxt
  host layers (Cloudflare, Docker on a VPS or Coolify, Vercel, AWS), why SQLite
  and Turso instead of Postgres, features left out of the build, the installer,
  a clean install without the files of other hosts, updates, one version for
  everything; docs on Docus and the blog; the security audit after each stage
  (pinned skill, scope, where findings go); and the results of two proofs of
  concept (without Cloudflare, and from an npm package in an empty folder)
- `docs/site-keys-and-default-models.md` - The site admin picks the default model
  per task (BES-797, BES-798, built) and saves provider keys of the site
  (BES-799, built), which pay last and only for an open offer (BES-800, built, for
  admins only). Offers with models and dates, and the free model that becomes the
  default (BES-801, built), and the plan (BES-802 to BES-809, BES-863) for
  tools, limits and more services; who pays, dates and banner, spending limits, protection from many accounts, why the defaults need no extra request,
  the terms of credit programs and providers
- `docs/color-themes.md` - Color themes for people and organizations (BES-835 to
  BES-841, in progress): the color tokens and the test against fixed colors, the
  fourteen ready-made themes and the colors left out, every place that had a
  hardcoded color, the test of runtime colors on a production build, contrast,
  chart colors, first paint without a flash, only light or only dark in an
  organization, the hourly Axiom count of the themes in use
- `docs/agentic-capabilities-roadmap.md` - The Agentic capabilities program
  (Linear P-BES-3), the repo source of truth that the Linear roadmap document
  mirrors: phases 0 to 7 with a status table every merged ticket updates
  (0 foundation, 1 artifacts, 2 documents and code execution, 3a connectors,
  3b Google, 3c skills, 4 custom research, 5 voice; 6 scheduled routines and
  7 browser agent postponed until the first stable version; computer use
  deferred), the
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
- `docs/organizations.md` - Organizations (BES-759 to 767): spaces (which space
  a request works in, the filters every query needs, what a former member
  leaves), the switches for features and the list of models, the site
  admin page (seats, blocked features, suspension, who can create one), what the
  keys cost per member and model with the monthly limits (`key_usage_daily`), the
  telemetry to the organization's own monitoring service (OTLP, what is sent), the
  starting model of a space, the two flags, the tables
  without foreign keys, what each role may do, two-factor authentication and
  the fresh code for owners and admins, the guard in front of the Better Auth
  organization plugin (a new endpoint stays closed), invitations that end with
  the rights of the person who sent them, invitation emails and their limits,
  joining by work email (DNS record, approval or at once, who cannot come back),
  the pages of the organization area, the logo, company sign-in through an
  identity provider with OpenID Connect (who gets in, why accounts are not
  linked by themselves), account deletion, the rules for connectors (list,
  blocked hosts, chosen people, tools), and how a member signs in to a connector
  of the organization with their own account (who holds the token, when it is
  revoked and deleted), and the organization's own Slack or GitHub app (client
  ID and secret, where the secret goes, what ends the sign-ins)
- `docs/organization-connectors-and-projects.md` - Plan (BES-817 to BES-832, only
  BES-817, BES-818, BES-820 to BES-822 and BES-827 are built): connectors that organization admins allow, block and set up once, own
  accounts or one shared service account, requests with a waiting list, Google,
  Slack, GitHub, Atlassian and self-hosted servers in an organization; shared
  projects with roles, files, two kinds of memory, and sharing chats, documents
  and artifacts with colleagues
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
  `{ continue }` body, 10 rounds per message; in the background see
  `docs/chats/background-tasks.md`); section 7.12 for the owner decision of 2026-11-20: the user's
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
  `chernenko-chat` and the preview project `besidka-preview-sign-in`
  (redirect URI forms; Picker key referrers), the data rule (allow-list,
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
  tools, its entry points; BES-556: the Documents and artifacts group and
  its modes) with the memory write lock that asks for approval instead of a
  403 and shares one classifier with the approval taint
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
  release (nuxt-studio, vue-router, evlog, vitest, stylistic,
  nuxt-email-renderer, @vite-pwa/nuxt, typescript, @types/node): the
  version held, the version blocked, the concrete error or upstream issue, what
  unblocks each, the matching `ignore` entries in `.github/dependabot.yml`,
  the rule to remove the ignore entry in the same PR that does the upgrade, the
  security overrides in `pnpm-workspace.yaml`, and the open Snyk findings with
  the reason each one stays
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
