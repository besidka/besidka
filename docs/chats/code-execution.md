# Provider-native code execution ("Run code")

Status: built for BES-300 (D-7), flags `code-execution` and
`code-execution.files` at stage `internal`.

Besidka never runs the code. The provider runs it in its own sandbox on the
user's own key; Besidka enables the tool, shows the code and its output,
downloads the files the sandbox produced, and deletes everything it put at
the provider.

## Where it works

Direct Anthropic, OpenAI and Google models only, and only the models whose
provider page lists the tool (`code_execution` in `providers/*.ts`, checked
2026-11-11): every curated Claude model; every OpenAI model except `o1`, the
Deep Research, image and pre-4.1 legacy models; every Gemini text model.
Gateway models, xAI, DeepSeek, Moonshot AI and Qwen are refused with a 400
(`resolveCodeExecutionGate`). Gemini 2.5 models run it exclusively (no app
tools), because mixing it with function calling is only documented for
Gemini 3 and 4.

## Consent and the gate

`code-execution` has `spend: 'foreground'`, so the registry forces
`optIn: 'required'`: the user opts in on Labs (default off) and the composer
row is off for every message. The send path drops the tool, silently and
before anything is registered, when the evaluator says the feature is not
active for the user. The flag must stay at `internal` until the owner decides
whether the Terms mirror the provider rules on malware, DoS and critical
infrastructure (pre-check D-10, `docs/legal/prechecks/documents.md`).

## Run code on request (BES-527)

The composer row stays off by default, so a task that needs Run code (edit an
attached spreadsheet, exact math, a chart) used to fail until the user found
the toggle. Now the model can ask for it with `request_run_code`
(`server/utils/code-execution/run-code-request.ts`). New simple PDF, DOCX,
PPTX and XLSX files still go through `create_document`; the tool description
says so. Editing a file the user attached (add a column, fix values, give it
back) always goes through Run code, in any format, and the description tells
the model never to rebuild it with `create_document` and never to claim it
saved or edited a file no tool made: on a preview, Claude Haiku answered a
CSV edit in text and said it had saved the file.

When it is offered (`canOfferRunCodeRequest`): `code-execution` is active for
the user (flag plus Labs opt-in) and `tool-approvals` is active, the model is
a direct Anthropic, OpenAI or Google model whose catalog lists
`code_execution`, it is not Gemini 2.5 (Run code there takes no other tools),
the user did not turn Run code on for this message, the chat holds no Google
tool content (which keeps Run code off anyway), and the user's mode is not
Blocked. Nothing else changes in a send that does not offer it.

The request is offered on every request of a message, also in the reply that
resumes after another approval card and in a later round (BES-638). Before,
it was offered only on the first request, so a model that read memory, got a
web search card and then needed code had no way to ask. One exception: in
Always allow mode it is not offered in the last round of a message
(`TOOL_ROUNDS_PER_MESSAGE`), because Always allow turns Run code on in a new
round that would then not be allowed.

The call never starts a sandbox. It only records the user's yes; Run code
starts in the continuation, with the same gate as a send where the user
turned it on:

| Mode (`besidka_tool_permissions` row `request_run_code`) | What happens |
|---|---|
| Needs approval (`ask`, default, no row) | Approval card (policy rule 16, `always-ask`, Allow once or Always allow). The card shows the model's reason and the provider's cost note (`shared/utils/code-execution-notes.ts`, the same text as the composer), so it replaces the composer's first-use confirmation. Approving resumes the reply with `code_execution` added to the turn's tools (`prepareToolApprovalContinuation`) and with input files on for that resume, so the attachments of the message reach the sandbox. |
| Always allow (`allow`; Always allow on the card, Labs or Chat tool permissions) | The call runs without a card and is marked "Ran without asking". The send stops after that step (`hasToolCall`), answers `status: 'on'` and ends with a `data-tool-budget` part of reason `run-code`. The client continues the reply as an ordinary round (`{ continue }`). Every continuation of that reply adds `code_execution` when the reply holds a request that answered `on` (`hasTurnedOnRunCode`), so Run code stays on for that reply only; a reply that ends with a budget part is not finished, so after a web search it starts no search answer continuation and gets no empty-answer notice, which would block the next round (BES-668); the stored user message keeps the tools the user chose, so a regenerate, an edit or a resend starts with Run code off. Like every round, it waits while the tab is hidden. |
| Blocked (`blocked`) | The tool is not offered, and Run code does not run at all, also when the user turns it on in the "+" menu (BES-639, below). |

