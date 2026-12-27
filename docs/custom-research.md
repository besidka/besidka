# Custom deep research: data, limits and estimate

Custom deep research (BES-227) runs on any chat model that can call tools,
direct or through a gateway, and searches with the user's own Brave or Exa key.
Most direct models can also use the web search of their own provider, so they
need no search key (BES-714, BES-725, see "The search of the model"). For the
research agents that a provider hosts (Google), see
[`deep-research.md`](deep-research.md).

**Status:** open to every user since 2026-12-25 (BES-503). `research.custom` and
`research.custom.max` (the Maximum size) spend the user's keys, so both stay off
until the user turns them on in Labs. `research.export` and `research.mcp` are
on for everyone. To close the feature at once, set
`NUXT_FEATURES_DISABLED=research.custom` ([`feature-flags.md`](feature-flags.md)):
no new run starts,
and a running one stops before its next round.

## Data

Both engines share the table `research_jobs`. `engine` is `custom` for a custom
run and null for every job of a provider's own agent. A custom job can also name
OpenAI or Google as its provider, so code that calls a hosted agent asks
`getHostedResearchProviderId(job)` and never reads `job.provider` alone.

| Column | Holds |
|---|---|
| `engine` | `custom`, or null for a hosted agent |
| `gateway_id` | The gateway of the model, or null for a direct provider |
| `search_provider` | `brave`, `exa` or `native` (the search of the model's provider). One run uses one of them |
| `budget` | The limits, the price, the estimate and the reasoning level at the start of the run |
| `cost_cap_usd` | The cost limit that the user accepted |
| `progress` | Phase and totals, written only between steps |
| `workflow_instance_id`, `step_token_hash` | The background run and the SHA-256 of its token |
| `stop_requested_at` | Set when the user asks for the report now |

`research_steps` has one row for each step, with the key `(job_id, name)`. The
insert is the claim: a step that already has a row never runs again, so a
repeated request cannot spend money twice. Every step writes its usage only to
its own row, so segments that run at the same time never overwrite each other.
The rows hold counters and the lines of the progress view, never page text, and
cascade from the job.

`user_settings.research` holds the preferred size and search provider.

## Limits

| Setting | Sources | Searches | Page reads (Exa) | Segments | Writes the report after | Ends at |
|---|---|---|---|---|---|---|
| Quick | 60 | 12 | 20 | 4 | 4 min | 9 min |
| Standard (default) | 120 | 24 | 40 | 8 | 7 min | 12 min |
| Maximum | 200 | 40 | 60 | 12 | 10 min | 15 min |

- The times are for Off and Low. Medium gets a quarter more and High half more,
  rounded up to whole minutes, so Maximum on High ends at 23 minutes (see
  "Reasoning").
- The limits are split between the segments before they start
  (`getResearchSegmentAllowance`). Segments that run at the same time need no
  shared counter and cannot overspend.
- The run stops researching at 90% of the time or of the cost cap, after the
  last segment, or when the user asks for the report
  (`getResearchWritingReason`). The cost check first keeps the price of the
  report free.
- The number of sources is a limit, not a goal: a narrow question can end with
  fewer. It does not stop the run early, because that would drop the last parts
  of the question.
- Brave and the search of the model have no page reads. Their results already
  carry extracts of the pages.

## Steps

The code is in `server/utils/research/custom/`. `runResearchStep()` is the one
entry point: the background Worker ([`research-orchestrator.md`](research-orchestrator.md))
asks for `advance` between rounds and for the named steps in a round.

| Step | Does | Leaves behind |
|---|---|---|
| `advance` | Gives up lost steps, adds up the usage, decides what comes next, ends the run | `progress` on the job |
| `plan` | One request: splits the brief into parts. In a chat, a small request before it writes the subject | `plan.json` |
| `segment-<n>` | The model searches and reads in a loop, then writes notes with source ids. Two run at the same time | `notes/segment-<n>.json` |
| `report`, `report-2` | One request: the report from all notes. The second is the only retry | `reports/<step>.json` |

- **`advance` decides from the rows alone** (`decideNextResearchRound`), so the
  same question asked twice gets the same answer. It is the only writer of the
  progress on the job. A step that still runs when it is asked has lost its
  connection and counts as failed.
- **Any model works.** The plan is JSON in plain text, because many models
  behind a gateway have no structured output, and a general plan replaces one
  that cannot be read. A model that never calls a tool gets the results of the
  plan's own questions. A model that searches until its limit is asked for the
  notes in a request without tools, so no provider needs a forced tool choice.
- **One language from the plan to the report** (BES-737). The plan names the
  language of the report before it writes anything else (`language` in
  `plan.json`), and every later prompt repeats that name. A rule alone was not
  enough: Claude Haiku 5.5 wrote four of five plans for an English question
  about prices in Germany in German, and the parts and the report followed. A
  plan without a usable name falls back to `RESEARCH_LANGUAGE_RULE`: the
  language that the user asks for, else the one of the user's own words, never
  the one of a quote, however long it is. The plan copies those words first
  (`ownWords`), because "Fact-check please:" before a long
  Ukrainian text got a Ukrainian plan without that step. Keep the order
  `ownWords`, `language`, `title`: with the title before the language, the
  question about Germany got a German plan again in every try. Keep the name
  about the report, not about the request: when the plan named the language of
  the request, an English question that asked for a report in Ukrainian got an
  English one.
- **A Russian answer to a Ukrainian question is asked for again** (BES-742).
  "Чи це правда?" above an English text has none of the letters і, ї, є and ґ,
  and Claude Haiku 5.5 sometimes took it for Russian. The prompt alone did not
  stop that, so the server checks `ownWords` (`isUkrainianRequest`): Ukrainian
  letters or words that Russian does not have, no letter that only Russian has,
  and no mention of another language, because the user can ask for a report in it.
  An ask for Russian counts anywhere in the brief. When the plan names Russian all
  the same, or names Ukrainian or nothing and is written in Russian, the server
  asks once more and names Ukrainian. A plan that names any other language is
  believed: Bulgarian and Belarusian share letters with Russian. The clarifying
  questions are asked for again in the same way. A Ukrainian question about Russia
  itself is never corrected.
- **One sentence carries the chat into the run** (BES-741). "How much do they
  cost" after a talk about batteries once gave a report on heat pumps.
  `buildResearchChatContext` takes the text of up to 8 of the last messages,
  1,500 characters of each and 6,000 in all. Only one kind of request gets it, in
  a `<chat>` block before `<request>`: `describeResearchSubject`
  (`server/utils/research/subject.ts`) writes the subject of the request in at
  most 300 characters. It runs before the clarifying questions and again at the
  start of the plan step (`subject` in `plan.json`). The questions, the plan, the
  parts and the report get that sentence. Do not give them the chat to save the
  request, because what they write goes into searches. In tests with Claude Haiku
  5.5 a plan that saw a chat about an illness asked about "medical
  refrigerators", although the prompt forbade it, and clarifying questions named
  a customer. A small model (Gemini 3.5 Flash-Lite) also wrote the customer into
  the sentence itself in 5 of 6 plans. So the model lists the private names of
  the chat in the same answer, and code (`private-names.ts`) checks the sentence
  for them: it asks once more, then removes them. A name in the request itself
  stays, and so does a word that the chat also uses as an ordinary one: a check
  of single words took "heat pump" out of the subject because of the customer
  "Heat Pump Service AB". German writes every noun with a capital letter, so
  there a word that stands outside the name stays, too. An
  answered question is part of the brief. Because nothing else
  sees the chat, the language comes from the request alone, too. A first message
  gets the same prompts as before. When a model twice writes no subject that can
  be read, the run knows only the request and the log says `isSubjectMissing`.
- **A small account waits, and can still lose a part.** A new Kimi account may send three
  requests a minute, one at a time, and one search a second. A refused search is
  sent again up to four times (`withRateLimitRetry`), and the searches of
  Moonshot AI go out one by one. A model request of a part
  or of the report waits its turn for up to two minutes (`waitOutRateLimits`),
  because the retries of the SDK are over in seconds when the provider says "try
  again in a second". An account without money gets its error at once. The time
  limit of the search stays, so with one request at a time a slow part can use up
  the time of the next one. In the live runs on such an account (2026-12-25) one
  or two parts were lost, and the report named what it could not answer. Moonshot
  raises the limits with the total top-up of the account.
- **Paid work is not lost.** Notes are written even when the search loop breaks.
  When the report fails twice, or the time is over, the user gets the notes with
  their links. A report that cites no source counts as failed.
- **Money.** Each segment has its own share of what the cost cap leaves after
  the report (`getResearchSegmentCostShareUsd`) and starts no search round that,
  with the notes after it, would go over that share. The cost is the amount that
  the gateway billed, else the catalog price. A cost that nobody reports sets
  `hasUnknownCost`, and so does a request that was cut off, because the provider
  bills it. One request can still end above its share, because its price is known
  only after it.
- **The report stays under the cap.** Its length is limited by the money that is
  left (`getAffordableOutputTokens`), and the second attempt runs only when the
  cap covers the price of the first one again (`canRepeatResearchReport`).
  Otherwise the user gets the notes.
- **Cancel.** A step reads the job after every model request and stops when the
  job has ended. It checks the job again before it writes its result, and deletes
  what it wrote when the run ended in between.

## Reasoning

The user's reasoning level stays in the input while deep research is on, and
every request of the run uses it: the plan, the segments and the report
(BES-733). Only the short request for the questions before the start keeps the
lowest level.

- **One function decides the level.** The start card and the server both call
  `resolveResearchReasoning`, so the card shows what will run. It follows the
  rules of a chat: a level that the model does not have becomes one that it has,
  and a model that cannot stop reasoning gets its default level instead of Off,
  which can be high. OpenAI gets Low instead of Off, because without a level it
  would use its own default. The card then says "Off is not available here".
- **No choice, no level.** A model without levels, and Cloudflare AI Gateway,
  which does not forward a level, show no row on the card and run as before.
- **The level is in `budget.reasoning`**, so it needs no column of its own. A
  run without it (older than the choice, or a model without levels) uses the
  lowest level.
- **Room for the answer.** Most providers count the reasoning inside the output
  limit, so the limit of each request grows with the level
  (`addReasoningRoom`: 1.5, 2 and 3 times). Otherwise a long reasoning could cut
  the report off. The money that is left limits both together: the rest of the cap
  for the report, the share of the part for its notes. A part always keeps the room
  that it has without reasoning (`fitReasoningRoom`).
- **A small balance at OpenRouter.** It holds back the price of the whole limit
  before a request starts, and refuses with 402 when the balance is lower. Such a
  request goes out once more without the room for the reasoning
  (`fitToSmallBalance`).
- **Models with a token budget.** Claude 4.5 and Gemini 2.5 take a number of
  tokens instead of a level, and the SDK derives it from the longest answer of
  the model. `limitResearchOutput` sets a smaller one that fits the request.
- **Time.** `getResearchTimeFactor` stretches the limits of the run and of each
  step.
- **Money.** The estimate, the lowest cap and the reserve for the report add the
  reasoning tokens of the level (`REASONING_TOKENS`), because providers bill them
  as output.
- **Qwen** searches through the Responses API, where `reasoning.effort` sets the
  level and `none` turns the thinking off. Covered by tests only, there is no
  key for a live check.

## Evidence and sources

Steps hand text to each other through R2, under `research/<job id>/`, and only
while the run lasts. Afterwards only the report and its links stay.

- When Besidka runs the searches (Brave, Exa, DeepSeek or Moonshot AI), the model
  has a search tool, and `read_url` with Exa. Besidka runs both on the user's key. The model names a page by the
  id that a search returned, so it cannot open or cite any other address, and
  the Worker itself never requests a page.
- Results pass the same screening for prompt injections as in a chat and are
  marked as untrusted text.
- `finishResearchReport()` checks the text of the report: a source number or an
  address that no search returned is removed, the rest become numbered links,
  and a quote is cut after 25 words. The limits of two quotes for each source
  and a tenth of the report are instructions to the model, not checks.
- No page can put its own link into a report. `report-markdown.ts` first shows
  hidden addresses (character references, backslashes) and then turns off every
  Markdown and HTML form that can hold one, so the only links are the ones that
  Besidka adds. `report-links.spec.ts` checks this with the app's own parser.
  Code is left alone only when its limits are certain: a block whose fence starts
  the line, or a span inside one line.
- Plain numbers like `[3]` in the notes are footnotes that the model copied from
  a page. They are removed before the notes get their own numbers.

## The search of the model

A user without an Exa or a Brave key can run deep research on a direct model
with the web search of its own provider, on the same key (`native`). It is the
last choice (`resolveResearchSearchProvider`) and can also be picked on the
start card next to a saved key. `hasNativeResearchSearch` is the one place that
decides which models have it: every direct model that searches in a chat, except
Qwen (see the table). A gateway still needs an Exa or a Brave key, because the
way it searches and bills cannot be checked for each vendor.

There are two kinds (`getNativeResearchSearchKind`):

| Provider | Kind | API | Limit of searches | Marks come from | Price |
|---|---|---|---|---|---|
| Anthropic | hosted | `web_search` tool | `max_uses` | Citations on each block of text | $10 per 1,000 |
| OpenAI | hosted | `web_search` tool of Responses | `max_tool_calls`, which also counts opened pages | Links in the text | $10 per 1,000, opened pages are free |
| Google | hosted | `googleSearch` | Only the instructions | `groundingSupports` | $14 per 1,000 queries, for Gemini 2.5 $35 per 1,000 answers |
| xAI | hosted | `web_search` tool of Responses | `max_turns`, one turn can hold several searches | Links in the text | $5 per 1,000, an opened page costs the same |
| Qwen | hosted | `web_search` tool of DashScope Responses | Only the instructions | Links in the text | $10 per 1,000 |
| DeepSeek | api | `POST /v1/tools/search` | Exact | Source ids of Besidka | As in the chat |
| Moonshot AI | api | `POST /v1/tools/search_pro` | Exact | Source ids of Besidka | $3 per 1,000 |

The rates are `NUXT_PUBLIC_*` variables in `wrangler.jsonc`
(`resolveNativeSearchPrice`), never numbers in the code.

### A separate search service (`api`)

DeepSeek and Moonshot AI sell their search as its own endpoint. Besidka runs it
exactly like Exa or Brave (`search-provider.ts`): the same loop, the same source
ids, the same exact cost limit, and the same screening for prompt injections. The
results carry extracts of the pages, so no page is read apart from them. An
answer without results costs nothing.

### A search inside the answer (`hosted`)

Everything outside a segment stays: Besidka plans the parts, runs each one as its
own step, holds the budget and the time, and writes the report from the notes.
Only the inside of a segment differs (`segment-native.ts`). `native-search.ts`
has one adapter for each provider, and `native-book.ts` keeps the pages, the
searches and the marks for all of them.

- **One request for each part.** The provider runs the searches of a part inside
  it. No tool choice is forced: the newest Claude models refuse that together
  with reasoning.
- **A part from memory never counts.** A part needs at least one search that
  worked and one mark for a page that the provider reported. Without them the
  model is asked once more, with the searches that the part has left. If that
  fails too, the part fails, and the report says that it was not researched. A
  single sentence without a mark can stay next to cited ones.
- **The marks come from the provider, never from the model alone.** Anthropic and
  Google say which words a page proves (`native-citations.ts`,
  `native-grounding.ts`). OpenAI, xAI and Qwen write links into the text
  (`native-links.ts`): a link becomes a mark only when its address is among the
  pages that the provider reported for this answer. Every other address is
  removed, and so are ids that the model wrote and text without a mark in front
  of a search ("Let me look that up").
- **The links of Google** lead through a redirect of Google, with the name of the
  site as the title. Besidka never opens them: the terms of Grounding with Google
  Search do not allow a program to collect them. The same page can therefore
  appear twice in a report. How long they work is not documented for the Gemini API. A
  related product of Google (Agent Search) says 30 days, so a link in an old
  report can stop working.
- **Search Suggestions of Google.** Its terms ask an app to show them next to a
  grounded answer. Besidka shows them neither in a chat nor in a report. This gap
  is older than deep research and applies to both.
- **Qwen needs another API.** In chat completions its search returns no addresses,
  so a segment runs through DashScope's Responses API (`useQwenResponses()`,
  nothing stored, the level of the user as `reasoning.effort`). Only the models in
  `QWEN_RESPONSES_SEARCH_MODEL_IDS` have the tool there. The plan and the report
  stay on chat completions.
