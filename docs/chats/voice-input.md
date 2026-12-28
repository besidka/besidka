# Voice input (dictation)

Voice input turns speech into text in the chat composer (BES-23). It is
dictation, not a voice chat: nothing reaches the chat model until the user
presses Send. Speech-to-text runs on the user's own key of OpenAI, Google,
xAI, DeepSeek or Qwen, directly at that provider, or, only for a voice model
the user picked under it, through the user's own Vercel AI Gateway,
OpenRouter or Cloudflare AI Gateway account (BES-608). The browser Web Speech API
is not used, because Chrome sends its audio to Google with no key and no
choice.

The feature sits behind the `voice-input` flag (`releasedFeature`, on for
everyone, spend `none`: the spend is the user's own key, after the first-use
notice). Users turn it off in Labs.

## Files

| Area | Files |
|---|---|
| Catalog | `transcriptionModels` in `providers/openai.ts`, `google.ts`, `xai.ts`, `deepseek.ts` and `qwen.ts`, merged by `providers/merge.ts`; the curated gateway catalog in `shared/utils/voice-input-gateway-models.ts`; price helpers in `shared/utils/voice-input-price.ts`; types in `shared/types/voice-input.d.ts` |
| Shared rules | `shared/utils/voice-input.ts`: limits, zod schemas, `resolveVoiceInputModel`, the cost formula, `normalizeMessageVoiceInput`, `addVoiceInputUsage` |
| Route | `server/api/v1/voice-input/transcriptions/index.post.ts` |
| Server helpers | `server/utils/voice-input/wav.ts` (WAV check), `transcribe.ts` (route dispatch and AI SDK adapters), `gateway-transcribe.ts` (OpenRouter and Cloudflare REST), `direct-transcribe.ts` (DeepSeek and Qwen REST), `settings.ts`, `language-stats.ts` |
| Capture | `app/utils/voice-input/capture.ts`, `capture-worklet.js`, `vad.ts`, `wav.ts`, `upload-queue.ts`, `languages.ts` |
| Composer | `app/composables/voice-input.ts`, `app/composables/composer-voice-input.ts`, `app/components/ChatInput/VoiceInput/*`, `app/components/ChatInput.client.vue` |
| Picker and settings | `app/composables/voice-input-keys.ts`, `ChatInput/ModelsTrigger/VoiceModelList.vue`, the Voice chip in `GatewayRail.vue` and the voice filter and banner in `Panel.vue` (a filter over the provider and gateway views, BES-609), `Settings/VoiceInput.vue` (Quick settings and Preferences) |
| Cost | `messages.voice_input`, `server/utils/chats/context/load-chat-context.ts`, `server/utils/usage/chat-cost.ts`, `Chat/ContextPanel.vue`, `Chat/ContextMenu.client.vue` |

models.dev lists no speech-to-text models, so both catalogs are curated by
hand. Rule (BES-611): when a gateway lists a model of a direct provider and
that provider's own API serves it on the user's key, the direct catalog has
it too. Gemini 3.5 Transcribe was on Vercel and OpenRouter but missing from
Google direct until 2026-12-14. Chirp 3 stays gateway-only: it is Google
Cloud Speech-to-Text, which a Gemini API key cannot call.

## Who sees it

Voice input appears only for a user with a key that has voice models: a
direct OpenAI, Google, xAI, DeepSeek or Qwen key, or a gateway key (BES-607,
BES-608). `useVoiceInputKeys()` (`app/composables/voice-input-keys.ts`)
counts the keyed routes and fails closed: until the key summary loads, no
route counts.

- No such key: no mic, no mini mic, no hold Space, no Voice
  chip in the model picker and no Voice input section in Quick settings.
  Send stays as it was. Preferences keeps the card, with the model select
  disabled and a link to API Keys.
- Nothing saved, and a key for the provider of the default dictation model of
  the site (`/admin/default-models`, BES-797): that model shows as chosen and
  dictation uses it. The two rules below hold without such a default or key.
- One direct key and nothing saved: that provider's default model shows as
  chosen and dictation uses it, because there is nothing to choose. Gateway
  keys next to it change nothing: a gateway model is used only when picked.
- Two or more direct keys and nothing saved: the mic shows, and the first
  tap asks to choose a voice model ("Choose a voice model first."). The
  Preferences select shows "Choose a model", and the picker's Voice banner
  says "Voice input · choose a model" ("Choose a model" below `sm`, and
  "Choose a model" under a gateway). With nothing chosen no row is
  highlighted, so none looks picked.