The mode is set in Labs under Run code (`GET` and `PUT
/api/v1/code-execution/run-code-permission`, both behind `code-execution` and
`tool-approvals`, writes limited to 30 a minute and fail closed). It lives in
`besidka_tool_permissions` with no migration: the account purge already deletes
the table, and a D1 restore resets "allow" to "ask" like every other row
(`docs/d1-restore-reconciliation.md`). The send logs
`attributes.runCodeRequest` (`offered`, `mode`, `resume`).

Labs and the Chat tool permissions panel show the same row, "Use Run code"
(`RUN_CODE_REQUEST_TITLE`), with the labels every tool permission uses:
Blocked, Needs approval and Always allow (BES-639). They used to say Off, Ask
first and Automatic in Labs, which made one setting look like two. The
descriptions are `RUN_CODE_REQUEST_MODE_DESCRIPTIONS`; the stored values
stay `blocked`, `ask` and `allow`. The approval card keeps its Always allow
button, which sets Always allow.

### Blocked turns Run code off in chats (BES-639)

One setting covers all of Run code in chats (owner decision, option A):

- **Blocked**: Run code never runs. The send route drops `code_execution`
  from the send's tools (`withholdCodeExecutionForBlockedMode` in
  `server/utils/code-execution/run-code-request.ts`, applied inside
  `resolveSendCodeExecutionGate`), so it holds for the first request,
  approval resumes, `{ continue }` rounds and a regenerate, and a stale client
  that still sends `code_execution` cannot run it. No session starts, no file
  is uploaded and nothing is billed. Skill scripts need an active Run code
  gate, so they stop too. A `request_run_code` card that waited while the
  user switched to Blocked answers `status: 'unavailable'` when approved. The
  send logs `attributes.codeExecutionGate.blockedByPermission`.
- **Needs approval**: the model asks with a card. The user's own "+" switch
  runs Run code without asking.
- **Always allow**: the model turns Run code on by itself when a task needs
  it.

The setting applies only while `tool-approvals` is active, the same gate as
the routes and the panel that set it, so a user who cannot see it is never
held by a stored Blocked. The mode is read once per send (one D1 query, also
used for the `request_run_code` offer).

In the "+" menu the Run code row stays visible but disabled, off, with the
hint "Blocked in Chat tool permissions", a `v-tooltip` "Run code is blocked
in Chat tool permissions" and an "Open Chat tool permissions" link that
closes the menu and opens the panel. The composer strips `code_execution`
from its tools and shows no Run code tile while the mode is Blocked
(`useRunCodePermission`, shared with Labs and the panel through one fetch
key, so a change there shows in the composer at once).

### Images the user asks for (BES-572)

A request for images or pictures with Create image off used to become SVG
artifacts, and the artifact write limit stopped it at three. Now one line
from `buildImageRequestInstruction`
(`server/utils/ai/image-request-instruction.ts`) tells the model which way
to go on each send, after the cached prefix:

1. Create image on: `generate_image`, as before, and no line.
2. The model has Create image but it is off: photos and painted
   illustrations, the model asks the user to turn it on in the + menu.
3. Run code on: simple graphics are drawn in code, one PNG file per image.
4. `request_run_code` offered (Needs approval or Always allow): the model calls it
   first, then draws the PNG files.
5. No Run code: SVG artifacts (up to `ARTIFACT_WRITES_PER_TURN`, then it
   offers the rest), or SVG in a fenced block, and it says photos are not
   possible. Gateway sends name Create image without saying the model has
   it, because the gateway catalog decides per model.

When an organization turned image generation off, the model says in one sentence
that photos are not available there, and names no button and no other model.

An explicit request for SVG, vector art or an editable icon or logo stays an
SVG artifact (owner choice, 2026-12-10). The `request_run_code` description
and the Run code instruction say the same, so a model reads the rule
whichever text it weighs. A send with no Run code, no svg artifacts and no
Create image on its model gets no line.

### Why Always allow and not a pre-send classifier

Owner question of 2026-12-06: should Run code get an Auto mode like Auto web
search (rules plus the TypeSafe AI J1 question before the send)? No.
Always allow already declares Run code only after the model asks, so a
message that does not need it pays only for the `request_run_code`
definition (about 150 input tokens a step) and starts no container. A classifier would declare
`code_execution` up front on every hit, and each false positive costs:

- Anthropic bills container time for attached files even when the tool is
  never called (files are preloaded), with a 5-minute minimum, beyond the
  monthly free hours (checked 2026-12-06 on the code execution tool page);
- OpenAI creates an `auto` container with the request that declares the tool
  (a session is $0.03 per 20 minutes, 5-minute minimum); whether a declared
  but unused tool creates one is not documented, so count it as billed;