- **The cost limit is approximate.** Nothing can stop a request between two
  searches, so a small share of the cap allows fewer searches before the
  request starts (`getAffordableNativeSearches`). A share that does not pay for
  one search sends nothing, so the report keeps its money. The lowest cap pays
  for the first round (`estimateNativeFirstRoundUsd`). The start card says that
  the limit is approximate.
- **The number of searches is approximate too.** For Google and Qwen it is only in
  the instructions, and one turn of xAI can hold several searches, so an answer
  can report more than its part was allowed. All of them are counted and priced.
  Only the time limit is hard. Every text for users says so: do not promise a
  fixed number for this kind of search.
- **Weaker than Exa.** The results cannot be screened for prompt injections,
  because the provider gives their text only to the model.
- Failed searches are neither counted nor billed. The statistics count the rest
  under the provider of the model.
- An administrator can turn web search off for an Anthropic account. The run
  then ends with a message that says so.

## Start, stop and end

| Route | Does |
|---|---|
| `POST /api/v1/chats/research/clarify` with `custom` | One request to the picked model: 0 to 3 questions |
| `POST /api/v1/chats/research/estimate` | The price, the limits and the search providers for the start card. Spends nothing |
| `PUT /api/v1/chats/new` with `research.custom`, `POST /api/v1/chats/<slug>/research` with `custom` | Start the run |
| `GET /api/v1/chats/<slug>/research` | The state, the totals and the latest lines of the running steps |
| `POST /api/v1/chats/<slug>/research/stop` | Asks for the report from what is found so far |
| `POST /api/v1/chats/<slug>/research/cancel` | Ends the run without a report |
| `POST /api/v1/internal/research/step` | One step, only for the background Worker |

