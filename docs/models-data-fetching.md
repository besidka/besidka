# Model catalog: curated capabilities + fetched metadata

The model catalog is split in two halves that are merged at import time.

| Half | Lives in | Owner |
|---|---|---|
| Capabilities and product decisions | `providers/{anthropic,google,openai,xai,deepseek,moonshotai,qwen}.ts` | hand-curated |
| Objective metadata | `providers/data/models-dev-snapshot.json` | generated from [models.dev](https://models.dev) |

`providers/index.ts` joins them through `mergeModelMetadata()` in
`providers/merge.ts` and exports the same fully shaped `Providers` array
consumers have always read through `getProviders()`.

This is the **curated, direct-provider** catalog. Every direct-provider model
the app can select is declared here; nothing in it is fetched at runtime.
It is not the only catalog: the optional gateways (Vercel AI Gateway,
Cloudflare AI Gateway, OpenRouter) have a separate **dynamic** catalog
fetched at runtime from each gateway's own models endpoint and cached in KV
(`server/utils/gateways/catalog.ts`; `docs/providers/gateways.md`). The
curated-vs-fetched split and merge policy described here apply only to the
direct-provider half. `docs/providers/general.md` records the per-provider
capability decisions layered on top of this pipeline, and links out to each
provider's own file.

## Refreshing the snapshot

```bash
pnpm run models:fetch
git diff providers/data/models-dev-snapshot.json
```

This is a manual maintenance step, like `pnpm run db:generate`. It is
deliberately **not** part of `pnpm run build` or the Cloudflare deploy: the
Workers build stays hermetic and offline, reading the committed snapshot.

## Per-field merge policy

| Field | Source |
|---|---|
| `id` | curated (the lookup key) |
| `name` | fetched, unless the model is a research agent or models.dev publishes the bare id as the name |
| `description` | fetched, unless the model is a research agent |
| `contextLength`, `maxOutputTokens`, `modalities`, `toolCall` | fetched |
| `modalities.input` entries named in the provider's `impliedInputModalities` | curated (added to every model of that provider whose input has the key, applied first) |
| `modalities.input` entries named in the provider's `excludedInputModalities` | curated (removed from every model of that provider, snapshot-backed or fully curated, applied after implied) |
| `status` | fetched, unless hand-set in curated (curated wins — the owner can outrank models.dev) |
| `retiredAt` | curated only — the provider's official shutdown date; models.dev has no retirement dates |
| `price.input`, `price.output` | fetched, unless the model is a research agent (billed per task) or has a curated `pinnedCost` (a cost verified on the provider's price page wins field by field, so the weekly refresh cannot bring back a promo or wrong price; `merge.spec.ts` checks it against a refreshed snapshot) |
| `priceChanges` | curated only, from `pinnedCostChanges`: a price the provider announced for a later day; see "Dated price changes" |
| `price.display` | curated (per-image copy) |
| `price.tokens` | curated (the structural cost divisor) |
| `priceTier` | derived at merge time |
| `tools`, `reasoning`, `reasoningAlwaysOn`, `research`, `imageGeneration`, `forProjectMemory`, `default` | curated |

Every direct provider flags exactly one `forProjectMemory` model, the
cheapest suitable curated one without a `retiredAt`:
`gemini-3.5-flash-lite` (Google),
`gpt-6-luna` (OpenAI), `claude-haiku-5-5` (Anthropic),
`grok-4.20-0309-non-reasoning` (xAI), `deepseek-flash` (DeepSeek),
`kimi-k3.2-flash` (Moonshot AI) and `qwen3.8-flash` (Qwen). Each provider spec
asserts its single flagged id. The Moonshot flag moved from `kimi-k3.1-pro`
($2 / $10) to `kimi-k3.2-flash` ($0.30 / $1.20) on 2026-12-29 (BES-867): it
costs about seven times less and needs the same $1 top-up. The Google flag
moved from
`gemini-3.1-flash-lite` ($0.25 / $1.50) to `gemini-3.5-flash-lite` ($0.30 /
$2.50) on 2026-12-24 (BES-683), because Google shuts the older one down on
2027-05-07 and a user with only a Google key would lose project memory.

Research agents are recognized by their curated `research` block, so the
policy never hardcodes model ids.

### `excludedInputModalities`: a delivery limit, not a model capability

models.dev always wins for `modalities`, which is right for what a model can
do but wrong when this app cannot deliver an input type to it. A provider can
declare `excludedInputModalities` (`CuratedProvider` in `providers/merge.ts`);
`mergeProvider()` removes those entries from every merged model's
`modalities.input`, after the snapshot merge, without mutating the snapshot.
`providers/xai.ts` sets `['pdf']`: models.dev lists `pdf` for Grok, but
`@ai-sdk/xai` 5.0.24 only has the Responses model, which rejects inline
(`data:` URL) non-image files, and `convertFilesForAI()` always produces
`data:` URLs. With `pdf` gone from the merged catalog, the client picker and
the newest-message gate (`docs/files.md`) both treat Grok as unable to read
PDFs, including `grok-imagine-image*`, which are fully curated. Uploading PDFs
through the xAI Files API would lift the exclusion but was rejected as larger:
an extra request per file, file deletion and lifecycle, and more cost surface.
Drop the entry from `providers/xai.ts` if the package gains a chat-completions
model or inline-PDF support.

### `impliedInputModalities`: a provider rule models.dev under-reports

The opposite correction: a provider can declare `impliedInputModalities`
(`CuratedProvider` in `providers/merge.ts`), a map from a modality to the
modalities it implies. `mergeProvider()` adds them, deduplicated and without
mutating inputs, to every merged model whose input includes the key, before
`excludedInputModalities` is applied. `providers/openai.ts` sets
`{ image: ['pdf'] }`: OpenAI's PDF guide
(<https://developers.openai.com/api/docs/guides/pdf-files>) says PDF parsing
"requires models with vision capabilities, such as gpt-4o and later models",
and `@ai-sdk/openai` has no per-model restriction, yet models.dev omits `pdf`
for gpt-5, gpt-5-mini, gpt-5-nano, gpt-5.1, gpt-5.2, gpt-5.4-mini,
gpt-5.4-nano, o4-mini, gpt-4.1-nano and gpt-4-turbo while listing it for
gpt-4o, gpt-4.1, o3 and gpt-5.4. Text-only models (o3-mini, gpt-4,
gpt-3.5-turbo) stay without `pdf`. Drop the entry if models.dev starts
reporting OpenAI PDF support accurately.

`providers/openai.ts` also sets `excludedInputModalities: ['audio']`
(2026-12-15, BES-621). models.dev lists `audio` input for `gpt-6.3-astra`,
the first OpenAI chat model with it, but `@ai-sdk/openai` sends every OpenAI
chat through the Responses API, whose file conversion accepts only images and
PDFs and throws `UnsupportedFunctionalityError` for any other media type. An
audio attachment would fail the whole send, so the picker must not offer it.
Drop the entry when the package converts audio parts for the Responses API.

### Which inputs reach a model: the delivery resolver

`modalities.input` says what a model can read natively. How a file actually
reaches it is decided by `resolveFileDelivery()`
(`shared/utils/file-delivery.ts`), which takes the route (`direct` or a
gateway), the provider id, the model's input modalities, the file's media type
and, for Office files, the extraction status. It returns `native`, `text` or
`unsupported` with a reason, and it is total: an unknown type is
`unsupported`, never an exception.

Images and PDFs are `native` when `modalities.input` has `image` or `pdf` (the
merged list described above, so `excludedInputModalities` and
`impliedInputModalities` apply); an unknown list fails open, as the gateway
checks always have. `text/*` is `text`. A DOCX, XLSX or PPTX is `text` for
every provider and gateway once its text was extracted when the file was
stored, because Office has no `modalities.input` entry: no provider reads
these files uniformly, and sending extracted text works everywhere. The
per-provider `office: 'extract'` rows in that file are the seam for turning
OpenAI's native `input_file` path on later. The carried-files predicate
(`server/utils/files/carried-media-types.ts`) and the newest-message checks
(`docs/files.md`) read the same rules. A new modality (audio, video) belongs in
this resolver, not in a one-off check.

## Added on and Updated on (first release date memory)

Some providers move a model id to a new checkpoint without a new id
(`deepseek-flash` went from V4.1 Flash 1017 to 1214). models.dev then
replaces the name, description and release date of that id, and the old
date is lost. So that nobody has to check 100+ models by hand, the refresh
remembers it:

- `withFirstReleaseDate` in `scripts/models-snapshot.mjs` runs on every
  freshly fetched entry. When the new release date is later than the
  previous snapshot's and the name changed too, the entry keeps the earlier
  date as `firstReleaseDate`. Once an id has one, later checkpoints keep it.
- A later date under the same name is treated as a correction (for example
  `gemini-2.5-flash-lite` 2025-06-17 to 2025-07-22) and taken as is, with no
  first date. A date that is not later than the first one drops it. An
  entry that comes back from models.dev without a date keeps the remembered
  first date, so a one-off gap upstream does not erase it.
- `providers/merge.ts` shows `curated.releaseDate ?? firstReleaseDate ??
  releaseDate` as "Added on". When the snapshot `releaseDate` falls in a
  later month, the model also gets `updatedOn`, shown as "Updated on" right
  after "Added on" in the model detail. Months are compared because the
  detail shows month and year only.
- A curated `releaseDate` in `providers/*.ts` still wins, for an id whose
  history predates this memory. `deepseek-flash` was seeded by hand with
  `firstReleaseDate: 2026-09-10`, the V4.1 Flash launch (BES-625).

## Reasoning capability sync rule

The models.dev `reasoning` boolean is never merged into the catalog: a
model's reasoning behavior comes only from the two curated fields,
`reasoning` (selectable effort levels or an on/off toggle) and
`reasoningAlwaysOn` (the model always reasons and accepts no effort
parameter). A model never carries both.

Every consumer reads those two fields through one shared helper,
`getReasoningControlState()` in `shared/utils/reasoning.ts`, which returns
`'configurable'`, `'always-on'` or `'none'`:

- the model picker's brain badge and detail badge (`ModelItem.vue`,
  `ModelDetail.vue`) show for any state but `'none'`, labeled "Always
  reasons" for `'always-on'`;
- the chat input (`useChatInput().reasoningControlState`) shows the effort
  dropdown for `'configurable'` and a forced-on, disabled reasoning button
  for `'always-on'`;
- the chat route uses it to keep forwarding reasoning text for
  `'always-on'` models, whose requested level is always `off`.

Gateway models use `getGatewayReasoningControlState()` with the catalog's
`supportsReasoning` flag: `'configurable'` on OpenRouter/Vercel,
`'always-on'` on Cloudflare (which cannot forward an effort request).

A `'configurable'` levels model whose provider documents that reasoning
cannot be switched off is curated with `reasoning.cannotDisable: true` and,
when the provider default is one of the curated levels,
`reasoning.defaultLevel` (the provider default when no effort is sent).
The effort menu then has no `Off`, and a saved or persisted `off` resolves
to the default level (`defaultLevel`, else `medium` rounded up to the next
supported level) on both client and server. A non-`off` level the model
lacks rounds up the same way; see
[`docs/chat-reasoning.md`](./chat-reasoning.md#reasoning-scale-and-the-round-up-rule).
Use this, not `reasoningAlwaysOn`, when the model still accepts an effort parameter. The
per-model audit and its sources are in
[`docs/chat-reasoning.md`](./chat-reasoning.md#models-that-cannot-disable-reasoning);
the catalog guard test fails if a model gains or loses `cannotDisable`
without updating its list.

Before this rule, the picker ORed `reasoning || reasoningAlwaysOn` while the
input read only `getReasoningCapability()`, so all ten `reasoningAlwaysOn`
models (2 xAI, 3 Moonshot, 5 Qwen at the time; `kimi-k3` has since moved to
levels, leaving 9) showed a brain badge with no control.
Never read `model.reasoning` or `model.reasoningAlwaysOn` directly in UI
code. `tests/unit/providers/reasoning-control-state.spec.ts` and the
catalog-wide block in
`tests/unit/components/ChatInput/ModelsTrigger/ModelItem.spec.ts` iterate
the whole merged catalog and fail if the badge and the control disagree.

`price.cacheRead` and `price.cacheWrite` are fetched too, from models.dev
`cost.cache_read` / `cost.cache_write`. They are carried as plain numbers
(USD per million tokens), not price strings, so they never reach UI copy and
sub-cent values such as `0.003` keep full precision. Both keys are omitted
when models.dev publishes none, and neither is part of the required fields
that fail the fetch. `getModelCostMap()` exposes them and
`buildMessageUsage()` bills cache reads and writes with them; see
`docs/providers/anthropic.md`.

Prices are rendered as strings with full precision, because
`getModelCostMap()` in `server/utils/ai/cost-map.ts` parses them back into
billing numbers. `providers/merge.ts` is covered by
`tests/unit/providers/merge.spec.ts`, which asserts that round trip against
the real catalog — keep that test passing before committing a refreshed
snapshot.

A `from $x` prefix marks context-tiered pricing (models.dev `cost.tiers`),
where the figure is the cheapest tier rather than the only one. The tiers of a
long prompt are in `cost.longPrompt` of the snapshot and become
`price.longPrompt`: from how many input tokens, and how many times more input and
output cost. The counter of an organization and of free access uses them
(`getLongPromptFactors()` in `server/utils/keys/model-meter.ts`). The cost that a
chat shows to a person does not yet.

## Why a curated id can never pull in a junk model

The join only ever looks curated ids **up** in the remote catalog; it never
iterates models.dev outward. Embedding, video, music, TTS, realtime and
open-weights models that models.dev also lists therefore cannot reach the
app, regardless of what the remote catalog grows.

## Auditing curated vs. available models

The curated-id-driven join above is deliberately one-directional: it means a
junk model can never sneak in, but it also means a genuinely new, worthwhile
model silently never appears until a human adds its id to `providers/*.ts`
first. That's exactly what happened with GPT-5.6 — it existed on models.dev
and in OpenAI's own docs for weeks before anyone noticed it was missing from
the picker, because nothing was watching for it.

`pnpm run models:fetch` now always prints a second report after the normal
curated-id lookup: the full diff between every model id models.dev lists
under the `google` and `openai` namespaces and the set of ids currently
curated in `providers/google.ts` / `providers/openai.ts`. The report is
grouped by provider and sorted newest release date first, so a fresh release
worth reviewing surfaces near the top instead of being buried under years of
embedding/TTS/video/dated-snapshot noise.

The full list is informational only — it always prints and never fails the
command. What makes a new model impossible to miss is the shorter list below
it, "New upstream models every week".
An unreviewed upstream model is expected and normal (models.dev tracks many
models this app will never curate: embeddings, TTS, video, realtime,
open-weights, and OpenAI/Google-internal chat-latest aliases). The point is
visibility, not enforcement: read the printed list occasionally, decide what
(if anything) is worth curating, same as reading
`git diff providers/data/models-dev-snapshot.json` after a fetch.

The diff logic lives in `scripts/audit-curated-models.mjs` as pure functions
(`findUncuratedModels`, `formatUncuratedModelsReport`, and the deprecated-model
pair below), kept out of `scripts/fetch-models-metadata.mjs` itself because
that script fetches the network and writes the snapshot as a side effect of
being imported — a unit test can't import it directly. Covered by
`tests/unit/scripts/audit-curated-models.spec.ts`.

The same run also prints a second, more urgent warning ahead of the
uncurated-models report: any **currently curated** id whose models.dev
`status` is `"deprecated"` right now, prefixed `⚠ DEPRECATED` so it can't be
mistaken for the routine "not curated yet" list. This is still a report, not
a hard failure — a deprecated model isn't necessarily already broken for
BYOK users — but it's a stronger signal than "here's what's new upstream."
See "Model status" below for what this caught on this pass.

## Detecting same-family successors automatically

The audit report above is read-only: a human still has to notice a new id
and hand-add it to `providers/*.ts`. `scripts/detect-model-successors.mjs`
goes one step further for the narrow, mechanical case where that human
decision is actually trivial — a new upstream id that is obviously just the
next point release of a model already curated in the exact same product
shape (same price-tier divisor, same tool set, same reasoning shape).
Example: curated `gemini-3.7-flash` plus upstream `gemini-3.8-flash` ->
propose curating `gemini-3.8-flash`.

**The family-derivation rule is generic, not per-provider.**
`parseModelFamily(id)` finds the first run of digits (and `.`/`-`
separators) in an id and replaces it with a placeholder: `gemini-3.7-flash`
-> family `gemini-{v}-flash`, version `3.7`; `gpt-5.4-nano` -> family
`gpt-{v}-nano`; `o3` -> family `o{v}`; `claude-opus-4-8` -> family
`claude-opus-{v}`. One rule handles all three providers' current id shapes
with no hardcoded per-provider regex. A future provider's ids either form a
family this rule can work with, or they don't — and if they don't, nothing
matches and nothing is proposed for that family; it just falls through to
the existing human-read uncurated-models report above. The failure mode is
always "nothing proposed," never "the wrong thing proposed."

For each family, the **template** is the highest-version currently curated
model in that family (by segment-wise numeric comparison, so `3.10` sorts
above `3.9`). A template is only used as a copy source if it passes
`isProposableTemplate()`: no curated `status`, no curated `reasoningAlwaysOn`
(an explicit guard, not incidental — see below), a price shape of exactly
`{ tokens: 1_000_000 }` (no hand-set `input`/`output`/`display`), and if it
has a curated `reasoning` block, `mode` must be `'levels'`. A template that
fails this check makes its whole family sit out the run, reported as
"needs a human" — that family isn't silently skipped forever, it's just not
mechanically copyable *this* run (for example, if `retiredAt` were ever set
without `status`, that alone would not disqualify a template; only
`status`, `reasoningAlwaysOn`, a non-standard price shape, or a non-`'levels'`
reasoning mode do).

**`reasoning.mode: 'toggle'` models are permanently ineligible as
templates, by design — not a bug.** `renderCuratedEntry()` only ever emits
a `levels` array when generating a successor's curated code, so a toggle-mode
template would produce a successor that silently loses the toggle and shows
a reasoning control the model can't honor. Before the model catalog
expansion (`docs/model-catalog-expansion-plan.md`), this excluded only a
couple of models; after it, it permanently excluded all of DeepSeek and
most of Qwen and Moonshot. Since 2026-10-15 `deepseek-flash`,
`deepseek-v4-pro`, `qwen3.8-max` and `qwen3.8-flash` are `levels` models and
no longer fall under this rule. What remains toggle-curated is the hybrid
Qwen line (23 models at the time of writing) and Moonshot's **`kimi-k2.6`**.
The weekly drift check will therefore never auto-propose a successor for
those Qwen models, nor for `kimi-k2.6` specifically — that family sits out
every run as "needs a human," permanently, not as a transient gap. This
is the intended trade-off
of a `renderCuratedEntry()` that only knows how to emit `levels`, recorded
here so it isn't later mistaken for the `modelsDevKey` bug below recurring.

**Similarly, `reasoningAlwaysOn: true` models are explicitly excluded from
ever being a template**, guarded directly in `isProposableTemplate()` rather
than left to fail incidentally on the price-shape check (a
`reasoningAlwaysOn` model has no `reasoning` object at all, so it would
otherwise pass the `mode !== 'levels'` check by having no mode to check).
This matters far more after the model catalog expansion than before it:
`reasoningAlwaysOn` went from 2 curated models to **10** (1 pre-existing xAI
+ 1 new xAI + 3 Moonshot + 5 Qwen), and to **9** once `kimi-k3` moved to
`levels` on 2026-10-15.

**Guardrails**, applied to every upstream candidate before it can become a
proposal — a hit on any of these is a skip, never a throw:

- Already curated, or listed in `DECLINED_IDS` (below).
- Doesn't parse into the same family, or isn't a strictly newer version than
  the template.
- **Duplicate-spec alias**: some *other* currently curated model on the same
  provider has upstream `cost.input`, `cost.output`, and `release_date` all
  identical to the candidate's. This is what correctly rejects bare
  `gpt-5.6` as a duplicate of curated `gpt-5.6-sol` (models.dev reports
  identical cost and release date for both) and rejects the dated Claude
  snapshot alias `claude-haiku-4-5-20251001` as a duplicate of curated
  `claude-haiku-4-5` — real cases this guard catches on the current
  catalog, not hypotheticals.
- Upstream `tool_call` isn't `true`.
- Upstream `reasoning` (boolean, from models.dev) doesn't match whether the
  template itself has a curated `reasoning` block.
- Upstream `status` is set to anything (deprecated/alpha/beta).
- Upstream `modalities.input`/`output` don't include `'text'`.
- Upstream metadata is missing any field `toSnapshotEntry()` in
  `scripts/fetch-models-metadata.mjs` requires — without this guard, a
  curated id with incomplete upstream data would make the very next
  `models:fetch` exit 3 (see "Soft failure on a retired model").
- **Price-tier band**: for both input and output cost, if the candidate is
  more than 2x costlier or cheaper than the template (symmetric — either
  direction trips it), it is NOT skipped silently — it's collected into a
  separate, report-only `priceTierFlags` list. A new price tier (like the
  declined `gpt-5-pro`/`gpt-6-astra` ids) is exactly the kind of decision
  this detector must never make on its own. The flag fires in both
  directions: on 2026-10-06 it flagged `gpt-6-luna` at 2.4x cheaper than
  the `gpt-5.6-luna` template, which is the "less than 0.5x" side of the
  band, not a premium tier. The owner added it (see "New models added this
  pass" below); the flag only means "a human decides", not "too expensive".

Only the single highest-version surviving candidate per family is kept —
never more than one proposal per family in a run.

`DECLINED_IDS` in `scripts/detect-model-successors.mjs` is a plain list of
ids a human already reviewed and rejected (see "Ids deliberately not
auto-added" below); append to it whenever declining a future proposal so
the weekly job stops re-proposing the same id.

**`scripts/detect-model-successors.mjs` honors `modelsDevKey`, the same way
`scripts/fetch-models-metadata.mjs` already does.** `findSuccessorProposals()`
looks candidates up via `catalog[provider.modelsDevKey ?? provider.id]?.models
?? {}` rather than assuming `provider.id` always matches the models.dev
catalog key. Without this, Qwen — whose `provider.id` is `'qwen'` but whose
models.dev entry lives under the top-level key `alibaba` (see "models.dev
catalog key: `alibaba`, not `qwen`" in `docs/providers/alibaba.md`) — would
silently resolve to an always-empty `{}` and the detector would propose
nothing for Qwen, forever, with no error surfaced anywhere.

**`qwen` is nonetheless still deliberately absent from
`scripts/propose-model-successors.mjs`'s `providers` array**, even with the
`modelsDevKey` fix in place. The blocker isn't the lookup — it's that the
generic `parseModelFamily`/`compareModelVersions` machinery the detector
relies on is unsound for Qwen's id shapes. Concrete proof, computed with the
real parser over the real Qwen catalog: it groups parameter-count variants
and version variants into one "family" and produces
`qwen{v}b :: qwen3-32b(3-32) > qwen3-14b(3-14) > qwen3-8b(3-8) >
qwen3.6-27b(3.6-27) > qwen3.5-27b(3.5-27)` — ranking `qwen3-32b` as *newer*
than `qwen3.6-27b`, which is simply wrong. Turning the detector loose on
Qwen today would start silently proposing against families like that one.
Adding `qwen` to the provider list is a follow-up gated on fixing (or
special-casing) the family parser for Qwen's id shapes first, not on
anything in this pass.

This is a different mechanism from "Why a curated id can never pull in a
junk model" above, not the same one: `scanProviderCandidates()` in
`scripts/detect-model-successors.mjs` does iterate every id in the
provider's remote catalog — it has to, since finding a successor means
scanning for one. What stays tightly bounded is what can ever become a
*proposal*: a candidate must parse into a family that already has an
eligible, curated template; be strictly newer than it; and pass every
guardrail below — and even then, only the single highest-version survivor
per family is kept. An upstream id that doesn't fit an already-curated
family's exact placeholder shape can never become a proposal, no matter how
the scan finds it. So the detector's *output* still follows the same
curated-first philosophy as the rest of this file: nothing reaches
`providers/*.ts` unless it already resembles something a human already
chose to curate, and even then only as a pull request a human must still
review and merge.

`scripts/propose-model-successors.mjs` is the CLI entry point
(`node scripts/propose-model-successors.mjs`, or `--dry-run` to only print
the report). It fetches the catalog via the shared `fetchCatalog()` in
`scripts/models-dev-catalog.mjs` (also used by
`scripts/fetch-models-metadata.mjs`), calls `findSuccessorProposals()`,
and — outside dry-run, when there's at least one proposal — renders each
one with `renderCuratedEntry()` and splices it into the right
`providers/*.ts` file with `insertCuratedEntry()`, which always inserts
immediately before its template's opening brace — the curated files are
newest-first, and a successor is by definition newer than the template it
extends, so it belongs ahead of it in the array. All files are
built in memory first; if any insertion fails, nothing is written and the
process exits non-zero. `scripts/detect-model-successors.mjs` is covered by
`tests/unit/scripts/detect-model-successors.spec.ts`, kept side-effect-free
for the same reason `audit-curated-models.mjs` is — a unit test can import
it directly. `scripts/propose-model-successors.mjs` itself has top-level
side effects (the network fetch, the conditional file writes), the same as
`scripts/fetch-models-metadata.mjs`, so it is not unit tested directly.

**Curated ordering convention.** The model picker renders models in the file
order of `providers/*.ts`, so curated models are ordered by version group,
newest first, and inside a group from the largest tier to the smallest (for
Anthropic: opus, then sonnet, then haiku), the same way the OpenAI and Google
files are laid out. Anthropic was once grouped by tier (every opus, then
every sonnet, then every haiku), which buried a new release of a smaller tier
far below older versions of a bigger one. `tests/unit/providers/ordering.spec.ts`
only checks the order within each family, so it cannot enforce this
cross-family grouping; it is a review-time convention. The successor proposer
splices a new id immediately before its same-family template, so a proposed
Sonnet, Haiku or Opus lands inside the previous version's group rather than in
a group of its own. A human must move it into its own version group when
reviewing the drift PR.

## Dated price changes

Providers announce price changes ahead of time (Google: Gemini 3.6 Flash and
3.8 Flash go from $0.75 / $3.75, cache read $0.075, to $1.50 / $7.50, cache
read $0.15, per million tokens on 2027-01-01). The catalog is built into the
Worker and `runtimeConfig.public`, so a price baked at build time would stay
wrong until the next deploy. Instead:

- A curated model lists the change as `pinnedCostChanges: [{ from:
  'yyyy-mm-dd', input, output, cacheRead?, cacheWrite? }]`, verified on the
  provider's price page. Each change applies field by field over the cost
  after `pinnedCost`. Pin today's price with `pinnedCost` too, so a
  models.dev refresh that already shows the new price cannot raise it early.
- `mergeModelMetadata()` keeps today's price in `price` and `priceTier`, and
  adds `priceChanges` (oldest first), each with a full formatted `price` and
  its own `priceTier`.
- `withActivePrice()` (`shared/utils/model-lifecycle.ts`) swaps in the newest
  change whose `from` day (UTC) has come. `getProviders()` applies it to the
  whole catalog once per UTC day, so the picker, tiers, tooltips and every
  `getModel()` reader see the new price from its first day, and
  `getModelCostMap()` rebuilds its map once per day, so billing follows.
  The MCP catalog applies it per model.
- The detail panel shows "The provider changes the price to ... on <date>."
  while a change is still ahead. When only the cache write price changes
  (Gemini 4 on 2027-01-12), it shows "Cache writes will cost ... from <date>."

After the day has passed and a models.dev refresh carries the new price, drop
the change and the old `pinnedCost` in one cleanup.

## Catalog size and client payload growth

The model catalog expansion in `docs/model-catalog-expansion-plan.md` (xAI
+4 text +1 image, Moonshot AI +2, Qwen +43, plus the DeepSeek retired-id
replacement) grew `providers/data/models-dev-snapshot.json` from 61 to 110
entries. The merged catalog (curated files joined against this snapshot) is
injected into `runtimeConfig.public.providers` in `nuxt.config.ts`, which
Nuxt serializes into every page's client payload — there is no
server-only/client-only split for it. Client payload therefore grows by
roughly 25-30 KB uncompressed as a direct consequence of this catalog
expansion. Acceptable for a BYOK chat picker, but worth knowing before the
next large batch of curated models is added, so the growth is a deliberate
trade-off each time rather than a surprise noticed later in a bundle-size
regression.

## Model status (deprecated/beta/alpha)

Some models.dev entries carry a `status` field (`"deprecated"`, `"beta"`, or
`"alpha"`) alongside `release_date`/`last_updated`. It's a coarse, *current*
flag, not a forward-looking retirement date — models.dev never says a model
is "leaving on \<date\>," only that it currently is or isn't deprecated.
`toSnapshotEntry()` now captures it when present (validated against a known
value list, so an unrecognized future status string is dropped rather than
persisted as-is), `ModelSnapshotEntry`/`Model` carry it as an optional field,
and `mergeModelMetadata()` passes it through untouched — same fetched-metadata
category as `releaseDate`.

`status === 'deprecated'` is enforced two ways once a model reaches this
state:

- **Picker UI**: a deprecated model is removed from the normal selectable
  list and collected into a collapsed "N legacy models" disclosure at the
  bottom of the picker (`ModelsTrigger.vue`), mirroring t3.chat's own
  pattern. Legacy rows are `aria-disabled`, expose no select or favorite
  control, and their info button still opens the detail panel, which now
  explains that the provider retired the model and it can no longer be
  picked. A model that's deprecated but already the user's current
  selection keeps resolving normally everywhere else — only the picker's
  own selection surface stops offering it as a new pick.
- **Server guard**: `useChatProvider()` (`server/utils/chats/provider.ts`)
  rejects a deprecated model id with a structured 400 before any provider
  call, closing the gap a client-side-only gate leaves open (a
  `localStorage`/devtools edit could otherwise still send a deprecated
  model id straight to the API).

As of this pass, curated ids carry deprecation state from two sources:

- **`gemini-2.5-flash-image`** — models.dev does not flag it, but Google's
  official deprecations page schedules its shutdown for 2026-10-02. The
  curated entry hand-sets `status: 'deprecated'` (curated status now
  outranks the snapshot at merge time) plus `retiredAt: '2026-10-02'`, so
  it moves to the legacy picker section and the `useChatProvider()` guard
  blocks sending with it, in new and continued chats alike.
- **`gemini-3-pro-preview`** — fully retired from models.dev (it previously
  carried `status: 'deprecated'`). Kept in the catalog via `EXEMPT_IDS` and
  fully curated in `providers/google.ts` with `status: 'deprecated'`, a
  `releaseDate`, and its passed shutdown date `retiredAt: '2026-03-09'`,
  so a user with it persisted still resolves normally while the
  legacy-section picker UI and `useChatProvider()` guard stop offering it
  as a new pick. Its successor, `gemini-3.1-pro-preview`, is already
  curated separately. The next successful `models:fetch` drops the snapshot
  row for this id — that is expected and correct; the curated half is now
  the only source of its metadata.

**`gemini-3.1-flash-lite-preview`** was ALSO flagged deprecated on an
earlier pass of this audit, but that was a genuine bug, not a "leave it in
the legacy section" case: it had already been superseded two months earlier
by a stable, non-deprecated release, `gemini-3.1-flash-lite` (released
2026-05-07 vs. the preview's 2026-03-03). The curated id, both Deep Research
`assistModel` references (`deep-research-max-preview-04-2026` and
`deep-research-preview-04-2026`), and the `forProjectMemory: true` flag were
all swapped to the stable id in `providers/google.ts` — the deprecated
preview id is no longer curated at all. The lesson: a `status: 'deprecated'`
hit on a curated id should first be checked for a same-family successor
already available upstream (often just the same name minus `-preview`, or
the next point release) before assuming the legacy-section treatment is the
right fix — swapping the id is strictly better when a real successor
exists.

## Retirement dates and how we learn about them

models.dev has no retirement data at all — it flags none of our curated
models deprecated even when the provider officially schedules shutdown
(proven: the whole gemini-2.5 family). Retirement knowledge therefore
arrives through two layers:

1. **The models.dev `status` tripwire.** The weekly drift check and every
   manual `pnpm run models:fetch` print the deprecated-model warning (see
   "Auditing curated vs. available models" above), and a fetched
   `status: 'deprecated'` flows into the merge, driving the legacy picker
   tab and the server guard automatically. This catches OpenAI-style flags,
   where models.dev does mark a model deprecated.
2. **Hand-curated `status` + `retiredAt`.** When models.dev stays silent,
   the authoritative source is the provider's official deprecation page —
   for Gemini https://ai.google.dev/gemini-api/docs/deprecations , for
   OpenAI https://platform.openai.com/docs/deprecations , for Anthropic
   https://platform.claude.com/docs/en/about-claude/model-deprecations .
   The weekly cadence already forces a human look at the fetch output;
   these pages are that human's reading list. A hand-set curated
   `retiredAt` (`yyyy-mm-dd`, shown in the model detail panel) and, when
   shutdown is near or past, a hand-set curated `status: 'deprecated'`
   are set in `providers/*.ts`; curated status outranks the snapshot.

Scraping the deprecation pages on a schedule was rejected (fragile HTML
churn for little gain) and so was API probing (this repo is 100% BYOK and
holds no provider keys — see "Optional owner-run spot-check" below).

**OpenAI's deprecations page outranks models.dev** (2026-10-06). models.dev
still showed `gpt-image-1` (shutdown 2026-10-23) and `gpt-image-1.5`,
`gpt-image-1-mini` and `chatgpt-image-latest` (shutdown 2026-12-01) as
active while OpenAI lists all four as deprecated, so none of them were
added to the catalog. When the two sources disagree, trust the provider.

**Lifecycle rule for scheduled shutdowns** (2026-10-06): a shutdown still in
the future gets curated `retiredAt` only, so the model stays selectable and
the detail panel shows the date; a model already shut down gets
`status: 'deprecated'` (plus `retiredAt`), which moves it to the legacy
section and arms the `useChatProvider()` guard. Applied to OpenAI on
2026-10-06:

- `retiredAt` only: `gpt-5`, `gpt-5-mini`, `gpt-5-nano` and `o3` (all
  2026-12-11); `gpt-5.1` and `gpt-5.4-nano` (2027-04-01).
- `status: 'deprecated'` + `retiredAt: '2026-07-23'`: `o3-deep-research` and
  `o4-mini-deep-research`, already shut down. OpenAI deep research is
  discontinued with no dedicated research-agent successor (issue #402 is
  closed as not planned; see "OpenAI deep research: discontinued" in
  `docs/deep-research.md`). The legacy
  section now holds them and `useChatProvider()` rejects new sends. There
  is no longer a selectable OpenAI research option: the Deep research
  filter lists only the two Gemini research models in the main list, and a
  chat that already persists an OpenAI research model still resolves it
  but any new send fails with "This model is no longer available".

**Retirement by date** (2026-12-21, BES-600). A model now also turns legacy
on its own from the start of its `retiredAt` day in UTC, with no deploy and
no hand-set `status`. Every check that read `status === 'deprecated'` goes
through `isModelLegacy()` in `shared/utils/model-lifecycle.ts` (deprecated,
or `isModelRetired()`): the legacy picker section and its rail counts, the
saved selection and `replacedBy` fallback, the starter model, voice model
resolution, the MCP `list_models` filter, and the `useChatProvider()` and
research start guard, whose 400 then says the model was shut down on that
date. The detail panel shows "Scheduled to retire on ..." before the day and
the shut-down notice from it. Both sides read the day in UTC
(`utcDateToday()`), so the browser and the server agree. The memory and
artifact bridge filters already compared `retiredAt` with the clock. Set
`retiredAt` to the provider's shutdown day; a hand-set `status:
'deprecated'` is still right when the provider closes a model early or for
some accounts (Kimi K2.6 and K2.7 Code, closed to new accounts).

**Curated `status: 'active'` override** (2026-12-13, BES-593). models.dev
flags models deprecated while the provider still serves them: it marked
`gpt-4.1`, `gpt-4o`, `gemini-3.1-flash-lite`, `qwen-plus` and about twenty
more as deprecated, and the legacy picker plus the `useChatProvider()` guard
would have blocked them. A curated `status: 'active'` makes the merge ignore
the fetched `deprecated` flag (nothing is stored on the merged model), and the
provider's shutdown date goes in `retiredAt`. Set it only after reading the
provider's own page, and keep `retiredAt` next to it. Checked on 2026-12-13:

- Anthropic (deprecations page): `claude-opus-4-5` retires 2027-01-22.
- OpenAI (deprecations page): `gpt-4.1`, `gpt-4.1-mini`, `gpt-4o`,
  `gpt-4o-mini` retire 2027-01-14; `gpt-5.1` and `gpt-5.4-nano` 2027-04-01.
- Google (deprecations page): `gemini-2.5-pro` and `gemini-2.5-flash` are
  `deprecated` since 2026-12-01; the ids still answer, but as
  `gemini-3.8-flash` and `gemini-3.5-flash-lite` at their prices, so each has
  `replacedBy` and no `retiredAt`; `gemini-4-argon` routes to
  `gemini-4-carbon` from 2026-12-15 (see the BES-621 review below) and `gemini-2.5-flash-image` no sooner than 2027-03-15 (the
  earlier 2026-10-02 date is superseded). `gemini-3.7-flash` and
  `gemini-3.5-flash` left AI Studio but have no shutdown date, and
  `gemini-3.1-flash-lite` and `gemini-3.1-flash-image` are active.
- Moonshot AI: the K2 series (`kimi-k2.6`, `kimi-k2.7-code`,
  `kimi-k2.7-code-highspeed`) is planned to retire by the end of December
  2026 (no exact day; `retiredAt` holds 2026-12-31). `kimi-k2.6` was the
  `forProjectMemory` model; the owner moved the flag to `kimi-k3`
  ($3 / $15 against $0.95 / $4) on 2026-12-13, because no cheaper
  non-K2 Moonshot model is curated. `kimi-k3.1-pro`, the migration target
  Moonshot names, is not curated yet.
- Alibaba Model Studio (depreciation page): `qwen3.5-plus` and
  `qwen3.5-397b-a17b` go offline 2027-01-19; `qwen3.5-122b-a10b`,
  `qwen3.5-27b`, `qwen3.5-35b-a3b`, `qwen3-vl-plus`, `qwen3-omni-flash`,
  `qwen-plus`, `qwen-flash`, `qwen3-coder-flash` and `qwen-max` 2027-03-01
  (the page says the date may move); `qwen3-vl-30b-a3b` has no date.

Snapshot fields from models.dev that were not taken on that day because the
provider pages did not confirm them: the discounted `qwen3.7-plus` and
`qwen3.8-flash` prices (the provider lists $0.4 / $1.6 and $0.15 / $0.47),
text-token output prices for the Gemini image models (billing uses the image
output price), the new Gemini image model input modalities, and new context
limits and release dates. `gpt-5.6-sol` ($5 / $30) and `gemini-4-argon`
($4 / $20) were taken from the provider price pages.

**Helper-model guard.** A `retiredAt`-only model is selectable until its date,
but helper references (an image model's `controllerModel`, a research model's
`assistModel`, the `forProjectMemory` model) call it behind the user's back.
`tests/unit/providers/helper-models.spec.ts` therefore fails when any of those
references point at a `status: 'deprecated'` model, at a model with a
`retiredAt` in any year (since 2026-12-24, BES-683), or at a model not curated
by the same provider. Referencing models that are themselves deprecated (the
deep-research pair) are skipped. So the pull request that adds a `retiredAt`
to a helper must also repoint it. The image controller moved from `gpt-5-nano`
(retires 2026-12-11) to `gpt-6-luna` for this reason, and `forProjectMemory`
followed on 2026-10-06. Both Google Deep Research helpers and the Google
`forProjectMemory` flag moved to `gemini-3.5-flash-lite` on 2026-12-24. The
OpenAI research `assistModel` (`gpt-5.4-nano`) is moot: it lives only on the
two permanently deprecated deep-research models (see "OpenAI deep research:
discontinued" in `docs/deep-research.md`).

Semantics: `status: 'deprecated'` is the **gate** — legacy tab plus the
`useChatProvider()` server guard block new chats with the model.
`retiredAt` alone is **informational** — the model stays selectable but its
detail panel shows the scheduled retirement date (`gemini-3.1-flash-lite`,
retiring 2027-05-07, is the working example).

Beware product-scoped dates: Google's Vertex AI and Gemini API (AI Studio)
deprecate models on different schedules. The Oct 16 2026 shutdown date
circulating for the gemini-2.5 text models is a Vertex AI date; the AI
Studio page announces no shutdown date for them, so they stay untouched in
the catalog.

**Anthropic lineage** (updated 2026-08-26): the previous Claude
generations (opus-4-8/4-7/4-6/4-5, sonnet-4-6/4-5) are IN the catalog as
normal selectable models. The catalog is BYOK access, not taste
curation — the app is not the provider and does not decide what users
use — and it already keeps old Gemini generations (3.1/3.5/3.6
alongside 3.7), so the same principle now covers Anthropic too: every
active mainline chat generation upstream is offered. All six are
Active ("Deprecated: N/A") in Anthropic's deprecations table; when
Anthropic actually deprecates any of them, it moves to the legacy tab
via curated `status` + `retiredAt`, like `gemini-2.5-flash-image`.
Excluded on purpose: fable-5 ($10/$50 premium tier above Opus 5 —
price overkill for a chat-only app, owner declined) and the
dated-snapshot ids (`claude-opus-4-5-20251101`,
`claude-sonnet-4-5-20250929`, `claude-haiku-4-5-20251001`), which are
the same models as their dateless aliases. Older generations (Sonnet
4, Haiku 4, Opus 4.1) are no longer listed on models.dev at all, so
there is nothing to add or retire for them. `claude-opus-4-5` and
`claude-sonnet-4-5` carry a curated `name` override because models.dev
names those aliases with a "(latest)" suffix. Curated retirement
floors ("not sooner than"): opus-5 ≥ 2027-07-24, sonnet-5 ≥ 2027-06-30,
haiku-4-5 (snapshot claude-haiku-4-5-20251001) ≥ 2026-10-15 — the
closest watch item.

## Soft failure on a retired model

If a curated id disappears from models.dev (or is listed without the fields
`toSnapshotEntry()` needs), `pnpm run models:fetch` still writes the
snapshot. For each such id it keeps that id's entry from the previous
committed snapshot, at the same position, so the price and limit refresh of
every other model is not lost. An id with no previous entry is left out, and
the catalog validation reports it. The script prints the missing and
incomplete ids to stderr, writes them as Markdown to the path in
`MISSING_MODELS_REPORT` (an empty file when nothing is missing), prints the
rest of its normal output and exits with code **3**
(`FETCH_EXIT_CURATED_IDS_MISSING` in `scripts/models-snapshot.mjs`). Exit
code 1 stays for real errors: a provider key absent on models.dev or a
network failure, where no snapshot is written.

The run stays red on purpose: a retired or renamed model is still a
deliberate edit to the catalog (remove or replace it in `providers/*.ts`, or
add it to `EXEMPT_IDS`), never silently stale values. Before BES-623
(2026-12-15) the script failed hard without writing anything, so for seven
weeks no price drift and no refresh PR reached anyone (see the BES-617
incident below). The pure logic (`pickSnapshotEntry`,
`formatMissingModelsMarkdown`, `parsePreviousSnapshot`) lives in
`scripts/models-snapshot.mjs`, covered by
`tests/unit/scripts/models-snapshot.spec.ts`.

`EXEMPT_IDS` in `scripts/fetch-models-metadata.mjs` lists the ids that are
knowingly incomplete or absent upstream — six distinct reasons, not one:

- **Not tracked by models.dev at all.** Deep Research snapshots OpenAI
  bills separately but models.dev does not track (`o3-deep-research`,
  `o4-mini-deep-research`; both are now also `status: 'deprecated'`).
- **Not on models.dev yet.** Image models released upstream before
  models.dev picked them up: `gpt-image-2.6-sunburst` and
  `gpt-image-2.6-flare` (released 2026-11-04), `gpt-image-2.5-sunburst` and
  `gpt-image-2.5-flare` (released 2026-09-08). Fully hand-curated, with
  `contextLength: 0`, `maxOutputTokens: 0` and modalities text+image ->
  image, mirroring `gpt-image-2`'s snapshot shape.
- **Retired-but-kept legacy ids** models.dev no longer publishes at all
  (`gemini-3-pro-preview`; see "Model status" above).
- **Retired upstream on 2026-12-13 (BES-223).** 38 more ids that models.dev
  stopped publishing: the retired OpenAI models (`gpt-5`, `gpt-5-mini`,
  `gpt-5-nano`, `o3`, `o4-mini`, `gpt-4.1-nano`, `o3-mini`, `o1`,
  `gpt-4-turbo`, `gpt-4`, `gpt-3.5-turbo`), `claude-sonnet-4-5` (retired
  2026-11-30), `grok-build-0.1` (retired 2026-11-19) and 24 old Qwen ids that
  DashScope pruned (`qwen3-max`, `qwen3-coder-*`, `qwen2-5-*` and the rest).
  They stay in the catalog, fully curated and `status: 'deprecated'`, so
  chats that used them keep their model name and the picker and the
  `useChatProvider()` guard treat them as legacy. Their metadata and prices
  were moved from the last snapshot into the curated files; cache-read prices
  are not carried over (curated prices hold input and output only).
  `gpt-image-2` is exempt for a different reason: models.dev now marks it
  deprecated and dropped its `cost` block, but it still works until
  2027-02-10, so it is fully curated without `status`.
- **Tracked under a different models.dev key.** `qwen3.7-flash` and
  `qwen3.5-flash` run on DashScope's international endpoint but models.dev
  tracks them only under `alibaba-cn`, not `alibaba`.
- **Tracked, but with no `cost` block.** `toSnapshotEntry()` requires
  `typeof model.cost?.input === 'number'`; a model whose models.dev entry
  omits `cost` entirely returns `null` from that function, which lands the
  id in `incompleteIds` and makes the fetch exit 3 exactly like a fully
  missing id would. `grok-imagine-image-2.0` was the first model in this
  category, followed on 2026-10-06 by `grok-imagine-image` (1.0, $0.02):
  models.dev lists both with `limit`, `modalities` and `release_date`
  fields but a null or absent `cost`. `gpt-image-2`
  doesn't need this treatment only because models.dev happens to carry a
  `cost` block for it — the exemption is triggered by the missing field,
  not by "being an image model" in general.

Exempt models carry their **full metadata in the curated file**
(`providers/*.ts`), not in the snapshot — `models:fetch` rebuilds the
snapshot from `{}` every run and skips exempt ids, so a hand-edited
snapshot row would be wiped on the next run. For a retired-but-
kept model, set curated `status: 'deprecated'` (and optionally
`releaseDate`) so the legacy picker section and `useChatProvider()` guard
keep working after the snapshot row disappears. The merge throws at import
time if any required curated field is missing — including `toolCall`,
which an exempt model must now supply explicitly in the curated file since
there is no snapshot entry for `mergeModelMetadata()` to fall back to.

## Optional owner-run spot-check

Provider-native list-model endpoints require a real provider API key, and
this project holds none — it is 100% BYOK, and adding a maintainer-side
provider credential was rejected: the models.dev soft-fail (exit 3) already catches
retirements, and key entitlement varies per key, tier and region anyway, so
one maintainer key proves nothing about what users can call.

If you want to verify by hand, swap in your own key:

```bash
curl -s https://api.openai.com/v1/models \
  -H "Authorization: Bearer $OPENAI_API_KEY" | jq '.data[].id'

curl -s "https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY" \
  | jq '.models[].name'
```

### New upstream models every week

`providers/data/reviewed-uncurated-models.json` lists, per Besidka provider
id, every uncurated models.dev id that a human reviewed and chose not to
curate, each with a one-line reason (embedding, TTS, healthcare variant,
dated snapshot, declined premium tier, third-party model on Alibaba Cloud and
so on). `models:fetch` prints the uncurated ids that are **not** in that file
as "New upstream models nobody has reviewed yet", and writes them as Markdown
to the path in `UNREVIEWED_MODELS_REPORT` when it is set. The list exists
even in a week when a curated id is missing. Each line shows the release
date, the price per million tokens when models.dev has one
(`$4 / $20 per 1M`) and the closest curated id (`closest curated:
\`gemini-4-argon\``) or `new family`, so a reviewer sees
at once which model a new id probably succeeds and what it costs.
`findClosestCuratedId` (`scripts/audit-curated-models.mjs`) splits ids into
tokens on `-` and `.` and counts the shared prefix in whole tokens. A brand
alone is no family: two shared tokens are needed (`gemini-4-hydrogen` ->
`gemini-4-argon`; `claude-fable-5-2` with no curated fable is `new family`),
except that a first token with a version digit (`qwen3`, `o3`) is brand and
version in one and counts alone, while a different first token shares nothing
(`qwen4-max` and `qwen4-35b-a3b` against `qwen3.8-max` are `new family`;
`qwen3.9-max` -> `qwen3.8-max`). Among candidates the one sharing the last
token (`max`, `flash`, `pro`) wins, then the longest shared token prefix,
then the greatest id (`gpt-6.3-astra` -> `gpt-6.1-terra`, the shared `gpt-6`
prefix being the only link). `null` prints `new family`.

The weekly drift check (below) surfaces that list every week in two places:
a "New upstream models nobody has reviewed" section in the refresh PR body,
when a PR opens, and a tracking issue (marker
`<!-- models-drift-check-unreviewed -->`, title "models.dev lists new models
to review") that it opens or comments on every run with a non-empty list and
closes once the list is empty. An `@` in a models.dev name is written as
`&#64;`, so the list never mentions a GitHub user. Before 2026-12-15 a new model with no snapshot
change and no successor proposal reached only the job summary, and the run
was green (BES-617, review of PR 1382).

To clear an entry, decide: curate the model in `providers/*.ts` after the
full impact review (defaults, free tier, prices
including web search, landing FAQ, key guides), or add its id with a reason
to the JSON file. When the detector's successor proposal is kept, the second
fetch writes the list again, so the proposed id leaves it in the PR body and
the issue. The file is checked by
`tests/unit/scripts/reviewed-uncurated-models.spec.ts`: only curated
providers, a reason for every id, and no id that is curated. `models:fetch`
prints the same problems in its log.

### Draft entries for new model families (BES-623)

The successor detector only proposes a model whose family already has a
curated member at the same price. A new family (`claude-fable-5-2`), a new
price tier or a family whose template needs a human never got a proposal,
so the refresh PR carried only a list of ids and someone had to curate
each model from scratch. Since 2026-12-16 the drift check also writes a
**draft entry** for such a model, so the PR carries a starting point a
reviewer corrects instead of an empty slot.

`scripts/detect-new-family-models.mjs` (pure logic,
`tests/unit/scripts/detect-new-family-models.spec.ts`) picks the
candidates, and `scripts/propose-new-family-drafts.mjs` (CLI, `--dry-run`
prints the report only) writes them. The rules:

- Providers: anthropic, google, openai, xai, deepseek and moonshotai.
  qwen is left out for the same reason the successor detector leaves it
  out: the family parser misreads Qwen's id shapes (parameter counts read
  as versions), and the Alibaba catalog lists many third-party models.
- Skipped: curated ids, ids in `reviewed-uncurated-models.json`, ids in
  `DECLINED_IDS`, ids the successor step proposed in the same run, and ids
  that look like aliases or snapshots (`latest`, `preview`, `-exp`, a date
  suffix such as `-20261201`, `-2026-12-01` or `-1214`).
- Eligible only with `tool_call: true`, text in and text out, no models.dev
  `status`, complete snapshot fields (the same check as the successor
  step) and a positive input and output price.
- Released within the last 120 days, and newer than every curated model of
  the same family. Only the newest id of a family is drafted.
- At most 3 drafts a run, newest first. The rest stay in the unreviewed
  list and are named under "Not drafted" in the report.
- Template: the closest curated model of the same provider whose reasoning
  matches the new model's (models.dev `reasoning`) and that is a plain chat
  model (no research, image generation, `status`, `retiredAt` or
  `reasoningAlwaysOn`, price per 1M tokens). A curated id that is a token
  prefix of the new id wins (`gpt-6.3-astra` for
  `gpt-6.3-astra-healthcare`), otherwise the one with the closest price. A
  model with no matching template is not drafted.

The draft copies tools and reasoning from the template with
`renderCuratedEntry()`, which writes `cannotDisable` and `defaultLevel`
too. It goes in as the first entry of the provider file (newest first),
the pinned provider spec gains the id the same way a successor does, and a
copied `cannotDisable` also adds the id, with the template's audited value,
to `cannotDisableDefaults` in
`tests/unit/providers/reasoning-control-state.spec.ts`
(`insertAuditedCannotDisableEntry()`). Before 2026-12-16 the successor
proposer dropped `cannotDisable` and `defaultLevel` from its entries, so a
successor of such a model would have failed that spec; it now uses the same
helpers.

In the workflow the drafts run after **Commit proposed curation**, and only
when the refreshed snapshot passed: `models:fetch` runs again so the
drafted ids get snapshot entries (exit 3 counts as a pass when every
drafted id is in the snapshot), then `scripts/validate-model-catalog.sh`.
`node scripts/drift-check-decision.mjs --drafts` (`decideDraftEntries()`)
keeps the drafts only when all three passed. Otherwise every draft is reset
away, the reason (`script`, `fetch` or `validation`) and the failed log go
into a "New model drafts dropped" section of the PR body and the job
summary, and the run does not fail: the models stay in the unreviewed list
and its issue. Kept drafts are a separate commit (`feat(models): draft an
entry for <id>`), open a refresh PR even when the snapshot did not change,
and always make it a **draft PR** with a "New model drafts" section and a
reviewer checklist.

A draft is a guess, and the bot PR is not where it gets fixed. The bot PR
gets no CI and no preview (`preview-build.yml` does not fire for a PR
opened with `github.token`), and the next Monday or Thursday run rebuilds
`chore/models-metadata-drift` from `main` and force-pushes it, which wipes
any commit a reviewer pushed there. So the review goes on its own branch:

1. Start a branch from the bot branch, named like any feature branch:
   `git fetch origin chore/models-metadata-drift`, then
   `git switch -c feat/BES-<n>-<model> FETCH_HEAD`. It carries the
   snapshot refresh and the draft commit, so nothing conflicts.
2. Do the full impact review there for every drafted model: price against
   the provider's pricing page (`pinnedCost` when models.dev differs, cache
   read and write included), tools and reasoning against the provider's
   docs, the starter and project memory models, the landing FAQ, key
   guides, and older models the new one replaces. Open a normal PR; it
   gets CI and a `pr-<n>` preview, where a test send checks the model.
3. Once that PR merges, close the bot PR. The next run finds the ids
   curated and opens a fresh refresh PR only if something is left.

To reject a draft, delete its entry and spec lines in that branch and add
the id with a reason to `reviewed-uncurated-models.json`, so it is not
drafted again.

Only ids that match `^[a-z0-9][a-z0-9.-]*$` (`SAFE_MODEL_ID_PATTERN` in
`scripts/detect-model-successors.mjs`) are drafted or even named in the
report, and `renderCuratedEntry()` refuses any other id. models.dev is a
public community repository, and a drafted id is written into
`providers/*.ts`, the specs and `$GITHUB_OUTPUT`, which CI then runs and
reads in a job with a write token: an id with a quote, a backtick or a
newline would be code. Every curated id matches the pattern. The upstream
name in the report loses backticks and control characters
(`toReportText()`), a price must be a number and a release date must look
like `YYYY-MM-DD`, because the report goes into a code fence in the PR body.

A draft step that crashes (`script`) or a refetch that fails (`fetch`)
does not turn the run red, but it raises its own Linear alert, "models.dev
drift check: new model drafts failed" (priority 3), which the next run
with a clean draft step resolves. A validation drop stays quiet: the
drafted model was simply not good enough, and it stays in the unreviewed
list. Without the alert a broken draft script would go unseen, the way the
drift check itself failed for seven weeks (BES-617).

The template's "closest price" uses the models.dev price, not a curated
`pinnedCost`, so for a template with a pinned price another template can
win. The draft is reviewed by hand anyway, so this is left as is.

## Scheduled drift check

A cron twice a week (`.github/workflows/models-drift-check.yml`,
`0 9 * * 1,4`: Monday and Thursday, also `workflow_dispatch`) runs
`pnpm run models:fetch` so a stale snapshot never silently ships. It also
runs the successor detector above, proposing same-family successors in the
same PR.

What needs a human reaches Linear, not GitHub (BES-623), through
`scripts/linear-alert.mjs` (secret `LINEAR_API_KEY`): an alert is created in
Todo, assigned to the key's owner, with a priority, updated only when its
body changes (the helper fingerprints the body, so the run link it adds
under the body does not count), and moved to Done by `--resolve`. The
weekly "models.dev lists new models to review" tracking issue stays a
GitHub issue: it is a review list, not an alert, and is assigned to the
repository variable `MODELS_DRIFT_ASSIGNEE` (default `serhii-chernenko`).
Before 2026-12-15 the failure issue landed in Linear unassigned (BES-623).

A second workflow, `.github/workflows/models-drift-watchdog.yml` (daily at
07:40 UTC), guards against a scheduled run that GitHub silently skips (it
skipped three on 2026-11-16, 23 and 30). It runs one matrix job per watched
workflow; the list holds `models-drift-check.yml` and
`voice-models-drift-check.yml`, and another scheduled check is watched by
adding its file name to `matrix.workflow` (it needs a `workflow_dispatch`
trigger). Only `schedule` and `workflow_dispatch` runs count, because the
voice check also runs on pull requests, where it succeeds without checking
anything.
`scripts/drift-watchdog-decision.mjs` (pure logic,
`tests/unit/scripts/drift-watchdog-decision.spec.ts`) takes the newest run of
that workflow that completed and was not canceled (measured from when it last started, so a
re-run counts as fresh): older than 120 hours starts one with
`gh workflow run`. 120 rather than 100: the normal Thursday to Monday gap
is 96 hours and scheduled runs start 6 to 13 hours late, so a lower limit
would dispatch an extra run on an ordinary week. The alert and the resolution use the newest run that
**succeeded** instead, so a check that runs but fails every time still
alerts: older than 192 hours (8 days), or no successful run at all, raises
an Urgent (priority 1) Linear alert titled "<workflow file> has had no
successful run for 8 days"; a successful run within 120 hours closes it
again with `--resolve` under the same title. The body is static text (no age
in hours, no run URL; the helper links the run outside the fingerprinted
body) and points at the check's own failure alert, so an unchanged state
adds no daily comment. It changes only when the dispatch starts or stops
failing, which is a real update. The decision outputs are
`age_hours` (newest completed run), `success_age_hours`, `dispatch`, `alert`
and `resolved`. A workflow that is newly added to the matrix with no run
history alerts on its first watchdog run and is dispatched.

The dispatch step has `continue-on-error: true`: a disabled or renamed
workflow, or one without `workflow_dispatch`, fails `gh workflow run` with 404
or 422, and without it the default `success()` would skip the alert exactly
then. The alert step also runs when `steps.dispatch.outcome == 'failure'`;
the alert body then says the dispatch itself failed. It keeps the 8-day
title even when that alert is not yet due, so the one `--resolve` call
closes it. When the Linear step itself fails, for example because
`LINEAR_API_KEY` was revoked, the next step opens a plain GitHub issue
"Linear alert failed for <workflow file>" and leaves an open one alone
(BES-632). Close it by hand after the key works again. The job needs only
`actions: write`, `contents: read` and `issues: write`, and no
`pnpm install`: the helper uses Node built-ins.

Step order in the job:

1. **Fetch model metadata** — `pnpm run models:fetch`, exit code captured
   without short-circuiting later steps. The step output `fetched` is true
   for exit 0 and exit 3 (a snapshot was written), and every later step
   that needs a snapshot is gated on `fetched`, not on exit 0. It also
   writes the unreviewed models list (see "New upstream models every
   week"), which the next step reads as `found` (`true`, `false`, or
   `unknown` when the catalog never loaded), and the missing models
   report (`MISSING_MODELS_REPORT`).
2. **Commit snapshot refresh** — if the snapshot file is dirty, commits
   `providers/data/models-dev-snapshot.json` directly with `git commit`
   (bot identity, `chore(models): refresh models.dev metadata snapshot`).
3. **Propose same-family successors** —
   `node scripts/propose-model-successors.mjs`, writing its own
   `proposed_count`/`proposed_ids`/`flagged_count`/`commit_subject` step
   outputs and inserting any proposed entries into `providers/*.ts` on
   disk (uncommitted at this point). It also adds each new id to the
   pinned `expectedModelIds` (and `expectedToolsById` where present) in
   `tests/unit/providers/<provider>.spec.ts`, so the PR stays green on
   `main` after merge; it hard-fails if a spec can't be spliced.
   Providers without a pinned spec (google, openai) are skipped.
4. **Refresh snapshot for proposed models** (only if a successor was
   proposed) — reruns `pnpm run models:fetch` so the newly curated id gets
   its own snapshot entry, or the next run would report it as missing. Its
   log goes to `models-fetch-proposed.log`, so `models-fetch.log` keeps the
   first fetch, and its own `fetched` output is captured: a failure (exit
   code other than 0 or 3, for example a network failure) drops the proposal
   instead of stopping the job. The decision step receives
   `PROPOSED_FETCH_EXIT` as `0` when `fetched` is true.
5. **Validate** — `scripts/validate-model-catalog.sh` runs `pnpm run lint`,
   `pnpm run typecheck` (the script runs `wrangler types` itself, so the
   Cloudflare env types are always generated first) and a
   `pnpm exec vitest run` over the model catalog suites, stopping at the
   first failure. It writes the output to a log and prints only the exit
   code, which the step stores instead of failing. This is the **only**
   validation the refresh gets before a human looks at the diff — the
   drift-check PR gets no `pull_request`-triggered CI, because
   `preview-build.yml` doesn't fire for PRs opened via `github.token`. It
   runs up to twice:
   - **with the proposed curation** on disk, when the second fetch passed
     (this also covers the refreshed snapshot);
   - **for the refreshed snapshot alone**, when the snapshot changed and
     there was no proposal or it was dropped. A fetched price or limit
     change can break the catalog tests on `main` just like a proposal can
     (see "2026-12-15: the gate ignored pinned prices" below).
6. **Drop proposed curation** — when the second fetch or the validation
   with the proposal failed, the proposal (still uncommitted) is reset
   away. A broken proposal never blocks the snapshot refresh.
7. **Decide what to report** — `scripts/drift-check-decision.mjs` (pure
   logic, `tests/unit/scripts/drift-check-decision.spec.ts`) turns the step
   outputs into `proposal_kept`, `proposal_dropped`, `proposal_drop_reason`
   (`fetch` or `validation`), `snapshot_failed`, `changed`,
   `proposal_only_failure` and `fail_run`. A step that ran but printed no
   exit code counts as failed, so an unvalidated proposal is never kept.
   `changed` is true when the snapshot was committed or a proposal was
   kept: a purely-upstream-side new release with no snapshot diff used to
   produce no PR at all, and a kept proposal opens one on its own.
   **Commit proposed curation** then makes a second `git commit` only when
   `proposal_kept` is true, covering `providers/*.ts`, the spliced
   `tests/unit/providers/*.spec.ts` and the re-refreshed snapshot, with the
   message the script computed (`feat(models): propose <id> as a
   same-family successor`, or the plural form for more than one).
   The new-model draft steps run next (see "Draft entries for new model
   families" above): they draft, refetch, validate, decide with
   `--drafts` (`drafts_kept`, `drafts_dropped`, `draft_drop_reason`,
   `open_pr`, `draft_pr`), then reset or commit the drafts.
8. Job summary gets both fetch logs, the last 80 lines of each validation
   log and, when present, the `propose-model-successors.mjs` output.
9. **Build pull request body** — a caution banner when the snapshot fails
   validation, the audit output of the fetch that matches the PR (the
   second fetch only when the proposal was kept), a "Validation" section
   (passed, or the last 80 lines of the failure), a "proposal dropped"
   section with the successor log and the failed step's log, the
   "Curated models missing on models.dev" section when the missing report
   is not empty (the previous snapshot entries were kept and each id needs a
   deliberate edit), the unreviewed models list when it is not empty, plus (when a
   successor was kept) the successor report and a reviewer checklist:
   verify capability flags against the provider's own docs, no action
   needed if satisfied, add a rejected id to `DECLINED_IDS` in
   `scripts/detect-model-successors.mjs`, a note that the proposal also
   edits `tests/unit/providers/<provider>.spec.ts`, and a note that
   price-tier-flagged ids and "needs a human" families are informational
   only.
10. **Open pull request** — by this point the working tree is clean with
    one or two local commits already made (not left uncommitted for the
    action to stage). `peter-evans/create-pull-request@v8` picks up commits
    already made during the workflow, not only uncommitted changes, so it
    pushes them as-is; `add-paths` is deliberately **not** set, because with
    it, any change outside the listed paths gets stashed and restored
    rather than included — which would silently drop the already-committed
    `providers/*.ts` changes. Title and commit-message differ depending on
    whether a successor or a draft entry was kept. When `snapshot_failed`
    is true or a draft entry was kept (`draft_pr`), the PR is a draft,
    also when last week's refresh PR is still open (`draft: always-true`,
    because `true` only applies on create); a passing week with no draft
    entry marks an existing draft ready again with `gh pr ready`. The step
    runs when `open_pr` is true: a change, or a kept draft entry.
    **Open, update or close the unreviewed models issue** then runs on
    every run that is not canceled and has a known `found` value, also
    after a failed step or a failed fetch.
11. **Fail job when the drift needs a human** (`fail_run`) — the run stays
    red when the snapshot fails the checks, or when a proposal was dropped
    and nothing else changed. In that second case no PR can open
    (create-pull-request needs a commit), so the catch-all Linear alert
    below names the proposed ids and the drop reason, and the job summary
    carries the successor log and the failed step's log.

Before 2026-12-15 the validation gate only ran when something was
proposed, so two structural failures stayed latent until the first real proposal on 2026-10-05
(issue #388): `typecheck` failed because the gitignored
`worker-configuration.d.ts` (`wrangler types`) was never generated in this
workflow, and vitest failed because the proposer added curated models
without updating the exact sets pinned in the provider specs. The
`typecheck` script now generates the env types itself (stdout silenced,
stderr kept), the proposer splices the specs, and
`tests/unit/scripts/propose-model-successors-rehearsal.spec.ts` exercises the
splice path against the real provider and spec files. It runs through the
affected-test mapping whenever `providers/*.ts`, the pinned provider specs
or the successor scripts change, and inside the drift gate itself, so a
format drift that would break the splice fails there rather than on a
Monday cron. For each proposable template (via `listProposableTemplates`)
it checks that the provider ids and the spec's `expectedModelIds` stay the
same set, that the image model stays last, and that `expectedToolsById`
gains the new id.

Because the proposer splices a successor immediately before its template,
pinned specs must not assume a fixed template position: the xai
"first model is the recommended default" test is property-based (no
`reasoning`, family `grok-{v}-non-reasoning`) for the same reason, so a
future `grok-4.21-…-non-reasoning` successor landing at index 0 does not
fail it.

### 2026-12-15: the gate ignored pinned prices (BES-617)

From 2026-10-26 to 2026-12-07 every weekly run failed in `models:fetch`:
models.dev dropped curated ids (six Qwen 2.5 models first, 34 ids by
2026-12-07). The tracking issue (#546, BES-223) stayed open for seven weeks
until #1342 and #1343 made those ids curated-only on 2026-12-14. During that
time the fetch wrote no snapshot, so no refresh PR showed the new models or
price changes.

The first run after that fix (2026-12-15) failed in the validation gate:
`merge.spec.ts` "bills every per-token model at its exact fetched cost"
compared the cost map to the raw snapshot cost and ignored the curated
`pinnedCost` added in #1343. models.dev moved `qwen3.7-plus` from $0.40 /
$1.60 to $0.276 / $1.101, the pinned price kept $0.40 / $1.60, and the test
failed exactly where `pinnedCost` was meant to win. The gate also stopped the
whole job, so no PR showed the drift. The test now expects the snapshot cost
merged with the pinned cost, and the workflow always opens the refresh PR
with the validation result instead of failing before it.

The seven silent weeks were the second half of the same problem. The fetch
script itself was the hard stop: one dropped curated id meant no snapshot, no
price drift report and no refresh PR, and its failure issue reached Linear
unassigned. BES-623 turned that hard fail into the soft fail described in
"Soft failure on a retired model" (the snapshot is written with the previous
entries kept, exit 3, the run stays red), moved the cron to Monday and
Thursday, assigned every issue the workflow opens, and added the daily
watchdog workflow for the scheduled runs GitHub skipped on 2026-11-16, 23
and 30.

- **Success:** if the snapshot changed or a successor was kept, the
  workflow opens a refresh PR (label `dependencies`) carrying one or two
  commits as above. A human still reads the diff — a refreshed snapshot can
  rename a model users already picked, and a proposed successor still needs
  its capability flags spot-checked against the provider's docs.
- **Failure:** the job stays a loud red X and one Linear alert, "models.dev
  drift check failed" (priority 2, High), is raised or updated. Both
  failure paths use that one title, so a cause that changes updates the same
  issue, and the run that finishes clean closes it. The body never holds a
  run URL, a timestamp or a log (the log is in the job summary; the helper
  links the run outside the fingerprinted body), so the same cause two weeks
  in a row adds no comment. Two disjoint paths:
  - If `models:fetch` exits non-zero, the workflow captures the exit code
    and writes the full fetch log to the job summary. For exit 3 (a curated
    id missing or incomplete, see "Soft failure on a retired model") the
    snapshot was refreshed with the previous entries, the refresh PR still
    opens, and the alert body says so, lists the ids and links that PR (a
    new refresh PR number is a real change and updates the alert). The run
    stays red anyway: the deliberate catalog edit is still made by hand.
    The body is the missing ids list, so an unchanged list adds nothing.
  - If `models:fetch` exits 0 but the refreshed snapshot fails validation
    (after the draft refresh PR is opened), a proposal is dropped with
    nothing else to PR, or any other later step fails, a catch-all step
    raises the same alert with the cause in its body. The same step fires
    when a setup step (checkout, pnpm, Node.js, install) failed before
    `models:fetch` ran, so the exit code output is empty (if checkout
    itself failed, the script is not there and no alert is sent; the run is
    red and the watchdog catches a check that never succeeds). Exit 1 and 3
    stay with the fetch-failure step, so one cause never raises two alerts.
    The "Fail job when models:fetch failed" step runs even if the alert step
    failed (for example without `LINEAR_API_KEY`), so the original failure
    is never hidden. Bot commits in this workflow skip husky hooks via a
    job-level `HUSKY: 0`, so they never run dev-machine pre-commit tooling.
- **Clean run:** the last step, "Close the drift-check failure alert",
  runs only when every step succeeded and `models:fetch` exited 0, and
  closes the alert with `--resolve`.

## Favorites are DB-persisted, not localStorage

Unlike the current-model selection (`useUserModel()`, localStorage-only),
favorited models are stored server-side on `user_settings.favoriteModels`
(a nullable JSON `string[]` column, additive migration, no SQL default)
so they sync across devices. `useUserSetting()` gained
`favoriteModels`/`setFavoriteModels`/`toggleFavoriteModel`, mirroring the
existing `sidebarPinned` field's server-value-with-localStorage-fallback
pattern exactly. The localStorage fallback key (`settings_favorite_models`,
used only while logged out or not yet synced) is declared in
`content/legal/cookie-policy.md`'s Preferences table; the DB side needs no
privacy-policy change, it's covered by that document's existing generic
"Your settings, such as your preferred model..." line.

The favorites list is computed against the *live* provider catalog, not
the raw stored ids — if a favorited model is later removed or renamed
upstream, its stale id is silently excluded from what's shown (the
favorites star tab, the favorited-models section) without ever being
deleted from what's persisted, so nothing is lost if that id ever
reappears.

## Owner action items

Nothing is required to deploy this. Specifically:

- **No new secrets or environment variables.** The picker, the fetch
  script, and the favorites feature all run with what's already
  configured.
- **No manual production migration step.** The `favoriteModels` column is
  a plain additive `ALTER TABLE ... ADD COLUMN`, no `DROP TABLE`, no
  cascade risk — CI applies D1 migrations on deploy the same as any other
  PR.
- **`pnpm run models:fetch` is a manual, occasional maintenance command**,
  not something you need to run regularly. Run it when you want to pull
  in a provider's latest pricing/context-window changes, or before adding
  a new curated model id (so its metadata is available at merge time
  instead of hitting the "no snapshot entry" hard failure). After running
  it, `git diff providers/data/models-dev-snapshot.json` and skim it
  before committing — a refreshed snapshot can rename a model users
  already picked (as happened with Nano Banana in this PR).
- **Repoint `gpt-5.4-nano` before 2027-04-01 (done 2026-10-06).**
  `forProjectMemory` moved to `gpt-6-luna`, OpenAI's named replacement.
  Project memory now requests `low` reasoning effort for OpenAI (`useOpenAI`
  with `'low'`, forwarded as `generateText({ reasoning })`) so `gpt-6-luna`
  does not fall back to its default `medium`; Google and Anthropic keep the
  provider default. The `assistModel` of the OpenAI research pair is still
  `gpt-5.4-nano` but moot: the referencing research models are permanently
  deprecated.
- **The optional provider-key spot-check** (two `curl` commands, above)
  is only useful if you suspect a specific model has quietly stopped
  working for BYOK users. It is not part of any regular workflow.

## Known trade-offs and deferred follow-ups (from the implementation review)

These were raised by an adversarial review pass, confirmed real, and
deliberately not fixed now — logged here instead of silently dropped:

- **Search only matches the model name.** Typing an old pre-rename name
  (e.g. "Gemini 2.5 Flash Image" for what's now "Nano Banana") or a
  provider name won't surface a match. Low value relative to the effort
  of indexing aliases; revisit if users report it.
- **Duplicated ARIA id construction.** `model-option-${id}` and
  `model-detail-${id}` are built independently in more than one component
  instead of through a shared helper. Nothing is broken today — tests
  pin the literal on both sides — but renaming the pattern later means
  updating every call site by hand.
- **Two independent price-string renderers** (the row tooltip vs. the
  detail panel) produce differently formatted output from the same model
  data. Cosmetic inconsistency only.
- **Capability-icon conditionals are duplicated** between the row and the
  detail panel for reasoning/web-search/deep-research (the
  image-generation one was deduplicated during review). The fifth capability
  has since arrived — the tool-calling chip driven by `model.toolCall`,
  rendered in both `ModelItem.vue` and `ModelDetail.vue` — and the
  duplication was consciously not refactored when it was added. A sixth
  would again need adding in two places.
- **Staged Escape** (closes the detail panel, then clears search, then
  closes the picker) can take up to three presses to fully dismiss.
  Deliberate — matches a pattern several command-palette-style UIs use —
  but flagged in case it reads as unresponsive.
- **Favorite model ids are never validated against the real catalog
  server-side.** An id that doesn't match any known model is stored as-is
  and simply never rendered (see "Favorites are DB-persisted" above) —
  inert, not a correctness risk, so not worth rejecting at the API layer.
- **models.dev still has no retirement *date* field**, only `release_date`
  and `last_updated` — the coarse present-tense `status` it does carry
  drives the legacy-section UI and server guard, but any "leaving on
  \<date\>" countdown needs a hand-curated date. That gap is now filled by
  curated `retiredAt` (see "Retirement dates and how we learn about them"
  above); what remains deferred is surfacing it as anything richer than
  the detail-panel sentence.
- **`isDuplicateOfCuratedSibling` only checks against already-curated
  siblings, not against other candidates in the same run.** It exists to
  reject a candidate whose upstream cost and release date exactly match an
  already-curated sibling — the real `gpt-5.6`/`gpt-5.6-sol` case it was
  built for. But it never compares two *uncurated* candidates against each
  other: two ids that are both still uncurated, share identical upstream
  cost and release date (mirroring that same `gpt-5.6`/`gpt-5.6-sol` shape
  before either one is curated), and happen to parse into different
  families could each independently pass every guardrail and both show up
  in the same weekly proposal or flag report. Not a crash risk — a human
  still reviews and merges every proposal — but it is a real scope gap in
  the duplicate-spec-alias guardrail as currently written.

## New models added this pass — confidence on capability flags

`gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5` (OpenAI) and
`gemini-3.6-flash`, `gemini-3.5-flash`, `gemini-3.5-flash-lite` (Google) were
added to the curated files this pass, found via the audit report above.

**`tool_call`/`reasoning: true` are confirmed** for all six from
models.dev's own fields, and OpenAI's docs additionally confirm web search
for `gpt-5.6-sol`/`terra`/`luna` explicitly. **`tools: ['image_generation']`
on all six is a convention copy from sibling models in the same lineage
(every `gpt-5.x`/`gemini-3.x` mainline entry already gets it), not a
per-model capability confirmed against any field models.dev exposes.** If a
model in this set turns out not to actually support image generation, a user
picking that tool would only find out at generation time. Worth a spot-check
before relying on it for a model you haven't tried yet.

A later pass added `gemini-3.7-flash` — the same-family successor of
`gemini-3.6-flash`, curated with the identical structure and the same
$0.75/$3.75 pricing, with name/description/limits pulled from the snapshot
— and bare `gpt-5.6`, whose models.dev specs are identical to
`gpt-5.6-sol` apart from id and name. The bare alias was later removed
again as unnecessary duplication; only the explicit `gpt-5.6-sol` id
stays curated (see "Ids
deliberately not auto-added" below).

A further pass added `gemini-3.8-flash` — the same-tier successor of
`gemini-3.7-flash`, curated with the identical structure and the same
$0.75/$3.75 pricing — plus twelve OpenAI ids in one batch. Five are
active mainline models: `gpt-4.1`, `gpt-4.1-mini`, `gpt-4o`, `gpt-4o-mini`,
and `o3`. The first four carry no curated `reasoning` block because
models.dev reports `reasoning: false` for them — confirmed safe, not new
risk: `getReasoningCapability()` (`shared/utils/reasoning.ts`) returns
`null` for a model with no `reasoning` field, which makes
`resolveReasoningLevelForModel()` always resolve to `'off'` for these
models regardless of what the UI requests, an already-existing code path.
`o3` does get a curated `reasoning` block, matching its sibling
`gpt-5.x`/`o1`-family entries.

The other seven are legacy adds, all flagged `⚠ DEPRECATED` by the audit
report and all retiring 2026-10-23 per OpenAI's deprecations page:
`o4-mini`, `gpt-4.1-nano`, `o3-mini`, `o1`, `gpt-4-turbo`, `gpt-4`, and
`gpt-3.5-turbo`. Each carries an explicit curated `status: 'deprecated'`
even though models.dev already flags all seven deprecated today — the
same precedent as `gemini-2.5-flash-image` above: curated status
outranks fetched, and it keeps the file self-describing if models.dev
ever flips the flag. `gpt-3.5-turbo` has `tool_call: false` upstream, so
it's curated with `tools: []`, same as `gpt-4-turbo` and `gpt-4`, which
carry no tool capability worth curating either.

**2026-10-06 refresh.** `gpt-6-sol` ($2/$10) and `gpt-6-luna`
($0.10/$0.50, the cheap tier) were added, released 2026-09-22. Both copy
the `gpt-5.6-sol`/`luna` shape (`price.tokens: 1_000_000`, `tools:
['web_search', 'image_generation']`, reasoning levels low/medium/high) and
sit newest-first above `gpt-5.6-sol`, so `ordering.spec.ts` stays green.
Both need a snapshot row before the catalog loads: without it
`toFullyCuratedModel` throws at import time, which also breaks
`nuxt.config.ts`, so typecheck and every vitest run fail.

The same pass added two image models, `gpt-image-2.5-sunburst` (editing
precision) and `gpt-image-2.5-flare` (fast everyday generation), both in
`EXEMPT_IDS`. Their `price.display` is the published token price,
`'$30 / 1M image output tokens, plus input'` (the owner's choice). The
per-image cost in `server/utils/ai/image-generation-cost.ts` is DERIVED, not
published: 439 output tokens at 1024x1024 and 343 at 1024x1536/1536x1024 at
$30/1M, from OpenAI's image token calculator, giving 0.013 (1:1) and 0.01
(2:3, 3:2) at the app's medium quality. Because the price-tier badge
parses the upper bound of `price.display`, the token price would read as
$30 and render `$$$+`, so both models also carry
`imageGeneration.costEstimate: '~$0.010–$0.013 / medium image'`, which
`resolvePriceTier()` prefers over `price.display` (the same pattern as
`research.costEstimate`) and the detail panel shows as "Image cost". A unit
test pins each `costEstimate` upper bound to `getImageGenerationCost(id,
'1:1')` so the two cannot drift. Their `controllerModel` is `gpt-6-luna`.

**GPT Image 2.6 and the end of GPT Image 2 (2026-12-24, BES-642).** OpenAI
shuts `gpt-image-2` down on 2027-02-10 and names `gpt-image-2.6-sunburst` or
`gpt-image-2.6-flare` as the replacement (deprecations page, notice of
2026-11-10). Both are curated in the 2.5 shape. OpenAI's cost table lists a
medium image at $0.04347 (1:1) and $0.03396 (2:3, 3:2), a little below GPT
Image 2 ($0.05268 and $0.04116). GPT Image 2.5 stays: it has no shutdown date
and its medium image costs $0.01317.

- `gpt-image-2.6-flare` is the image model for a chat with an OpenAI text
  model (`DEFAULT_IMAGE_MODEL_ID` in `server/utils/providers/openai.ts`).
  That id never passes the retirement check of the picker, so a unit test
  fails when it gets a `retiredAt` or a `status`.
- `gpt-image-2` has `replacedBy: 'gpt-image-2.6-flare'` next to its
  `retiredAt`. A saved selection moves to it on the shutdown day, and the
  model detail names it before and after that day.

xAI gained `grok-imagine-image` (1.0): active, flat $0.02 per image at 1K
and 2K, same shape as `grok-imagine-image-2.0`, placed after it in the
image tail. models.dev lists it with a null cost, so it is in `EXEMPT_IDS`
and fully hand-curated. The description copy, `contextLength: 64_000`,
`maxOutputTokens: 0` (copied from 2.0) and the input modalities are not
verified against a source. `getProviderGenerationOptions('xai')` sends only
`aspectRatio`, so `quality` is never sent to either image model.

Qwen gained three Omni models, `qwen3.8-omni-flash`, `qwen3-omni-flash`
and `qwen-omni-turbo` (48 -> 51 models, 15 -> 16 with web search), as
plain streaming text-chat models. The earlier blanket "never curate Omni"
rule was keyed on `audio` in the output modalities, but on DashScope audio
output is opt-in through the request `modalities` parameter (default
`["text"]`), and this app always streams, never sends `modalities` and
renders text and images only. The exclusion is narrowed to realtime, ASR,
livetranslate and audio-only models (guarded in
`tests/unit/providers/qwen.spec.ts`). `qwen3.8-omni-flash` was the first
Qwen model curated with `reasoning: { mode: 'levels', ... }` (`qwen3.8-max`
and `qwen3.8-flash` followed on 2026-10-15): it thinks by
default at `xhigh` and documents `reasoning_effort` rather than
`enable_thinking`, so `useQwen()` sends `providerOptions.qwen.reasoningEffort`
(`off` -> `'none'`, otherwise the level) and chat-title generation uses
`minimal`. `qwen3-omni-flash` uses the existing `enable_thinking` toggle and
`qwen-omni-turbo` has no reasoning. Not live-verified: that DashScope
accepts `reasoning_effort: 'none'`. Details live in
`docs/providers/alibaba.md` ("Omni models" and "Reasoning effort wiring").

## 2026-10-21 drift review (PR #465)

**`gemini-4-argon`** (Google) was added to `providers/google.ts` as its own
newer 4.x version group, ahead of `gemini-3.8-flash`. It went GA on the Gemini
API on 2026-10-13
(https://ai.google.dev/gemini-api/docs/models/gemini-4-argon). Thinking is
controlled by `thinkingLevel` (`low`/`medium`/`high`), defaults to `medium`,
and has no off switch, hence `cannotDisable: true` (pinned in
`tests/unit/providers/reasoning-control-state.spec.ts`). `@ai-sdk/google`
treats any non-2.x `gemini-` id as Gemini-3-style, so it sends
`thinkingLevel` and never the deprecated `thinkingBudget`, which returns a
400 when combined with `thinkingLevel` on Argon. Search grounding and
function calling are supported; `tools: ['image_generation']` is the same
sibling-convention copy described above, not a per-model confirmation.

**Price watch item.** $2/$10 per 1M tokens through 2026-11-30, rising to
$4/$20 from 2026-12-01 per Google's pricing page. At the new price it is
about 2x `gemini-3.1-pro-preview` on input but equal to `gpt-5.6-sol` and
below Opus, so it stays a same-tier flagship rather than a declined premium
tier (compare `claude-fable-5` and `gpt-6-astra` below). The snapshot picks
up the new rate when models.dev updates.

Other items from the same report:

- DeepSeek's `deepseek-flash` is now the 2026-10-17 "V4.1 Flash 1017" update
  upstream: a name/description/date refresh only, same id and same price.
- The 7 OpenAI ids flagged DEPRECATED in the report were already
  `status: 'deprecated'` with `retiredAt: '2026-10-23'`; no change.

**Qwen retirements and the rest of the snapshot drift.** After the bot run
for #465, models.dev flagged 25 curated Qwen ids as deprecated (they were
already shut down on 2026-10-10). Those are now hand-curated as
`status: 'deprecated'` (with `retiredAt: '2026-10-10'` where Alibaba gives a
date); the id list, successors and sources are in `docs/providers/alibaba.md`
("Retired 2026-10-10"). The refreshed snapshot also took the other upstream
drift:

- DeepSeek `deepseek-flash` and `deepseek-v4-pro` context window is now
  1,048,576 (`deepseek-v4-pro` release date 2026-08-13).
- `kimi-k2.6` release date 2026-04-20.
- `qwen3.6-flash` and `qwen3.6-35b-a3b` price changes.
- Audio input dropped from the `qwen3.5`/`qwen3.6` open models.
- `tieredPricing` flagged on several Qwen plus/flash models.
- `qwen-plus-character-ja` `toolCall` is now `false`.

## 2026-12-15 catalog review (BES-621)

The drift check had failed every week from 2026-10-26 to 2026-12-07, so no
new model reached a refresh PR for eight weeks (audit in BES-621, the owner
chose on 2026-12-15 to add every candidate, premium tier included). Every
price below was read on the provider's own page that day:

| Model | $ / 1M (input / output) | Source | Curation |
|---|---|---|---|
| `claude-fable-5-2` | 8 / 40 (cache hit 0.20) | platform.claude.com pricing | levels low/medium/high, `cannotDisable` (adaptive thinking is always on), default `high` (the API default) |
| `gemini-4-carbon` | 4 / 20 | aistudio.google.com pricing | levels low/medium/high, `cannotDisable`, default `medium` |
| `gemini-4-neon` | 3 / 15 | same | default `high` (Google's default; Besidka caps at `high`, so `xhigh` is not offered) |
| `gemini-4-hydrogen` | 1.50 / 7.50, free tier | same | default `high`, as Neon |
| `gpt-6.3-astra` | 8 / 40 (over 272K input 16 / 60) | developers.openai.com pricing | `cannotDisable` (efforts start at `low`), default `medium` |
| `gpt-6.2-sol` | 2 / 10 (over 272K 4 / 15) | same | `cannotDisable` ("rejects reasoning effort none"), default `medium` |
| `gpt-6.1-terra` | 1 / 5 (over 272K 2 / 7.50) | same | can be switched off (`none` supported) |
| `kimi-k3.1-pro` | 2 / 10 (cache hit 0.20) | platform.kimi.ai context caching page for input and cache; output from Kimi's pricing table, which only renders in a browser | as `kimi-k3`: levels low/high, `cannotDisable`; now the Moonshot `forProjectMemory` and starter model |
| `qwen4-max` | 1.50 / 4.50 | alibabacloud.com model pricing, Singapore (International) | `pinnedCost` (models.dev shows the Global price 1.413 / 4.24); toggle (`enable_thinking`); no web search |
| `qwen4-35b-a3b` | 0.06 / 0.36 | same | `pinnedCost` with a 5% cache read and 125% cache write (Qwen4 does not follow Alibaba's general cache ratios, see `docs/providers/alibaba.md`); toggle; no web search |

- **Premium tier reversed.** The owner declined Claude Fable 5 / 5.1 and
  GPT-6 Astra at $10 / $50 on 2026-10-06. Fable 5.2 and GPT-6.3 Astra cost
  $8 / $40, and the owner added both on 2026-12-15. The older ids stay out:
  they are superseded, and `gpt-6-astra` stays in `DECLINED_IDS`.
- **`gemini-4-argon` is now `status: 'deprecated'`.** Google routes every
  `gemini-4-argon` request to `gemini-4-carbon` at Carbon rates from
  2026-12-15, and the owner chose to show Carbon instead. Argon chats load,
  but a new send asks for another model. Argon has no `retiredAt`, because
  Google did not shut it down: it carries `replacedBy: 'gemini-4-carbon'`,
  so a saved Argon selection moves to Carbon (`useUserModel`) and the model
  detail says that Google now answers Argon with Gemini 4 Carbon.
  The memory model list, the memory and helper model resolvers and the
  artifact bridge skip every legacy model (`isMemoryModelSelectable`,
  `isUsableMemoryCatalogModel`, both through `isModelLegacy()`), so Argon is
  not offered there either. A saved legacy model without `replacedBy` moves to
  the starter model of its provider (`getStarterModelId`), not to the global
  default: a user with only a Moonshot key stays on Kimi.
- **`gemini-3.5-flash` and `gemini-3.7-flash` are `status: 'deprecated'`
  (2026-12-18).** Google's deprecations page keeps both endpoints but
  routes their requests to `gemini-3.6-flash` and `gemini-3.8-flash`, so
  they carry `replacedBy` like Argon and no `retiredAt`. Google also marks
  `gemini-3.1-flash-image` deprecated with no shutdown date and names
  `gemini-nano-banana-3` as its successor; it stays active until a date is
  published.
- **Qwen4 has no web search here.** DashScope's web search table lists
  Qwen4 (like Qwen3.8) as "Not supported" for the `agent` strategy on Chat
  Completions, the only path this app uses; it supports search only through
  the Responses and Anthropic-compatible APIs.
- **Kimi K3.1 Pro keeps web search** like `kimi-k3`: both use the same
  Formula `moonshot/web-search` tool. Moonshot's K3.1 Pro quickstart says
  that web search "is being updated and is not recommended for production
  workflows in the near term"; it says nothing different for K3.
- **Snapshot.** Only the ten new entries were added. Drift on already
  curated entries (Qwen cache prices, Gemini image text prices, new
  modalities) was left for the weekly refresh PR, which closes PR 1383.
- **The 32 curated models models.dev flags deprecated** were all reviewed on
  2026-12-13 (see "Curated `status: 'active'` override"); on 2026-12-15 only
  `gemini-4-argon` changed. `gemini-3.7-flash` and `gemini-3.5-flash` still
  route to their successors with no shutdown date.

## 2026-12-22 catalog review (BES-644)

The scheduled drift check proposed `gemini-helium` as a new Gemini family.
Every value below was read on Google's own pages on 2026-12-22 (Google's docs
render in the browser, but each page has a text copy at
`https://aistudio.google.com/docs/<page>.md.txt`):

| Model | $ / 1M (input / output) | Source | Curation |
|---|---|---|---|
| `gemini-helium` | 1.50 / 7.50 (cache read 0.075), free tier | aistudio.google.com pricing and model page | levels low/medium/high, `cannotDisable` (the lowest level, `minimal`, is "near-off thinking"), default `high` (Google's default); web search, code execution and the image generation tool, as Hydrogen |

- **`gemini-4-hydrogen` stays active.** Google names Helium as its successor
  at the same price, but gives Hydrogen no shutdown date and still answers its
  requests with Hydrogen itself. The owner chose on 2026-12-22 to keep both,
  so Hydrogen has no `replacedBy`.
- **An id without a version number.** `gemini-helium` is the first curated
  Gemini chat model with no number in its id. `getGoogleSearchBillingUnit()`
  read the generation from that number, so it now treats a Gemini id without
  one as billed per search query (`docs/web-search-cost-accounting.md`).
- **`gemini-3.7-flash` and `gemini-2.5-pro` have the same dated price as
  `gemini-3.8-flash`.** models.dev moved them, 3.6 Flash and 3.8 Flash to the
  2027 price early. Google charges $0.75 / $3.75 until 2026-12-31 and
  $1.50 / $7.50 from 2027-01-01, and answers 3.7 Flash and 2.5 Pro requests
  with 3.8 Flash at its rates. All four carry `pinnedCost` and
  `pinnedCostChanges` until then.
- **Other refreshed values.** Nano Banana 2 Lite has `toolCall: false`, so it
  loses its "Tool calling" badge in the picker. Two changes are not visible:
  `gemini-3.1-flash-lite` is no longer marked deprecated upstream (it was
  already curated `active`), and Grok 4.20 Multi-Agent is marked `beta`.
- **Paid cache writes from 2027-01-12.** Google starts to charge Gemini 4
  cache writes at 1.25 times the input price on that day. The API reports no
  written-token count, so the chat cost estimates it (BES-649, "Gemini 4 cache
  writes are estimated" in `docs/providers/general.md`).
- **Scribe v3 through OpenRouter (BES-631).** `elevenlabs/scribe-v3` joined the
  voice catalog at $0.20 per hour, $0.02 less than Scribe v2. Scribe v2 stays.

## 2026-12-24 catalog review (BES-695)

The successor detector proposed `claude-opus-5-6` and `claude-sonnet-5-6`.
Every value below was read on platform.claude.com on 2026-12-24:

| Model | $ / 1M (input / output) | Curation |
|---|---|---|
| `claude-opus-5-6` | 4 / 20 (cache read 0.20, write 5) | `cannotDisable`, default `medium`; web search and code execution |
| `claude-sonnet-5-6` | 2 / 10 (cache read 0.10, write 2.50) | same |

- **The proposal copied the reasoning block of the older sibling.** That was
  wrong for Sonnet 5.6, which cannot switch thinking off while Sonnet 5.5 can.
  Always check the reasoning controls of a proposed successor on the provider's
  page.
- **Preserved thinking.** Both models answer 400 when the system prompt or the
  tools change under an earlier thinking block, so both ids are in
  `ANTHROPIC_PRESERVED_THINKING_MODEL_IDS`. The detector does not add them.
- **Opus 5.5 and Sonnet 5.5 stay active.** Anthropic does not deprecate them.
  The starter and project memory model of the provider stays Claude Haiku 5.5.

## 2026-12-29 catalog review (BES-867)

The drift check listed three new models. Its draft of `kimi-k3.2-flash` failed
the test that pins the first Moonshot model, so the model was curated by hand.
Every value below was read on platform.kimi.ai and aistudio.google.com on
2026-12-29:

| Model | $ / 1M (input / output) | Curation |
|---|---|---|
| `kimi-k3.2-flash` | 0.30 / 1.20 (cache hit 0.006), one price for the whole 1M window | levels low/high, `cannotDisable`, default High; web search; first in the list, starter and `forProjectMemory` model of the provider |

- **It took the default roles of `kimi-k3.1-pro`.** Every other provider starts
  a new user on its small model, and Flash is the first small Kimi model.
  K3.1 Pro and K3 stay active: Moonshot says that Flash "complements rather
  than replaces K3.1 Pro".
- **No Medium level yet.** See `docs/providers/moonshotai.md`, "Kimi K3.2
  Flash".
- **`mindlab/macaron-v1.1-venti-ultra` and `-max` stay out**, like the other
  Macaron ids: third-party models that Alibaba hosts.
- **`gemini-4-carbon` and `gemini-4-argon`** have a maximum output of 65,536
  tokens in the refreshed snapshot (32,768 before). Google's model pages say
  the same.
- **Kimi K2.6, K2.7 Code and K2.7 Code HighSpeed** needed no change: legacy
  since 2026-12-18 with `retiredAt: '2026-12-31'`.

## Ids deliberately not auto-added (owner review needed)

Found upstream via the audit report above but intentionally left out of
`providers/*.ts` in this pass — each needs a human product decision, not an
automatic add:

- **`gpt-5-pro`, `gpt-5.2-pro`, `gpt-5.4-pro`, `gpt-5.5-pro`** — a premium
  "Pro" tier positioned above the mainline model at several times the
  price; adding a whole new price tier to the picker is a bigger surface
  decision than adding the next point release.
- **`gpt-5.2-chat-latest`, `gpt-5.3-chat-latest`** — rolling aliases
  ("-latest") that repoint to whatever OpenAI currently ships under that
  name; curating a moving target breaks the assumption that a curated id
  is a stable, specific model.
- **`gpt-5.3-codex`, `gpt-5.3-codex-spark`** — coding-agent-specialized
  variants, a different product positioning than this app's general chat
  models (also: no plain `gpt-5.3` mainline model exists upstream at all).
- **`gpt-5.6-sol`** — the curated id for this model, not a distinct
  sibling: OpenAI's own docs state "Model ID: gpt-5.6-sol (aliased as
  gpt-5.6)", and its models.dev entry is identical to bare `gpt-5.6`
  apart from id and name (same cost, description, release date). The
  bare `gpt-5.6` alias was
  briefly curated too (#367), then removed again as unnecessary
  duplication — the owner prefers the explicit Sol id — so bare
  `gpt-5.6` stays on this deliberately-not-curated list.
- **`claude-fable-5`** — a premium tier above Opus 5 ($10/$50 vs the
  $5/$25 Opus pricing); it would add another price tier to the picker,
  and the owner declined. Superseded on 2026-12-15 by the curated
  `claude-fable-5-2` (see "2026-12-15 catalog review").
- **`gpt-6-astra`** — $10/$50, 2.5x `gpt-5.6-sol`'s pricing; a genuine
  new premium price tier, not a same-tier successor. The owner declined it
  on 2026-10-06, the same call as `claude-fable-5`, and it is in
  `DECLINED_IDS` in `scripts/detect-model-successors.mjs` (pinned by
  `tests/unit/scripts/detect-model-successors.spec.ts`). The detector has no
  `gpt-{v}-astra` template, so the entry records the decision rather than
  silencing a live proposal. Superseded on 2026-12-15 by the curated
  `gpt-6.3-astra` ($8/$40); `gpt-6-astra` itself stays out.
- **`gpt-image-1`, `gpt-image-1.5`, `gpt-image-1-mini`,
  `chatgpt-image-latest`** — deprecated by OpenAI (`gpt-image-1` shuts down
  2026-10-23; the other three 2026-12-01) while models.dev still shows them
  active. OpenAI's deprecations page is authoritative (see "Retirement dates
  and how we learn about them"), so they were not added.
- **`deepseek-v4-flash`** — deprecated on models.dev and identical to the
  already curated `deepseek-flash`. **`deepseek-v4-flash-vision-exp`** is an
  experimental duplicate of `deepseek-flash` and stays out for the same
  reason.
- **`gemini-omni-flash-preview`** — models.dev shows `tool_call: false`
  and a video-only output modality; not a chat model, and still preview
  status besides.
- **`claude-fable-5-1`** — the same declined premium tier as
  `claude-fable-5` above, just a later dated release (2026-09-01).
- **`gpt-daybreak-red-latest`, `gpt-daybreak-blue-latest`** — rolling
  "-latest" aliases for cybersecurity-specialized models ($12.50/$75 and
  $4/$20); specialized positioning plus a moving target (the same reasons as
  the `gpt-5.3-codex` and `gpt-5.2-chat-latest` entries above).
- **`gemini-flash-latest`, `gemini-flash-lite-latest`** — rolling aliases of
  the already curated Flash and Flash-Lite ids; same rule as
  `gpt-5.2-chat-latest` above.
- **`gemini-3.1-flash-image-preview`, `gemini-3-pro-image-preview`** —
  preview ids of the already curated stable `gemini-3.1-flash-image` and
  `gemini-3-pro-image`.

From the model catalog expansion (`docs/model-catalog-expansion-plan.md`):

- **xAI's retired slugs** (`grok-3`, `grok-4-0709`, `grok-code-fast-1`, and
  others) — not added, not even as `status: 'deprecated'` entries. xAI
  silently redirects a retired slug to a successor model **and bills at the
  successor's price**, so a picker entry for a retired slug would
  misrepresent both which model actually answers and what it costs. They
  are also absent from models.dev entirely, so each would need its own
  `EXEMPT_IDS` entry plus full hand curation.
- **xAI video and realtime models** (`grok-imagine-video`,
  `grok-imagine-video-1.5`, `grok-imagine-video-1.5-lite`,
  `Experimental_XaiRealtimeModel`) — video
  generation and realtime voice are outside this app's capability set (chat
  + image generation + deep research only).
- **`grok-imagine-image-quality`** — retires 2026-11-02, roughly seven
  weeks after this catalog change; adding a model that would need removing
  in the same quarter is pure churn.
- **Moonshot's 13 discontinued models** — Moonshot documents them as no
  longer maintained or supported, a harder cutoff than xAI/DeepSeek's
  silent-redirect pattern, and they're absent from models.dev, so each
  would need `EXEMPT_IDS` plus hand-curated metadata for a model that most
  likely hard-404s on every send. See `docs/providers/moonshotai.md`'s
  "Owner action items" for the unverified-without-a-live-key framing.
- **Qwen's realtime, ASR and audio-only models**
  (`qwen3-omni-flash-realtime`, `qwen-omni-turbo-realtime`,
  `qwen3-asr-flash`, `qwen3-livetranslate-flash-realtime`) — realtime/ASR
  endpoints; same capability filter that already keeps embedding/TTS models
  out of every other provider's catalog. The plain streaming Omni models
  (`qwen3.8-omni-flash`, `qwen3-omni-flash`, `qwen-omni-turbo`) were
  admitted on 2026-10-06 (see "New models added this pass"), so the filter
  is now "realtime, ASR, livetranslate or audio-only", not "any Omni".
  `qwen2-5-omni-7b` stays out: Alibaba says Qwen2.5 models are no longer
  callable.
- **Two Alibaba-hosted third-party model ids**, `deepseek-v4-flash-0731` and
  `glm-5.2` — both appear in the live `alibaba` models.dev catalog (Alibaba
  resells other vendors' models on DashScope) but are excluded under the
  standing rule against curating an Alibaba-hosted copy of an id another
  provider already curates under its own name; see
  `docs/providers/alibaba.md`'s Qwen bullet for the full id-collision
  reasoning. The owner re-confirmed the ban on 2026-10-06 (`glm-5.2`,
  `deepseek-v4-flash-0731` and `kimi-k3` all stay out).

Two ids originally listed here on an earlier pass of this audit were
subsequently added, not left out — corrected in a follow-up commit:

- **`gemini-3.5-flash-lite`** is curated alongside `gemini-3.5-flash`. The
  original exclusion reasoning ("scope call, not a capability concern") was
  wrong on its own terms: `gemini-2.5-flash-lite` is already curated
  alongside `gemini-2.5-flash`, so the lite-tier sibling is this app's
  established convention for this provider, not a new product decision.
- **`gemini-3.1-flash-lite`** is curated — it's the stable, non-preview
  successor of the now-fully-removed `gemini-3.1-flash-lite-preview` (see
  "Model status" above). It retires on 2027-05-07, so no helper reference
  points at it (see "Helper-model guard").