- on direct Anthropic, a declared provider tool withholds every Google tool
  for that send (`provider_tool_not_removable`, `docs/google.md` 5.2).

Gemini charges nothing beyond tokens. Web search has none of these costs,
which is why its Auto mode can guess up front.

### Google tools and Run code together

- Before the request, nothing is withheld: `request_run_code` is a function
  tool, not a provider tool.
- Once a Google tool returned content into the chat or the send
  (`chatHoldsGoogleToolContent`, `googleToolContent`), Run code stays off
  (BES-519). The tool is then not offered at all, and a call later in the same
  send is denied in every mode (policy rule 16, denial `google-run-code`)
  instead of showing a card that could not turn anything on.
- The call itself also checks when it runs (`isUnavailable`): Google content in
  the chat or the send, or an approval resume whose gate came out off (the user
  left the Labs opt-in while the card waited), returns `status: 'unavailable'`
  and turns nothing on, so the model is never told Run code is on when it is
  not.
- On direct Anthropic the Run code round withholds Google tools
  (`provider_tool_not_removable`), so "read from Drive, then compute" and
  "compute, then save to Drive" cannot happen in one reply there; OpenAI and
  Gemini drop Run code from the steps after a Google read instead. The next
  message can do the other half.
- Memory tools are Besidka function tools and are not affected; the request's
  result carries no outside text, so it does not set the memory write lock.

### Not in this version

- Earlier files named by `fileIds` go only into the Run code round that the
  request opened. A later round of the same message (the tool budget's
  `{ continue }`) uploads only the current message's attachments again, so
  code in that round cannot read the earlier files a second time.

## Send path

| Step | Code |
|---|---|
| Gate, key, input uploads | `server/utils/code-execution/send.ts` |
| Tool registration | `server/utils/providers/{anthropic,openai,google}.ts` (the tool key is always `code_execution`) |
| Stream transform | `server/utils/code-execution/stream.ts` |
| Compact form | `server/utils/code-execution/compact.ts`, `shared/utils/code-execution.ts` |
| Output files | `container-files.ts`, `inline-files.ts` (Gemini), `file-types.ts`, `persist-container-files.ts` |
| Document validation seam | `document-validation.ts` |
| Provider cleanup | `provider-cleanup.ts` |
| Cost | `server/utils/ai/code-execution-cost.ts` |

The stream transform sits between the AI SDK UI stream and its two readers
(the client and the persistence reader), so both see the same safe chunks:

- every run is reduced to `{ language, code }` and `{ stdout, stderr,
  returnCode }`, each capped at 32 KB with a truncation marker; encrypted
  Anthropic stdout, provider file ids, container ids and OpenAI image URLs
  never leave the server;
- files are collected (Anthropic result `file_id`s, OpenAI
  `container_file_citation` source chunks, Gemini inline files), downloaded at the end of each step
  with the user's key, and announced as ordinary `file` chunks plus one
  `data-code-execution-files` chunk for the skipped ones;
- while a step stores its files, the stream carries a
  `data-code-execution-saving` part (one `id` per step, `{ count }` with the
  number of files, then `{ count: 0 }` once they are stored, before the
  skipped notice). The chat page shows `Chat/CodeExecution/SavingFiles.vue`
  ("Saving N files from Run code", a card shaped like the file cards) for
  the last reply while it streams, so a reply whose text is done does not
  look finished while its files are still on the way (BES-567). The part is
  never stored: `finalizeCodeExecutionParts` drops it;
- `finalizeCodeExecutionParts` runs again on the finished message before the
  insert, as a safety net.

## In the chat

Run code calls are not cards in the reply. Each call is one step in the
reply's reasoning steps (`app/components/Chat/Reasoning/CodeStep.vue`), next
to connector, Google and skill steps, so a reply with many runs stays short.
A reply with runs and no reasoning text still shows the steps box ("Steps").

- **Title:** what the run did, read from the code by
  `app/utils/code-step-title.ts`: an ordered rule table (spreadsheet edited,
  read or created with openpyxl or pandas, a `python-docx` document, a
  `python-pptx` presentation, a chart, a listing of the attached files, the
  provider's skill files, a zip or XML look inside an Office file, a plain
  calculation). The first rule that matches wins; past tense once the run
  finished, "…ing" while it runs; "Ran Python" or "Running Python" when no
  rule matches. A file name is the base name of the first quoted string with
  a matching extension, cut to 40 characters, never a path. The title is
  built from model-written code, so it is rendered as text only.
- **Failed state:** a provider error, a non-zero exit code or a run that never
  got a result (the reply stopped) keeps its title, takes the failed dot and
  color, and shows a short reason under it.