- **The start checks everything before it writes anything**
  (`prepareCustomResearch`): the flag, the consent, the model, both keys, the
  search provider that the user confirmed, the cost cap and the number of active
  runs. The estimate uses the same code, so a run never starts on terms that the
  start card did not show.
- **The chat of the request.** `clarify` and `estimate` take an optional
  `chatSlug`, which must be a chat of the user. The server reads the messages
  itself (`server/utils/research/chat-context.ts`), so no client can put text
  into that block.
- **No Google data.** A run writes its own search queries, so it does not start
  in a chat that holds Google data.
- **The report is posted once** (`finishCustomResearch`). The job reserves the id
  of the message first, so a repeated `advance` finds it instead of a second
  message.
- **Statistics.** The message carries the usage of the whole run: tokens, their
  cost, the searches and their cost. The statistics page and the cost of the
  chat count it like any other reply. An unknown cost is marked as such, never 0.
  A canceled or failed run has no message, so the statistics leave it out; what
  it spent stays in `progress` on its job.
- **Shared chats** show the model, the size and the duration of the run, never
  its cost, tokens or searches, also when the owner shares message details
  (`share-public-parts.ts`). The total cost of such a chat leaves the run out.
- **Turned off in the middle.** Before each new round `advance` asks whether the
  user still has the feature and the consent. If not, the run spends nothing
  more and delivers what it has.