- Gateway keys only: the first tap asks to choose a voice model under the
  gateway.
- A saved model whose key is gone: dictation does not switch to another
  provider. The first tap says the model needs that key, with "Add the key"
  and "Choose a model"; Preferences says the same in the warning color. A
  retired saved model moves to the model its catalog entry names in
  `replacedBy`, on the same provider or gateway only; without one it says it
  was retired.
- A model with a published language list can miss the language set in
  Preferences. The line under the language then says so and asks to choose
  another model. It also checks the replacement of a model that is about to
  retire, for example Ukrainian on Qwen-Audio 3.1 ASR Flash (BES-641). With
  Auto-detect it names the languages in the retiring entry's
  `replacementUnlisted`.
- The first dictation on a replacement does not start by itself. A notice
  above the message box names both models and the languages the new one does
  not list, with "Continue" and "Choose a model". "Continue" saves the new
  model, so the notice shows once. With nothing saved, only a user who
  already dictated on that provider sees it (`getReplacedVoiceInputModel()`).
- A model with a `retiredAt` day shows the same notices as a chat model
  (`app/utils/retirement-notice.ts`): the day and the replacement in its
  details in the picker, the day in the Preferences list and both under the
  list when it is selected. From that day it sits under Legacy (BES-626).
- "Choose a model" on the notice opens the model picker in its Voice filter
  (`chat-input:open-model-picker` with `{ voice: true }`), on the direct
  providers, or on the first keyed gateway when there is no direct voice
  key.
- A model whose provider has no key cannot be chosen: its picker row is
  disabled with "Key required", and its Preferences option is disabled with
  "(key required)".

## Composer behavior

- With an empty draft and a voice key, the disabled Send button becomes an
  active mic button of the same size and color (`data-mode="mic"`). It is one element that
  changes mode, so the finger does not have to move.
- While recording, the left side of the composer becomes the recording bar: a
  pulsing dot, a short label (Listening, Transcribing…, Finishing…) and a
  waveform that moves only while voice is heard. There is no timer.
- The main button becomes Stop. After Stop it shows a spinner until the last
  phrase is back, then Send. A Send tap within 600 ms of the stop is ignored,
  so a double tap on Stop never sends.
- When the draft already has text, or Regenerate is shown, a small mic sits
  next to the main button (`MiniButton.vue`, with `hitslop`).
- Esc cancels and removes the text this recording added, unless the user
  edited it meanwhile. Desktop Enter stops, waits for the last phrase and
  sends.
- Hold Space (desktop, on by default, in settings): a held Space for 350 ms
  anywhere in the focused textarea, with no selection, no modifier and no
  IME composition, records until it is released; the space it typed is
  removed when the hold is recognized. A tap still types a space. Losing focus stops the recording.
  While Space is held, its auto-repeat is swallowed even before the hold is
  recognized, so holding Space to type several spaces does not work while
  the setting is on (review N13, accepted; the setting turns it off).
- Text lands at a tracked anchor, phrase by phrase, through the
  `insertText` helper of `useMarkdownTextarea`, so native undo keeps working.
  The anchor follows edits the user makes elsewhere in the text.
- A recording stops on Stop, Space release, 8 s without voice, 10 s without
  any new text (noise the gate let through, owner request BES-604), 5 minutes, the message length limit, more than five phrases waiting (slow connection), a
  lost microphone, and when the page is hidden. Every stop other than the
  user's shows a notice that says why.
- The 10 s rule runs only when a phrase comes back with empty text, the
  user is not speaking at that moment and no later phrase is waiting. It
  never runs on quiet frames: the gate closes after 0.25 s of quiet but a
  phrase is cut only after 0.6 s, so a breath in a long phrase looked like
  silence and stopped a user mid-sentence (review B4).
- The silence stop notice shows once per user, then never again: the owner
  found it annoying on every stop (2026-12-14). `silenceNoticeSeen` in
  `user_settings.voice_input` remembers it; MCP neither shows nor sets it.
- An OpenAI `expired_secret_key` or `expired_api_key` answer shows "Your
  OpenAI key has expired" with a fix to replace it on API Keys. The preview
  test account's earlier 401s were an expired key, not a missing scope.

## Capture and phrases

`getUserMedia` with echo cancellation, noise suppression and auto gain, an
`AudioWorklet` that posts about 30 ms of samples with their RMS, and
`PhraseCutter`, a small voice gate with an adaptive noise floor:

- voice is 10 dB over the floor and above -50 dBFS; the gate opens after
  60 ms and closes after 250 ms;
- a phrase ends after 600 ms of silence with at least 0.5 s of voice, or
  after 1.2 s of silence with at least 0.15 s of voice;
- a phrase is cut at its quietest recent frame once it reaches 12 s;
- 0.3 s of audio before the voice is kept so first syllables are not lost;
- silence alone never becomes a request, so silence costs nothing.

Each phrase is resampled to 16 kHz and encoded as mono PCM16 WAV in the
browser, so the server can measure its length itself. Phrases go one at a
time, in order (`VoiceInputUploadQueue`): at most five waiting, three failed
ones kept in memory for Retry, never in browser storage.

The worklet is imported with Vite's `?url` so it ships under `/_nuxt/`. A
`.js` file anywhere else matches the prepared "Probe paths" WAF rule
(`docs/static-page-cache.md`), and `waf-blocked-paths.spec.ts` fails on it.

iOS: `navigator.audioSession.type` is set to `play-and-record` while
recording and back to `auto` after. In-app browsers on iOS (Instagram,
Telegram and similar) get a notice to open the page in Safari instead.

## Routes and models (BES-608)

A voice model lives on a route: a direct provider (`openai`, `google`,
`xai`, `deepseek`, `qwen`) or a gateway (`vercel`, `openrouter`,
`cloudflare`). The saved id is the model id for a direct model and
`<gateway>:<gateway model id>` for a gateway model. A message stores
`{ model, provider: route }`, and `normalizeMessageVoiceInput` looks the pair
up, so the same model id on two routes never mixes.

- **No "Automatic"** (owner decision, BES-629, 2026-12-15). It used to walk
  a fixed order of direct providers (OpenAI, Google, xAI, DeepSeek, Qwen)
  with no regard to price or the dictation language (it picked DeepSeek,
  which drops the language hint and has no Ukrainian, over Qwen), and chat
  models have no automatic choice either. `resolveVoiceInputModel` now
  returns the saved model while it is active and keyed. When nothing is saved
  it returns the site's default model if it is keyed (BES-797), then the only
  direct provider's default, and `null` otherwise. The site's default is one
  named model that the user sees as chosen, never "Automatic". A gateway
  model is used only when the user saved it (project rule 9). The server
  answers 422 `voice-input-no-model` when a key exists but no model can be
  used, and 422 `voice-input-no-key` when no voice key exists.
- **Gateway catalogs are curated**, not fetched: no catalog states languages,
  and OpenRouter's price units vary. Stream-only models, models a gateway has
  scheduled to shut down, `:free`/`:batch` variants and $0 listings are left
  out (`tests/unit/providers/transcription-models.spec.ts` guards it).
- **Adapters.** OpenAI, Google, xAI and Vercel use the AI SDK
  (`doGenerate()`). OpenRouter is JSON `POST /api/v1/audio/transcriptions`
  with base64 WAV and an ISO 639-1 `language`; its `usage.cost` is only
  logged as `providerCost`, the stored cost always comes from the catalog.
  Fish Audio Transcribe 1 Pro writes speaker markers and emotion cues into
  the text by default, so the request turns both off in `provider.options`.
  On Vercel, Deepgram Nova-3 hears English unless it gets a language, so
  with Auto-detect the request asks it to detect one. It also writes lowercase
  text without punctuation unless `punctuate` and `smartFormat` are on.
  Cloudflare runs on the user's own account id and Workers AI token over
  REST, never Besidka's `AI` binding: `@cf/openai/whisper` and
  `@cf/deepgram/nova-3` take raw WAV on `/ai/run/<model>`,
  `@cf/openai/whisper-large-v3-turbo` takes JSON base64, and partner models
  (`xai/`, `elevenlabs/`, `assemblyai/`) take the `/ai/run` envelope
  `{ model, input }` with `cf-aig-gateway-id` and
  `cf-aig-collect-log-payload: false`. A gateway header on the path form
  answers error 7000, so `@cf` models send none. Error code 2044 means the
  gateway needs the provider's key stored in it. DeepSeek is multipart
  `file` on `/v1/tools/asr` with no model or language. Qwen is
  `qwen3-asr-flash` on the Singapore compatible-mode chat endpoint, the WAV
  as a data URI and the hint in `asr_options.language`.
  `qwen-audio-3.1-asr-flash` (BES-641) answers only on the native
  `multimodal-generation` endpoint of the same host: the same data URI, the
  hint in `parameters.language_hints`, tokens and whole seconds in `usage`,
  and no detected language in the answer. Its published language list has no
  Ukrainian, so a hint that is not on the list is not sent, and
  `qwen3-asr-flash` stays the Qwen default until it retires on 2027-03-01.
