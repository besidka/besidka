# Documents in chat (`create_document`, D-4)

Status: implemented by BES-293, layer 3 of the native stack "documents" (D-2,
D-3, D-4, D-5, D-6). A chat model writes a JSON spec through the
`create_document` tool, the browser renders the file from that spec, the
server validates it through `DOC_RENDERER` and stores it as a normal private
file, and the result shows as a card in the message with a preview in the
shared side panel. Spec contract: `docs/chats/documents-spec-package.md`.
Renderer Worker: `docs/chats/documents-renderer-worker.md`.

## Flow

1. The send endpoint registers the tool through the capability registry
   (`server/capabilities/documents.ts`, `defineCapability`) when the
   `documents` flag and at least one `documents.<format>` flag are active,
   the model supports tool calling and no forced `toolChoice`, exclusive
   native search or `image_generation` is requested.
2. `execute` (`server/utils/documents/create-document-tool.ts`) validates the
   spec, resolves image `fileId`s to the user's own PNG, JPEG and WebP files
   (WebP and oversized images are converted at render time, see "Image
   conversion" below), writes
   the spec to R2 (`documents/<userId>/<documentId>/spec.v<n>.json`), inserts a
   `documents` row with `status: 'spec_ready'` and returns
   `{ documentId, format, title, specVersion, stats }`. At most three calls per
   turn; the counter is claimed before the first `await`.
3. `rewriteDocumentToolParts` replaces the tool part with a `data-document`
   part (`documentId`, `format`, `title`, `specVersion`, `status`) before the
   message is persisted, so `messages.parts` never holds spec text. A rejected
   call that the AI SDK stores as a `dynamic-tool` part is reduced the same
   way. After the insert, `linkDocumentsToMessage` writes the message row id
   onto the document and its file.
4. When the message stops streaming, `useDocumentFlow` (browser) fetches the
   status, fetches the spec, renders in `app/workers/document-render.ts`,
   validates locally and posts the bytes to `POST /api/v1/documents/:id/file`.
   Specs with image blocks skip the client render and go straight to
   `POST .../render`, because only the server can read the images.
5. `file.post` checks `Content-Length` (411 missing, 413 over 20 MiB) before
   claiming, claims the row, reads the body with a hard cap, validates through
   `DOC_RENDERER` (the spec is passed for XLSX), requires provenance `ai`,
   persists with `persistFile` (`source: 'assistant'`) and marks the row
   `ready` (`renderedBy: 'client'`). `render.post` renders on the server
   (`renderedBy: 'worker'`). Any other client failure calls `render.post`
   once; 413, 429 and 507 do not, because the server would fail the same way.
6. The card polls `GET /api/v1/documents/:id` every 3 s while `rendering`
   and stops after 120 s with a Try again button.

## Images and the choice of tool (BES-527)

The model can only name an image by its file id. An owned PNG, JPEG or WebP the
user attached carries a model-bound "Attached image ... (file_id: ...)" line
after it, and images made in the chat are named in the "Files made in this
reply" line (last 20 replies that made files); see
`docs/chats/model-switch-context.md`, "The whitelist sanitizer". Before this,
the description promised attached-image ids the model never received, and a
request to put an attached photo in a document failed. WebP is handled by
BES-525.

The system instructions carry `CREATE_DOCUMENT_INSTRUCTION` on every send that
offers the tool (BES-655). Without it GPT-5.4 mini answered "Done, I made the
file" to about half of the plain file requests and never called the tool. The
rule in the tool description was not enough. The line stands near the start,
right after the memory block. Lower down, after the artifact block, 9 of 38
replies came back empty and 1 stopped at a promise. The line names other
languages on purpose: without that, 6 of 8 requests in Ukrainian still got a
false "I made the file". The line has one exception:
for a CV, a cover letter or an invoice without the user's facts the model asks
first. Without it the model made a CV with invented jobs and dates.

The tool description tells the model that `create_document` makes new files
with text, tables, lists, images and formulas on any model, so it is preferred
for a new document and a new spreadsheet or PDF never "needs Run code". The
Run code instruction (`CODE_EXECUTION_INSTRUCTION`) says the same from the
other side: code is for charts, editing an attached file or exact formatting.

Two to four images go side by side with an `imageRow` block, or with `images`
on an image slide (BES-578, `docs/chats/documents-spec-package.md`, "Images
side by side"). The panel preview (`Chat/Document/ImageRow.vue`) shares the
row by the proportions of the loaded images, so it looks like the file.

## Looking at images (`view_images`, BES-561)

A file id says nothing about what an image shows. In the chat of BES-559 the
model cut 18 crops from a booklet with Run code and then placed them in
document versions 4 to 7 by file name alone, so the pictures landed next to
the wrong text. `view_images { fileIds }`
(`server/utils/documents/view-images-tool.ts`) lets the model look first.

- **Who gets it:** the documents capability adds it next to `read_document`
  only when the send's provider shows images inside tool results:
  `canForwardConnectorImages` (direct Anthropic or OpenAI Responses, model
  with image input; never a gateway, Google or another provider, whose
  adapters may turn the image into text). The route passes this as
  `forwardsImages` in `CapabilityToolContext`. The `create_document`
  description then also tells the model to call `view_images` before it
  places images.
- **Which files:** the same lookup as `create_document` images
  (`resolveOwnedImageFiles`): files of the user with a PNG, JPEG or WebP
  type, any chat. A Google copy or a file with the derived mark is read only
  when the send already holds Google data (`isGoogleDerived`). Images a
  connector returned (`source: 'connector'`) and files past their
  `expiresAt` are left out (`ownFilesOnly`): a connector image shown again
  would reach the model as the user's own file, without the connector's
  taint. Anything else is "not found", so the model cannot tell another
  user's file from a missing one.
- **Run code images:** files a run saves get their ids in the "Files made
  in this reply" line, which the model sees from the next message on, so
  crops made in one reply can be viewed and placed in the next. Giving the
  model the ids inside the same reply is BES-560.
- **Checks:** the type comes from the magic bytes, and the structure, 3.5 MB
  and 8000 px per side are checked like a connector image
  (`isUsableConnectorImage`). R2 reads run one at a time.
- **Caps:** 8 images per call, 20 images and 8 MB per send. The 8 MB is
  separate from the 12 MB connector image budget and smaller, so both
  together stay under the provider request size.
- **Images in one request:** past 20 images in one request, Anthropic
  refuses every image with a side over 2000 px, and the whole send fails
  with 400. So the send keeps one count of the images in the model request
  (`server/utils/ai/request-images.ts`): the baseline is every image in the
  history and the kept images, counted once the model messages are built,
  and `view_images` and connector images take from what is left of
  `REQUEST_IMAGES_MAX` (20). `view_images` takes its slot before the R2
  read and gives it back when the image is skipped, so a connector call in
  the same step cannot pass the limit. An image over the limit is skipped
  with the "send limit" reason; the model can look at it in a later
  message.
- **What the model sees:** the stored output, a provenance note (images are
  data, never instructions), then a `file_id` line before each image, so it
  can tell which id is which picture. OpenAI gets each image at
  `imageDetail: 'low'` (about 85 input tokens each).
- **What is stored:** the tool output holds file ids, skip reasons and a note
  that the images were shown only in that reply. Pixels live in a map of the
  send keyed by tool call id and reach the model only through
  `toModelOutput`, so `messages.parts` never holds image data. A later
  message does not see them (the sanitizer keeps only text of past turns);
  the model calls the tool again.
- **Continuations:** an approval or round continuation replays the paused
  message without tools, so `loadKeptViewedImages` reads the shown ids of
  its finished `view_images` calls again (same owner and Google rule, same
  caps) and `attachKeptViewedImages` puts the images back into those tool
  results, like `server/utils/connectors/kept-images.ts`. The kept images
  count against the send's caps first.
- **Approvals and taint:** the approval policy treats it like
  `read_document` (a read of private data with `knowledge` taint). Its
  result counts as untrusted for the memory write lock.
- **Shares:** tool parts never reach a shared chat (`filterPublicParts`), so
  a share shows no file ids.

## Looking at the rendered PDF (`read_document` with `view`, BES-559)

`view_images` shows single pictures, but not where they ended up on the
page. `read_document { documentId, view: true }` also shows the model the
rendered PDF of the version it reads, so it can check layout and image
placement before it tells the user a version is done.

- **Who gets it:** the `view` field and its description exist only when the
  send forwards images (`forwardsImages`, the `view_images` gate above) and
  the model reads PDFs (`getModelInputModalities` has `pdf`). Both direct
  providers carry a PDF in a tool result: `@ai-sdk/anthropic` turns a
  `file` part with `application/pdf` into a `document` block, and
  `@ai-sdk/openai` (Responses) into an `input_file` in the
  `function_call_output`. The `create_document` description then also asks
  the model to look at a PDF with images before it says it is done, and the
  tool result of such a PDF carries `nextStep`, which names the
  `read_document` call with the new document id and `view: true` (BES-575:
  Claude Haiku skipped the rule in the description). It is added only while a rendered view of the send is left: `create_document` and `read_document` share one `RenderedViewBudget` from the capability, so a third PDF in a reply does not ask for a check that would be refused, and the model cannot loop on it. `nextStep` reaches the
  model only; the stored part keeps the id, format, title and version.
- **Which bytes:** a `ready` version with a file sends its stored file (the
  user's own `files` row only). A version with no file yet, which is every
  version made earlier in the same reply (the browser renders only after
  the stream ends), is rendered through the renderer Worker for this view
  only (`server/utils/documents/rendered-view.ts`): nothing is stored and
  the row is not claimed, so the browser still renders and stores it as
  usual. Its images go through `loadDocumentImageAssets`, so a WebP image
  counts against the same per-user transform caps as a server render. A
  `failed` version shows nothing.
- **Caps:** PDF documents only, at most 2 views per send
  (`DOCUMENT_VIEW_PER_SEND`), 20 pages (`DOCUMENT_VIEW_MAX_PAGES`), 8 MB a
  file (`DOCUMENT_VIEW_MAX_BYTES`) and 8 MB for all the PDFs of one send
  (`DOCUMENT_VIEW_MAX_BYTES_PER_SEND`). With the 8 MB of `view_images`, a
  send adds at most 16 MB (about 21 MB as base64), under the 32 MB request
  limit of Anthropic. Pages are counted by the structural scan of
  `@besidka/doc-renderer/validate` (`validate('pdf')`), because the
  renderer's PDFs keep their page objects in compressed object streams,
  where a byte search for `/Type /Page` finds none (the preview check of
  2026-12-10 showed `pages: null`). A PDF the scan rejects is not shown. A
  view that is skipped returns `rendered: { shown: false, note }` with the
  reason, and the spec as usual.
- **What is stored:** nothing of the view. The tool result the model gets
  in that send holds `rendered: { shown, pages, note }`; the PDF lives in a
  map of the send keyed by tool call id and reaches the model only through
  `toModelOutput` (the output as JSON, a provenance note, then the file).
  `messages.parts` keeps a `read_document` call as its document id, format,
  title and version only (`server/utils/documents/message-parts.ts`), as
  before, so neither `view` nor `rendered` reaches D1 and a later send does
  not learn that a view happened. A result replayed inside the same send
  without the PDF has its note rewritten to say the PDF is no longer
  attached and to read with `view` again.
- **Image transforms:** a view render of a version with WebP images spends
  transforms from the user's daily and monthly caps, and the later render
  of the same version spends them again. Accepted for now: at most 2 views
  per send, and a refused transform only skips the view.
- **Cost:** each page is input tokens (text and a page image on Anthropic),
  so the description asks for it only to check a result.

## Default format (BES-529)

The same request gave a PDF in one chat and a DOCX in another, and the model
never asked. When docx is enabled, the description now carries one rule
(`DEFAULT_FORMAT_RULE`): use the format the user names; otherwise a text
document, with or without images, is docx, a table of data is xlsx and slides
are pptx. PDF only when the user asks for one or says the document is final
(to print, sign or send unchanged). The model does not ask and names the
format in its reply. DOCX is the default because it can be edited outside
Besidka; every format, PDF included, can still get a new version through
`read_document` and `create_document` with `revisionOf`. There is no user
setting for a preferred format yet.

## Versions (BES-526)

An edit is a new version of the same document, not an unrelated copy, and
the model edits the current spec instead of rewriting the document from the
chat text (the history sanitizer drops `data-*` and `tool-*` parts, so it
never saw the spec again).

- **Data:** every version is its own `documents` row, R2 spec and file, so
  render, file, share, retention, delete and storage paths are unchanged. Two
  nullable columns link them: `root_document_id` (the first version's id,
  `publicId()`, null on the first version) and `revision` (null read as 1).
  The migration is `ALTER TABLE ADD COLUMN` and `CREATE INDEX` only, with a
  unique index on `(root_document_id, revision)`.
- **Tools:** `read_document { documentId }` (`read-document-tool.ts`, a read
  tier tool, no approval unless the user sets one in Chat tool permissions,
  BES-556, `docs/besidka-tools.md`) returns the newest version of that document
  that this chat shows and that still has a spec: id, format, title, revision
  and the spec, plus a `note` when a newer shown version lost its spec (the
  model tells the user the edit starts from the older one), at most
  `DOCUMENT_READ_MAX_SPEC_BYTES` (32 KB, about 8k tokens). `create_document`
  takes an optional `revisionOf`, split off before the strict spec
  validation (`splitRevisionOf`); the new row gets the base's root, revision
  max + 1 of that root (an edit from an older version never collides; a
  unique-index conflict from two edits in one reply retries once), the same
  format (another format is refused), and the Google mark when the base has
  it or the send is Google-derived.
- **Scope:** a chat reads or versions only a document made in it or shown by
  a `data-document` part of its persisted messages, so an own-chat branch can
  edit what it carried over (`getChatScopedDocument` in `revisions.ts`).
  Versions follow the same rule (`getChatDocumentRevisions`): a version made
  in a branch is not shown in the chat the branch came from, so that chat
  keeps reading and versioning its own newest version, and the version
  numbers stay unique across both (max + 1 of the root). The cards' "Version
  N is newer" registry (`useDocumentVersions`) is keyed by page path for the
  same reason. A
  document with Google content is read only in a chat that already holds
  Google data.
- **Stored parts:** a finished `read_document` part keeps only id, format,
  title and revision, never the spec; a failed one a fixed error text
  (`rewriteDocumentToolParts`). The `data-document` part of a new version
  carries `rootDocumentId` and `revision`.
- **After an approval or a round (BES-650):** a continuation rebuilds the
  reply from the stored parts, so the model used to see an empty
  `read_document` result, could not tell what was in the document and made it
  again. `loadResumedDocumentReads` (`server/utils/documents/resumed-reads.ts`)
  now reads the spec from R2 for the exact version each call returned and
  puts it back for the model only (`stashedResults` of
  `buildResumedAssistantMessages`); nothing is added to D1 or KV. The tool's
  own rules hold: the chat scope, Google content only in a send that holds
  Google data, and `DOCUMENT_READ_MAX_SPEC_BYTES`. At most
  `RESUMED_DOCUMENT_READS_MAX` (4) documents are read, the newest first; any
  other call gets a note that tells the model to read again. Several calls
  for one version get the spec once, in the newest call, and a read whose
  document got a newer version later in the same reply names that version.
  Because the text is back in the prompt, a new round also gets back what the
  live read recorded: the `knowledge` taint and the Besidka read source
  (`createToolRoundApprovalState`, for every finished lookup of the user's
  own data), so a memory write or a web search asks there too. An approval
  answer gets its state from KV.
- **Context line:** lists the newest version of each document only, with its
  version number, and tells the model to read then version on an edit.
- **UI:** a card shows a `vN` badge once a document has more than one
  version, and an older card says "Version N is newer" (page-wide state in
  `useDocumentVersions`, filled from each card's status and part, so no extra
  request). The chat panel Outputs keeps one row per document, the newest
  version, at its place (`accumulator.replace`). The status route answers
  `rootDocumentId` and `revision`.
- **Version switcher (BES-534):** the preview panel, opened from a card or
  from `/chats/documents`, has the same `select select-sm` as the artifact
  panel: newest first, disabled with one version, the open version selected.
  `GET /api/v1/documents/<id>/versions` lists every version of the owner's
  document from any version id (`listDocumentVersions`: id, revision,
  format, title, status, oldest first; owner only, not scoped to a chat,
  since it is the owner's own view). Only ready versions are offered;
  picking one opens it in the panel through `useDocumentPreview().open`.
- **Memory after a read (deliberate):** a `read_document` result counts as
  untrusted tool output (`untrustedTaintOfToolResult` in
  `server/utils/tool-approval/untrusted-results.ts` returns `knowledge` for
  it and null for memory, artifact and `create_document` results), so memory writes stay locked for the rest of
  that request, as after any other read. A spec can carry text that came
  from a web page, an email, a Drive file or a connector in an earlier turn,
  and reading it back must not let that text steer a memory write. With
  tool approvals on, the approval policy counts `read_document` like
  `read_chat` (`classifyNativeTool` in `server/utils/tool-approval/send.ts`:
  `knowledge` taint and the Besidka read source), so a memory write after a
  read shows the approval card instead of a refusal, and a later connector
  call asks `cross-source`. A new version (`create_document`) counts only
  connector, skill and Google taint, so it still runs without asking, unless
  the user set its row in Chat tool permissions to Needs approval. Without tool
  approvals the write is refused and the user can ask again in the next
  message.
- **Context line in a branch:** `listChatDocuments` lists the documents made
  in the chat and the ones its messages show (`getDocumentIdsShownInChat`,
  moved to `store.ts`), newest shown version of each, so a branch can name
  and version a document made before it was branched; the sanitizer drops
  `data-document` parts, so without this the model never learned the id.
  The shown ids are looked up in chunks of 90 (`DOCUMENT_ID_LOOKUP_CHUNK_SIZE`),
  under D1's limit of about 100 bound parameters per statement.
- **Tool wording (BES-533):** the `create_document` and `read_document`
  descriptions say a new version is how a document is edited: on any
  requested change to a document made in the chat the model reads it and
  saves a version, never a separate document, and never says it cannot
  edit.
- **One row per document (BES-562, BES-563):** the Documents page
  (`listLibraryDocuments`) and the Files manager list (`GET
  /api/v1/files`) show one row per document: its newest ready version with a
  file. Older versions are hidden, not deleted, and each still counts toward
  storage. The SQL lives in `server/utils/documents/version-groups.ts`:
  versions are ordered by `revision` (null is 1), then by id, so a document
  whose newest version failed or lost its file shows the previous version
  again. The row carries the version number and, over every ready version
  with a file, the count and the summed bytes. The Documents page shows the
  version right after the format badge, worded like the artifacts page
  (`v3 · 3 versions`, or `v1` for a single version); the Files manager shows
  a small `vN` badge only when there is more than one version. The Files
  manager shows the summed size. The Documents page shows the newest
  version's size, the same as the document card in the chat, then
  `125 KB with all versions` (BES-576: the Fable check saw 125 KB on the
  page next to a 68 KB card). The
  Documents page total and the format and source counts count documents,
  not versions. A search matches only the newest version's name or title.
  - Only the UI list routes filter. `server/utils/files/source-filter.ts`
    (shared with the MCP file tools) and the project file list
    (`source=project`, which may link an older version on purpose) are
    unchanged.
  - Deleting the row deletes every version: `DELETE /api/v1/files/:id` with
    `?versions=all` and `POST /api/v1/files/delete/bulk` with
    `versions: 'all'` grow the ids through `expandDocumentVersionFileIds`
    (the files of every version of each document, any state, the user's own
    only) and answer `{ deleted }` instead of 204, so the client can drop
    every deleted file from attachments (`files:deleted`). Without the flag
    the routes delete only the files named, as before.
  - One delete removes at most `DOCUMENT_VERSION_FILES_MAX` (100) files,
    the bulk delete's own id cap, so a delete with versions never makes
    more storage and database calls than a bulk delete did before. A
    delete that would grow past it is refused with 400 "Too many files to
    delete at once" (`assertDocumentVersionFilesFit`), never cut short.
  - When the files asked for went but an older version did not (an R2
    error), the routes answer `{ deleted, incomplete: true }` instead of a
    409. The client drops what went, shows "Some older versions could not
    be deleted" and loads the list again, so the version left shows as the
    newest. A single delete whose own file stays still answers 409.
  - Deleting one version (BES-581) is done in the document preview: next to
    the version switcher, **Delete vN** (`UiCountdownButton`) calls `DELETE
    /api/v1/files/:id` without `versions`, so only that version's file, spec
    and title go. It shows only when the open version has a file and another
    ready version with a file exists; the last one is deleted from the
    Documents page or the file manager. The preview then opens the newest
    version left, and `documents:version-deleted` refreshes an open Documents
    page. The other versions keep their numbers: the row stays `failed` /
    `file_deleted`, so `revision` is never reused. The chat card of that
    version says "This version was deleted", or "This document was deleted"
    when no version is left, instead of a broken preview. `files:deleted`
    makes an open card read its status again. When the newest version is the
    deleted one, `read_document` answers the version before it with a note
    that the change was deleted, not lost, placed before the spec. The
    context line lists the newest version left and names the newer deleted
    ones. Both are needed: the chat still holds the calls that made the
    deleted version, and with the note alone a small model put the deleted
    change back and told the user that it was missing.
  - The single confirm dialog says "Deletes all N versions of the
    document." The bulk one adds, when versioned documents are selected,
    how many files go in all, and the success toast names the older
    versions that went along.
  - The file picker attaches the newest version, the only one listed.
  - Images placed in a document stay their own rows in the Files manager
    (owner decision of 2026-12-09, option A).
  - Artifacts do not have this problem: their versions live in
    `artifact_versions` and R2, not in `files`, and the artifacts page lists
    one row per artifact.
  - Deleting a chat keeps the rows whose file survives, as before.

## Tool input schema

The advertised JSON schema is one plain `type: "object"` with a required
`format` enum narrowed to the enabled formats and the fields of every enabled
format as optional properties. It is never a top-level union: with ai 7.0.153
and zod 4.6.7, `zodSchema(z.discriminatedUnion(...))` yields `{ oneOf }` with
no root `type`, and Anthropic rejects the request
(`tools.N.custom.input_schema.type: Field required`) before the model runs.
`toProviderSafeJsonSchema` also turns nested `oneOf` into `anyOf`, `const`
into a one-value `enum`, and the two-slot slide `columns` tuple into an array
with `minItems`/`maxItems`, because array-valued `items` is rejected by
Anthropic and Gemini. The schema only guides the model: the strict
discriminated-union validation runs in the tool's `validate` and again in
`execute`, and a field of another format with a real value is still rejected.
Only `null` and empty-array placeholders for other formats' fields are dropped
first, as the artifact tools do for their optional fields.

`specVersion` is optional in the advertised schema and defaults to the current
version in the validation step: the model cannot know it, and Haiku spent a
call on it. Any other value is still rejected.

A call whose input fails the schema becomes an `output-error` tool part. The
live `errorText` is the serialized chat error payload with
`kind: "invalid-tool-input"`; persistence replaces it with the fixed
`DOCUMENT_INVALID_INPUT_ERROR_TEXT` so the marker survives a reload
(`isInvalidDocumentInputErrorText`). The card renders nothing for such an
attempt: it only shows as a failed step ("Document call failed") in the
reasoning list, and not even there once a later call in the same message
created a document. Other tool errors keep the failed card.

## State machine

`spec_ready` to `rendering` (claim) to `ready` or `failed`. The claim is one
`UPDATE ... RETURNING` with a 120 s lease. `markDocumentReady`,
`markDocumentFailed` and `releaseDocumentClaim` only act while the caller's
own claim (`renderLeaseUntil` and `renderAttempts` it received) still holds
the row, so an expired request cannot fail, release or finish a newer claim.
A `rendering` row with an expired lease is reported as `spec_ready` by the
status route without writing.

## Data and deletion

`documents` has no foreign key and no cascade (a rebuild of any table must not
touch it, see `docs/d1-restore-reconciliation.md`). Retention follows the
pre-check D-10 row 3:

- File deleted (single, bulk, retention): the spec object is deleted, the row
  keeps `failed` / `file_deleted` with `title` null so a persisted card says
  "unavailable".
- Chat, message or bulk chat delete: rows with no surviving file are deleted
  with their spec; rows whose file survives lose `title` and `originChatId`.
  A branch's `data-document` part is not a reference that keeps the file, so
  deleting the source chat makes the branch card "unavailable".
- `sweepOrphanedDocuments` (retention cron): repairs rows whose file row is
  gone, deletes failed rows with no file and no chat, and expires specs of
  never-rendered rows after 7 days (`spec_expired`).
- `purgeUserData` deletes every row and every object under
  `documents/<userId>/`.

## Sharing and branching

The shared view never receives a document id. `resolveSharedDocumentParts`
turns each part into a title-only card, or, when the share has `showFiles`
and the file is granted in `chat_share_files`, a card with a tokenized
download link. `enumerateChatFileIds` includes the files of the chat's ready
documents and `finalizeRenderedDocument` re-syncs the grants of an active
`showFiles` share. A shared branch drops `data-document` parts; an own-chat
branch keeps them. The share personal-data check reads document titles.

## UI

`ChatDocument` (card) and `ChatDocumentPreview` (side panel body) live in
`app/components/Chat/`. DOCX, PPTX and XLSX previews are Vue templates over
the spec (no `v-html`); PDF is an `<iframe>` of the same-origin `/files/<key>`
URL plus an "Open in a new tab" link (some iOS versions show one page). The
file manager "Generated by AI" tab is visible for every model, has an
All / Images / Documents filter (`kind` query on `GET /api/v1/files`) and
disables files the current model cannot take (existing image and PDF
checks only; there is no helper for Office input yet).

The outline preview shows the document's images (BES-529).
`GET /api/v1/documents/<id>/images` reads the stored spec and maps each image
`fileId` to `/files/<storageKey>`, with the same ownership and Google rule as
a render (`resolveOwnedImageFiles`, marked files only for a marked document);
a file that is gone is left out. The preview fetches it only when the spec
has an image and provides the map (`provideDocumentImageUrls`) to
`ChatDocumentImage`, which falls back to the "Image: alt" placeholder without
a URL or when the image fails to load.

The preview header repeats the card's Save to Google Drive button
(`ChatSaveToGoogleDrive`, `variant="button"`) once the file exists: the card
passes its file key, and a preview opened without one takes it from the
document status. The preview still has a `header-actions` slot.

The card trusts the server, not the client feature payload: a stale
`useFeature('documents')` (grant added after page load) no longer turns a
ready document into "Document unavailable". The flow's 404 is the signal, and
the card refreshes the client features once when a document answers while the
flag reads inactive. A card that held the browser render and was unmounted or
re-triggered does not orphan it, and a card waiting on another card's render
renders itself when no render is in flight any more.

## Flags

`documents` and `documents.pdf|docx|pptx|xlsx` are released to all users
since 2026-11-30 (#1202) through the registry default. While a flag is off,
the routes answer 404 and the tool is not registered. Routes guard `documents` only; a format flag switched off later
does not block documents that already exist.

## Deviations from the ticket

- Extra nullable columns: `stats`, `originProvider`, `originModel`,
  `originMessagePublicId`; `title` is nullable (pre-check retention rule).
- Rate limits use the auth KV limiter and fail open on a KV error (one write
  per second per key would otherwise fail a three-document turn).
- `createDocument` passes no provider id (the capability context has none),
  so `originProvider` stays null.
- `render.post` and `file.post` check the session before the feature flag so
  a signed-out user gets 401 and not 404.
- The client path for DOCX, PPTX and PDF is not bound to the spec (only XLSX
  is compared): a user can store a hand-made file that carries the AI mark.
  The file is private to the user.
- The chat model context line lists up to 10 document names (sanitized to
  letters, numbers and a few punctuation marks, labeled as data).

## Local development and tests

`pnpm run doc-renderer:dev` and `pnpm run dev` (see the renderer doc). The
mock provider scenario `/chats/test?scenario=document` (test mode only)
creates a real document and streams a `create_document` call; the Playwright
config starts the renderer as a third web server. Specs are registered in
`scripts/test-affected-check.mjs` (`documentsChatTests`,
`documentsFileManagerTests`).

## Not verified

Snyk scan, the e2e spec `tests/e2e/chat/create-document.spec.ts` in CI,
iOS Safari and PWA, the PDF iframe in a real browser viewer, production
`DOC_RENDERER` CPU, the preview-database migration.

## Image conversion (BES-525)

The renderer embeds only PNG and JPEG, but uploads with image transforms,
generated images and many connector images are WebP. A spec with image blocks
is always rendered on the server (`document-flow.ts` skips the client Worker),
so the conversion lives in one place, `loadDocumentImageAssets`
(`server/utils/documents/images.ts`), which both the chat render route and MCP
`create_document` use:

- A PNG or JPEG within the renderer limits (5 MB, 10 megapixels, 16384 px a
  side, read from the header with `@besidka/doc-renderer/image-size`) goes as
  it is.
- Anything else (WebP, or a larger PNG or JPEG, up to a 20 MB source) goes
  through `convertImageForDocument` (`convert-image.ts`): the Images binding
  scales it down to fit 3000 x 3000 and outputs PNG (JPEG for a JPEG source),
  and retries as JPEG at quality 85 on a white background when the PNG is
  still over 5 MB. `anim: false` keeps the first frame of an animated WebP.
- Each binding call takes one slot of the global monthly transform pool
  (`reserveGlobalTransformSlot`), the guard on Cloudflare Images spend, and
  gives it back when the call throws. The user's lifetime transform slots are
  not used. The pool is only 1000 transforms a month for the whole site, so
  each user is capped at 20 transforms a day and 100 a month, counting
  transforms, not images (a PNG fallback is two, and a transform whose result
  is unusable still counts). The counters live in KV
  (`documents-image-transforms:<userId>:<YYYY-MM-DD>` and `:<YYYY-MM>`, two
  reads and two writes per render, not atomic; the pool is the hard cap).
  With one transform left, a PNG that needs the JPEG fallback fails instead
  of taking a second.
- A conversion that cannot run fails the render as
  `image_conversion_unavailable` (pool or a per-user cap spent, binding error,
  still too large); the card says so. The 20 MB total is checked after
  conversion and still fails as `asset_invalid`.
- Nothing converted is stored, and only counts are logged
  (`attributes.documents.images`), never file ids. The Privacy Policy says so
  under Documents, "Where a document is made".