- **A key that is gone.** A run stays on the keys it started on
  (`research_jobs.key_owners`, BES-793). When a key that the next round needs
  was deleted, or the organization stopped allowing members' own keys, `advance`
  starts nothing more. The user gets the notes with a line that says whose key
  is missing, or an error with the same words. The report needs the key of the
  model only, so a run that has finished its searches still writes it without
  the search key. See "Keys" in `docs/organizations.md`.
- **A lost Worker.** The sweep every 5 minutes, or an open chat page, ends a
  run 3 minutes after its last limit (`settleCustomResearch`). The user gets the
  notes when there are any. After an error, such as a storage outage, it keeps
  the notes and tries again until one hour after the start.
- **Deleting a chat or the account** cancels its runs first. The sweep also
  deletes evidence older than two hours, for a step that wrote after the end.
- **Without the Worker** (`pnpm run dev`, and any topic that starts with `mock:`
  where `NUXT_RESEARCH_MOCK_ENABLED` is on) the app runs the steps itself
  (`runResearchLocally`). A `mock:` topic uses no key and no model.

## Logs

Every run that ended writes one event of its own (`logResearchRun`,
`server/utils/research/run-log.ts`): `operation` is `research-run`,
`attributes.researchRun` holds the figures. It covers custom runs and the
research agents of providers (`engine`), and all three ends (`outcome`:
completed, failed, canceled). A request cannot carry it in its own event,
because a sweep or a bulk delete ends several runs at once.