- **Code and Output:** both are collapsed `<details>`, like a connector's
  Arguments, in a box of `max-h-40` that scrolls. Output holds stdout, stderr
  and the exit code, with the truncation notices.
- **Highlighting:** plain text until the Code details is first opened. Then
  the step calls `highlightCode()` (`app/composables/md-syntax-highlighter.ts`,
  the browser-only shiki path in `docs/code-highlighting.md`) once per color
  theme and keeps the tokens; a failure or `text` code stays plain.
- **Open:** a finished step has an Open link that shows the whole code and
  output in the side panel (`CodeExecution/Detail.vue`).
- **Files:** an Office or PDF file a run saved (`.xlsx`, `.docx`, `.pptx`,
  `.pdf`) is an output card after the text, with a gap
  (`Chat/OfficeOutputFiles.vue`, `Chat/OfficeOutputFile.vue`), not a tile
  above the steps; other files (images, CSV, text) stay tiles. The card is
  built from the stored `file` part, not a `documents` row: file name, format
  badge, size, Preview, Download and Save to Google Drive. Files that were not
  saved are listed in a small collapsed note after the text
  (`CodeExecution/SkippedFiles.vue`), on the owner's chat page only.
- **Card facts:** `POST /api/v1/files/output-files` (owner only: the signed-in
  user's own `assistant` files by storage key, at most 20) answers the size,
  whether a text preview can be offered, and the Drive copy id read through
  `readSavedDriveCopyId` (a pending save claim is not a copy) and checked
  against the Drive id shape. One page-level loader
  (`useOfficeOutputFilesLoader`, called from the chat page) asks for the keys
  of every message in requests of at most 20: the unknown keys when the page
  loads or a message is added, and the keys without a Drive copy each time a
  turn stops streaming. A failed request leaves its keys unknown, so the next
  turn end asks again, and the cards work without the facts meanwhile. The
  cards only read the loaded facts. A copy fills `useGoogleDriveSave`'s
  saved state, so a save the model made with `google__drive_save_file` turns
  the button into "Open in Google Sheets", "Open in Google Docs", "Open in
  Google Slides" (or "Open in Google Drive" for a PDF) without a reload. The
  save reply gets no card of its own. Nothing is written into message parts,
  so shares, branches and MCP never see the copy id.
- **Preview:** `GET /api/v1/files/output-text?storageKey=` (owner only, same
  checks) returns the extracted text, capped at 200 KB, shown as plain text in
  the side panel. The route only reads (`readStoredOfficeText`): the text was
  extracted when `persistFile` saved the file, so a file whose text is not
  `ready` shows no Preview button, and a missing or oversized stored text
  answers 404 and is remembered in KV for an hour
  (`office-text-missing:<storageKey>`). Both routes are limited per user in
  isolate memory (60 and 30 a minute) and send `Cache-Control: private,
  no-store` before any error path. A PDF has no preview.
- **Sandbox links:** a model that ran code writes links such as
  `[Download](sandbox:/mnt/data/report.xlsx)` or, on Anthropic, a bare
  `$OUTPUT_DIR` path such as `[PDF](/files/output/report.pdf)` (also a bare
  `/mnt/data/` target), which lead nowhere.
  `resolveSandboxFileLinks` rewrites them when the text renders: a link whose
  decoded file name matches a card of the same reply points at that card
  (`#office-output-<message>-<part>`; `prose/A.vue` scrolls to and focuses it),
  any other one becomes its plain label. The nth link to a name points at the
  nth card of that name, `![x](sandbox:...)` loses its `!`, a path in angle
  brackets may hold spaces, and links inside code are left alone. The stored
  text is not changed. Generated files are rebuilt into `tool-generate_image`
  parts on load for images only, so an Office file stays a `file` part, live
  and after a reload. The
  shared page and the copied text always get the plain label.
- **File names while streaming:** the stream's `file` chunk has no
  `filename` field, so a saved file streams its name in
  `providerMetadata.besidka.filename` and the stored message gets `filename`
  back in `finalizeCodeExecutionParts`. The client reads both through
  `getFilePartName` (`app/utils/generated-images.ts`), so an image card and a
  file tile show the real name live, not `generated-image.png` until a reload
  (BES-551). The instruction also tells the model to name files by their name
  and never write other sandbox paths such as `/tmp` in the reply.
- **Shares:** `filterPublicParts` drops every tool part, so a shared chat
  never shows a Run code step, its code or its output. The shared page does
  not mount the skipped-files note (it would show file names) or the output
  cards: its Office files stay the download tiles they were.
- **Timing:** a running call counts as thinking (`isThinkingToolPart`), so the
  steps header shows "Working" and the timer runs while code runs.

## Output files

Allowlist: `png jpg webp csv tsv txt md json pdf docx xlsx pptx`, by
extension and magic bytes. `gif` is not allowed (the AI marking cannot mark
it), nor `svg`, `html`, archives or executables. At most 20 files per reply
(`CODE_EXECUTION_MAX_OUTPUT_FILES`), 20 MB each and 50 MB together
(`CODE_EXECUTION_MAX_OUTPUT_BYTES`, skip reason `reply-too-large`),
downloaded one at a time, 30 s each, `redirect: 'manual'` (a redirect is a
failure), size checked from `Content-Length` and while streaming.

Order and names (BES-565): before anything is downloaded,
`orderContainerFiles` reads every file's name (Anthropic's file metadata,
OpenAI's citation; `readContainerFileName`, passed on to the download so the
metadata is read once). A name the run wrote twice keeps only its newest
file, then PDF and Office files are saved first, data files (`csv tsv json
md txt`) next and images last, each group in the provider's order. Before
this, the limit of 10 took the first files in the provider's order: in a run
that cut 18 images and built a PDF, the PDF was dropped, and skipped
Anthropic files were all named "file". A skipped file now shows its real
name whenever the metadata answered.

