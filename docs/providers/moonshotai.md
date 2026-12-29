# Moonshot AI

Part of the direct-providers documentation set — see
[`general.md`](./general.md) for the cross-cutting architecture and shared
patterns this file builds on.

## Curated models

Moonshot AI (6 models): `kimi-k3.2-flash` (default/first-listed),
`kimi-k3.1-pro`, `kimi-k3`, and the legacy `kimi-k2.6`, `kimi-k2.7-code`, `kimi-k2.7-code-highspeed`. The `moonshot-v1-*` classic
line is deliberately not curated — Moonshot is sunsetting it. `kimi-k2.5`
(originally the product owner's explicit pick) was removed after real users
hit "Not found the model kimi-k2.5 or Permission denied" in the live app —
Moonshot has an active sunset notice for it on their platform. **Only the
K3 models get a level control**; the rest are split by what Moonshot
documents. `kimi-k2.7-code` and `kimi-k2.7-code-highspeed` are
curated with `reasoningAlwaysOn: true`, not a toggle: models.dev reports an
empty `reasoning_options: []` for both, and Moonshot's docs give them no
`reasoning_effort` and a `thinking.type` that only accepts `"enabled"`, so
reasoning is always on with zero adjustable options. Sending
`providerOptions.moonshotai.thinking = { type: 'disabled' }` to a model with
no usable `thinking` parameter would be a live-key failure mode nothing in CI
can catch. `kimi-k2.6` is the only Moonshot model whose `thinking` is a real
enabled/disabled switch (models.dev `[{"type":"toggle"}]`), so it stays
curated with `reasoning: { mode: 'toggle' }`. **`kimi-k3` is curated with
`reasoning: { mode: 'levels', levels: ['low', 'high'], cannotDisable: true }`**
(see "Kimi K3 reasoning levels" below). Both new
code-focused models are ordinary singleton families
(`kimi-k{v}-code`, `kimi-k{v}-code-highspeed`) and don't interact with the
ordering question below. All of them declare `tools: ['web_search']` — see
"Web search" below.

- **Legacy since 2026-12-18: `kimi-k2.6`, `kimi-k2.7-code` and
  `kimi-k2.7-code-highspeed`.** Kimi's model list says all three are "No
  longer available to newly registered users; users registered before
  November 1 can continue using it", with deprecation "expected in late
  December 2026" (https://platform.kimi.ai/docs/models). They are curated
  as `status: 'deprecated'` with `retiredAt: '2026-12-31'` (a third-party
  date; Moonshot names no day), so they sit in the legacy picker section
  and a new send asks for another model. No `replacedBy`: Moonshot does
  not route them to a newer model. A saved K2 choice moves to the starter
  model, `kimi-k3.2-flash`, which costs less than K2.6 did.
- **Ordering: `kimi-k3.2-flash` is first.** This app's convention is
  "first-listed is the provider default", a *product* decision, and the
  active Kimi models go from the cheapest up: `kimi-k3.2-flash`
  ($0.30/$1.20), `kimi-k3.1-pro` ($2.00/$10.00), `kimi-k3` ($3.00/$15.00).
  `kimi-k3.1-pro` was first from 2026-12-18 to 2026-12-29, and `kimi-k2.6`
  before that. Main's generic `parseModelFamily` is still not trusted here:
  `tests/unit/providers/ordering.spec.ts`'s newest-first invariant is
  scoped to `anthropic`, `google`, `openai` and `xai` only —
  `moonshotai`, `deepseek` and `qwen` are deliberately excluded. The
  clinching counter-example for why the generic parser can't be trusted
  outside those four providers: run it over Qwen's ids and it produces
  `qwen{v}b :: qwen3-32b(3-32) > qwen3-14b(3-14) > ... > qwen3.6-27b(3.6-27)
  > qwen3.5-27b(3.5-27)` — ranking `qwen3-32b` as *newer* than
  `qwen3.6-27b`, which is simply wrong. A spec built on that parser for
  Qwen would enforce a meaningless order.

Server-side wiring lives in `server/utils/providers/moonshotai.ts`, matching
the existing `use<Provider>()` contract described in
[`general.md`](./general.md#server-side-wiring). **Moonshot needs one
non-obvious guard**: its API rejects a request that sends both a `thinking`
param and an auto-derived `reasoning_effort`. `kimi-k2.6` (toggle) therefore
gets `providerOptions.moonshotai.thinking` set directly and no top-level
`reasoning` option. `kimi-k3` is the opposite: it is driven only by the
top-level `reasoning` option and never receives `thinking`. The two
`kimi-k2.7-code` variants send neither field.

**`kimi-k3.1-pro` (added 2026-12-15, BES-621)** has the same shape as `kimi-k3`:
`reasoning: { mode: 'levels', levels: ['low', 'high'], cannotDisable: true }`
and `tools: ['web_search']`. Its quickstart says it "always has thinking mode
enabled" with `reasoning_effort` `low`/`high`/`max` (default `max`), and the
installed `@ai-sdk/moonshotai` lists it with the same `effort` reasoning row
as `kimi-k3`, so no wiring changes. Price $2 / $10 per 1M tokens (cache hit
$0.20), cheaper than `kimi-k3` ($3 / $15). It was the `forProjectMemory` and
starter model until `kimi-k3.2-flash` took both roles. Moonshot
names it the migration target for the K2 series that retires at the end of
December 2026. Its quickstart also says Formula web search "is being
updated and is not recommended for production workflows in the near term";
Besidka uses the same Formula tool for every Kimi model.

## Kimi K3.2 Flash

Added 2026-12-29 (BES-867). Kimi's first Flash model, released in December
2026 (models.dev says 2026-12-22, Moonshot's news post is dated 2026-12-25):
$0.30 / $1.20 per 1M tokens, cache hit $0.006, cache write (5 minutes) at the
input price, one price for the whole 1M-token window
(https://platform.kimi.ai/docs/guide/kimi-k3-2-flash-quickstart). It takes text,
images and video, and needs the same $1 top-up as the other Kimi models. It is
the first-listed, starter and `forProjectMemory` model of the provider.

- **The installed SDK does not list it.** `@ai-sdk/moonshotai` 3.0.111 knows
  `kimi-k3`, `kimi-k3.1-pro` and `kimi-k3.1-pro-highspeed`, and treats any other
  id as a model with unknown reasoning. For such an id `low` and `high` still go
  out as `reasoning_effort`, but `none` would go out as
  `thinking: { type: 'disabled' }`, a field that Moonshot does not support for
  K3 models. Besidka never sends `none` here: `cannotDisable` turns `off` into
  High. `tests/unit/utils/providers/moonshotai.spec.ts` checks the request body.
- **No Medium level.** Moonshot accepts `low`, `medium`, `high`, `xhigh` and
  `max` for this model, but the SDK sends `medium` as `low` and its
  `reasoningEffort` option accepts only `low`, `high` and `max`. Add `medium` to
  `levels` when the SDK can send it.
- **Default High.** Moonshot's default is `max`, and it recommends `high` for
  everyday work because the model tends to overthink at `max`.
- **Web search** uses the same Formula tool as the other Kimi models. The
  quickstart has the same warning as the one of K3.1 Pro: web search "is being
  updated and is not recommended for production workflows in the near term".

## Kimi K3 reasoning levels

**Why K3 was once on/off only — corrected 2026-10-15.** `kimi-k3` was first
curated `reasoningAlwaysOn`, which looked like a models.dev limitation. It
was not: models.dev reports `reasoning_options: [{ type: 'effort', values:
['low', 'high', 'max'] }]` for it. The earlier implementation treated that
shape as "not covered" because this app's scale is `off|low|medium|high` and
K3 has no `medium`, and the installed `@ai-sdk/moonshotai` was also stale at
the time. Moonshot's own docs (verified 2026-10-15): `reasoning_effort` takes
`low`/`high`/`max`, defaults to `max`, reasoning cannot be disabled, and
`thinking` should not be sent.

- **Curation.** `levels: ['low', 'high']` with `cannotDisable: true`, so the
  menu shows Low and High and no Off. The scale stays `off|low|medium|high`
  by owner decision (`max`/`xhigh` target coding and agentic workloads, not
  chat, so High is the cap); see
  [`chat-reasoning.md`](../chat-reasoning.md#reasoning-scale-and-the-round-up-rule).
  With no `defaultLevel` curated, the default is `medium` rounded up, which
  is High.
- **Wire format.** `useMoonshotAi()` passes the level through the top-level
  `reasoning` option. `@ai-sdk/moonshotai@3.0.67` maps it to
  `reasoning_effort` for `kimi-k3` only. Besidka rounds `medium` up to `high`
  before the SDK sees it. A
  Besidka High therefore sends `high`, not Moonshot's own default `max`, so
  K3 answers at a lower effort than the provider default.
- **Not changed.** `kimi-k2.6` stays a toggle (its `thinking` is a plain
  enabled/disabled switch with no discrete levels), and the `kimi-k2.7-code`
  variants stay always-on with no control.

## Package version note

`@ai-sdk/moonshotai@3.x` ships on a lower major than this app's `ai@7`/
`@ai-sdk/provider@4` line — see
[`general.md`](./general.md#package-versions) for the cross-provider version
note this is part of. Reasoning behavior depends on the installed version:
`3.0.67` is the first that maps the top-level `reasoning` option to
`reasoning_effort` for `kimi-k3`, which `server/utils/providers/moonshotai.ts`
relies on. `kimi-k2.6` keeps `reasoning: undefined`.

## Web search — implemented via the Formula API

**Implemented via the Formula API (Wave C-1, verified against current docs
on 2026-08-10).** Round 3/4 documented two web-search surfaces and declined
both — the legacy `$web_search` builtin function (inherently a two-round-trip
flow: the model emits a `$web_search` tool call whose arguments the client
must echo back verbatim as a `role: "tool"` message and Moonshot runs the
search server-side during the follow-up call; and unwireable anyway, since
`@ai-sdk/moonshotai@3.0.30` delegates tool serialization to
`@ai-sdk/openai-compatible`'s `prepareTools`, which hard-codes
`type: "function"` and silently drops provider-defined tools) and the
Formula API official tool `moonshot/web-search:latest` (wireable in
principle, but blocked on the app having no multi-step tool loop). LW1 (the
tool loop, `server/utils/ai/tool-loop.ts`, documented in
[`general.md`](./general.md#multi-step-tool-loop)) shipped in Wave B; this
section records the Formula-API implementation that consumes it — its first
real caller. Note: `platform.moonshot.ai` redirects (301) to
`platform.kimi.ai`, the canonical docs host used below.

- **Mechanics, re-verified against the live doc pages, not just a planning
  snapshot**
  (`https://platform.kimi.ai/docs/guide/use-official-tools`,
  `https://platform.kimi.ai/docs/guide/use-web-search`, both fetched
  2026-08-10): fetch the declaration with
  `GET {MOONSHOT_BASE_URL}/formulas/{FORMULA_URI}/tools`, send it as an
  ordinary `type: "function"` tool on `POST /v1/chat/completions`, and when
  the model calls it, execute with
  `POST {MOONSHOT_BASE_URL}/formulas/{FORMULA_URI}/fibers` using body
  `{"name": <function name>, "arguments": <JSON-string args, unmodified
  from the model's own output>}`. `MOONSHOT_BASE_URL` is
  `https://api.moonshot.ai/v1` (matches `@ai-sdk/moonshotai`'s own default
  base URL) and `FORMULA_URI` is `moonshot/web-search:latest`. Auth on both
  calls is `Authorization: Bearer <the user's own Moonshot API key>` — there
  is no separate "app" credential; BYOK holds here exactly as everywhere
  else.
  - **On the URI form:** an earlier planning draft wrote the declaration
    fetch as `GET /v1/formulas/moonshot%2Fweb-search:latest/tools`
    (URI-encoding the formula's own `/`). Moonshot's own official code
    samples (Python `f"/formulas/{FORMULA_URI}/tools"` and a bash
    `curl ${MOONSHOT_BASE_URL}/formulas/${FORMULA_URI}/tools` with
    `FORMULA_URI="moonshot/web-search:latest"` set literally, unencoded)
    both interpolate the raw string with no `encodeURIComponent`/`%2F`
    anywhere on the page. `server/utils/providers/moonshotai-web-search.ts`
    follows the doc's own literal form: plain string concatenation, no
    encoding.
- **Model support (research question: is this k3-only?).** The
  official-tools page frames Formula-API tools as "Moonshot's recommended
  path" specifically for kimi-k3, but its own worked example says verbatim:
  "The examples on this page use the latest model `kimi-k3` by default. …
  To use another model such as `kimi-k2.6` or `kimi-k2.5`, just replace the
  `model` field — parameter configurations differ across models." Both of
  this app's curated models are named as drop-in replacements in Moonshot's
  own official-tools flow, so both are flipped to `tools: ['web_search']` in
  `providers/moonshotai.ts`. "Parameter configurations differ" refers to
  each model's own reasoning-effort field shape (already handled by this
  provider's existing `getProviderOptions()`), not to Formula-API tool
  eligibility — the tool declaration itself is a standard `type: "function"`
  tool, and nothing in either doc page scopes it to one model.
- **The Anthropic-compatible endpoint is not a backdoor (checked, closed;
  correction 2026-09-16 on the DeepSeek comparison only).** Moonshot does
  expose `POST https://api.moonshot.ai/anthropic/v1/messages` (documented
  for Claude Code integration; see MoonshotAI/Kimi-K2 GitHub issue #129 for
  the community-reconstructed reference). Nothing in Moonshot's own docs
  claims Anthropic-style **server-side** tool types (`web_search_20250305`)
  are accepted there — that conclusion, specific to Moonshot's endpoint, is
  unchanged. The comparison this bullet originally drew to DeepSeek's
  analogous endpoint is corrected: DeepSeek's Anthropic-compatible endpoint
  does **not** support "only custom function tools" — a later research pass
  found it genuinely accepts Anthropic's `web_search_20250305` server-tool
  type as documented DeepSeek functionality (see
  [`deepseek.md`](./deepseek.md#web-search)). That correction doesn't
  change Moonshot's own conclusion, since Moonshot's docs still make no
  equivalent claim for its own endpoint, so this remains schema
  compatibility for Claude Code's client tools here, not a server-search
  backdoor. Rewiring Moonshot onto `@ai-sdk/anthropic` against that endpoint
  on an unverifiable hope would be a regression risk with no documented
  payoff. **Not a path** — recorded so it isn't re-investigated.
- **No forced `toolChoice`.** Unlike this app's OpenAI wiring (which
  forces `toolChoice` onto its provider-executed search tool, safe because
  it never loops), the Moonshot tool is client-executed and
  marked with `withFollowUpTurn()` — forcing `toolChoice` here would
  re-select the same tool on every loop step and the model would never
  produce text. See `server/utils/ai/tool-loop.ts`'s doc comment.
- **The encrypted-output blob — flagged for explicit product-owner
  sign-off, not silently shipped.** Web search is documented as a
  "protected" formula: a successful fiber run reports its result inside
  `context.encrypted_output` (`----MOONSHOT ENCRYPTED BEGIN----…----MOONSHOT
  ENCRYPTED END----`), and the official-tools doc states this "content can
  be passed directly into the tool call" — i.e. it is designed to flow
  through as opaque tool-result content that only Moonshot's own backend
  can interpret; the app is not expected to decrypt or inspect it, and this
  implementation doesn't. `getMoonshotWebSearchTools()`'s `execute()`
  returns the string verbatim, and the multi-step loop's existing part
  persistence (`normalizeAssistantMessagePartsForPersistence` passes
  through every part type other than `tool-generate_image`) stores it in
  `messages.parts` unchanged, same as any other tool result. Moonshot's own
  docs only describe the *immediate* next `/chat/completions` call reusing
  this blob, and that is exactly what the app does: the blob goes back to
  Moonshot only inside the turn that produced it, as the tool result the
  loop's follow-up step carries. **Later turns never resend it.**
  `sanitizeMessagesForModelContext` keeps only `text` and `file` parts of
  earlier messages and drops every `tool-*` part, including this one (see
  [`general.md`](./general.md#multi-step-tool-loop)). **The shared-chat
  path is confirmed clean, not a risk**: `server/api/v1/shared/[slug]/
  index.get.ts`'s `filterPublicParts()` strips every `isToolUIPart` part
  (matching this tool's `tool-web_search` result) from the public JSON
  response before it is ever built, and `stripToolPartsFromBranchedMessage`
  (`server/utils/chats/branch.ts`) does the same when a shared chat is
  branched into another user's own chat — both filter on part *type*, so
  this holds regardless of what the ciphertext actually contains. The real,
  narrower open question is retention only: the blob stays stored in the
  owner's `messages.parts` for as long as the chat exists. Because
  Moonshot's actual encryption scheme (algorithm, key custody,
  ciphertext-reuse safety) is undocumented and unverifiable from outside,
  indefinite storage of the blob has **not** been independently confirmed
  safe as a data-minimization matter — nothing sends it to Moonshot after
  the turn that produced it, but the product owner should explicitly sign
  off on keeping it rather than that being an implicit consequence of
  following the docs. Nothing is decrypted, transformed, or given any
  bespoke DB handling here; it lives in the exact same `messages.parts`
  JSON column every other tool result already uses.
- **No cross-provider resend on a mid-chat model switch.** The app resolves
  the model fresh from each request, but it never replays the stored
  `tool-web_search` part to any provider, same or different, on a later
  turn: the sanitizer drops all `tool-*` parts from history. So an opaque
  Moonshot blob never reaches a backend that never declared the tool, and
  there is no tool-call/result pairing risk from history. The consequence
  is that a later turn, on any provider, sees only the earlier answer text
  and not the search results behind it. Not verified live (no
  provider-switch-after-search scenario has been exercised with real
  keys); the behavior follows from the sanitizer's part whitelist.
- **Billing — still self-contradictory as of 2026-08-10, not resolved
  here.** Two Moonshot doc pages disagree, same as round 3/4 found:
  - `use-official-tools`: "official tools are currently free for a limited
    time; when the tool load reaches capacity limits, temporary rate
    limiting measures may be applied."
  - `use-web-search` + `/docs/pricing/tools`: "In addition to token
    consumption, we also charge a call fee for each web search" —
    specifically "$0.005 for the `$web_search` call" when
    `finish_reason = tool_calls` (no charge if the model never triggers a
    search), plus ordinary token billing for
    `prompt_tokens + search_tokens + completions_tokens`. Prices exclude
    tax.
  - Whether the $0.005/call figure (stated for the legacy `$web_search`
    builtin) also applies to a Formula-API `web_search` fiber call is
    itself ambiguous — the official-tools page's own "free for a limited
    time" sentence is the only pricing language on the page that actually
    describes what this app calls, and it cross-references the same "Web
    Search Price" page as if the fee applies there too. Per this round's
    instructions, this contradiction is recorded, not resolved — verify the
    real Moonshot console/invoice on the first live search send (see "Known
    gaps requiring live verification" below).

## Known gaps requiring live verification

No live Moonshot key exists in this environment, so nothing in
`server/utils/providers/moonshotai-web-search.ts` was exercised against the
real API. Everything is built and tested against realistic mocks shaped
from Moonshot's own current doc pages (cited inline in the source and in
"Web search" above), not a live response. Needs, on the first real key:

1. a genuine declaration fetch against
   `GET /v1/formulas/moonshot/web-search:latest/tools` to confirm the
   unencoded-URI form this app sends is accepted and the response shape
   matches;
2. one real search send per curated model (`kimi-k2.6` and `kimi-k3`)
   confirming the model actually receives and uses the `encrypted_output`
   blob to produce a grounded follow-up answer, not just that the fiber
   call itself succeeds;
3. checking the real Moonshot console/invoice to resolve which side of the
   billing contradiction above actually applies to a Formula-API call, not
   the legacy `$web_search` builtin;
4. confirming `withFollowUpTurn()` + no forced `toolChoice` actually lets
   `kimi-k3` (reasoning cannot be disabled) produce a natural-language answer after
   the tool result rather than re-calling the tool — the fixture-based loop
   test proves the mechanism generically with a mock model, not with this
   specific model's real tool-calling behavior; and
5. the `kimi-k2.6` + thinking-disabled + web-search combination
   specifically — Moonshot's own web-search doc phrases `kimi-k2.6` support
   as "can perform web search with thinking enabled," which hints the
   thinking-off case may behave differently (weaker tool selection, a
   different result shape, or no search at all) rather than being a
   mechanical no-op; this app's reasoning toggle and web-search toggle are
   fully independent controls, so a user can select that exact combination
   today; and
6. that the tool declaration is genuinely account/tier-independent as
   assumed by the global (non-key-scoped) cache — if a real account ever
   returns a different declaration shape than another, the failure mode is
   a stale-but-wrong cached schema served to an unrelated account, not a
   data leak (fiber *execution* always uses the requesting user's own key
   regardless of which declaration was cached), but it would still need the
   cache key scoped per-account.

7. **`kimi-k3` intermittently ends a search turn with no text** (seen on a
   PR preview, 2026-10-25, after `web_search_brave` and `search_chats`). The
   cost-capture, retry and timeout changes made for it, and the Axiom fields
   that tell a timeout from an empty-`content` answer, are in
   [`general.md`](./general.md#multi-step-tool-loop) ("Empty continuations
   and the Kimi K3 report"). The Moonshot-side trigger is unconfirmed.

This pass is its own item, separate from the cross-provider
streamed-completion gate described in
[`general.md`](./general.md#known-gaps-requiring-live-verification).

## Owner action items

**Unverifiable without a live key (model catalog expansion, 2026-09-16).**
Each of these was a recorded decision point
(`docs/model-catalog-expansion-plan.md` § 8) resolved with a documented,
best-evidence recommendation rather than a live call, because no live
Moonshot key is available in this environment:

- **Moonshot's 13 discontinued models** are assumed to hard-404 (Moonshot's
  own docs call them "no longer maintained or supported," reading as a
  harder cutoff than xAI/DeepSeek's silent-redirect-and-rebill pattern), but
  this has not been confirmed against a real request. Check with a live key
  before ever reconsidering curating any of them as legacy entries.
- **`kimi-k2.7-code` and `kimi-k2.7-code-highspeed` really don't accept a
  reasoning toggle.** Curated as `reasoningAlwaysOn: true` on the strength of
  models.dev reporting `reasoning_options: []` for both — confirm with a
  live key that sending `providerOptions.moonshotai.thinking` to either
  model is in fact rejected (or simply ignored) rather than silently
  accepted, which would mean they could be curated as toggle-mode instead.

## Deep research search (BES-725)

Custom deep research does not use the Formula API of the chat. It calls the
separate search endpoint `POST https://api.moonshot.ai/v1/tools/search_pro`
(`server/utils/search/moonshotai.ts`) on the same key, because that one takes a
limit and a time window, returns extracts of the pages (`chunks`) and charges
only for an answer with results. `POST /v1/tools/fetch`, which reads one page,
is not used: the extracts are enough and each call costs extra. See
[`../custom-research.md`](../custom-research.md), "The search of the model".