- `provider`, `gateway`, `model`, `level`: who ran it and in which size.
- `searchProvider`: `exa`, `brave` or `native` (the provider of the model).
- `sourcesFound`, `searches`, `pageReads`: from the counters of a custom run.
  `sourcesCited`: the sources that the report links to.
- `durationMs` from the start of the run, `costUsd` in US dollars. A cost that
  nobody reported is left out, never 0; `isCostPartial` marks a sum that lacks
  a part.
- `errorCode` of a failed run, `isMock` for a run without a real model.

Never the request, a search query, a page or the report. For the same reason
the other log lines of a run hold `exceptionSummary` (names and codes) and the
HTTP status of a provider error, not its message, which can repeat the request.

The event is written right after the end of the run is saved, and it goes to
Axiom in `waitUntil`, so a slow Axiom never holds a cancel or a delete. A run
ended by deleting its chat or the account is logged as canceled with what it had
used until then. Exception: a run of a provider's research agent has no event
when its chat is deleted, because its job row goes with the chat.

Count events, not `research.jobId`: SQLite gives the id of a deleted job to the
next one.

The Axiom dashboard is
[Besidka · Voice chats and deep research](https://app.axiom.co/besidka-tnqd/dashboards/uid/besidka-voice-research).
The web search charts of the main dashboard read `ai-stream` events, and a run
writes none, so its searches never count as web searches of chats. Keep it so:
do not write `attributes.ai.webSearch*` from research code.

## Interface

- **Which models.** `isCustomResearchModel` and `isCustomResearchGatewayModel`
  in `shared/utils/research-custom.ts` decide: the model writes text and calls
  tools. The picker icon, the picker filter, the switch in the tools menu and
  the server all ask these two, so the telescope never promises a model that the
  start refuses. Models that a provider hosts as research agents keep their own
  flow.
- **The switch** is "Deep research" in the "+" menu
  (`useComposerDeepResearch`), with the number of sources under it. It shows for
  every supported model. It is off in a chat with Google data, and without an
  Exa or a Brave key unless the model has a search of its own; the menu then
  links to the keys page. It turns off once a run has
  started, so a follow-up question never starts a second paid run.
- **Before the start** (`useCustomResearchSetup`): the questions of the model,
  then the start card with the size, the search provider when there is a choice,
  the reasoning level, the price, the longest time and the cost limit. A change
  of the level in the input asks for a new estimate. Nothing is written until the
  user presses "Start research". "Cancel" gives the topic back to the input.
- **During the run** the same card as for the hosted agents shows the sources,
  the searches, the money and the last steps. "Write report now" appears after
  the first source.
- **After a run without a report** the job stays visible while its question is
  the last message (`isVisibleResearchJob` in the chat route). Otherwise the
  page would take the question for an unanswered message and send it to the
  model. "Dismiss" hides it for the same reason without a new reply. The job
  names its question in `userMessageId`. Once another message follows, the job
  is history (`currentResearchJob`): the page hides it, recovery works again,
  and "Retry" never takes a newer message for the topic.
- The saved size and search provider come back through
  `GET /api/v1/profiles/settings` (`research`).

## Export

"Export report" under a finished report (`app/components/Chat/ResearchExport.vue`,
flag `research.export`) makes a Word document, a PDF document or an artifact.
It works for every deep research report, custom or hosted, and only for the
owner of the chat.

- **No model takes part.** `server/utils/research/export/` reads the saved
  message and converts its Markdown (`mdast-util-from-markdown`) to the same
  document spec that the documents tools use. An export costs nothing on the
  user's keys and keeps the words of the report.
- **What a document spec cannot hold becomes text.** Its lists always count
  from 1 and have one kind of marker, so a list that needs more (steps with
  paragraphs between them, bullets inside numbers) becomes paragraphs that
  start with their number. Struck-through text keeps its `~~` and a footnote
  its `[^1]`.
- The title is the heading that starts the report, otherwise the title of the
  chat.
- **The copies stay under the report** (BES-717) as the usual artifact and
  document cards, the newest one for each format, also after a reload. They come
  from the outputs of the chat context (`app/utils/research-exports.ts`), so
  there is no request of their own.
- Every export carries the line that AI wrote the text, with the model and the
  date, and the full list of sources with their links.
- A report over the limits of a document loses the end of its text, with a note
  that says so. The sources always stay. When their addresses are very long,
  the title carries the link and the address is not printed.
- The document or artifact belongs to the report message, so a second press
  returns the first one instead of a copy.
- No part of the message names an export, because the message is what a shared
  chat shows. The chat context panel finds the exports of the owner by their
  origin (`server/utils/chats/context/research-exports.ts`).
- Each format also needs the flag of its own feature: `documents` with
  `documents.docx` or `documents.pdf`, or `artifacts`.

## MCP

An app connected over MCP can list the runs, read the state of one and cancel
it (`research.mcp`, `docs/mcp-server.md`, "Research jobs"). It cannot start a
run or ask for the report: both spend the user's keys.

## Estimate

`estimateResearchCost()` gives a low and a high price before the start: the
tokens of the plan, the segments and the report, plus the searches and page
reads. The cap that the start card offers is the high end, rounded up to 5
cents, from $0.05 to $25.

- The end of the chat counts once, for the request that writes the subject, and
  the subject in every request (BES-741). At most this adds a request of about
  3,500 tokens and 100 tokens to each later one. The request for the clarifying
  questions is outside of the estimate, as before.
- The token numbers in `server/utils/research/custom/estimate.ts` are
  assumptions about the shape of a run. The live runs below confirm them.
- An unknown price of the model or of a search gives no price, never 0. The
  other limits still hold.
- A segment repeats what it found in every request, so the estimate grows with
  the number of requests. That is why their number is limited.
- Prompt caching is left out, so the estimate is rather too high.
- The price of a model comes from `resolveModelPricePerMillion()`, for direct
  providers and for the catalogs of all three gateways.

### Live runs (BES-284)

Real runs on a preview, 2026-12-24 and 2026-12-25, with the prices of that
day. "Cost" is what the run counted itself, tokens and searches together. It
was not compared with the bills of the providers.

| Model | Search | Sources | Time | Cost |
|---|---|---|---|---|
| Claude Haiku 5.5 | Exa | 193 of 200 | 3 min 24 s | $0.43 |
| Claude Haiku 5.5 | Exa | 120 of 120 | 2 min 16 s | $0.25 |
| Claude Haiku 5.5 | Exa | 60 of 60 | 1 min 47 s | $0.14 |
| Claude Sonnet 5.6 | Exa | up to 60 | under 3 min | $0.76 |
| GPT-5.4 mini | Exa | up to 60 | 1 min 17 s | $0.21 |
| Gemini 3.5 Flash Lite | Exa | up to 60 | 34 s | $0.07 |
| Grok 4.3 | Exa | up to 60 | 1 min 30 s | $0.23 |
| GPT-5.4 nano, Vercel AI Gateway | Exa | up to 60 | 1 min 7 s | $0.12 |
| Gemini 3.5 Flash Lite, OpenRouter | Brave | up to 60 | 38 s | $0.04 |
| gpt-oss-120b, Cloudflare AI Gateway | Exa | up to 60 | 5 min 14 s | $0.21 |

- Every cost was inside the estimate. The two large Haiku runs were 1% and 8%
  above the middle of their estimates ($0.17 to $0.32 and $0.28 to $0.51).
- The 200 source run used 36 searches, 46 page reads and 8 steps, the 120
  source run 22, 34 and 7. No limit was passed, and no step ran twice.
- The runs with the search of the model (BES-714), all on 2026-12-25:

| Model | Sources | Searches | Time | Cost |
|---|---|---|---|---|
| Claude Haiku 5.5 | 60 of 60 | 12 | 1 min 25 s | $0.15 |
| Claude Haiku 5.5 | 200 of 200 | 40 | 3 min 15 s | $0.51 |
| Claude Sonnet 5.6 | 60 of 60 | 12 | 1 min 34 s | $0.64 |
| Claude Opus 5.6 | 60 of 60 | 12 | 1 min 53 s | $1.06 |

- Runs with a reasoning level (BES-733), 60 sources, 2026-12-25, with the search
  of the model:

| Model | Reasoning | Output tokens | Time | Cost | Estimate |
|---|---|---|---|---|---|
| Claude Haiku 5.5 | Low | 22,159 | 1 min 22 s | $0.15 | $0.10 to $0.17 |
| Claude Haiku 5.5 | High | 66,525 | 3 min 36 s | $0.18 | $0.10 to $0.20 |
| Claude Haiku 4.5 | High | 16,522 | 2 min 50 s | $0.32 | $0.36 to $0.90 |
| Claude Sonnet 5.6 | High | 30,204 | 2 min 30 s | $0.86 | $0.65 to $1.69 |

- No report was cut off, and no run came near its time limit. Haiku 4.5 takes a
  token budget and used little of it, so it ended below its estimate.
- In the runs of BES-714 one search added 5,000 to 6,000 tokens to the context,
  and a part read them again after each search. The estimate uses 7,000.
- Gemini 3.5 Flash Lite made only 7 searches and read no page, so its report is
  thinner than the others.