The order only works inside one provider step, since files are saved at
each `finish-step`. A run that saves 20 images in one step and builds the
PDF in a later step would lose the PDF to the count limit, so PDF and Office
files get `CODE_EXECUTION_EXTRA_DOCUMENT_FILES` (5) slots past the limit
(`remainingFileSlots` may be zero or less when they are checked). The 50 MB
budget has no such allowance.

The model writes its final text in the same provider step that made the
files, before they are stored, so it cannot know in that reply which were
skipped. The instruction tells it to put only final files in the output
folder and never to say a file is saved or a document updated before the
reply ends; the next turn gets a model-bound line naming the skipped files
(`docs/chats/model-switch-context.md`).

When files were skipped anyway, the reply gets one more short step before it
ends (BES-574, `server/utils/code-execution/skipped-files-summary.ts`). The
Run code stream reports the files it saved and skipped at each step's end
(`getEndOfStepFiles`), and `withSkippedFilesSummary` holds the `finish`
chunk, runs one tool-less `streamText` with the user's request as text, the
reply's text and the real list of saved and skipped files, and streams its
one to three sentences into the same reply. The Fable check of BES-559 found
the reply saying "all 25 files are ready" while 5 were skipped. The step does
not run for a reply that failed, was stopped or waits for an approval; its
own error or abort chunks are dropped and the `finish` chunk always follows.
Its usage joins the search answer continuation's in the stored usage, and the
wide event records `skippedFilesSummary: { skipped, producedText, error }`.
The prompt carries no files or tool history, so it costs a few hundred
tokens. It sets no output cap of its own (the same `maxOutputTokens` as the
search answer continuation): on OpenAI Responses and Gemini 3 reasoning
tokens count toward that cap, and a small one could leave the note empty;
the instruction keeps the text to one to three sentences. A document made with
`create_document` is edited only with `revisionOf`: Run code prepares what
`create_document` cannot make (cropped images, charts) and the next version
places them, so the edit stays a version instead of a loose PDF; the
`request_run_code` description says the same. Images go through `markAiGeneratedImage`; PDF and Office files go
through `checkContainerDocument`, a seam over `@besidka/doc-renderer`:
`validate()` (structural parse) then `stampDocument()`. A file that validates
but cannot be stamped is stored unchanged and counted as
`provenanceMissing` in the wide event. Every file is a private `assistant`
file with `originProvider` and `originModel`, so it carries the AI badge, and
its URL is marked generated.

An image Run code saves is marked as edited, not generated, when the run
that made it read one of the user's own images (BES-577, owner decision of
2026-12-11). The session keeps the names of the user's images it uploaded to
the Anthropic or OpenAI container (`CodeExecutionSession.userImageNames`,
the new message's files and the earlier chat files a model asked for with
`request_run_code`). The stream checks the code of each run
(`codeNamesUserImage`): when it names one of those files as a whole name
with its extension, standing alone (in quotes, after a path slash or a
space; case ignored), the files of that run are edited. A word that only
looks alike (`Image` from PIL for a file named `image.png`) does not count. Anthropic results are
tied to their run; OpenAI citations are tied to the step, so an OpenAI file
is edited when any run of its step named a user image. A run that opens the
photos without naming them (a glob or a directory listing) is not matched
and keeps the AI-generated mark, the safer side. Gemini mounts attachments
as `input_file_<n>.<ext>`, so its images are edited when the code of their run
names such an image. An
edited image gets `compositeWithTrainedAlgorithmicMedia` in the IPTC tag and
`edited=1` next to `generated=1` in its URL, and the chat card, the
full-size view and the context panel say "Edited with AI" instead of
"AI-generated" (`getAiImageBadge`). Branch and share URL rewrites keep the
flag. Documents and other files keep the plain generated mark. The Terms say
so in the AI-mark bullet.

