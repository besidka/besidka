# Direct providers: architecture and shared patterns

Besidka's BYOK model catalog is a single curated, build-time,
models.dev-backed data structure — `docs/models-data-fetching.md` documents
the catalog machinery itself. This directory is the permanent record of the
four providers added alongside the pre-existing Anthropic/Google/OpenAI
ones, of the mechanisms they needed (openai-compatible wiring, per-provider
web search, the multi-step tool loop) and of the decisions behind them. It
also holds the restored half of the routing story:
[`gateways.md`](./gateways.md) covers the optional, user-selected gateway
layer (Vercel AI Gateway, Cloudflare AI Gateway, OpenRouter) that sits on
top of these direct providers. Direct providers stay the default path; a
direct-provider key is never routed through a gateway.

Brave and Exa BYOK web search, which any model can use through the
multi-step tool loop below, are documented in
`docs/web-search-cost-accounting.md` and
`docs/gateway-restoration-and-search-providers-plan.md`.

**This file** covers the cross-cutting architecture and the patterns shared
across every direct provider. Per-provider capability decisions, wiring
details, web search implementations and owner action items live in their
own files:

| File | Covers |
| --- | --- |
| [`xai.md`](./xai.md) | Grok models, image generation (`grok-imagine-image-2.0`), xAI-specific web search/reasoning wiring |
| [`deepseek.md`](./deepseek.md) | `deepseek-flash`/`deepseek-v4-pro`, reasoning wiring, the standalone Search API wired as a client `web_search` tool, the unwired Anthropic-compatible web-search endpoint |
| [`moonshotai.md`](./moonshotai.md) | Kimi models, Formula-API web search, reasoning notes |
| [`alibaba.md`](./alibaba.md) | Qwen/Alibaba models, DashScope web search, the `qwen`-vs-`alibaba` catalog-key divergence |
| [`gateways.md`](./gateways.md) | The optional gateway layer: Vercel AI Gateway, Cloudflare AI Gateway, OpenRouter — per-gateway cost capture, reasoning, web search and image generation |

## Model catalog architecture

Added alongside the pre-existing Anthropic/Google/OpenAI providers,
following the exact same pattern documented in
`docs/models-data-fetching.md`: `providers/{xai,deepseek,moonshotai,qwen}.ts`
hold curated capabilities, merged at import time against
`providers/data/models-dev-snapshot.json`. See that doc for the full
curated-vs-fetched split, the per-field merge policy, and the `EXEMPT_IDS`
mechanism; it is not repeated here.

## Server-side wiring

