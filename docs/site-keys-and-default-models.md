# Site keys and default models: plan

A stage of `docs/stable-version-plan.md`, after organizations and before the
split into layers. The owner asked for it on 2026-12-27. The default models
(BES-797, BES-798, section 2), the page for the site's keys (BES-799,
section 3a), the choice of the payer (BES-800, sections 1 and 3b), the offers
with dates (BES-801, section 3c), the tools of an offer (BES-863, section 3d) and
the spending limits (BES-802, section 4) and the protection against misuse
(BES-803, section 5) are built, and so are the marks (BES-804, section 3e) and
the banner (BES-805, section 3f). The rest is a plan. The tickets are
BES-797 to BES-809 in the Linear project "First stable version" (P-BES-5),
milestone "2. Site keys and default models".

Two things:

1. **Default models.** The site admin picks the starting model for each task in
   the admin area, instead of in code.
2. **Free access.** The site admin adds provider keys for the whole site and
   picks which models and services people may use without their own key, with
   dates, spending limits and a banner.

Bring your own key stays the main way and the rule for every other feature.
Free access is an optional offer that can be temporary.

## 1. Who pays

The check runs on the server for each provider, in
`server/utils/keys/resolver.ts`:

1. the organization's key, in an organization space;
2. the person's own key for that provider;
3. the site's key, only for a model or service on the free list, inside its
   dates and limits.

Rules:

- A broken or empty own key is **not** replaced by the site's key. Otherwise a
  person would not know who pays and where their data goes.
- Having a key for one provider does not close the free models of another.
- In an organization space the site's key is off until an owner or admin of the
  organization turns it on, because work chats would go through the site's
  provider account.
  A provider or model that the organization has hidden stays closed for the site's
  key too ("Features and models" in [`organizations.md`](organizations.md)).
- No silent switch to another model or to a gateway. A free model through a
  gateway is offered in the picker, the person selects it.
- Consent for DeepSeek, Moonshot and Qwen (`shared/utils/legal-consent.ts`)
  still applies.

A caller that does not name the service and the model never gets a site key
(section 3b).

## 2. Default models (built)

| Task | Default in the code | With this change |
|---|---|---|
| Chat | `default: true` in `providers/*.ts`, built into `runtimeConfig.public.defaultModel` | Site setting |
| Dictation | `resolveVoiceInputModel`: the provider's default with one key, otherwise the person picks | Site setting, shown as the selected model |
| Voice chat | `resolveVoiceChatModel`: first direct provider with a key | Site setting |
| Read aloud | `resolveReadAloudModel`: first direct provider with a key | Site setting |
| Background work (memory, scans, artifact AI) | `resolveCheapestDirectModel` in a fixed provider order | Site setting |
| Image generation | One model per provider (`getImageGenerationModelId`), follows the chat's provider | Stays in code |
| Deep research | No own default: custom research uses the model of the chat | Nothing to set |

- The setting works only for a person who never picked a model. The mark
  `isStarter` (BES-795) tells a starting model from a choice.
- If the person cannot use the site's model (no own key, not free), today's
  behavior applies.
- The value in code stays the fallback for an empty setting, a retired model or
  a database error.
- Dictation must not get "Automatic" back. The owner removed it in BES-629. The
  default is one named model that the person sees.
- Direct models only, because a gateway is always the user's explicit choice.

### How a default is used

`loadDefaultModels()` (`server/utils/site/default-models.ts`) returns the saved
models that can be used today. `toUsableDefaultModels()`
(`shared/utils/default-models.ts`) drops a model that retired, left the catalog,
belongs to a gateway or does not fit the task, so every reader falls back to the
default in the code by itself.

| Task | Order for a person who saved nothing |
|---|---|
| Chat | A free model of a provider that the person has no key for (section 3c), then the site's model, then the built-in default, then the low-cost starters of BES-795, each only with a key and allowed in the space. Without any key: the site's model |
| Dictation, voice chat, read aloud | The site's model with a key, then the rule in the code |
| Memory | The person's model for memory, the model of the chat, the site's model with a key, then the cheapest one |
| AI requests of artifacts | The site's model is the first choice in the list, when the viewer has a key |

For the three voice tasks the browser sends the model that the page shows, and
the server uses that one when the person saved nothing. So a change by an admin
never moves a recording or a reply to another provider while a page is open.
When the shown model cannot be used any more, dictation answers 409
`voice-input-model-changed`.

### The admin page

`/admin/default-models` has one card per task and the history of changes. Only a
site admin can open it, so it has no feature flag. A change needs a fresh
two-factor code (`docs/auth-security.md`), as every admin write. The server
refuses a model that the task cannot use, and for read aloud a voice of
DeepSeek or Qwen, which always needs the person's own choice
(`docs/chats/read-aloud.md`). A picked model that retired, or has a
retirement date, shows a warning on its card.

### No extra request

`GET /api/v1/features` is already filled while the server renders a chat page
(`prefillServerFeatures` in `app/composables/features.ts`). The defaults
(`defaultModels`) and the free models (`freeModels`) travel in that answer, so
the browser sends nothing new.

On the server both come from one KV snapshot, `site:snapshot:v4`
(`server/utils/site/snapshot.ts`), that is written again on each change of a
default model, an offer or a key of the site, the pattern of
`features:config:v1`, with the same 5 minute fallback. The snapshot keeps the
dates of each offer, so an offer opens and ends on its day without a new write.