A PDF or Office file from Run code is a plain `file` part with no
`documents` row. Its card in the reply opens a preview in the side panel
(PDF: the file itself in a frame, always offered; Word, Excel and
PowerPoint: the text read from it), and the chat context panel lists it
under Outputs through the `generated-files` section, which opens the same
preview (BES-568). It is not on the Documents page, which lists only
`create_document` documents.

Anthropic's container files are only returned from the top level of
`$OUTPUT_DIR`; OpenAI's come from the container the code ran in. The system
instruction tells the model both.

### Files from Gemini (BES-585)

Gemini has no file ids and no output folder. After the result of a run the API
returns the files as inline data without names: the matplotlib figures that
are still open and everything the run wrote to its working folder. Written
files come newest first (checked live on 2026-12-24 with `gemini-3.6-flash`
and `gemini-2.5-flash-lite`). An open figure usually comes before them, but
not always. A file written anywhere else, such as `/mnt/data`,
never comes back, so the instruction tells the model to use plain file names.

`inline-files.ts` keeps these chunks away from the client and the stored
message and hands them to `persistContainerFiles` like any other output file.

- **Names** come from the code of the run: the names it writes are matched
  with the files of the same type from the end of the list, when there is one
  name for each file. With several files of one type this needs a certain
  order: each name is written once, at the
  top level of the code, into the working folder. Otherwise (functions, loops,
  conditions, an f-string name, a figure left open) the files are called `chart.png`,
  `chart-2.png`, `file.csv` and so on. A wrong name is worse than a neutral
  one.
- **Types**: a media type we do not know (Gemini has its own for TSV) takes the
  extension of the names in the code that no other file explains, when they are
  all of one type and there is one for each file. The byte check still decides. Unknown types are logged in
  `attributes.codeExecutionInline.unknownMediaTypes`.
- **Copies**: a figure that is both saved and left open can come back twice.
  Only an exact copy is dropped. A copy at another resolution stays: nothing in
  the code or the reply tells it from another chart for certain, and a chart
  shown twice is better than a lost one. The instruction tells the model to
  close a figure after it saves it.
- Nothing is requested or deleted at Google for these files.

## What Besidka deletes at the provider

| Provider | Created by Besidka | Deleted |
|---|---|---|
| Anthropic | input uploads (`expires_in_seconds: 3600`), the files the sandbox produced | `DELETE /v1/files/{id}` for both |
| OpenAI | input uploads (`expires_after` one hour), the container | `DELETE /v1/files/{id}`, `DELETE /v1/containers/{id}` |
| Gemini | nothing (attachments go inline) | nothing |

Deletion starts when the stream ends (after the `finish` chunk reached the
client, without holding persistence), is awaited in the route's `finally`, and
also runs in the provider-setup failure path, with the user's key. `cleanup()`
is idempotent, concurrent callers share one run, it never throws, and it logs
counts only (`attributes.codeExecutionCleanup`). If the Worker is killed
mid-send (a tab close, see `docs/chats/stuck-generation-guard.md`) or a
route step between the session start and the stream throws, nothing runs;
the backstop is the one hour expiry on every upload (Anthropic
`expires_in_seconds`, OpenAI `expires_after`) and OpenAI's 20 minute idle
expiry of containers. The files Anthropic's sandbox produces carry no expiry
Besidka can set, so in that case they stay in the user's Anthropic workspace
until the user deletes them there.

Not deletable: Anthropic keeps container data up to 30 days and offers no
container delete. The copy of an uploaded file inside the container is
provider-side data, not a Files API object.

OpenAI's `network_policy` is never set; a spec asserts the tool carries no
network field. Anthropic documents its sandbox as having no internet access;
OpenAI's and Google's documentation do not say whether theirs has it (checked
2026-11-30).

## Input files (`code-execution.files`)

The attachments of the current message are uploaded for Anthropic (handed to
the container as `container_upload` blocks) and OpenAI (`fileIds`); Gemini
takes them inline. Maximum 10 files and 20 MB in total; only files the user
owns. Anthropic bills attached files even when no code runs.

The system instruction names the attached files and tells the model to find
them with a directory listing and read them in code instead of retyping what it
saw in the conversation (`buildCodeExecutionInstruction`). CSV and TSV are
accepted as uploads (`text/csv`, `text/tab-separated-values`, see
`docs/files.md`), because they are the main input.

