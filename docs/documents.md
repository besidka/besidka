# Documents (PDF, Word, PowerPoint, Excel)

How Besidka makes document files, as built in Phase 2 (BES-226). This page is
the overview. The details are in three documents:

- [Spec package](./chats/documents-spec-package.md): the JSON spec, its
  bounds, the validation codes, the AI marking and the license notices.
- [Renderer Worker](./chats/documents-renderer-worker.md): the RPC contract,
  payload and CPU limits, deploy order, Office text extraction.
- [Documents in chat](./chats/documents-chat.md): the `create_document` tool,
  versions, the state machine, deletion, sharing and the UI.

Documents over MCP are in [the MCP server document](./mcp-server.md), files
that a provider's sandbox makes in [Run code](./chats/code-execution.md).

## How a document is made

```mermaid
sequenceDiagram
  participant M as Model
  participant S as Server
  participant B as Browser
  participant R as DOC_RENDERER
  M->>S: create_document(spec)
  S->>S: validate the spec, store it in R2, add a documents row
  S->>B: data-document part (id, format, title)
  B->>S: fetch the spec
  B->>B: render in a Web Worker
  B->>S: POST /api/v1/documents/:id/file
  S->>R: validate(bytes)
  S->>S: persistFile, row becomes ready
  Note over B,R: Images in the spec, or a failed browser render
  B->>S: POST /api/v1/documents/:id/render
  S->>R: render(spec)
```

Over MCP there is no browser, so the renderer Worker makes the file directly.

## Where the old tickets went

DOC-001 to DOC-005 in
[the ticket list](./chats/files-generation-tickets.md) planned another design.

| Old ticket or criterion | What replaced it |
| --- | --- |
| DOC-001, durable jobs in a Queue or Workflow | One `documents` row with a 120 s render lease, and a synchronous call to `DOC_RENDERER` |
| DOC-001, orphan cleanup | Deletion hooks and `sweepOrphanedDocuments` ("Data and deletion" in Documents in chat) |
| DOC-001, status after navigation or a restart | The card reads `GET /api/v1/documents/:id` |
| DOC-002 to DOC-005, formats | One spec with a renderer and a validator for each format |
| DOC-002, no remote resources or scripts | The PDF action denylist in `validate()` |
| DOC-003 to DOC-005, macros and external links | The part and relationship denylists in `validate()` |
| DOC-004, formula injection | The formula allowlist of the spec |

## Rules to keep

- **Spec versions only add.** The app and the Worker deploy separately and
  agree on a version through `capabilities().specVersions`.
- **The server never trusts browser bytes.** Every file passes
  `DOC_RENDERER.validate()` and needs the AI mark before it is stored.
- **AI marking.** Office files carry IPTC custom properties and PDFs an XMP
  block. A document that an MCP client wrote itself is marked with the
  channel only, unless the client passes `aiGenerated: true`. Known gaps: an
  orphan metadata stream in a PDF also reads as marked, and a user can store
  a hand-made file that carries the mark.
- **License notices.** After a dependency change of the package, run
  `pnpm run notices:documents`. A unit test compares the committed file.
- **No foreign keys on `documents`.** A rebuild of another table must not
  touch it (`docs/d1-restore-reconciliation.md`).
- **Retention.** The spec goes with the file. A chat deletion removes the
  rows whose file is gone, and clears the title and the chat id where the file
  survives. An account deletion removes everything.

## What was rejected

- **Files as base64 from the model:** cannot be validated against anything.
- **`exceljs` and `pdfmake`:** see the renderer decision record in
  [the plan](./chats/files-generation-plan.md#document-renderer-decision-record).
- **Durable jobs:** one document fits one request.
