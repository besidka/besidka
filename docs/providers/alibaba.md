# Alibaba (Qwen)

Part of the direct-providers documentation set — see
[`general.md`](./general.md) for the cross-cutting architecture and shared
patterns this file builds on. This app's internal provider id is `qwen`
(the DB `keys.provider` value, the `keyProviderId`, and the
`ProviderIcon`/`provider-meta` lookup key), but the actual provider company
is Alibaba (Alibaba Cloud's Model Studio / DashScope), matching this file's
name and models.dev's catalog key — see "models.dev catalog key" below.

## Curated models

Qwen (53 models — 3 previously curated plus 43 new plus 2 hand-curated
`EXEMPT_IDS` additions plus 3 Omni text-chat models added 2026-10-06 plus
2 Qwen4 models added 2026-12-15): the
full list is in `providers/qwen.ts`, ordered by
the same "first-listed is the default" convention as every other provider.
Each new model's reasoning shape is derived mechanically from its
models.dev `reasoning_options`, not hand-guessed per model:

- contains `{"type":"toggle"}` → `reasoning: { mode: 'toggle' }` (19 of the
  43 — this app only ever wires the `enable_thinking` boolean, which is
  exactly that toggle);
- reports reasoning but **no** toggle (either `[]` or `budget_tokens` only)
  → `reasoningAlwaysOn: true` (5 of the 43) — sending
  `enable_thinking: false` to one of these would be a live-key error, the
  same failure class as the Moonshot case documented in
  [`moonshotai.md`](./moonshotai.md);
- no reasoning at all → no `reasoning` field, no `reasoningAlwaysOn` (19 of
  the 43).

**Web search (updated 2026-09-16).** A dedicated DashScope-docs research
pass (both the English and Chinese doc pages) found the Singapore-region
`enable_search` supported-model table covers 13 of the 46 curated models,
not the 2 this document originally shipped with — `qwen3.7-max` was wrongly
excluded on a stale reading, and 10 of the "43 new" ids from this expansion
are on the table too. All 13 are curated with `tools: ['web_search']`; every
other model, including the remaining 33 of the 43 newly added ids, still
ships `tools: []` because it genuinely does not appear in DashScope's
web-search allowlist. See "Web search" below for the full list, the
Qwen3.8 exclusion rationale, and citations.

**Hand-curated additions (updated 2026-09-17): `qwen3.7-flash` and
`qwen3.5-flash`.** models.dev does not yet track these two ids under its
international `alibaba` catalog key — only under the mainland-China
`alibaba-cn` key this app never queries. That is a models.dev
metadata-tracking gap, not a region restriction: Alibaba Cloud's own
dedicated docs pages for both models
(`https://www.alibabacloud.com/help/en/model-studio/qwen3-7-flash` and
`https://www.alibabacloud.com/help/en/model-studio/qwen3-5-flash`) state
`Scope: International` explicitly, confirming both genuinely run on the
Singapore/international DashScope endpoint this app calls. Both are
curated in `providers/qwen.ts` as fully hand-curated entries — the same
pattern as `grok-imagine-image-2.0` in `providers/xai.ts` (see
[`xai.md`](./xai.md#image-generation)) — and added to `EXEMPT_IDS` in
`scripts/fetch-models-metadata.mjs` so `pnpm run models:fetch` never
attempts a models.dev lookup for them and they never appear in
`providers/data/models-dev-snapshot.json`. Both are curated with
`tools: ['web_search']` and `reasoning: { mode: 'toggle' }`, matching their
same-generation `flash`/`plus` siblings. This brought the totals to 48
curated Qwen models and 15 with web search enabled; the Omni additions below
bring them to 51 and 16.

**Omni models (added 2026-10-06): `qwen3.8-omni-flash`, `qwen3-omni-flash`,
`qwen-omni-turbo`.** An earlier pass excluded every Omni model, keyed on
`audio` appearing in the model's *output* modalities. That key does not
describe how DashScope behaves: audio output is opt-in through the request's
`modalities` parameter, which defaults to `["text"]`. This app always
streams (mandatory for Omni), never sends `modalities`, never plays audio and
renders text and images only, so these three are ordinary text-chat models
here. All three are called on the same
`/compatible-mode/v1/chat/completions` endpoint through
`@ai-sdk/openai-compatible`, and none is an `EXEMPT_IDS` model: models.dev
tracks them under the `alibaba` key, so their metadata comes from
`pnpm run models:fetch` like the rest. Sources:
`https://www.alibabacloud.com/help/en/model-studio/qwen-omni`,
`.../qwen-api-via-openai-chat-completions`, `.../web-search` and
`.../deep-thinking`.

- **`qwen3.8-omni-flash`** (released 2026-09-17): text-only output
  (`modalities` defaults to `["text"]`); tool calling and `enable_search`
  with `search_strategy: 'agent'` are supported on the Singapore/international
  endpoint, so it is curated with `tools: ['web_search']` (the only Qwen3.8
  model with search; `qwen3.8-max` and `qwen3.8-flash` stay excluded, see
  "Web search"). Thinking is on by default at `reasoning_effort: 'xhigh'`
  and `enable_thinking` is not documented for this model, so it is curated
  with `reasoning: { mode: 'levels', levels: ['low', 'medium', 'high'] }`
  (see "Reasoning effort wiring" below), not as a toggle.
- **`qwen3-omni-flash`** (released 2025-09-15): text output by default,
  hybrid thinking through `enable_thinking` (default false), so it uses the
  existing `reasoning: { mode: 'toggle' }` path unchanged. No web search
  (`tools: []`): the Omni capability table lists search as unsupported.
- **`qwen-omni-turbo`** (released 2025-01-19): text output by default, no
  thinking (no `reasoning` field), no web search (`tools: []`). Alibaba's
  docs said it was "no longer updated" and it stayed under the owner's
  policy of offering every non-deprecated model, until it was retired on
  2026-10-10 (see "Retired 2026-10-10" below); it is now curated as
  `status: 'deprecated'`.
- **Still excluded:** `qwen2.5-omni-7b` (Alibaba's docs state Qwen2.5 models
  are no longer callable), and every `*-realtime`, ASR and `livetranslate`
  model, which are different transports or audio-only products. The unit
  test now guards that narrower rule ("never curates a realtime, ASR,
  livetranslate or audio-only model") instead of rejecting every Omni id.

**Standing rule: never curate an Alibaba-hosted third-party model id.**
Re-confirmed by the owner on 2026-10-06 (also covering `kimi-k3`, which
Alibaba hosts but this app curates only under Moonshot's native API).
`deepseek-v4-flash-0731` and `glm-5.2` both appear in the live `alibaba`
models.dev catalog (Alibaba resells other vendors' models on DashScope) and
are deliberately excluded, permanently, not just for this PR. This app's
model catalog is keyed by a **flat id with no provider namespace**
(`getModel(id)` scans every provider and the last match wins), so curating
an Alibaba-hosted copy of a model this app already curates under its native
provider (DeepSeek, in this case) would be a latent id collision: the
moment two curated entries share an id, `getModel()` silently resolves to
whichever the provider loop hits last, and a request could route to the
wrong provider with the wrong key. This rule applies to every provider going
forward, not only DeepSeek/GLM (Zhipu) today.

- **First-party `@ai-sdk/alibaba@2.0.46` was evaluated and declined.** It
  exists, its peer `zod: "^3.25.76 || ^4.1.8"` is compatible with this app's
  `zod@^4`, and its default `baseURL` matches the endpoint this app already
  targets — but its `providerOptions.alibaba` is a *closed*
  `z.object({...})` (`enableThinking`, `thinkingBudget`, `parallelToolCalls`,
  `cacheControl`, no `.passthrough()`). This app's Qwen web search depends
  entirely on `enable_search` and `search_options.search_strategy: 'agent'`
  being forwarded verbatim, which works today only because
  `@ai-sdk/openai-compatible` passes through unrecognized `providerOptions`
  keys. Migrating to `@ai-sdk/alibaba` would silently strip both flags — Zod
  drops unknown keys with no error and no warning — breaking Qwen web search
  with nothing in CI able to catch it. `@ai-sdk/alibaba` also exposes no
  image-generation capability at all, so migration buys nothing there
  either. Qwen stays on `@ai-sdk/openai-compatible`; see "openai-compatible
  mechanism, not a dedicated SDK" below for the rest of that wiring. (This
  package's shape also matters for the separate Qwen3.8 web-search gap — see
  "Owner action items" below.)
- **Reversal — `qwen3.8-max`'s `xhigh` exclusion.** (Superseded twice:
  on 2026-10-06 for `qwen3.8-omni-flash`, and on 2026-10-15 for
  `qwen3.8-max` and `qwen3.8-flash` themselves; see "Reasoning effort
  wiring".) This document previously excluded `qwen3.8-max` because its
  reasoning is a three-way `toggle`/`effort` (`low`/`medium`/`xhigh`)/
  `budget_tokens` choice and mapping DashScope's `xhigh` onto this app's
  `low`/`medium`/`high` levels had no prior art. It was then **reversed**
  and curated as a plain `reasoning: { mode: 'toggle' }`, on the argument
  that this app only wires `enable_thinking` and never the effort axis. That
  argument no longer holds: both Qwen3.8 chat models are now curated with
  `levels: ['low', 'medium', 'high']`, where Besidka's High is the model's
  top tier, which Qwen names `xhigh`.
- **Reversal — the rolling-alias exclusion.** This document previously
  excluded the bare `qwen-max`/`qwen-plus`/`qwen-flash`/`qwen-turbo` ids
  because Alibaba's release notices describe them as rolling aliases that
  get silently repointed to a newer dated snapshot over time (e.g.
  `qwen-plus` → `qwen-plus-2025-07-28`), the same "moving target" problem
  this document rejected OpenAI's `-latest` aliases for. **Reversed**:
  models.dev's live `alibaba` catalog carries **no dated Alibaba snapshots
  at all** — the rolling aliases are the only reachable form of these
  models through the endpoint this app calls. Excluding them would mean
  excluding the models entirely, not picking a more stable id for the same
  model. All four are now curated as ordinary Group C (no reasoning field)
  entries.

Server-side wiring lives in `server/utils/providers/qwen.ts`, matching the
existing `use<Provider>()` contract described in
[`general.md`](./general.md#server-side-wiring).

**Qwen4 (added 2026-12-15, BES-621).** `qwen4-max` and `qwen4-35b-a3b`
are curated right after `qwen3.7-plus`, which stays first. Both are
`reasoning: { mode: 'toggle' }` and `tools: []`:

- Alibaba's deep-thinking page lists both as "Hybrid thinking mode, thinking
  mode enabled by default" and every Qwen4 example switches it with
  `enable_thinking`. It documents `reasoning_effort` only for the Qwen3.8
  Omni line. models.dev reports an effort list (`none`, `low`, `high`,
  `xhigh`) and no toggle for both ids; this curation follows Alibaba's page,
  not the mechanical rule above. Not live-verified: the preview test account
  has no Qwen key.
- The web search table marks Qwen4 "Not supported" for the `agent` strategy,
  the only one this app sends on Chat Completions (search works only through
  the Responses and Anthropic-compatible APIs).
- Prices are pinned from the Singapore (International) rows of the model
  pricing page: `qwen4-max` $1.50 / $4.50 (models.dev shows the Global
  $1.413 / $4.24), `qwen4-35b-a3b` $0.06 / $0.36. Alibaba's context cache
  page says Qwen4 does not follow the general 10% hit and 125% creation
  ratios and gives the real numbers only in the Bailian console. Cache read
  is pinned at 5% of input (`qwen4-max` $0.075, `qwen4-35b-a3b` $0.003),
  the ratio models.dev and a capture of Alibaba's list price agree on;
  cache write stays at 125% ($1.875 and $0.075), as in that capture.

## openai-compatible mechanism, not a dedicated SDK

Alibaba's community `qwen-ai-provider` npm package pins `zod@^3.25.49`
(confirmed via `npm view qwen-ai-provider peerDependencies` at the time this
was added), which conflicts with this app's `zod@^4` line — the same
incompatibility a prior round of this initiative already found and rejected.
DashScope (Alibaba's Model Studio API) has a genuine OpenAI-compatible mode,
so Qwen is wired through the generic `@ai-sdk/openai-compatible` package
instead: a `createOpenAICompatible({ baseURL, apiKey })` client wrapped in
`useXai`/`useDeepSeek`'s direct-provider function contract (its own `keys`
table lookup scoped to `provider: 'qwen'`, returning `{ instance,
generateChatTitle, tools, providerOptions, reasoning }`), so a
generically-wired provider stays interchangeable with the dedicated-SDK ones
at every call site.

The base URL is `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`
(`server/utils/providers/qwen.ts`'s `QWEN_BASE_URL`), Alibaba's international
region endpoint. Verified three ways: Alibaba's own current docs
(`https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope`),
which confirm this exact domain is "fully functional" even though a newer
per-workspace domain (`https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com`)
is now recommended for performance; a third-party mirror (liteLLM's DashScope
provider docs) independently listing the same URL; and — most decisively —
models.dev's own `alibaba` provider entry, whose `api` field is literally
`https://dashscope-intl.aliyuncs.com/compatible-mode/v1` with `npm:
"@ai-sdk/openai-compatible"`. The newer per-workspace domain was deliberately
not used: it needs a Workspace ID collected as a second credential field,
while the existing domain keeps Qwen on the single-`apiKey`-field shape every
other direct provider in this app uses. DashScope's China-mainland endpoint
(`https://dashscope.aliyuncs.com/compatible-mode/v1`) is not used — Besidka
is not China-region-specific.

Toggle-curated models use `enable_thinking`; the effort-level models
(`qwen3.8-max`, `qwen3.8-flash`, `qwen3.8-omni-flash`) use
`reasoning_effort` (see "Reasoning effort wiring" below). DashScope's
thinking mode is a plain `enable_thinking` boolean forwarded
directly in the request body (via `extra_body` in Alibaba's own Python/Node
SDK examples, but just a normal body field over raw HTTP), not an
OpenAI-style `reasoning_effort` string. `@ai-sdk/openai-compatible` forwards
any `providerOptions.qwen` key it doesn't itself recognize (`user`,
`reasoningEffort`, `textVerbosity`, `strictJsonSchema`) straight into the
JSON body untouched, so `useQwen()` sets `providerOptions.qwen.enable_thinking`
directly — same `Object.assign`-into-a-typed-`{}` pattern `useXai()` uses to
route around `SharedV2ProviderOptions`'s `Record<string, Record<string,
JSONValue>>` shape rejecting a flat boolean value at the type level.

## Reasoning effort wiring

`qwen3.8-max`, `qwen3.8-flash` and `qwen3.8-omni-flash` are the Qwen models
curated with `reasoning: { mode: 'levels', levels: ['low', 'medium',
'high'] }` (`qwen3.8-max` and `qwen3.8-flash` were toggles until
2026-10-15, when the DashScope docs were re-verified).
DashScope documents no `enable_thinking` for them; their control is the
top-level `reasoning_effort`: `low` and `medium` are honored, `minimal`
maps to `low`, `high`/`max` map to `xhigh`, and `none` disables thinking
(`enable_thinking: false`). Thinking is **on by default at `xhigh`**, so an
unset field would silently bill every plain chat for maximum thinking.
Besidka's scale stops at High by owner decision (`xhigh`/`max` target coding
and agentic workloads, not chat), and for these models High is the top tier
Qwen itself calls `xhigh`, so nothing is lost; see
[`chat-reasoning.md`](../chat-reasoning.md#reasoning-scale-and-the-round-up-rule).
All three share the `providerOptions.qwen.reasoningEffort` path below.

`useQwen()` therefore branches on `modelData.reasoning?.mode === 'levels'`:

- it sets `providerOptions.qwen.reasoningEffort` (the key
  `@ai-sdk/openai-compatible` recognizes and serializes as
  `reasoning_effort`) and never `enable_thinking`;
- `off` sends `reasoningEffort: 'none'`, and `low`/`medium`/`high` are
  forwarded unchanged (`high` reaches `xhigh` on Alibaba's side);
- the top-level `reasoning` streamText option stays `undefined` for these
  models. The shipped provider derives `reasoning_effort` from that option
  only when it is not `none`, so relying on it would leave `off` on the
  `xhigh` default. `enable_search` and `search_options` are merged into the
  same object exactly as for other models;
- chat-title generation passes `minimal` (which Alibaba maps to `low`) for
  these models, because `useChatTitle` cannot carry provider options and the
  default `xhigh` would otherwise be paid on every new chat's title.

The chat UI's `off` level is the default, so a new chat on these models runs
with thinking disabled and the user opts in to `low`/`medium`/`high`.
Not live-verified (no DashScope key): confirm that `reasoning_effort: 'none'`
is accepted and that thinking stops, alongside the web-search probe below.

**Deliberately still toggles or always-on (2026-10-15).** The hybrid Qwen
models (`qwen3.7-*`, `qwen3.6-*`, `qwen3.5-*`, `qwen-plus`/`qwen-flash`/
`qwen-turbo` and the `qwen3-*` line) expose only `enable_thinking` plus a raw
`thinking_budget` token count, with no discrete levels. Synthesizing levels
from a token count would invent a scale the provider does not publish, so
they stay toggles. `qwq-plus`, `qvq-max`, `qwen3-next-80b-a3b-thinking`,
`qwen3-vl-235b-a22b` and `qwen3-vl-30b-a3b` stay always-on: models.dev
reports empty effort options and the docs list no effort control.

## Web search

A round-3 review of Qwen's empty `tools` declaration was verified against
Alibaba's official docs on 2026-08-09 — see
[`general.md`](./general.md#web-search-reasoning-and-image-generation-across-providers)
for the shared verification practice this and the other providers' web
search findings follow.

**Round 4 re-verification (2026-08-09).** The user raised the same
suspicion again for Qwen's `qwen3.7-max` exclusion, prompting a fresh,
independent re-check against Alibaba's current documentation rather than
trusting the round-3 record. That conclusion held with no code change
required.

- **Qwen `qwen3.7-max`** — Alibaba's current docs still state
  `qwen3.7-max` supports web search "only" through the Responses API, a
  different surface from the `/compatible-mode/v1/chat/completions`
  endpoint this app calls via `@ai-sdk/openai-compatible` (which has no
  Responses API support at all). The exclusion is a real, verified
  per-tier capability difference, not a mapping bug — closing it for real
  would mean a bespoke second DashScope Responses wiring for one model's
  badge. The product owner explicitly signed off (2026-08-09) on accepting
  the gap rather than funding that wiring.

  **Reversed (2026-09-16).** This conclusion was wrong. A dedicated
  research pass re-read Alibaba's Singapore-region "Supported models"
  table directly instead of trusting the round-4 summary above, and found
  `qwen3.7-max` plainly listed there with no annotation at all. The
  "(supported only by the Responses API)" annotation Alibaba's docs do use
  is attached to specific *other* models (`glm-5.2` and `kimi-k3` as they
  appear in DashScope's `alibaba` catalog — `glm-5.2` is an Alibaba-hosted
  third-party model this app never curates under any provider; `kimi-k3`
  is curated, but under Moonshot's own native Moonshot API, never under
  Qwen/DashScope — see [`moonshotai.md`](./moonshotai.md)), not to
  `qwen3.7-max`. There is no per-tier capability gap: `qwen3.7-max`
  supports `enable_search` on the same
  `/compatible-mode/v1/chat/completions` endpoint this app already calls,
  exactly like `qwen3.7-plus`. It is now curated as `tools: ['web_search']`
  in `providers/qwen.ts`, alongside 10 other models the same research pass
  confirmed on the same table — see below for the full list and citations.
  (This round-4 record is kept as-is above, superseded but not rewritten,
  matching the convention described in
  [`general.md`](./general.md#web-search-reasoning-and-image-generation-across-providers).)

**Implemented.** DashScope's built-in web search is a plain
`enable_search: true` body flag on the same chat-completions endpoint this
app already calls, with an optional `search_options` sibling object — not an
OpenAI-style tool declaration. `useQwen()` therefore wires it through
`providerOptions.qwen` exactly like `enable_thinking`, and its `getTools()`
still returns `{}` (there is no AI SDK tool object and must be no
`toolChoice`). Scoping decisions, all sourced from
`https://www.alibabacloud.com/help/en/model-studio/web-search` (and its
region-tabbed `help.aliyun.com` twin):

- **Allowlist rule (corrected 2026-09-16, superseding the round-4 record
  above).** DashScope's Singapore-region "Supported models" table for
  `enable_search` is the single source of truth for which Qwen ids are
  curated with `tools: ['web_search']`. It covers `qwen3.7-max/plus`, the
  `qwen3.6-*` family (`qwen3.6-flash`, `qwen3.6-max-preview`,
  `qwen3.6-plus`, `qwen3.6-27b`, `qwen3.6-35b-a3b`), the `qwen3.5-*` family
  (`qwen3.5-plus`, `qwen3.5-397b-a17b`, `qwen3.5-122b-a10b`,
  `qwen3.5-27b`, `qwen3.5-35b-a3b`) and bare `qwen3-max` — 13 models in
  total. It does **not** cover:
  Qwen3.8 (`qwen3.8-max`, `qwen3.8-flash` — see the dedicated note below);
  the Beijing-only rolling-alias ids (`qwen-max`, `qwen-plus`,
  `qwen-flash`, `qwen-turbo`, `qwq-plus` — this app calls the Singapore
  endpoint, not Beijing); any `qwen3-vl-*`/`qwen-vl-*` vision model; any
  `qwen3-coder-*` model; `qwen3-next-*`; the legacy `qwen2-5-*` models; or
  the `qwen-mt-*` translation models. None of these appear in DashScope's
  web-search-supported-model table at all, so they all stay `tools: []`
  until a documented entry says otherwise.
- **Extended (2026-09-17) to `qwen3.7-flash` and `qwen3.5-flash`.** Both are
  hand-curated `EXEMPT_IDS` additions (see the "Hand-curated additions"
  note above); Alibaba's own docs for their same-generation `flash`/`plus`
  siblings already on this allowlist, plus each model's dedicated docs
  page, support the same `enable_search` availability, so both are curated
  with `tools: ['web_search']`. This brings the allowlist total to 15
  models.
- **Extended (2026-10-06) to `qwen3.8-omni-flash`.** Alibaba documents tool
  calling and `enable_search` with the agent strategy for it on the
  Singapore/international endpoint, unlike `qwen3.8-max`/`qwen3.8-flash`.
  The allowlist total is now 16, matching `providers/qwen.ts` exactly.
- **Qwen3.8 is deliberately excluded from web search.** Alibaba's Chat
  Completions API for `qwen3.8-max`/`qwen3.8-flash` does not support
  `search_strategy: 'agent'` — the only search strategy priced and
  available on the Singapore endpoint this app calls (`turbo`/`max` are
  Beijing-only). This is a documented incompatibility, not an oversight or
  a pending verification item. See
  https://www.alibabacloud.com/help/en/model-studio/web-search. It's a real
  capability blocked on a second, unimplemented transport, not a mapping
  mistake — see "Owner action items" below for the full detail, including
  Alibaba's documented alternative and an open, unverified question about
  reaching it through this app's existing AI SDK packages.
- `search_options.search_strategy` is pinned to `'agent'`. The
  international-facing docs state only `agent` is supported outside
  China-mainland (`turbo`/`max` are Beijing-only, down to having no
  Singapore price listed). Under the agent strategy the docs mark
  `forced_search` as inert ("only return search sources is supported;
  other web search features are unavailable"), so Besidka's web-search
  toggle means "let the model search," not "force a search" — unlike
  OpenAI, where this app forces `toolChoice` onto the search tool.
- `enable_search` and `enable_thinking` coexist — Alibaba publishes a
  combined example — so a thinking-enabled search request sends both flags
  in one body.
- Search billing is separate from tokens and sharply regional: the agent
  strategy is priced around CNY 73.4 per 1,000 calls (~$10/1k) in
  Singapore vs CNY 4/1k in Beijing — a ~17x premium on this app's exact
  endpoint, paid by the BYOK key owner. Search results are also injected
  into the prompt and billed as ordinary input tokens. The toggle ships
  with no in-UI cost hint — a logged default decision (2026-08-09, taken
  without a separate owner ask), not an oversight.
- Two disclosed cosmetic gaps: DashScope's chat-completions response carries
  no source annotations that `@ai-sdk/openai-compatible` would map to AI SDK
  source parts, so a Qwen search turn renders no source chips, and the
  context menu's "Web search" chip (inferred from `source-url` parts on
  assistant rows) stays hidden — the persisted user-message `tools` array
  still records the request. The response also has no explicit "a search
  happened" indicator at all; Alibaba's own suggested detection is comparing
  input-token counts with and without the flag.
- Never live-verified (no DashScope key available in this environment) —
  see "Known gaps requiring live verification" below.

## models.dev catalog key: `alibaba`, not `qwen`

`scripts/fetch-models-metadata.mjs` looks up each curated provider's
models.dev entry via `catalog[provider.id]?.models` for every other
provider, but models.dev lists Qwen's models under the top-level key
`alibaba` (confirmed via `curl -s https://models.dev/api.json | jq
'keys'`), not `qwen` — this app's own `provider.id` is `qwen` for good
reason (it's also the DB `keys.provider` value, the `keyProviderId`, and the
`ProviderIcon`/`provider-meta` lookup key, all of which have real blast
radius if renamed). `providers/merge.ts`'s `CuratedProvider` interface
gained an optional `modelsDevKey?: string` field for exactly this
divergence; `providers/qwen.ts` sets `modelsDevKey: 'alibaba'`, and the fetch
script now resolves `provider.modelsDevKey ?? provider.id` at both of its
two `catalog[...]` lookup sites instead of assuming `provider.id` always
matches. No other curated provider needs this override today — xAI,
DeepSeek, Moonshot AI, OpenAI, Anthropic and Google all use identical ids on
both sides.

## Brand icon (closed)

`app/components/ProviderIcon.vue` originally had no Qwen/Alibaba brand icon
and fell back to the generic two-letter badge (`Qw`). This was closed by a
later round's icon-system rewrite, which replaced every provider's bespoke
SVG component with real Iconify marks resolved at runtime through
`icon.serverBundle.remote` — Qwen now renders `simple-icons:qwen`, alongside
every other provider.

## Retired 2026-10-10

Alibaba shut down a batch of models on the international (Singapore)
endpoint on 2026-10-10. Under the lifecycle rule in
`docs/models-data-fetching.md` ("Model status"), an already shut down model
is curated as `status: 'deprecated'` plus `retiredAt`, so it moves to the
legacy picker section and `useChatProvider()` rejects it with a 400.

Curated with `status: 'deprecated'` and `retiredAt: '2026-10-10'`:

| Retired id | Successor |
|---|---|
| `qwen3-max`, `qwen3.6-max-preview` | `qwen3.7-max` |
| `qwen3-coder-plus`, `qwen3-coder-480b-a35b-instruct`, `qwen3-coder-30b-a3b-instruct`, `qwen3-32b`, `qwen3-235b-a22b`, `qwen3-next-80b-a3b-instruct`, `qwen3-next-80b-a3b-thinking`, `qwen3-vl-235b-a22b` | `qwen3.7-plus` |
| `qwen3-8b`, `qwen3-14b` | `qwen3.6-flash` |
| `qwen-mt-turbo` | `qwen-mt-flash` (not curated) |
| `qwen-omni-turbo` | `qwen3.5-omni-plus` (not curated) |
| `qwen-turbo`, `qwq-plus`, `qvq-max`, `qwen-vl-max`, `qwen-vl-plus` | none named |

Added on 2026-12-18: `qwen3-vl-30b-a3b`. Alibaba retired its
`qwen3-vl-30b-a3b-instruct` and `qwen3-vl-30b-a3b-thinking` variants on
2026-10-10 and no longer lists the base id on its model page, so it is
curated the same way. Not probed live: the preview test account has no Qwen
key.

Curated with `status: 'deprecated'` only, no `retiredAt`, because Alibaba
publishes no date: `qwen2-5-7b-instruct`, `qwen2-5-14b-instruct`,
`qwen2-5-32b-instruct`, `qwen2-5-72b-instruct`, `qwen2-5-vl-7b-instruct`,
`qwen2-5-vl-72b-instruct`. Alibaba's pricing page marks Qwen2.5 as no longer
available for calling.

Sources:

- https://www.alibabacloud.com/en/notice/detail?_p_lc=1&id=1841 and
  `id=2009`, `id=2000`, `id=1949`, `id=1950` (Alibaba Cloud notices)
- https://www.alibabacloud.com/help/en/model-studio/model-depreciation
- https://www.alibabacloud.com/help/en/model-studio/model-pricing

models.dev flagged these through anomalyco/models.dev PR #10558 (merged
2026-10-20) after a live 404 probe. That landed after the drift bot ran for
PR #465, which is why that PR's own audit report did not list them.

No curated helper (`forProjectMemory`, `assistModel`, a default) pointed at a
retired id, so nothing was repointed. `qwen-mt-flash` and
`qwen3.5-omni-plus` are not curated here; the retired `qwen-mt-turbo` and
`qwen-omni-turbo` have no in-catalog successor today.

## Offline on 2027-03-01

Alibaba's retirement page lists a batch going offline on 2027-03-01
(UTC+8): `qwen-plus`, `qwen-flash`, `qwen-max`, `qwen3-vl-plus`,
`qwen3-coder-flash`, `qwen3-omni-flash`, `qwen3.5-122b-a10b`,
`qwen3.5-27b`, `qwen3.5-35b-a3b`,
`qwen3.5-flash` (added 2026-12-18) and the voice model `qwen3-asr-flash`
(added 2026-12-18; its successor `qwen-audio-3.1-asr-flash` is in the catalog,
BES-641). All carry
`retiredAt: '2027-03-01'` and stay active until then.

## Context cache prices (checked 2026-12-18)

Alibaba bills implicit cache hits at 20% of the input price for most
models, and explicit cache creation at 125% with hits at 10%. This app uses
only the implicit cache and Qwen reports no cache write tokens, so the
`cacheWrite` prices models.dev adds are never charged; the 20% `cacheRead`
on `qwen-max`, `qwen-plus`, `qwen-flash`, `qwen3-coder-flash`,
`qwen3-vl-plus` and `qwen-plus-character-ja` matches Alibaba. Qwen3.8,
Qwen3.8 Max and Qwen4 do not follow the general ratios (see the pinned
prices above). Source:
https://www.alibabacloud.com/help/en/model-studio/context-cache

## Known gaps requiring live verification

**Qwen `enable_search` on the international endpoint** — the wiring follows
the Singapore-region docs (agent strategy, the region tab's supported-model
table), but no live DashScope call was made, and Alibaba's docs internally
conflict on exactly the two originally curated models: the Singapore tab's
supported-models table lists `qwen3.7-plus`/`qwen3.6-flash` under the agent
strategy, while the agent strategy's own applicability list names only
3.5-generation models plus bare `qwen3-max`, and no worked example anywhere
in the doc uses a 3.7/3.6 id with `enable_search`. The curated flags
deliberately follow the supported-models table; this live probe is what
resolves that conflict, not a formality. The response carries no explicit
search indicator, so Alibaba's own suggested probe is comparing
input-token counts for the same prompt with and without the flag (a fired
search inflates the prompt by hundreds-to-thousands of tokens). Verify on
`qwen3.7-plus` and `qwen3.6-flash`, and confirm a flagged request is not
rejected when the model chooses not to search. The same EN/ZH
`agent`-strategy-applicability disagreement applies to the 11 models
flipped on 2026-09-16, so extend this probe to at least one newly-flipped
3.5-generation model (e.g. `qwen3.5-plus`) and one 3.6/3.7-generation model
(e.g. `qwen3.6-plus` or `qwen3.7-max`) before treating the wider allowlist
as fully live-confirmed.

**Recommended gate**: one extra pair of Qwen sends — the same prompt with
the web-search toggle on and off — comparing the two input-token counts in
the context menu. This is in addition to the cross-provider
streamed-completion gate described in
[`general.md`](./general.md#known-gaps-requiring-live-verification).

## Owner action items

**Unverifiable without a live key (model catalog expansion, 2026-09-16).**
Each of these was a recorded decision point
(`docs/model-catalog-expansion-plan.md` § 8) resolved with a documented,
best-evidence recommendation rather than a live call, because no live
DashScope key is available in this environment:

- **Qwen web search on the remaining 33 unflagged new models (updated
  2026-09-16).** A DashScope-docs research pass confirmed 13 of the 46
  curated Qwen models against the Singapore-region `enable_search`
  supported-model table and flipped them to `tools: ['web_search']` — see
  "Web search" above for the full list. The other 33 (all from this
  expansion's "43 new" set) still ship `tools: []` because they genuinely do
  not appear in that table, not because verification is pending — a
  DashScope per-model pass already ran over the full 46. Only a live-key
  probe (see "Known gaps requiring live verification" above) remains open,
  not a documentation gap.
- **Qwen3.8's blocked-on-a-second-transport web search gap — real
  capability, unimplemented transport, not a bug.** `qwen3.8-max` and
  `qwen3.8-flash` are excluded from web search not because they lack the
  capability, but because Alibaba's own docs state they don't support
  `search_strategy: 'agent'` on the Chat-Completions/DashScope-compatible
  API (the only strategy priced on the Singapore endpoint this app uses) —
  see "Qwen3.8 is deliberately excluded from web search" above. The
  documented alternative is Alibaba's own separate "Responses API"
  (analogous to, but distinct from, OpenAI's Responses API), where agentic
  web search is a proper tool the model calls itself. Confirmed via
  `ai-sdk.dev`'s Alibaba provider page that `@ai-sdk/alibaba` (the AI SDK
  package this app doesn't currently use for Qwen, staying on
  `@ai-sdk/openai-compatible` instead — see "First-party `@ai-sdk/alibaba`
  was evaluated and declined" above) implements ONLY the OpenAI-compatible
  chat-completions shape; it has zero support for any Responses API,
  agentic tool-calling, or web search. Closing this gap for real would mean
  a second, dedicated Alibaba Responses-API transport — a candidate
  follow-up PR, not a quick flag flip, following the same shape as
  DeepSeek's unwired Anthropic-compatible endpoint (see
  [`deepseek.md`](./deepseek.md#owner-action-items)).

  **Open, unverified question — needs its own dedicated research pass
  before anyone treats it as viable**: whether Alibaba's Responses API
  happens to speak the same JSON shape as OpenAI's Responses API, such that
  `@ai-sdk/openai`'s `.responses()` factory could be pointed at Alibaba's
  base URL — the way DeepSeek's Anthropic-compatible endpoint is reachable
  via `@ai-sdk/anthropic` pointed at a different base URL. This is **not
  confirmed** one way or the other; nothing in this pass's research
  established whether the two Responses API shapes are actually compatible,
  only that `@ai-sdk/alibaba` itself doesn't implement either one.

## Deep research search (BES-725)

The search of chat completions returns no addresses, so a report would have no
sources. Custom deep research therefore runs its searches through DashScope's
Responses API (`useQwenResponses()`), with `@ai-sdk/openai`, because that API
copies the one of OpenAI. Only the models in `QWEN_RESPONSES_SEARCH_MODEL_IDS`
have its `web_search` tool. **Not tested live:** no Qwen key was available on
2026-12-25, so the event format comes from Alibaba's documentation. See
[`../custom-research.md`](../custom-research.md), "The search of the model".