- **Language icon** in the picker: no icon for one language, yellow for 2 to
  14, green for 15 or more (owner, 2026-12-14), gray for a model whose
  provider publishes no list (`VOICE_INPUT_LANGUAGE_TIER_MIN`).

## Keeping the voice catalog current (BES-616)

The voice catalog stays hand curated: no source states the languages a
model knows, and models.dev has almost no speech-to-text models, so the
chat model drift check (`docs/models-data-fetching.md`) never sees them.
Instead `.github/workflows/voice-models-drift-check.yml` runs on Monday
and Thursday (06:37 UTC) and on `workflow_dispatch`. It is read only and
opens no pull request. On a pull request that touches the catalog or the
scripts it only runs `--imports-only`: it loads the curated `.ts` files
under plain Node, fetches nothing and uses no secret, so a change the cron
could not load fails there instead of on the next scheduled run.

`scripts/check-voice-models.mjs` (pure logic in
`scripts/voice-models-drift.mjs` and `scripts/voice-deprecation-pages.mjs`)
reads these sources without any user key:

| Source | What it gives |
|--------|---------------|
| OpenRouter `GET /api/v1/models?output_modalities=transcription` | ids, prices, `expiration_date` |
| Vercel AI Gateway `GET https://ai-gateway.vercel.sh/v1/models` (`type: transcription`) | ids, prices, `deprecated_at` (the shutdown day) |
| Cloudflare Workers AI model search, task "Automatic Speech Recognition", deprecated models included (`CLOUDFLARE_AI_READ_TOKEN` when set, else CI's `CLOUDFLARE_API_TOKEN`) | `@cf` ids, per audio minute prices |
| models.dev | speech-to-text ids under the direct providers' keys |
| Deprecation pages of the direct providers (BES-627) | shutdown dates |

The deprecation pages have two formats:

- **A table with a model column and a date column** (stable): OpenAI, Google
  and Alibaba Cloud. Only the model column counts, because the tables also
  name the replacement.
- **Prose** (fragile): xAI and DeepSeek publish no deprecation table, so the
  check reads their release notes and needs one sentence with the model id,
  the shutdown and the date.

A page without any shutdown date, or with an unreadable date for a curated
model, counts as a failed source, never as "nothing retires".

It reports:

- **New models nobody has reviewed**: listed by a source, not curated, and
  not in `providers/data/reviewed-uncurated-voice-models.json`.
- **Curated models a source no longer lists** (Cloudflare partner models
  such as `xai/grok-stt` have no catalog and are not checked).
- **Price changes** over 1%. OpenRouter's `pricing.prompt` is per audio
  token when the model also bills output tokens, per hour at a cent or
  more (Microsoft), and per second otherwise.
- **Retire dates** a source publishes that the curated entry lacks as
  `retiredAt`.
- **Direct provider gaps** (BES-611): a gateway id whose prefix is a direct
  provider (`openai/`, `google/`, `x-ai/`, `spacexai/`, `qwen/`,
  `deepseek/`) that the direct provider does not curate.
- **Price checks older than 90 days** (`priceCheckedAt`), only for the
  models no source prices: every direct provider model (no keyless price
  API) and the Cloudflare partner models (`xai/grok-stt`,
  `elevenlabs/scribe-v3`, `assemblyai/universal-3.5-pro`), plus any model
  a source lists without a price (Cloudflare gives `@cf/openai/whisper`
  none). A gateway model whose price a source compares on every run is
  never reported for its age.

A model a source still lists after its retire date (Cloudflare's search
includes deprecated models) is never reported as new.

Anything found opens or updates one Linear issue in team BES, "Voice
models to review", through `scripts/linear-alert.mjs` (secret
`LINEAR_API_KEY`): in Todo, assigned to the key's owner, priority High,
updated only when the report changes, and moved to Done by the first clean
run. The key is Serhii's own, and Linear never notifies anyone about their
own actions, so the script also sets an issue reminder five minutes ahead
on every create and update: that reminder is what reaches his Inbox.
Linear's GitHub sync mirrors the alerts to public GitHub issues, so a
report holds model ids, escaped names and prices only.