OpenAI mounts an uploaded file as `<file id>-<original name>`. Code, stdout and
stderr are stored and shown with that prefix removed, so the user sees their
own file name and no provider id (`redactProviderFileNames`); the code that
ran at the provider still used the mounted name.

Provider ids stay out of the stored message in every place the AI SDK puts
them: the `source-document` chunk, the text part's `annotations` metadata and
its `citations` list (`stripContainerFileReferences`). The tool call id
(`srvtoolu_…`, `ci_…`) and message id (`msg_…`) are kept; they give no access.

### Earlier files of the chat (BES-560)

`request_run_code` takes an optional `fileIds` (at most 10): files from earlier
in the chat the code needs, such as photos the user attached two messages ago
or images an earlier reply made. Before this the continuation uploaded only the
attachments of the current message, and in the owner's chat of 2026-12-09 the
model had to ask "send the photos again".

- Scope (`resolveChatInputFiles` in
  `server/utils/code-execution/chat-input-files.ts`): only files of the user
  that belong to this chat, that is a `file` part of one of its messages points
  at the file, or one of its messages made it (`files.origin_message_id`).
  Never a Google copy or a file with the derived mark, never a connector image,
  never an expired file. Anything else is "not found", so a model cannot tell
  another user's file from a missing one.
- The approval card names the files (`describe` on the approval entry:
  "Files from earlier in this chat: ...", and how many ids were not found), so
  the user sees what goes to the provider before answering. Always allow skips
  the card, as for every other use of the request.
- The continuation reads the ids from what the user answered, never from a new
  model call: the input of the approved call in the stored approval record, or
  the stored `request_run_code` part that answered `on` (Always allow). The
  earlier files and the current attachments share the 10 files and 20 MB caps
  (`selectCodeExecutionInputs`); current attachments come first, and a file
  that is both is sent once.
- The request's own result lists the names that will reach the sandbox and the
  ids that will not, so the model does not claim it used a missing file.
- Only direct Anthropic and OpenAI with the `code-execution.files` flag on
  get the uploads (`canRunCodeTakeEarlierFiles`). Everywhere else (Gemini,
  which takes input inline, a gateway, or the flag off) the request does not
  look the ids up at all: its result carries an empty `sandboxFiles` and
  `earlierFilesNote` (earlier files do not reach the sandbox with this model
  or while Run code files are off; work only with the current message's
  files), and the approval card says "Files from earlier
  in this chat are not shared with this model.", so neither the model nor the
  user is told that files will reach the sandbox.
- The names in the request's result and on the card are fitted to the same
  caps the continuation uses (`fitEarlierRunCodeFiles`, over
  `selectCurrentMessageFiles` and `selectCodeExecutionInputs`): a file that
  does not fit beside the current attachments is listed in `leftOut` with
  `leftOutNote`, and the card says how many will not be shared.