| Option | Result |
|---|---|
| Cache for a day | Simple, but a change or a stop reaches people up to a day late |
| **Stale cache, replaced on change (chosen)** | A change is visible on the next page load. KV can serve the old value in other locations for [60 seconds or more](https://developers.cloudflare.com/kv/concepts/how-kv-works/) |

The cache decides only what people see. Whether a request may spend money is
read from D1 at that moment, so the stop button and the limits work at once.

## 3. Free access

An offer belongs to one provider key and has:

- models, one by one, as allowlist entries (`toAllowedModelKey` from BES-763:
  direct and gateway are separate). A new model is never added by itself. A
  model without a known price cannot be added, because no limit would work;
- services with their own limits;
- an optional start and end date, whole days in UTC. The offer opens and closes
  by itself, a reply that has started finishes;
- a switch for the banner, and a stop button.

| Service | At first | Why |
|---|---|---|
| Chat and chat titles | On | The core |
| Web search (Exa, Brave) | On, own limit | One search can cost more than the answer |
| Dictation, read aloud | On, own limit | Cheap, the price is known before the request |
| Images | Off, can be turned on | One image costs as much as many answers |
| Voice chat | Off, can be turned on | The server cannot end a call on xAI, Google and Vercel, so the full 30 minutes are reserved before it starts |
| Custom deep research | Off, can be turned on | One run can use the daily limit of many people. Needs BES-793 |
| Code execution | Off, cannot be turned on yet (section 3d) | People's files would land in the site's provider account |
| Skill scripts, provider file uploads, memory import | Own key only | The same |

Labs features need an opt-in because they spend the person's money. When the
site pays, the opt-in text says what the limit is instead.

### What people see

- **Model picker (built, section 3e):** the "Free" badge and filter that gateway
  models already have, with the end date and the payer in the tooltip.
- **Keys page (built, section 3e):** the provider's card lists what works without
  a key and until when. After the person adds a key, the card says that this key
  now pays.
- **Banner (built, section 3f):** one sentence above the chats with the model and
  the days of the offer.

## 3a. Site keys (built)

`/admin/site-keys` saves one key per provider for the whole site (BES-799).
A key alone opens nothing: a request needs an open offer too (section 3b).

- **Providers:** `SITE_KEY_PROVIDERS` (`shared/utils/site-keys.ts`): the seven
  model providers, the three gateways, Brave and Exa. TypeSafe AI is left out,
  because its memory checks stay on own keys.
- **The page** is the Keys page of a profile and of an organization with another
  place (`provideSiteKeyPlace()` in `app/composables/key-place.ts`), so all three
  look and work the same. It says that a key alone opens nothing, and asks for a
  separate key or project with a spending limit at the provider.
- **Nobody reads a key back.** The page learns that a key is there. It shows no
  last characters, no error of the check has a part of the key, and the key or a
  hint of it never goes into `GET /api/v1/features`. One exception, as on the two
  other pages: the Account ID and the gateway of Cloudflare, which are no secret.
- **Every change** (save, replace, delete, the paid tier of Gemini) and the check
  that follows a save need a site admin, a fresh two-factor code and a request of
  the same origin, as every admin write.
- **The paid tier of Gemini belongs to the key that the page showed** (BES-800).
  Every saved key gets a new random `version`, which the page sends back with the
  confirmation. When another admin replaced the key meanwhile, the answer is 409
  and the new key stays unconfirmed.
- **History:** every change is a row in `feature_audit_log` with the action
  `site-key.set`, the provider and what happened, never the key.
- **Flag `free-access`:** for admins only and not in Labs
  (`exposeToClient: false`). While it is off (`NUXT_FEATURES_DISABLED`), the site
  takes no new key, but an admin can still delete one.

## 3b. The site as the last payer (built)

BES-800 lets a chat and its title run on a site key. **Only admins can use it**:
the flag `free-access` is for them alone until the owner opens it.

A request gets a site key only when all of this is true:

1. The code of the service made its scope with `withSiteKeys(event, scope,
   service, logger)` (`server/utils/site/free-access.ts`). It adds the service to
   the scope while `free-access` is on for the person. When the flag is off or
   cannot be read, the scope comes back as it was, so every key resolves as
   before.
2. The builder of the provider or gateway named the exact model id that it sends
   (`modelId` of `resolveKey()`). An alias, another model or no model gets
   nothing.
3. No other key is there, and in an organization the switch
   `organizations.allows_site_keys` is on and the provider is not hidden.
4. An offer in `site_offers` is open today (UTC) and has this service with this
   model in `site_offer_items`. Both are read from D1 for each request, so a stop
   works at once.
5. For Gemini, an admin confirmed the paid tier, because Google allows only that
   tier for people in some countries.

What else follows from it:

- **Only the chat model and the title use that scope.** Memory, scans, search
  with Brave or Exa, artifact AI, connectors, skill scripts and research keep the
  first scope, so they need an own key as before. BES-806 opens more services:
  the resolver knows them already.
- **Tools of the provider are refused, not dropped**, unless the offer pays for
  them (section 3d). Web search of the model, images and Run code have their own
  price, or would keep a person's files in the account of the site. The chat
  answers 400 `free-access-tool-off` before it sends anything, and `resolveKey()`
  checks it again. The assistant does not offer Run code there. A new chat saves
  its first message with the tools before any key is known, and a retry takes the
  saved ones, so the refusal also takes these tools off that message
  (`server/utils/site/free-access-send.ts`). Otherwise the chat could never go
  on. A send that still asks for the tool is refused again. When the person adds
  an own key meanwhile, a retry that asks for the tool gets it back
  (`resolveFirstMessageTools`). In an organization the text does not offer an own
  key, because its rules may forbid one.
- **An error never names the account of the site.** `SITE_KEY_ERROR_COPY` in
  `server/utils/keys/owner-copy.ts` replaces every error of the provider,
  because many problems of an account arrive as a plain 400. A short list in
  `server/utils/chats/errors.ts` (`SITE_KEY_OPEN_CODES`, and a message that is
  too long or has a file that is too large or that the model cannot read) keeps
  its own words, cleaned by
  `removeAccountDetails()`. Add a code there only when its text can never be
  about the account. The card offers another model instead of "Check key". The
  real reason is in the log as `siteKeyReason`.
- **No log keeps a part of a key.** A provider can repeat one in a refusal, so
  `exceptionMessage()` cuts it for every payer.
- **The payer in the code** is `owner: { type: 'site', id: <offer> }`.
  `listAvailableKeys()` leaves the site out, because the answer depends on the
  model. `assertSpaceHasKeys()` lets a chat start in an organization without
  keys when the site pays for some model there.
- **The switch of an organization** is the card "Free access" on its Keys page.
  An owner or admin sees it only while the flag is on for them. Changes go to
  `organization_key_events` as `site-keys-allowed` and `site-keys-blocked`.
- **A chat that holds Google data** may use a model of the site only while Google
  is on in the offer (section 3d), and then by the same rules as an own key. That
  data goes through the account of the site: say so in the legal texts (BES-809).
- **Every request is counted and limited** before it leaves (section 4).

## 3c. Offers with dates (built)

`/admin/free-access` lists the offers (BES-801). One offer belongs to one
provider and names its models one by one.

- **Only the models on the list are free.** The page never adds a new model of a
  provider. A model without a known price cannot be added, because no limit in
  USD would hold for it. A price that starts at a tier (`from $0.10`) is known.
  A gateway model must also cost nothing but its text tokens: one that makes
  sound or video, takes a charge for each request (`pricing.request`) or searches
  the web by itself (`isSelfSearchingModel`) is left out.
  A direct model and the same model of a gateway are two entries. The list of a
  gateway loads with the key of the site.
- **Dates** are whole days in UTC, both included, and each one is optional. The
  offer opens and ends by itself. A reply that has started finishes.
- **An offer is saved closed.** Only "Open the offer" opens it
  (`PUT free-access/[id]/state`), and only with a key that can pay, a model and a
  last day that is not over. Saving the models never opens it, so an old page
  cannot open an offer that another admin stopped.
- **"Stop now" works at once**, because the resolver reads D1 for each request.
  Only the page of a person can still show the model as free: until its next
  load, and up to a minute longer while KV catches up. A send then gets the
  usual error about a missing key.
- **A retired model** is not free from its last day on, and the card warns about
  it.
- **History:** each change is a row in `feature_audit_log` with the action
  `site-offer.set`, the provider, the models, the dates and the tools that are
  on.

### A free model becomes the default

`pickStarterModelId()` (`app/utils/starter-model.ts`) puts the free models of the
answer before every other default:

| The person | Starts on |
|---|---|
| Picked a model | That model, always |
| Has no key at all, or none for the provider of the offer | The default chat model of the site if it is free, else the first model in the order of the admin |
| Has a key for the provider of the offer | The rules of section 2 |
| Is in an organization | The same, while the organization allows free access and the model. A key of the organization counts as a key of the person |

- "Make first" on the card sets the order. With several offers, the older offer
  comes first.
- When the offer ends or stops, or the person adds a key, the next page load
  picks again by section 2. Until then the open page keeps the model, also after
  a refused message (`useFreeStarterPick()`): another pick could send the next
  message on the person's own key or to another provider.
- A gateway model is never a default. The person selects it in the list of its
  gateway (section 3e).
- Without any key a free model stays selected after its limit of today, because
  every other default needs a key as well. Another free model, or a model with a
  key, goes first.
- `useFreeAccess()` (`app/composables/free-access.ts`) tells the page which models
  are free. It only shapes the page: the server decides about each request.
- Only chats follow this rule. Dictation, voice chat and read aloud follow with
  BES-806.

## 3d. Tools of an offer (built)

Each offer has a switch for everything that a chat can do besides plain text
(BES-863). `shared/utils/site-offer-tools.ts` holds the list. The keys and names
are those of `ORGANIZATION_FEATURE_GROUPS` (only Memory and Run code have an own
name here), so `/admin/free-access` and the page
of an organization call one thing the same, and a new group does not compile
until somebody decides about it here.

| Switch | At first | What off does |
|---|---|---|
| Artifacts, Documents, Skills, Memory (about a person and of a project) | On | Not in the chat. A skill or an artifact that is attached to the message is refused |
| Connectors, Besidka tools, Background tasks | Off | Not in the chat |
| Google | Off | No Google tools, and a chat that holds Google data is refused: the data would go through the account of the site. Its title is made without a model |
| High reasoning | Off | High runs on Medium. A model that only has High keeps it, and the card warns about it |
| Web search of the provider, Image generation, Deep research | Off, locked | Refused. Nobody knows how often the model searches, and BES-806 has to reserve the price of the other two (section 4) |
| Run code | Off, locked | Refused. See below |

Dictation, voice chat, read aloud and shared projects have no switch here: they
are no part of a chat on a key of the site. Deep research and image generation
keep one switch for the tool in a chat and the service of BES-806. The scripts of
a skill and memory import always need an own key. Brave and Exa run on the own key
of the person, so no switch touches them.

**One rule for a tool that is off**, for an offer and for an organization
("Tools of a chat" in [`organizations.md`](organizations.md)):

- What a person asks for in the message (web search, images, Run code, an
  attached skill or artifact) is **refused with the reason** before anything is
  sent, never left out in silence. The refusal also takes the tool off the saved
  first message of a new chat (`server/utils/chats/refused-tools.ts`), so the next
  send without it goes through.
- What Besidka adds by itself (connectors, Google, documents, artifacts, skills,
  memory, Besidka tools, background tasks, a web search that Auto chose earlier)
  is left out. The "+" menu names it before the send ("It works without ..."), and
  a reply says so when connectors are on in the chat. Besidka tools that do the
  work of an off switch go with it, such as `list_skills` and `import_skill`
  (`server/utils/besidka-tools/organization-gate.ts`).
- A reasoning level that is not allowed becomes the highest allowed one.
- An answer to an approval asks for nothing new, so a tool that was turned off
  meanwhile is left out there. A background task that has started finishes. Only
  Google data is stricter: while Google is off, the answer is refused too, because
  the data in the chat would go to the provider.
- The refusal of a skill or an artifact does not take it off the message, so
  Regenerate is refused again. A new message without it goes through.
- Search in the own earlier chats (`search_chats`, `read_chat`) has no switch and
  always works.

How it works:

- **The strictest answer wins:** the feature flag, then the organization, then the
  offer. An own key and a key of an organization are never touched.
- **The server reads the switches from D1 with the key**, in the same query
  (`findSiteKey`). `findKeyPayer()` gives them to the chat, and `resolveKey()`
  checks the tools of the provider again with the row that it reads itself. When
  the same model is in two open offers, the older offer counts, also for the page.
- **The page** gets `freeModelOffTools` with the features, only for a person who
  has free access, and `useFreeModelTools()`
  (`app/composables/free-model-tools.ts`) applies it to the picked model.
- **An offer keeps every switch** in `site_offers.tools`. An empty value (an offer
  from before) and a missing key read as the start value, and a locked tool reads
  as off whatever is saved (`readOfferTools`).

### Run code on a key of the site

Read on 2026-12-29. Besidka starts a new sandbox for each message, never tells a
browser its id, and deletes what the provider lets it delete ("What Besidka
deletes at the provider" in [`chats/code-execution.md`](chats/code-execution.md)).

| Provider | Apart from other people | What stays |
|---|---|---|
| [Anthropic](https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool) | Yes: each container is isolated from the others. The key of the workspace can open every container | Container data up to 30 days, with no way to delete it earlier. Besidka deletes the files of the Files API |
| [OpenAI](https://developers.openai.com/api/docs/guides/tools-code-interpreter) | Yes: a container is its own virtual machine. The key of the project can list and open them | Nothing after the reply: Besidka deletes the container and the uploads. After a crash, 20 minutes |
| [Google](https://aistudio.google.com/docs/code-execution) | The documentation does not say | No files. Prompts with inline files may stay [55 days](https://ai.google.dev/gemini-api/docs/usage-policies) for abuse checks |

So the switch stays closed for all of them, and the page says why. To open it:
count its price, say in the legal texts that files stay in the account
of the site (BES-809), and leave Google out until its documentation says that one
request cannot reach the files of another.

## 3e. Marks in the picker and on the keys page (built)

`GET /api/v1/features` has three lists for the page
(`server/utils/site/free-models.ts`): `freeModels` (free right now),
`usedUpFreeModels` (a limit of today is reached) and `freeModelEndDates`.
`useFreeAccess()` reads them with the keys and the rules of the open space, so
a mark is there only while the site would really pay:

| The person | Picker | Card on the keys page |
|---|---|---|
| Has no key for the provider | "Free" on the model | "Free models", the list with end dates |
| Reached a limit of today | "Used up today" | "Used up today" in the list |
| Has an own key, or one of the organization | No mark | "Your key pays now", or "The organization's key pays now" |
| Is in an organization without free access | No mark | Nothing on the organization's page |

- **Reached limit:** the shortest message of a person depends on their
  instructions and tools, which only the request knows. So the server compares the
  rest of each limit with the lowest price of any request to the model, and
  `rememberRefusal()` (`server/utils/site/spending.ts`) saves each refusal by a
  limit of the day in `site_usage_marks` (kind `refusal`). The rest of the day the
  model is marked as used up while that request would still not fit. Running
  requests do not count.
- The marks change with the next page load, and at once after a refused message.
  A person who turns tools off after a refusal can keep the mark until 00:00 UTC,
  although a shorter request would fit. The model can still be selected and
  sent.
- If D1 does not answer, the model stays marked as free and the send decides.
- **Gateways without a key:** the picker opens the list of a gateway that has free
  models and shows only those. Cloudflare lists models only for an account, so
  `listFreeCloudflareModels()` (`server/utils/site/free-gateway-models.ts`) asks
  with the key of the site and sends only the free ones to the page.
- **Dictation, voice chat and web search:** no service but chat is open
  (`OPEN_OFFER_SERVICES`), so their settings have no mark. BES-806 adds it with the
  service. The lists already have a place for each service.

### The first message waits for the model

A chat whose question has no answer sends it by itself when the page opens. In a
new browser that happened before the list of keys had loaded, so the question
could go to the old default, for which the person has no key. The same was true
without free access, for a person whose only key is for another provider. Now
`useChat()` waits for `useStarterModelReadiness()`
(`app/composables/starter-model.ts`), at most 5 seconds. A chat that opens
after the keys are known does not wait at all.

## 3f. Banner (built)

"Claude Haiku 5.5 is free here from Jan 5 to Jan 31, 2027. No key needed.
Enjoy!" (BES-805). Without a last day: "... is free here right now." Two models
are both named, more are counted.

- **Each offer has a switch** (`site_offers.shows_banner`), on for a new offer. The
  card in the admin area shows the text before it is saved.
- **The server decides who sees it.** `GET /api/v1/features` lists the open offers
  with a banner in `freeModelBanners`, made from the same rows as the marks of
  section 3e. So the banner, the marks and the payer agree on the first and the
  last day (UTC). A model whose limit of today is reached is not in the list, and
  an offer whose total is spent is not either.
- **The page hides it** (`useFreeModelsBanner()`) while the keys, the settings or
  the model of the chat are not known yet, when an own or an organization's key
  pays for the provider, and when the organization does not allow free access or
  the model.
- **"Try it"** selects the first model of the banner and closes it. Nothing else
  changes the model. The button is not there while the chat already uses a model
  of the offer, which is usual for a person without a key.
- **One banner at a time** (`UiNoticeBanner`, shared with the legal notice). The
  legal notice goes first. After a banner is closed, the next one waits for the
  next page load.
- **A closed banner stays closed on every device.** The id of the offer goes to
  `user_settings.dismissed_offer_ids` through `PATCH /api/v1/profiles/settings`
  (`dismissOfferIds`, only for people with the feature). A changed offer does not
  show again, a new one does. Ids of deleted offers leave the list with the next
  one that is added.

## 4. Spending limits (built)

| Limit per offer | Starts at | With Claude Haiku 5.5 |
|---|---|---|
| A person per day | $0.05 | About 70 messages |
| A network per day (section 5) | $0.50 | About 700 messages |
| The site per day | $2 | About 2,800 messages, at most $62 a month |
| The whole offer | Required, no default | For example the size of the credits |

The estimate: $0.10 per million input tokens and $0.50 per million output tokens
(`providers/data/models-dev-snapshot.json`), 4,000 tokens in and 600 out, so
$0.0007 per message. A long chat costs much more, so a free model also gets a cap
on input length and output tokens, and `/admin/free-access` accepts no limit
below the most that one message can cost.

### What one request can cost

Every request to a model on a key of the site goes through
`startSiteRequest()` (`server/utils/site/started-request.ts`), called by the
meter in `server/utils/keys/model-meter.ts`. So each step of an answer and each
title counts on its own. `holdRequest()` (`server/utils/site/request-hold.ts`)
finds the most that the request can cost. It is never an average, because 100
people together would go past a limit that is checked against an average.

- **Input:** one token for each byte of the prompt, the tools and the shape of
  the answer, plus 1,000 for what the provider adds. No tokenizer makes more
  tokens than bytes.
- **Images** (`getHighestImageTokens()`): 12,000 tokens at Anthropic, Google,
  OpenAI and Qwen, whose docs name a lower maximum. OpenAI would take up to 36,000
  for a large image, so a free request asks it for `imageDetail: 'high'`, which
  ends below 10,000. A gateway can drop that wish and xAI names no maximum, so an
  image there counts as 36,000. GPT-4o mini counts 48,169 everywhere. So a free
  message through a gateway has room for one image, seldom for two.
- **Steps at OpenAI:** a free request goes with `store: false`. Otherwise OpenAI
  keeps the reasoning of each step and gets it back by an id of a few bytes, which
  hides its tokens. It also keeps no messages in the account of the site.
- **Answer:** at most 16,000 tokens, with the reasoning. The request that leaves
  carries this limit. The older Claude models and Qwen take a number of tokens
  for the reasoning apart from the answer, so there each one gets half.
- **Price:** the highest one that can apply: writing to the cache, a long prompt,
  the most expensive hour. The price goes up with the length of the prompt at
  several providers (`longPrompt` in the catalog, `pricing.highest` of a gateway).
- **Refused before the send:** 100,000 tokens of input or more, where the price
  of Claude Haiku 5.5 goes up five times, and a PDF, a sound or a video, because
  nothing in the file says how many tokens it has. Through a gateway also a moving
  WebP, which some models read as a video. A PDF of a project goes as text. A
  long chat leaves out its oldest messages to stay below the limit
  (`server/utils/site/free-send.ts`).

A model whose highest price nobody knows cannot be in an offer:

- a gateway model whose price depends on the provider behind it
  (`varies_by_provider` at Vercel);
- a gateway model that lists no limit on the answer (`hasAnswerLimit`), because
  OpenRouter ignores a parameter that the model does not support;
- the multi-agent model of xAI, and every model of Sakana and Juice. Vercel lists
  a limit for these two, OpenRouter does not.

OpenRouter gets `max_price`, so it never picks
a provider that costs more than its list.

An ordinary message holds back about $0.016 on Claude Haiku 5.5 and GPT-6 Luna,
$0.31 on Claude Sonnet 5.6 and $1.24 on Claude Fable 5.2, and usually costs far
less in the end. With all tools of Besidka on, an empty chat is already about
40,000 tokens by this count, so `ORDINARY_INPUT_TOKENS` is 60,000. **No limit can
be lower than that**, or the offer would refuse every message, so the start value
of $0.05 for a person fits only the cheap models. The card says what the lowest
limit is.

### How it counts

`server/utils/site/spending.ts` is the only file that writes the money of an
offer.

1. **Reserve.** One `INSERT ... SELECT ... WHERE` adds the reservation only when
   the spent amount, all open reservations and this request fit into all four
   limits. SQLite runs it alone, so two requests cannot both take the last cent.
   A counter in KV would let them. If D1 does not answer, nothing is sent.
2. **Settle.** After the request one D1 `batch`
   ([one transaction](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch))
   adds the real cost to `key_usage_daily`, to the day and the total of the offer
   in `site_offer_spending`, to the marks of today (section 5), and deletes the
   reservation. Without the row of the
   reservation it adds nothing, so nothing counts twice.
3. **When the request breaks:**

| What happened | What counts |
|---|---|
| The provider refused it | Nothing |
| The person stopped it, or the connection broke | The whole input and the text so far, at least 1,000 tokens for each second. Marked as an estimate |
| The provider named no number of tokens | The same |
| The Worker stopped before it could settle | The whole reservation, after an hour. Marked as an estimate |

The hourly job `server/plugins/site-spending-sweep.ts` does the last one. It books
the money instead of giving it back, because the provider may have billed it.

A request counts for the day (UTC) on which it started. A person's spent amount
is the sum of their rows in `key_usage_daily`, so one person has one limit per
offer.

### What happens at a limit

| What happens | The person sees | The owner gets |
|---|---|---|
| Personal daily limit reached | When it resets, "Add your own key" | Nothing |
| Network daily limit reached | The same, and that everybody on the connection shares it | Nothing |
| Site daily limit reached | The same | An email at 80% |
| Total reached | The model is no longer free, "Add your own key" | An email at 80%, and one when the offer stops |
| The provider answers with a billing error | Free access is not available now | All open offers of the provider stop, an email |
| Other free requests hold the rest | Try again in a minute | Nothing |
| The message does not fit into what is left, but a shorter one does | The message is too long for a free model | Nothing |

- A limit is reached when the shortest message with the same instructions and
  tools does not fit any more, so the last part of each limit, less than one
  message, is never spent.
- In an organization no text offers an own key, because its rules may forbid one.
- The model never changes by itself.
- The total stops the offer (`server/utils/site/offer-stop.ts`) at the first
  request for which nothing is left, also when a cheaper model of the offer would
  still fit. The change is in `feature_audit_log` with
  the actor `system`. To open it again, an admin raises the total first.
- `isBillingError()` (`server/utils/site/billing-error.ts`) knows 402, the
  codes of the providers and the start of their messages. It reads nothing else of
  the answer, because an error can repeat the words of a person: OpenRouter puts
  them into `metadata.flagged_input`. A spent limit of the key, of a guardrail or
  of the workspace at OpenRouter counts, although it is a 403. Too many
  requests, the free quota of Google or the `openrouter_in_flight_budget` of
  OpenRouter do not stop an offer.
- Emails go to `supportEmail`. A change of a limit starts the 80% emails again,
  and one that did not go out is tried again with the next request.
- An offer without all four limits pays for nothing.

Known gaps:

- Qwen through a gateway may reason longer than the limit on the answer. The real
  cost still counts, so one request can go past a limit by that much.
- For a limit on the answer Besidka trusts the list of the gateway. If a model
  ignores it, the real cost still counts.
- A team at Vercel that pins its requests to a region pays the regional price of
  a model, mostly 10% more, which the reservation does not know. The real cost
  counts here too.
- Web search of the provider, image generation and deep research stay locked
  (section 3d). The model decides how often it searches, so a search has no
  highest price. Images and deep research share their switch with the services
  of BES-806, which has to reserve their price first.

The last safeguard is outside Besidka: a separate provider key or project with a
spending limit at the provider, where the provider has one.

## 5. Many accounts and misuse (built)

A second account cannot be fully prevented, so the site's daily limit bounds the
loss. BES-803 makes many accounts slow and lets the owner stop one person. All of
it runs only while the flag `free-access` is on for a person and the site pays:
an own key and a key of an organization are never touched.

### Who can use an offer

- **Only an account with a verified email.** Sign-up already has a captcha.
- **An optional account age** (`site_offers.minimum_account_age_days`, 1 to 365
  days). It is empty at first, so a new person can try the app at once.
- **A switch for one account:** "Free access" in the user panel of
  `/admin/users`. Off saves a `deny` grant for the flag `free-access`, which
  wins over every role and rollout, and on takes that grant back. So it needs
  no table of its own, is in the audit log, and counts from the next request
  on. A reply that has started finishes. The person sees no free models and is
  not told why. An account has one grant for each flag, so off replaces an
  "allow" grant and on does not bring it back.

The resolver checks the email and the age in D1 with each request
(`isOpenForPerson` in `server/utils/keys/resolver.ts`), so an old page or session
does not help. `listFreeModelsForPerson()` hides the models by the same rules.

### Limits that do not follow the account

| Limit | Follows | Why |
|---|---|---|
| A person per day | The account, and the mailbox | An account that is deleted and created again on the same day finds what it used. `me+1@` and `me+2@` are one mailbox, and so are `a.b@gmail.com` and `ab@gmail.com` |
| A network per day | The IP address, for IPv6 its /64 | Many accounts from one connection share $0.50 at first, the use of ten people |

`server/utils/site/usage-marks.ts` turns the address and the mailbox into a
**mark**: an HMAC-SHA-256 with a key derived from `NUXT_ENCRYPTION_KEY`. The day
is a part of it, so nobody can follow a mark to another day, and without the key
nobody can find an address by trying all of them. The address itself is saved
nowhere, and no log gets a mark. A third mark is made of the day, the person and a
model: it only says that a limit refused a request today (section 3e).

`site_usage_marks` holds what each mark used of an offer today, without a user
id. A running reservation holds its two marks as well. The check is a part of the
same `INSERT` as the other limits (section 4). Without an address from Cloudflare
the request counts for one shared network, and without the encryption key nothing
runs.

**How long a mark stays:** the hourly job deletes the marks of the days before,
so they go at 00:00 UTC. A request that runs over midnight takes its marks along
when it ends, at most an hour later. Deleting an account does not delete its mark
of today, or the limit would start again. The backups of D1 (Time Travel) keep a
deleted row for up to 30 days, as for every table.

### A name for the provider

A provider that sees misuse can stop the whole key. So a request on a key of the
site carries a name for its person, `user_` and 40 characters, from
`server/utils/site/provider-user-id.ts`. It is an HMAC of the user id with another
derived key. It holds no email or name and stays the same for one person. Each
key of the site has another one, so two direct providers cannot compare. A
gateway has one for all its models, and Vercel AI Gateway passes it on to the
providers that [take one](https://vercel.com/docs/ai-gateway/security-and-compliance/safety-identifiers).

The site must never get the text of a chat next to this name. So a free request
to OpenAI (section 4) and to
[xAI](https://docs.x.ai/developers/rest-api-reference/inference/responses) goes
with `store: false`, and one through Cloudflare AI Gateway without its text in
the log. Do not turn on the logging of prompts at OpenRouter, at Vercel or in the
console of a provider for an account whose key is a key of the site.

| Provider | Field |
|---|---|
| [OpenAI](https://developers.openai.com/api/docs/guides/safety-best-practices), xAI, Moonshot | `safety_identifier` |
| Anthropic | `metadata.user_id` |
| DeepSeek | `user_id`, which also keeps the cache of one person apart from others |
| [OpenRouter](https://openrouter.ai/docs/guides/administration/user-tracking) | `user`. It goes on only as a hash, to providers that ask for one |
| Vercel AI Gateway | `safetyIdentifier`. The field `user` is for reports and has a price |
| [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/observability/custom-metadata/) | The header `cf-aig-metadata`, for the log of the site's own gateway, always with `cf-aig-collect-log-payload: false` |
| Google, Qwen | Nothing: their API documents no field |

**When a provider reports a person:** put the name into the search of
`/admin/users`. The server makes the names of all accounts until one is the same,
so it finds only an account that still exists. Then turn "Free access" off there.
Replacing `NUXT_ENCRYPTION_KEY` changes all names.

### Known gaps

- Another mailbox on another network is another person. The site's daily limit
  bounds this.
- People behind one address share the limit of a network: an office, a school, a
  VPN, or a mobile provider that puts many customers behind one address. The text
  says so, and an admin can raise the limit.
- A provider that gives a home more than one IPv6 /64 gives it more than one
  network, and so does a home with both IPv4 and IPv6. A wider block would put
  strangers together.
- The switch belongs to the account. A person who deletes it and signs up again
  has free access again, with what is left of today.
- A mailbox can have other names that only its provider knows, such as an alias.

## 6. Data model

Additive migrations only.

| Table or column | Holds |
|---|---|
| `site_settings` (built) | One row per setting. A default model has the key `default-model.<task>` and the model id as JSON. No row means the default in the code |
| `site_keys` (built) | One encrypted key per provider, modeled on `organization_keys`, with the confirmation of the paid Gemini tier and the `version` it belongs to |
| `site_offers`, `site_offer_items` (built) | Provider, dates, tools, the four limits, the account age, whether it is open and whether it has a banner; each service with its model |
| `organizations.allows_site_keys` (built) | The switch of an organization. Null means no |
| `key_usage_daily`, `site_usage_reservations` (built) | Per offer, day and person: settled cost (`payer_type` `offer`) and reserved cost |
| `site_offer_spending` (built) | Settled cost of an offer per day and in total, without people, and when the 80% email went out |
| `site_usage_marks` (built) | Settled cost of an offer today per network and mailbox, and the refusals of today, as keyed hashes without people (sections 3e and 5) |
| `user_settings.dismissed_offer_ids` (built) | The ids of the offers whose banner the person closed |

The plan had the tables `site_setting_events` and `site_key_events` for the
changes. They go to `feature_audit_log` instead, with the actions
`default-model.set`, `site-key.set` and `site-offer.set`. That table already has the retention, the account
purge, the Audit page and the copy in Axiom that more tables would need again.

`purgeUserData` removes the person from the usage rows and keeps the totals.
`docs/d1-restore-reconciliation.md` needs a line for each table.

## 7. Credit programs and provider terms

Read on 2026-12-27. Read them again before opening (BES-808). This is not legal
advice.

| Program | Use for free access | Main terms |
|---|---|---|
| [Cloudflare for Startups](https://www.cloudflare.com/startups/) | Hosting, not models | No Workers AI since 2026-12-01, no AI Gateway. For-profit startups, not hobby projects. Not transferable |
| [Exa for startups](https://exa.ai/startups/terms) | Possible, for search | $2,500 at once, up to $5,000 more matched 1:1. The first credits end after 6 months. One per company, not transferable |
| Exa for open source | Unknown | Named in the site menu, no public terms found. Ask in writing |
| [Vercel Open Source Program](https://vercel.com/open-source-program) | Closed now | Applications closed. Credits only for the open source project itself |
| [Vercel for Startups](https://vercel.com/kb/guide/startups-on-vercel-ai-gateway) | Possible, for models | Up to $30,000, at most half on AI Gateway. Needs a partner of the program. Read through a summary only |

| Provider | Paid key for own end users | Note |
|---|---|---|
| [Anthropic](https://www.anthropic.com/legal/commercial-terms) | Allowed | No resale |
| [OpenAI](https://openai.com/policies/services-agreement/) | Allowed | Supported countries only, the key itself is not shared |
| [Google Gemini API](https://ai.google.dev/gemini-api/terms) | Allowed | Paid tier only for people in the EEA, Switzerland and the UK. 18+ |
| [DeepSeek](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html), [Moonshot](https://platform.moonshot.ai/docs/agreement/modeluse) | Allowed | DeepSeek asks to inform people and get their consent |
| [Brave Search API](https://api-dashboard.search.brave.com/terms-of-service) | Allowed | Our terms must bind users to similar limits, results only stored briefly |
| [Exa](https://exa.ai/assets/Exa_Labs_Terms_of_Service.pdf) | Needs written consent | No resale or sublicense without it |
| [OpenRouter](https://openrouter.ai/terms) | Seems allowed | No resale of API access. Read through a summary only |
| xAI, Qwen, TypeSafe AI, Workers AI | Not checked | Off the free list until read |

So the first offer is one cheap model on a normal paid key with a small daily
limit. Credits can be added when they exist.

## 8. Legal texts

The Terms, the Privacy Policy and the guides say in many places that each person
uses their own key and has their own contract with the provider. For a free model
that is not true, so the texts change before opening (BES-809):

- the request goes through the site's provider account;
- the site sees each person's spending, not the text of chats;
- access is limited, temporary and can stop at any time;
- for the daily limits Besidka keeps a keyed hash of the IP address and of the
  email until the day (UTC) ends, also when the account is deleted on that day.
  Backups of the database keep it for up to 30 days more (section 5);
- the provider gets a pseudonymous id of the person with each request. Direct
  providers get different ones, a gateway can pass its one on to several
  providers (section 5);
- an admin can take free access away from an account that misuses it, and the
  person can ask why;
- the settings of the account keep which banners about free models the person
  closed, as ids of offers only (section 3f): the list of settings in the Privacy
  Policy and row 1 of the Article 30 record;
- nothing is asked in return: no payment, ads or trade
  (`docs/legal/monetization-readiness.md`);
- `docs/legal/art30-record.md` and `docs/legal/dpia.md` name the providers as
  processors of the site for these requests.

## 9. Self-hosted installs

The same feature, off until the operator adds a key. The operator is responsible
for the provider terms and for their own legal texts. An install for one company
does not need it: in one-organization mode (BES-770) the organization's keys do
the same job. The defaults page is useful for every install.

## 10. Order of work

| Step | Tickets |
|---|---|
| Default models: storage, snapshot, admin page (built) | BES-797, BES-798 |
| Site keys (built) | BES-799 |
| Resolver (built) | BES-800 |
| Offers with dates (built) | BES-801 |
| Tools per offer (built) | BES-863 |
| Spending limits (built) | BES-802 |
| Protection against misuse (built) | BES-803 |
| Marks in the picker and on the keys page (built) | BES-804 |
| Banner (built) | BES-805 |
| Other services, usage page | BES-806, BES-807 |
| Provider terms, legal texts and guides | BES-808, BES-809 |

Free access sits behind an admin-only flag. Opening it to users is the owner's
decision, and needs BES-802, BES-803, BES-808 and BES-809 to be done first.