Server-side wiring for each direct provider lives in
`server/utils/providers/{xai,deepseek,moonshotai,qwen}.ts`, matching the
existing `use<Provider>()` contract used by every other provider in this
app. Provider-specific wiring quirks (Moonshot's `thinking`/
`reasoning_effort` conflict guard, Qwen's `enable_thinking`/`enable_search`
body flags, xAI's image-model controller) are documented in each provider's
own file.

## Package versions

`@ai-sdk/deepseek@3.x` and `@ai-sdk/moonshotai@3.x` ship on a lower major
than this app's `ai@7`/`@ai-sdk/provider@4` line (`@ai-sdk/xai@4.x`
matches). Verified compatible via typecheck/build/full test suite, but this
was never proven with a real live API call — see each provider's own Owner
action items section. Provider-specific detail on what each package's bump
would (and wouldn't) change is recorded in
[`deepseek.md`](./deepseek.md#package-version-note) and
[`moonshotai.md`](./moonshotai.md#package-version-note).

## Web search, reasoning, and image generation across providers

Each of the three axes this catalog varies per model is handled the same
way across every direct provider: derive the capability mechanically from
the vendor's own documentation or models.dev metadata, never hand-guess it,
and never enable a control the model can't actually honor (a mismatch here
is a live-key error, not a picker cosmetic).

- **Reasoning shape** is derived mechanically from each model's models.dev
  `reasoning_options` (or, for xAI, its effort-axis metadata): a toggle
  becomes `reasoning: { mode: 'toggle' }`, an always-on model with no
  disable switch and no effort parameter becomes `reasoningAlwaysOn: true`,
  and a discrete effort axis becomes `reasoning: { mode: 'levels' }`
  mapped onto this app's `off|low|medium|high` scale. The scale stays
  capped at High by owner decision (`xhigh`/`max` target coding and
  agentic workloads, not chat), and a level the model lacks rounds up to
  the next supported one. A levels model whose effort axis has no `none`
  (the provider documents that reasoning cannot be disabled) also gets
  `cannotDisable: true` and the documented `defaultLevel`, so the app never
  offers or sends `off` for it. An effort shape the scale does not line up
  with exactly (Kimi K3's `low`/`high`/`max`, DeepSeek's `low`/`high`/`max`,
  Qwen3.8's `low`/`medium`/`xhigh`) is a levels model with the matching
  subset, not an `reasoningAlwaysOn` or toggle fallback; only a raw token
  budget with no discrete levels stays a toggle, because levels would have
  to be invented. See each provider's "Curated models" section for the
  specific derivation, and
  [`docs/chat-reasoning.md`](../chat-reasoning.md#reasoning-scale-and-the-round-up-rule)
  for the round-up rule and the audit table.
- **Web search** is enabled per model only after independently verifying
  against the provider's own official documentation that the specific model
  supports it on the specific endpoint this app actually calls — a round-3
  review challenged the empty `tools` declarations on Qwen, DeepSeek and
  Moonshot AI ("I don't believe it doesn't support web_search. their docs
  mentioned they do"), and each was verified against the provider's official
  docs on 2026-08-09, with the outcomes deliberately differing per provider:
  xAI gets `tools: ['web_search']` via `xai.tools.webSearch({})` on every
  text model except `grok-4.20-multi-agent-0309` (see [`xai.md`](./xai.md));
  Qwen gets a documented
  DashScope allowlist of specific model ids (see
  [`alibaba.md`](./alibaba.md#web-search)); Moonshot gets a Formula-API tool
  requiring the multi-step tool loop below (see
  [`moonshotai.md`](./moonshotai.md#web-search--implemented-via-the-formula-api));
  and DeepSeek got none on the endpoint this app calls, with a documented,
  unwired alternative transport (see
  [`deepseek.md`](./deepseek.md#web-search)) — superseded 2026-10-17:
  DeepSeek's standalone Search API is wired as a client function tool
  (`web_search`, $0.75 / 1,000 successful requests; see
  [`deepseek.md`](./deepseek.md#correction-2026-10-17)). Superseded conclusions are
  kept in place with a **Reversed**/**Correction** annotation rather than
  being silently rewritten, so each correction itself stays legible in the
  record.
- **Image generation** is wired through the same dedicated-image-model
  pattern for every provider that offers it: a hand-curated
  `imageGeneration: { controllerModel }` entry invoked once, outside the
  chat loop, never a chat tool the model calls mid-turn. OpenAI
  (`gpt-image-2.6-flare`), Google, and xAI (`grok-imagine-image-2.0`, see
  [`xai.md`](./xai.md#image-generation)) all follow this shape. Qwen has no
  image-generation capability on either its OpenAI-compatible endpoint or
  the evaluated `@ai-sdk/alibaba` package (see
  [`alibaba.md`](./alibaba.md#curated-models)), so it doesn't participate in
  this pattern yet; DeepSeek and Moonshot AI don't offer image generation at
  all.

### OpenAI image edits from an attached image

Until 2026-11-03 the `generate_image` tool forwarded only the controller's
text prompt to the image model, so an image attached to a GPT Image send
reached the controller (`gpt-6-luna`) but never OpenAI's Images API. "Use
exactly this background" was answered by a fresh generation from a text
description of the photo.

Now, on the direct OpenAI path only, the send passes the images on the
latest user message to the tool as `sourceImages`, and the tool calls
`generateImage({ prompt: { images, text } })`. AI SDK v7 turns `images` into
image-model files, and `@ai-sdk/openai` (4.0.102) posts to `/images/edits`
whenever files are present; a send without an attached image still sends a
plain string prompt to `/images/generations`, unchanged.

- **Which images.** `getImageEditSourceImages()`
  (`server/utils/ai/image-generation.ts`) takes the last `user` message of
  `messagesForAI` and keeps its `file` parts that are `data:` URLs with
  media type `image/png`, `image/jpeg` or `image/webp`, in their original
  order (OpenAI treats the first as the primary image), capped at 16 (the
  Images API limit for GPT image models). The media type is read from the
  `data:` URL header, because that header is what the AI SDK sends to
  OpenAI; the part's declared `mediaType` comes from the client and is
  ignored. Images from earlier turns, generated images in assistant
  messages, PDFs, GIFs and text files are not forwarded; the controller
  still sees them as before.
- **Memory budget.** The SDK decodes each image and copies it into a
  multipart body, so the edit holds several copies of every source image at
  once on a 128 MB Worker, while the per-message upload cap is 1 GB. The
  forwarded images are therefore capped at `MAX_IMAGE_EDIT_SOURCE_BYTES`
  (20 MB decoded, estimated from the base64 length). An image that would
  exceed the budget is skipped and later, smaller ones are still kept. If
  nothing fits, the send falls back to text-only generation.
- **No extra R2 reads.** `convertFilesForAI()` has already read the latest
  message's owned files from R2 one at a time (with the 5-minute KV data-URL
  cache) and replaced their `/files/` URLs with `data:` URLs, so the tool
  reuses those. The edit adds no R2 or KV connection to the send.
- **Request options.** `quality`, `outputFormat` and `outputCompression`
  are in the base options schema shared by the generation and edit
  endpoints, so `getProviderGenerationOptions('openai', …)` is unchanged.
  `inputFidelity` is deliberately not sent: OpenAI's edit guide says to omit
  it for `gpt-image-2`, and an unsupported parameter fails only with a real
  key. The edit works without it on GPT Image 2.6 Flare. No mask is sent, so
  the model edits the whole image as the prompt describes.
- **Controller prompt.** When source images are present, the tool
  description asks the controller to write the edit instruction (what to
  change and what to keep) rather than describing the whole scene again,
  and to pick the aspect ratio closest to the source.
- **Cost.** `getImageGenerationCost()` is still the per-image output
  price. An edit also bills the input image tokens, which the flat estimate
  does not include (the model's `price.display` already says "plus input").
- **Scope.** Google and xAI image models and every gateway image path are
  unchanged: their `createImageGenerationTool()` calls pass no source
  images, and gateway image generation has no tool at all (see
  [`gateways.md`](./gateways.md)).
- **Verified live** on the PR preview on 2026-11-03: a red circle on white,
  attached with "add a blue square in the top-left corner", came back with
  the circle and background kept and the square added.

### Follow-up edits of the previous generated image

A follow-up such as "make it darker" carries no attachment, and the
previous result reaches the controller only as the text "Generated file
saved in the user file library: <name> (<type>)." (`sanitizeMessageParts`
in `server/utils/files/assistant-files.ts`). Until 2026-11-04 such a send
was a fresh generation from a text prompt.

Whether a follow-up is an edit is a language decision ("make it darker"
versus "now draw a cat"), so the controller makes it, not the route:

- **Which image.** `findPreviousGeneratedImage()` walks the persisted
  history (`allMessages`, built from D1, not `messagesForAI`, where
  assistant files are already text) from the end and takes the most recent
  assistant `file` part marked `?generated=1`
  (`markUrlAsGeneratedFile`) with a PNG, JPEG or WebP media type. Images the
  user attached in earlier turns are not candidates. A gateway-generated
  image is persisted the same way, so a Gemini result can be refined with
  GPT Image after a model switch.
- **Attachments win.** When the latest message has attached images, the
  tool edits those, exactly as above, and the previous image is not
  offered. This holds for any `image/*` attachment, even one the edit
  endpoint cannot take (a GIF, HEIC or oversized image): "make this darker"
  then means the attached image, so editing the older generated one would
  be wrong.
- **The flag.** Otherwise, when a previous image exists, the tool schema
  gains an optional `editPreviousImage` boolean and the description names
  the file and says to set it only when the user asks to change, refine,
  fix or continue that image. Without a previous image the schema and
  description are the original ones, byte for byte.
- **Lazy read.** The image is read only when the controller sets the flag:
  `loadOwnedGeneratedImageDataUrl()` (`convert-files-for-ai.ts`) checks the
  `files` row for this user with `source: 'assistant'`, then uses the
  5-minute KV data-URL cache or one R2 read. A fresh generation in a chat
  with earlier images costs no extra connection. The loader closes over a
  `useFileStorage()` captured before the tool is built, because the tool
  runs inside the AI SDK loop, and it never calls `useEvent()`.
- **Same limits.** The loaded data URL goes through
  `filterImageEditSourceImages()`, the filter used for attachments (header
  media type, count cap, `MAX_IMAGE_EDIT_SOURCE_BYTES`).
- **Deleted image.** If the controller asks for an edit but the file was
  deleted or has expired, the tool fails with `source-image-unavailable`
  ("The earlier image is no longer available to edit. Attach it again, then
  try again.") instead of quietly making an unrelated image. That is a
  judgment call: the user asked for an edit, and a new image would look
  like the edit failed.
- **Logs.** `attributes.imageGeneration.source` is `attached`, `previous`
  or `none`, next to `mode`. When the loader finds nothing,
  `attributes.imageGeneration.previousImageMissing` says why: `not-owned`
  (no `files` row for this user) or `missing-object` (gone from R2 or the
  read failed). Both are under the `attributes` map, because
  `besidka-prod` is at Axiom's field cap (see
  [`../axiom-map-fields.md`](../axiom-map-fields.md)).
- **Scope.** Direct OpenAI image models only. Google and xAI image tools and
  the gateway paths are unchanged.

## Prompt caching

Cached input tokens bill at a fraction of the base input price, so every
direct provider is wired for the cheapest caching its API offers. Only
Anthropic needs an explicit switch to cache at all; everywhere else the
provider caches a repeated prompt prefix on its own and the work is routing
or nothing.

| Provider | Mechanism | Besidka sets |
|---|---|---|
| OpenAI | Implicit, 1,024+ tokens | `promptCacheKey` = slug |
| Google Gemini | Implicit, 2.5+ | Nothing |
| xAI | Implicit | `x-grok-conv-id` = slug (effect unverified) |
| DeepSeek, Moonshot, Qwen | Implicit | Nothing |
| Anthropic | Explicit `cache_control` | [`anthropic.md`](./anthropic.md) |

Gemini's implicit minimum is 2,048 tokens on 2.5 and 4,096 on 3.x.

- **OpenAI.** `useOpenAI()` takes an optional trailing `cacheKey` and, when
  given, adds `promptCacheKey` to the provider options (read as
  `prompt_cache_key` by the Responses model in `@ai-sdk/openai`). The key
  improves routing: requests sharing a key and prefix land on the same cache
  machine more often. `promptCacheRetention` and `promptCacheOptions` are
  deliberately not set, because a longer TTL costs extra.
- **xAI.** `useXai()` takes the same optional `cacheKey` and passes it as the
  `x-grok-conv-id` header to `createXai({ headers })`. xAI documents that
  header for Chat Completions; for the Responses API, which `@ai-sdk/xai`
  uses by default, it documents `prompt_cache_key` instead, and the
  installed SDK's Responses options have no such field (unknown keys are
  stripped). The header is harmless, but whether it improves Responses
  routing is unverified: confirm with `cachedInputTokens` on a live xAI chat
  before counting on it. Implicit caching works either way.
- **Google Gemini.** Implicit caching is on by default for Gemini 2.5 and
  newer. Explicit `cachedContent` is deliberately not used: it is a separate
  cache object with an hourly storage charge, which does not fit
  per-conversation chats that go idle.
- **DeepSeek, Moonshot AI, Qwen.** They cache implicitly and already report
  cache reads in usage. Nothing to set.
- **Cache key privacy.** The chat endpoint passes the chat **slug** (an
  opaque ULID) as the cache key, never `chat.id`, a user id or an email,
  because the value leaves the app. Only the chat-send switch in
  `server/api/v1/chats/[slug]/index.post.ts` passes it; title generation and
  project memory pass nothing.
- **Gateways.** Vercel AI Gateway and OpenRouter have their own switches, see
  [`gateways.md`](./gateways.md#gateway-prompt-caching).

### The current-date line

Every chat message, with or without web search and on every provider and
gateway, carries one line that states the user's calendar day, for example
`Today is Sunday, 2026-11-22 in the user's time zone (Europe/Warsaw). Use
this for "today", "tomorrow", "this week" and every other relative date.
Never take the current date from your own knowledge.` Without a known zone
the line reads `Today is Sunday, 2026-11-22 (UTC; the user's time zone is
unknown).` It is built by `buildCurrentDateInstruction()`
(`server/utils/ai/current-date-instruction.ts`) and appended by
`buildChatInstructions()` (`server/utils/ai/chat-instructions.ts`).

- **It is the last piece of the system text.** A cache entry is read only
  when everything before it is byte-identical, in the order tools, system,
  messages. The line is the only per-day change, so it goes after the memory
  block, project prompt, knowledge, skills, connectors and search clauses and
  nothing is appended after it: the project-stable prefix stays cached.
  The one exception is the tool loop's final-step instruction, which
  `prepareStep` appends on the last allowed step only; that step already
  misses the cache.
- **Day precision only.** Weekday, date and zone name: no hours, minutes or
  seconds, so the line changes once a day. The date comes from
  `Intl.DateTimeFormat('en-US')` with fixed options and `formatToParts`, so
  the bytes never depend on the reader's locale.
- **Built once per request.** The route computes the line from one `new
  Date()` at the start of the request and passes the same string to the
  knowledge budget, the main call (every step of the tool loop) and the
  search-answer continuation. The continuation's user message carries no date.
- **The zone.** The browser sends its IANA zone (`getClientTimeZoneField()`,
  `app/utils/client-time-zone.ts`) on every request to the chat route that
  can start a model call: a new message, regenerate, edit and resend, a
  tool-approval answer and a long-task round, all through one
  `prepareSendMessagesRequest`. The server reads it from the body, accepts it
  only when `isKnownTimeZone()` passes, uses it for that request and stores
  nothing. A missing or unknown zone falls back to UTC, and an invalid string
  is never echoed into the text or a log.
- **Never in tools or messages.** The date is in no tool description or tool
  schema (tools come first in the cached prefix; the Calendar tools only say
  that relative days come from the date in the system text), in no user or
  assistant message, and not in `promptCacheKey` or any other cache key. The
  search clauses keep "do not search for the current date" but name no date.

### The continuation never writes to the cache

The tool-less search-answer continuation runs with different tool
definitions than the main call and the next turn, so a cache write made
there is never read. It passes its provider options through
`omitPromptCacheControl()` (`server/utils/ai/prompt-cache-control.ts`),
which drops `anthropic.cacheControl`, `gateway.caching` and
`openrouter.cacheControl` and keeps every other key. `openai.promptCacheKey`
stays: it is a routing key with no write cost of its own. The input object is
never mutated.

Google writes to its cache on its own, so there is no switch to drop. For a
Google model whose catalog price has a `cacheWrite`, today or from a later day
(Gemini 4 and Gemini Helium), the function sends the opt-out
`google.cacheControl: { mode: 'OFF' }` instead. It stops only the writes: a
prefix that is already cached is still read at the lower price. The opt-out
needs `@ai-sdk/google` 4.0.145 or newer and takes effect on Google's side on
2027-01-12. It is sent only on the direct route, not through a gateway.

The forced last step of a tool loop has other instructions and no tools, so
its prompt is usually never read back either. `createToolLoopPrepareStep()`
adds the same Google opt-out to that step only, and the chat cost counts no
write for it (BES-689). The tool steps before it keep their writes, because
the next step reads them.

A long tool task that continues in automatic rounds is the exception. The
forced step of the next round repeats the whole forced prompt of this one and
adds to it, so its writes stay on while the step asks for a progress note
(`TOOL_ROUND_PROGRESS_INSTRUCTIONS`). A write costs a quarter of the input
price more and a read saves 95% of it, so this pays off once about one in four
continued tasks reaches the next forced step. The last round asks for a summary
instead, and gets the opt-out.

The summary of skipped files after a code run uses the same function. So do
the memory calls (`instantiateMemoryModel()`): each one is a single request
with its own chat text, so nothing reads the cached prompt later. This also
keeps the memory backfill estimate and its spend limit, which price all input
at the plain input price, right for these models. Chats keep cache writes,
because the next turn reads them, and so do artifact calls, which often repeat
one long prompt.

### Known cost limits

Cache reads are priced from models.dev `cost.cache_read`. Cache writes are
priced from `cost.cache_write` where models.dev has it, and fall back to the
input price otherwise. That makes some costs understated:

- models.dev has no `cache_write` for OpenAI, so GPT-5.6+ cache writes
  (reported by OpenAI, billed at 1.25x) are priced at 1x.
- DeepSeek, Moonshot AI, Qwen and xAI never report write tokens, so no write
  cost is recorded. Kimi does charge for writes, so Moonshot AI costs can be
  understated.

### Gemini 4 cache writes are estimated

From 2027-01-12 Google bills implicit cache writes on Gemini 4 (Carbon, Neon,
Hydrogen, Helium) at 1.25 times the input price. Cache reads stay at 5% of it,
and Gemini 3 and older models do not change. The price is a dated
`cacheWrite` in `providers/google.ts` (`docs/models-data-fetching.md`, "Dated
price changes").

The response has no count of written tokens: `UsageMetadata` in Google's API
schema of 2026-12-23 has none, and `@ai-sdk/google` reports `cacheWrite` as
undefined. `buildMessageUsage()` therefore estimates them. Every request of
4,096 input tokens or more counts its input minus its cache reads as written.
The steps of a tool loop are checked one by one, because the 4,096 floor
applies to each request. The estimate is stored in `cacheWriteTokens` with
`costEstimated: true`, so the cost shows a "~". It is an upper bound: Google
bills the last part of a prompt at the plain input price. When the SDK starts
to report a real count, that count wins and the estimate stops by itself. A
request sent with cache writes off counts as 0 written tokens
(`withOmittedCacheWrites()`).

Chat titles never reach the floor, because their source text is cut at 2,000
characters.

## Vision vs image generation in the picker

The two capabilities are deliberately never conflated and never share a
color: a violet `image-plus`/"Image generation" chip comes from
`hasImageGenerationCapability()`, while an `eye`/"Vision" chip —
`text-secondary`/`badge-secondary` — comes from `hasVisionCapability()`
(`app/utils/models-picker.ts`, reading the `model.modalities.input` data the
models.dev merge already populates). Accepted trade-off, a deliberate
product-owner decision (2026-08-09) rather than scope creep: most modern
curated models are vision-capable, so the eye chip appears on nearly every
row.

## Default-model resolution fix

`providers/index.ts`'s default-model resolution had a latent bug fixed
while adding the xAI/DeepSeek/Moonshot AI providers: a later provider's
`default: true` model would silently overwrite the global default because
the `break` only exited the inner loop. Fixed with a labeled `break outer`.
**No new model in any provider file should ever set `default: true`**
unless the intent is genuinely to change Besidka's single global default
(currently `gemini-3.5-flash-lite`; it was `gemini-2.5-flash-lite` until
2026-12-13, when Google opened 2.5 only to projects that used it before) —
"pick a sensible default per
provider" means "list it first in that provider's array," which is a
display-order convention with no functional effect, not the `default`
flag.

## Multi-step tool loop

`streamText()` defaults to `stopWhen: isStepCount(1)`, so historically every
send ran exactly one step. `server/utils/ai/tool-loop.ts` adds an opt-in
multi-step loop for the one case that genuinely needs it: a tool whose
result the *model* must read before it can answer in natural language.

**The trigger is a marker on the tool, never a heuristic.**
`withFollowUpTurn(tool)` stamps `requiresFollowUpTurn: true` onto a tool
definition; `resolveToolLoopOptions()` returns loop options only when at
least one tool in the send carries it, and `undefined` otherwise.
`undefined` spreads to nothing at the `streamText()` call site, so every
other send passes byte-identical arguments to what it passed before the
loop existed.

**"Has an `execute()`" is explicitly NOT the trigger, and using it would be
a regression.** `createImageGenerationTool()` is a client-executed tool
with a real `execute()`, and the AI SDK's own continuation condition
(client tool calls that produced results, in `streamText`'s step flush)
would happily continue past it if a blanket `stopWhen` were set — spending
a second billed generation to narrate an image the user can already see.
Image generation is single-step precisely because its tool result IS the
deliverable. Provider-executed tools are doubly safe: the SDK's
continuation condition skips tool calls flagged `providerExecuted: true`.

Moonshot's Formula-API `web_search` tool
(`server/utils/providers/moonshotai-web-search.ts`) was the first real
caller of the marker — see
[`moonshotai.md`](./moonshotai.md#web-search--implemented-via-the-formula-api).
Brave and Exa's BYOK search tools (`server/utils/search/brave.ts`,
`server/utils/search/exa.ts`) and DeepSeek's Search API tool
(`server/utils/providers/deepseek-web-search.ts`, see
[`deepseek.md`](./deepseek.md#correction-2026-10-17)) now also mark their
tool with `withFollowUpTurn()`, for the same reason: the model must read the
search results before it can answer in natural language. The loop mechanics
themselves remain proven generically by a test-only
fixture tool (`tests/fixtures/follow-up-turn-tool.ts`) driven through the
real send pipeline with a real `streamText` and a `MockLanguageModelV4`;
that fixture must never be wired into a provider builder.

**Per-turn search cap.** One model step can emit many parallel search
calls, and Anthropic keeps tools declared on the forced step, so the step
budget alone does not bound provider requests. `index.post.ts` creates one
`ExternalSearchBudget` per chat request (`server/utils/search/search-budget.ts`,
never module-global) and passes it to `getBraveWebSearchTools` /
`getExaWebSearchTools`; DeepSeek's tool builds its own per-request budget
inside `useDeepSeek`. Each `execute` spends one call before any provider
request; past `EXTERNAL_SEARCH_MAX_CALLS_PER_TURN = 12` it throws a 429
`createError` whose message tells the model to answer from the results
already gathered. A throw inside a tool `execute()` becomes a `tool-error`
part, not a stream failure, and `getExternalSearchUsage` only counts
`tool-result` parts, so a rejected call is neither fetched nor billed.
DeepSeek keeps its own cap of 8 (`DEEPSEEK_SEARCH_MAX_CALLS_PER_TURN`): a
legitimate DeepSeek turn used 7 calls, hence 8. Brave and Exa moved from 8 to
12 calls and from 3 to 8 tool steps in BES-473; see
[Searching over several rounds](../web-search-cost-accounting.md#searching-over-several-rounds-bes-473).

**Earlier turns' search output is not replayed.** `sanitizeMessagesForModelContext`
keeps only `text` and (converted) `file` parts of previous messages, so
`tool-web_search_*` outputs and `source-url` parts from earlier turns never
re-enter the model's prompt; page content costs input tokens only on the
turn that gathered it (and on that turn's later loop steps).

**History is a whitelist: text and files only.** `sanitizeMessagesForModelContext`
and `sanitizeMessageParts` (`server/utils/files/assistant-files.ts`) rebuild
every earlier message from `text` parts, as bare `{ type, text }` objects,
and `file` parts. A user file is carried or replaced by an omitted-file
note, and an assistant file becomes a text note. `reasoning`, `source-url`
and `tool-*` parts (including Moonshot's encrypted blob, which is the output
of its `tool-web_search` part), and any `providerMetadata` (Anthropic
reasoning signatures, OpenAI item ids), stay in `messages.parts` but never go
back to a provider on a later turn. They reach a provider only within the
turn that produced them, between the steps of one `streamText` call. So a
mid-chat provider switch never sends one provider's signatures, item ids or
tool results to another. The whitelist has been in place since commit
`9c79d6ab` (2026-05-04).

**Turn order gets placeholders.** `buildMessagesForModel`
(`server/utils/chats/model-turns.ts`) keeps the model-facing array strictly
alternating, for every provider, with three model-only placeholders:

- Adjacent user turns get a `(no reply)` assistant turn between them. An
  assistant reply that holds only reasoning, sources, tool parts or a failure
  notice is persisted but sanitizes to nothing, so two user turns could
  otherwise reach the provider back to back.
- Adjacent assistant turns get an `(earlier message deleted)` user turn
  between them. Single-message delete (`messages/[id].delete.ts`) removes one
  user turn and leaves its neighboring replies adjacent.
- When the underlying model provider is Google (direct, or a gateway-routed
  `google/*` model) and the history starts with an assistant turn, the same
  `(earlier message deleted)` user turn is prepended, because Google rejects
  a first turn that is not `user`. This one is Google-only.

Only `@ai-sdk/anthropic` merges adjacent same-role turns itself; the Google,
OpenAI, openai-compatible, xAI, DeepSeek and OpenRouter converters send them
separately. The alternating shape is kept so the fix does not depend on each
backend tolerating same-role runs. The placeholders never enter
`originalMessages` or persisted history. Their text is a constant, so the
prompt prefix stays stable across turns. For Anthropic, which used to merge
such turns, a chat that already holds one sees its prompt prefix change once
from that point (one cache miss, then stable).

**Source URL scheme.** Brave/Exa result URLs are third-party content. Only
`http:`/`https:` URLs become `source-url` parts
(`emitSourcesForExternalSearchResults`), and `Chat/UrlSources.vue` ignores a
click on any other scheme, both through `isHttpUrl` in
`shared/utils/http-url.ts`.

**Bounds.** `TOOL_LOOP_MAX_TOOL_STEPS` is 3 search rounds (Brave and Exa get
`EXTERNAL_SEARCH_MAX_TOOL_STEPS = 8` through `ToolLoopBudget.externalSearchSteps`,
the other web tools keep 3), plus one
guaranteed final step (`TOOL_LOOP_MAX_STEPS = TOOL_LOOP_MAX_TOOL_STEPS + 1`)
that forces an answer instead of another tool call.
`stepCountIs(TOOL_LOOP_MAX_STEPS)` stops the loop the instant a step
completes, with no regard for whether that step was itself a tool call, so
without the forced final step the model could spend its whole budget on tool
calls and the send would persist zero text — three real production rows hit
exactly this before the fix. `prepareStep()` enforces the final step by
setting `toolChoice: 'none'`, `activeTools: []` and appending an "answer now"
instruction. `toolChoice: 'none'` alone was not enough: `@ai-sdk/google`
still sends the function declarations with `functionCallingConfig.mode:
'NONE'`, and Gemini 3.8 Flash ignored it and issued a fourth search
(request `a44f03be4a43dd13`); an empty `activeTools` makes the core's
`prepareTools()` return `undefined`, so no declarations reach the wire.
Anthropic keeps its declarations: a direct Anthropic model only gets the
instruction (its API rejects `tool_use`/`tool_result` history sent without
tools), and an `anthropic/*` model routed through a gateway gets
`toolChoice: 'none'` without `activeTools: []`. **Unverified live risk:**
another provider may also reject function-call history with no tools
declared; the forced step then errors, which the continuation below
absorbs. Since `ai@7.0.153` a tool call on a step with `toolChoice: 'none'`
is no longer rejected as a `NoSuchToolError` tool part: the SDK withholds
every tool chunk of that step and ends it with one `error` chunk carrying a
`ToolChoiceViolationError` (never retried). `normalizeModelToolCallError()`
maps that error to the same `unavailable-tool` kind and
`withSearchAnswerGuarantee()` drops it as the expected forced-step rejection
(`forcedStepToolCall` and `forcedStepRejectedToolCall` set, no held error, no
`stage: 'stream'` log, no client error chunk), so the continuation still
runs.

**Search-answer continuation (the guarantee).** `withSearchAnswerGuarantee()`
(`server/utils/ai/search-answer-continuation.ts`) wraps the loop's UI stream
on loop sends only. It holds back the `finish` chunk and a recoverable
step `error`: one raised on the forced step once a search has completed, or
one raised on **any** step once a follow-up search has returned a
successful output and no answer text followed it. The second case exists
because a provider can reject the tool-result round trip itself — Cloudflare
AI Gateway's `@cf/openai/gpt-oss-120b` failed every step after a Brave
search with `400 Bad Request` (see `gateways.md`, "Cloudflare: string
message content"), which used to end the turn with the empty-answer notice
although ten sources were already gathered. An error before any successful
search output (nothing to answer from, including a turn whose searches all
failed) and an error after answer text already started keep the existing
error card. If no visible text follows
the last follow-up tool result (a step-0 preamble such as "Let me look that
up." does not count, here and in persistence's empty-answer check), it runs ONE tool-less
`streamText()` with the same model, reasoning and provider options: the
turn's model messages, with the search results flattened to plain text
(query, title, URL, optional `Published:` date, snippet; capped by result
count and characters — up to 1,500 characters per result and 32,000 in
total, since Brave and Exa now return page content rather than short
snippets; non-result text such as the tool input and error text is capped
at 600 characters) and an
answer-now instruction merged into the final user message as a single text
part (the message's own text parts are joined with a blank line first, and
its file and image parts are kept) — no tool-call history, so no provider can
reject it for missing declarations. A text-only turn therefore reaches every
provider as one piece of text. Cloudflare's `gpt-oss-120b` still rejects any
multi-text-part user message with `400 ... 'string' not in 'array'`, so the
Cloudflare request transform joins text-only arrays into one string with a
blank line (`gateways.md`, "Cloudflare: string message content"), and any new
gateway or provider with a string-only schema needs the same treatment. The results
sit inside `<untrusted_web_search_results>` delimiters that the instruction
declares information-only. Every `<` and `>` in the flattened text is
replaced with `‹`/`›`, so a title, URL, snippet, date or error text cannot
forge a closing tag however it is cased or nested (the earlier
remove-the-tag-name approach collapsed
`</untrusted_web_search_resuuntrusted_web_search_resultslts>` back into a
real closer). Every line of a multi-line snippet is indented like the
first, so a snippet cannot mimic the `N. Title` / `URL:` structure.
Level-based reasoning effort is lowered to `low` for the continuation (off
and toggle-only providers are unchanged). Its chunks
stream into the same assistant message after the tool/source parts, then a
single `finish` with metadata recomputed over loop + continuation steps.
Persisted `messages.usage` and the `ai-stream` event's `ai.tokens`/`ai.cost`
both sum the loop's recorded step usages with the continuation's (the loop's
own `totalUsage` is empty when it ended on an error); search cost is
unchanged because the continuation never searches. Only when the
continuation is also empty (or throws) are the held chunks released and the
empty-answer notice persisted as before. Aborts never trigger it, and a
text/reasoning part the failed step left open is closed before the
continuation streams. Non-retryable statuses (401, 402, 403, 404: revoked
key, billing, quota, model not found) are not held: a second call with the
same key or model would fail the same way, so the error passes through at
once and no continuation runs. A failed step emits no `finish-step`, so its
usage, if the provider billed it, is not counted. A continuation that times out
mid-stream keeps its partial text: any open text/reasoning part is closed
before the final `finish`, the abort chunk is swallowed, and available usage
is folded in. `attributes.toolLoop` on the `ai-stream` event records
`steps`, `forcedStepToolCall`, `continuationRan`,
`continuationAttempts`, `continuationProducedText`, `continuationError`
(first one wins),
`continuationTruncated`, `continuationFinishReason` (the continuation's own
finish reason; `length` with no text means it ran out of output tokens,
usually inside reasoning), `forcedStepError` (the held forced-step error text,
logged even when the continuation answers), `heldStepError`
(`{ stepNumber, error }` for any held error, forced step included;
`stepNumber` is 0-based like `prepareStep`'s, so the second model call is
`1` and the forced step is `3`) and `finishReason` (the final `finish`
chunk's, which is the main loop's when the continuation wrote nothing). The
continuation's own `timeout.totalMs` is 180s (it was 90s; see "Empty
continuations and the Kimi K3 report" below).
`timeout: { totalMs: 540_000, toolMs: 60_000 }` is set on the loop path
only. The KV generation-in-progress guard this route writes is a short
heartbeat-renewed lease, not sized from these timeouts, so it lives exactly as
long as the invocation does — see "Generation-in-progress guard" in
`docs/chats/error-handling.md`. A tool call the model itself gets wrong
(input that fails the tool's schema, or a call to a tool that is not
declared) also ends as a tool part with `state: 'output-error'`, never as a
held stream `error`; it counts as a follow-up output, so the forced step
and, if still needed, the continuation run as usual. Its `errorText` is
labeled `invalid-provider-output` (422) by `normalizeModelToolCallError()`
rather than an `unknown` 500, see
`gateways.md` ("`gpt-oss` tool-call quirks"). A tool `execute()` that
throws produces a `tool-error` output, which the model sees and answers
from, so a failing tool terminates the loop rather than retrying it.

**Empty continuations and the Kimi K3 report (2026-10-25).** Live testing
on a PR preview showed `kimi-k3` sometimes ending a search turn with the
empty-answer notice and a `null` `messages.usage`, after both
`web_search_brave` and `search_chats`; Anthropic, OpenAI, Google, xAI,
DeepSeek and `kimi-k2.6` were fine. Previews do not drain to Axiom, so the
Moonshot-side trigger is **not confirmed**. What was reproduced with a
mocked model (`tests/integration/api/chats-tool-loop.spec.ts`, "keeps the cost
of the finished steps...") is a chain that produces exactly these symptoms: a step after the
search errors or yields no text, the tool-less continuation then reasons
until its timeout and is aborted before any step completes, so its
`settle()` and `settleUsage()` both reject, no continuation result exists,
and persistence read the SDK's `result.usage`, which is empty when the loop
ended on an error. The turn billed the search step but stored no usage.
Changes:

- **Usage.** `persistAssistantMessageFromStream()` (and the `onEnd` cost log)
  sum the recorded `result.steps` whenever there are any, instead of
  trusting `result.usage`; the continuation's steps are added when it
  settled. A continuation aborted before it completes a step bills tokens the
  provider never reports, so that cost stays unknowable.
- **One retry.** A continuation that settles with no answer text (only
  reasoning, or a stream that ended early with `stop`/`other`) is retried
  once (`SEARCH_ANSWER_CONTINUATION_MAX_ATTEMPTS`); the attempts' steps and
  usage are merged. Not retried: one that failed to settle (a timeout and a
  provider error look the same there, and retrying a timeout would hit the
  same cap and double the wait) and one the model ended with `length` or
  `content-filter`. The retry is billed, so a failing continuation now costs
  two calls instead of one.
- **Timeout 90s to 180s.** `kimi-k3` cannot disable reasoning and the cap is
  total wall-clock, so a slow reasoning pass was a plausible casualty of the
  old cap. The loop's own total stays 540s.

The fallback notice is still the last resort. If it keeps appearing for
`kimi-k3` in production, read `attributes.toolLoop` in `besidka-prod`:
`continuationAttempts`, `continuationTruncated` (timeout) versus
`continuationFinishReason` (`length` or `stop` with no text) and
`heldStepError` separate a timeout from a model that answers inside
`reasoning_content` and leaves `content` empty.

**`toolMs` is cooperative, not enforced.** The AI SDK only passes it to
`execute()` as `options.abortSignal` — it never wraps the call in its own
race/cancellation. A tool that hangs without checking that signal (e.g. a
`fetch()` that omits `signal: options.abortSignal`) is never interrupted by
`toolMs`, and can hang past `totalMs` too, since nothing else force-resolves
a pending step. `totalMs` does correctly abort a hang in the *model's own*
HTTP call: `persistAssistantMessageFromStream()` sees the resulting `abort`
chunk, returns `false`, writes no assistant row, and the KV guard is still
released in the handler's `finally`. **Any real tool wired via
`withFollowUpTurn()` must thread `options.abortSignal` into its own network
I/O**, or `toolMs` does nothing for it. There is no test for a true hang —
nothing in this framework can force one to resolve — only a tool `throw` is
exercised (`tests/integration/api/chats-tool-loop.spec.ts`).

**Persistence and rendering.** Intermediate tool-call/tool-result parts land
in `messages.parts` unchanged: `normalizeAssistantMessagePartsForPersistence`
passes through every part type other than `tool-generate_image`. On the
client, the `v-if` chain in `app/pages/chats/[slug].vue` and
`app/pages/shared/[slug].vue` matches only `tool-generate_image`, error text
and `text`, so an unrecognized tool part renders nothing and throws nothing.
One cosmetic consequence worth knowing: `shouldFitMessageBubble()` returns
`false` for any part type outside `text`/`reasoning`/`step-start`/`file`, so
a message carrying a tool part loses fit-content bubble styling. How search
steps look was decided with Brave and Exa: a search tool part renders as a
reasoning step ("Searching with Brave" / "Searched with Brave", see
`app/utils/reasoning.ts`), and the results arrive as `source-url` citation
parts.

## No-key UX gating

`useUserKeys()` (`app/composables/user-keys.ts`) fetches
`GET /api/v1/profiles/keys` once into shared state and fails **open** while
loading/erroring — a slow network must never flash every model as disabled.
Every provider is gated generically by iterating `providerMeta`, so a new
provider is gated for free with zero picker-side code changes. Server-side,
the original 401-at-send-time remains the real enforcement backstop; the
picker gating is UI guidance only.

## Known gaps requiring live verification

None of the direct-provider gaps recorded across this directory were
verified against a real account/credential in the development environment
(no live API keys were available). Each was flagged by its own PR's review
and confirmed still open by the final cross-PR review. The cross-cutting
gap lives here; provider-specific gaps live in each provider's own file
(linked below).

**Real streamed chat completions** through all 11 direct-provider models (8
xAI/DeepSeek/Moonshot AI + 3 Qwen) — `pnpm run preview` (workerd) with real
keys. Qwen carries the same unverified-`enable_thinking` risk category as
the other three providers' reasoning wiring.

**Recommended pre-production gate**: one real key per provider, one message
per model, confirming a streamed completion and an Axiom event with the
expected `providerId`/`modelId`. Provider-specific live-verification gaps
and their own recommended gates are recorded in
[`alibaba.md`](./alibaba.md#known-gaps-requiring-live-verification) (Qwen
`enable_search`) and
[`moonshotai.md`](./moonshotai.md#known-gaps-requiring-live-verification)
(the Formula-API web-search tool, end to end).

## Known limitation (disclosed, not fixed)

An image attached earlier in a conversation under a vision-capable model can
still reach the provider raw on a *later* turn if the user regenerates that
same message after switching to a non-vision model mid-session —
`sanitizeMessagesForModelContext()` in
`server/utils/files/assistant-files.ts` only replaces file parts with an
"omitted" text placeholder for non-latest user messages; the latest user
message's file parts are always kept as-is regardless of the currently
selected model's vision support, since there's no new attach action for the
client-side gate to intercept. Closing this fully requires threading the
selected model's modality data into `sanitizeMessagesForModelContext()`
before it runs, which means resolving it earlier in `index.post.ts`'s request
flow, before `messagesForAI` is built. Left as a disclosed gap: the friendly
error normalization in `server/utils/chats/errors.ts`
(`looksLikeImageInputRejection`) is the safety net for that case and for any
other model whose vision support this app doesn't yet know.

## Owner action items

Nothing is required to deploy. Specifically:

- No new secrets or environment variables — this remains 100% BYOK.
- No destructive migrations — every schema change across all 8 PRs (Qwen
  included) was a purely additive `ALTER TABLE ADD COLUMN` or a TS-only enum
  widening with no SQL-level change; Qwen's `keys.provider` addition
  generated no migration file at all (`pnpm run db:generate` reported "No
  schema changes, nothing to migrate").
- The live-verification gate above is a strong recommendation, not a hard
  deploy blocker — BYOK means a failure only affects the specific user
  testing a specific provider, not the app as a whole.

**Unverifiable without a live key (model catalog expansion, 2026-09-16).**
Several decision points from that expansion
(`docs/model-catalog-expansion-plan.md` § 8) were each resolved with a
documented, best-evidence recommendation rather than a live call, because no
live key for the relevant provider is available in this environment. The
specific items are recorded in each provider's own Owner action items
section: [`xai.md`](./xai.md#owner-action-items),
[`deepseek.md`](./deepseek.md#owner-action-items),
[`moonshotai.md`](./moonshotai.md#owner-action-items), and
[`alibaba.md`](./alibaba.md#owner-action-items).