Each source gets three tries (a 429, a 5xx, a timeout or a network error
waits 5 s, then 20 s, or the `Retry-After`). A source that still fails
leaves the review alert as it is, because a report without it would close
or rewrite the alert, and the job summary lists it. Only a source that
fails two runs in a row raises "Voice models drift check failed" (Urgent);
the count per source lives in the Actions cache (`voice-drift-state-*`,
expiry only resets it). A run that breaks (a script error, Linear down)
raises the same alert at once. The next run where every source answers
closes it. While a source keeps failing, the review alert stays as it was
until the source answers again: the failure alert is the signal then. The
count resets when its cache entry expires (7 days unused, for example when
GitHub skips several scheduled runs), which can close and reopen the
failure alert once.

The daily watchdog (`.github/workflows/models-drift-watchdog.yml`)
re-dispatches this workflow after 120 hours without a run and raises an
Urgent Linear alert, "voice-models-drift-check.yml has had no successful run
for 8 days", after 8 days without a successful scheduled or manual run.

To clear an item, curate it (`transcriptionModels` in `providers/*.ts` or
`shared/utils/voice-input-gateway-models.ts`, with languages, price,
`priceSource` and `priceCheckedAt` from the provider page), or add its id
with a reason to the JSON list under its source (`openrouter`, `vercel`,
`cloudflare`, or `direct` as `<provider>/<id>`). Run the check locally with
`node scripts/check-voice-models.mjs` (Node 22.18 or newer, which strips
types without a flag). In the cloud environment Node's `fetch` needs
`NODE_USE_ENV_PROXY=1` and `NODE_EXTRA_CA_CERTS` set to the proxy's CA
bundle.

## Voice transfer consent (DeepSeek and Qwen)

Owner decision D1 of 2026-12-14: recordings to DeepSeek (China) and Qwen
(Singapore) need their own Art. 49(1)(a) consent, apart from the chat
transfer consent. It covers a Qwen model through a gateway too
(`qwen/` on OpenRouter), by the chat mapping
(`getVoiceInputTransferProviderId` over `resolveTransferConsentProviderId`).

- Stored in `user_settings.provider_transfer_consents` under
  `voice_<provider>` (underscore, a JSON path segment), written with the same
  atomic `json_set`. No migration.
- `POST /api/v1/profiles/consent/transfers` and `/withdraw` take
  `purpose: 'chat' | 'voice'` (default `chat`).
- The transcription route checks it after resolving the model and before
  reading the key, and refuses with 403 `TRANSFER_CONSENT_REQUIRED`,
  `data.purpose: 'voice'`. The client opens the voice wording of
  `TransferConsentModal` before the first recording, and again on such a
  403. A given consent also saves the first-use acknowledgement; recording
  starts on the next tap, because the microphone needs a fresh gesture.
- Privacy & consent lists a voice consent in its own row with Withdraw.
  Deleting the DeepSeek, Qwen or Moonshot AI key withdraws both consents
  (`withdrawAllProviderTransferConsents`).

## The route

`POST /api/v1/voice-input/transcriptions`, multipart: `audio` (the WAV) and
`meta` (JSON: `dictationId`, `sequence`, optional `language` and `context`,
the text already dictated in this recording, cut to its last characters).

Order of checks: session, flag, rate limit, the chat consent gate (403
`LEGAL_CONSENT_REQUIRED`), size, form and meta, the WAV header and length,
the user's voice settings, the model and its key (422 when nothing fits),
the voice transfer consent for DeepSeek and Qwen (403), then the provider.