- Run code turned on by hand in the composer (no `request_run_code` call
  named files) gets the recent files of the chat too
  (`resolveRecentChatInputFiles`): what the user attached, newest first, then
  what the replies made (images, Run code outputs, documents), newest first,
  with the same scope rules, after the current attachments and within the
  same caps. Only the newest 30 file parts and 30 messages are looked at
  (`RECENT_CHAT_FILE_CANDIDATES`, inside D1's bound parameter limit). A
  continuation never gets them: after `request_run_code` only the files the
  approval card named reach the sandbox, so the card shows everything that
  goes to the provider. A failed lookup is logged and the send goes on with the current attachments.
  Before this the model saw the photo inline but the sandbox had no copy, and
  it asked the user to send it again (preview check, 2026-12-10).

### Saving files inside the reply (`save_run_code_files`, BES-560)

Run code files are normally stored at the end of each provider step, so the
model learned their file ids only in the next message, and in the owner's chat
it said a document was updated while the crops were never placed. On a direct
Anthropic send with Run code and `code-execution.files` on, the chat tool
`save_run_code_files` (no input) stores what the runs of the reply made so far
and returns `{ saved: [{ fileId, name }], notSaved: [{ name, reason }] }`, so
the model can call `view_images` and `create_document` with `revisionOf` in
the same reply. The instruction (`CODE_EXECUTION_SAVE_TOOL_INSTRUCTION`) says
to use only ids it returned.

How it works: the AI SDK (v7) runs a tool only when the model call ended, and
by then the call's chunks are queued for the UI stream. The Run code transform
(`server/utils/code-execution/stream.ts`) sees the tool's
`tool-input-available` chunk, stores the pending files exactly as the
end-of-step save does (same order, caps and validation; the `file` chunks and
the skipped part go out right there) and hands the result to the waiting tool
through `createRunCodeSaveBridge`. Either side may come first. When the
transform does not answer within 90 seconds, or the stream ended, the tool
returns `pending` and tells the model the files are saved when the reply ends
and not to use ids. The files saved this way are not saved again at the end of
the step.

Not on OpenAI: its files are known only from citations in the final text,
which come after the tool call. Not on Gemini, whose files come without
names after the run. The tool
is a read for the approval policy (`classifyNativeTool`): it stores what the
reply would store anyway and sends nothing anywhere.

### Google files

A Drive copy attached to the message (the Picker, a pasted Drive link, the
file manager's Drive tab; `files.external_source = 'google'`) goes to the
sandbox like any attachment of that message (an upload at Anthropic and
OpenAI, inline at Google), and only the files attached to that message do, on
every provider that may receive Google data:
the send checks the recipient (`assertGoogleDataRecipient`) before any upload.
Its provider-side copy is deleted or kept exactly as described under "What
Besidka deletes at the provider" (Anthropic's container copy is the provider's
data). Files the code writes in such a chat get the derived mark
(`googleDerived`, so `files.google_derived_at`). Run code is not offered once a
Google tool returned content in the chat (Gmail, Drive search and the
own-client Drive reads, Calendar reads; listing or reading a Drive file the
user picked, in this chat or another, with `drive_list_picked` and
`drive_read_file` does not count), and is withheld from the later steps of a
send in which such a tool ran or in which a Besidka `read_file` or
`get_artifact` returned an item with `google_derived_at` (not on direct
Anthropic, which keeps its declarations, and not into a new tool round); see `docs/google.md`, section 5.2, "Run code" (BES-519).

The built-in skills `google-sheets`, `google-docs` and `google-slides` tell
the model how to edit such a copy with openpyxl, python-docx or python-pptx
and save it back; they join the skill catalog only on a send with Run code on
(`docs/skills.md`, section 5.10).

## Cost

Always recorded: `attributes.codeExecution { provider, calls, containers,
files, bytes, skipped }`. The cost only when computable: OpenAI per container
session from `NUXT_PUBLIC_OPENAI_CODE_INTERPRETER_COST_PER_SESSION_USD`;
Anthropic `null` (free container hours belong to the organization and the
response carries no billable usage); Gemini 0 beyond tokens. The composer
note reads the public rates from the same config. The message usage line in
the UI is unchanged.

## Skill scripts (Anthropic only)

With `skills.scripts` on, a skill the user allowed scripts for can be handed to
the same Anthropic container (`container.skills`). The attached skills are
counted as `attributes.codeExecution.skills`; the container cost stays `null`.
The consent, upload and delete rules are in `docs/skills.md` section 7. The tool
stays `code_execution_20260120`, and `container.skills` is kept next to the
forwarded container id on later steps (a spec runs a two-step `streamText`).

## Known limits

- A direct Anthropic send with Run code on ends with the `provider-stalled`
  error after 2 minutes without a stream chunk
  (`ANTHROPIC_RUN_CODE_CHUNK_TIMEOUT_MS` in `server/utils/ai/stream-stall.ts`).
  In the preview check of 2026-12-10 a run went silent after "Running Bash"
  for 150 seconds until the user left; the Worker was then cancelled, nothing
  was stored and the approval card came back. With the timeout the reply ends
  with an error the user sees, and the stored message keeps the run's input.

- `pause_turn`: the AI SDK maps Anthropic's `pause_turn` to a plain stop, and
  a send without app tools is a single step, so a very long container run ends
  instead of continuing. The user can ask it to continue.
- Anthropic web search `20250305` is used, so container time is billed; the
  free-with-search rule needs `web_search_20260209` or later.
- Prompt-cache impact of the extra tool definition is unmeasured.
- Container CSV files are stored as produced; the CSV formula-injection
  residual of `docs/legal/prechecks/documents.md` (item 5) applies when a user
  opens one in a spreadsheet.
- Always allow Run code next to an approval: when the model turns Run code
  on under Always allow and, in the same step, another tool waits for the user's
  approval, the continuation after that approval keeps Run code on
  (`hasTurnedOnRunCode`) but is not a `runCode` resume, so `filesActive`
  stays false and the message's attachments do not reach the sandbox. Files
  the runs of such a continuation write are still saved
  (`outputFilesActive`, BES-582). The
  model can ask again, or the user can resend with Run code on. Rare; left
  as is because sending files on every later continuation would upload them
  twice after a run-code round.