A provider failure is 502 and a timeout 504. When the provider refuses the
user's own account, the answer is a 4xx, because nothing is broken on our side
and a 5xx counts for the "Server errors" alert (`docs/auth-security.md`, "4.
Alerts", BES-732): 402 for no credits, 424 for a refused, expired or restricted
key and for a rate limit of the provider. The composer reads the `code`, and it
acts on the statuses 403, 422 and 429 of our own checks, so a refusal of the
provider never uses those. Voice chats answer the same way
(`server/utils/voice-chat/provider-errors.ts`).

The response is the text and a usage record. The cost is computed on the
server from the WAV length and the catalog price, never from the client.

## Cost

The composer keeps the usage of the dictation since the last send in
`useState('composer:voice-input-usage')`, one entry per model. The next send
takes it: `[slug]` puts it in the user message's `metadata.voiceInput` and the
send body, `chats/new` sends it in the PUT body (research included). A failed
send restores it. The server normalizes it (`normalizeMessageVoiceInput`:
unknown models dropped, cost recomputed from the seconds and the catalog) and
stores it in `messages.voice_input`.

It shows in the chat context panel as a mic badge with the total, in the
message context menu as a Voice input row (seconds, phrases, cost), in
`get_chat_cost` and `/cost`. Shared chats never show or count it.

## Logging

The request's wide event carries `attributes.voiceInput`: `dictationId`
(random per recording), `sequence`, seconds, bytes, `languageSource` (`auto`
or `hint`), provider, model, characters, latency, outcome and error code. It
never holds the audio, the transcript, the context or the language.

The language reaches Axiom only as daily totals
(`server/utils/voice-input/language-stats.ts`). Each phrase writes one KV key
`voice-lang:<UTC day>:<random uuid>` whose metadata holds the language, its
source, the model, the provider, seconds and characters, with a 4-day TTL and
no user id, request id or dictation id. The hourly cron
(`server/plugins/voice-input-language-sweep.ts`, `0 * * * *`) sums every
finished day of the last three, ships one `voice_input_language_daily` event
per language, source, model and provider (phrases, total seconds, total
characters, timestamp at the start of the day) and marks the day done with
`voice-lang-done:<day>`; the phrase keys expire on their own. The shipped
sums are rounded up (phrases to 5, seconds to whole minutes, characters to
100) so they do not equal the exact sums of one person's request lines. They
are still pseudonymous, not anonymous, like the feature exposure events: on a
day when one or two people dictate with a model, the request lines (which
carry the user id) can tell whose dictation a total mostly shows. A per-phrase
event, even without ids and rounded to the hour, could be joined back to the
request line on model, seconds and characters (Axiom keeps its own ingest
time), so it was replaced (review B1). The owner asked for language
statistics in Axiom without any link to a user (2026-12-14). KV list is
eventually consistent, so a phrase from the last minute of a day may be
missing from its total.

## Settings

`user_settings.voice_input` (JSON): `model` (null is no choice: the only
direct voice key decides, otherwise the user is asked to pick), `language`
(null is auto-detect), `holdSpace` (null is on) and `noticeAckProviders`, the providers whose first-use notice the user
confirmed. The same settings show in the picker's Voice filter (see
`docs/chats/model-picker.md`, "Voice filter"), Quick settings
and Preferences, and over MCP in `get_settings` and `update_settings`
(MCP 5.10.0; the acknowledgements are not writable over MCP).

## Permissions Policy

Besidka sends no `Permissions-Policy` header, so the microphone defaults to
the app's own origin. The artifacts frame has no `allow="microphone"`, so
artifact code cannot reach the microphone.

## Legal

Privacy Policy section `#voice-input`, the Terms clarifications and the
Cookie Policy wording are recorded in `shared/utils/legal-document-revisions.ts`.
The Privacy Policy change is material and is announced by the banner-only
notice `2026-12-voice-input`, which the owner approved on 2026-12-14
(`docs/legal.md`). The research behind the text is in the project files
(`bes-23/research/03-legal.md`): no Art. 9 biometric processing because the
voice is never used to identify anyone, no consent version bump, and no Qwen
until a voice-specific transfer step exists.

## Not built yet

- A voice row per model in the panel's Used section, and voice lines in
  `get_usage_stats`.
- Dictation cost when deep research starts inside an existing chat: the
  usage stays pending and rides on the next normal send.
- Fun-ASR and streaming speech-to-text.

## Known limits (accepted for v1)

- Pending dictation cost lives only in the composer's memory. It is lost when
  the user never sends, closes the tab, or presses Esc on a phrase the
  provider already billed, and when a phrase answers after the 30 s finalize
  wait (its text and cost are dropped on purpose, so they never land in the
  next message). Cost reports can therefore under-count.
- The seconds come from the WAV header the client sends. A user can only
  under-report their own cost; no other user is affected.
- The rate limit counts per user in each Worker isolate's memory, so a
  user spread over several isolates gets more: a soft guard, not a hard
  limit.
- Gemini sometimes returns an empty text for a short phrase, or loops and
  repeats a sentence; `collapseRepeatedSentences` drops a sentence that
  repeats the one right before it in the same answer.
