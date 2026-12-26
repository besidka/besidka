# Artifact saved progress (A-5, BES-260)

Quizzes, flashcards and trackers keep progress through
`window.besidka.storage` (`get`, `set`, `delete`, `list`). The runtime has no
network (A-2), so every call is a `besidka/storage/*` request on the frame's
MessagePort, answered by the parent (`Frame.client.vue`) through the API
below. This page covers the server routes, the host side, limits,
retention and how share links (A-7, `docs/artifacts/shares.md`) reach it.

## Who gets persistent storage

`resolveArtifactStorageMode()` (`app/composables/artifact-storage.ts`)
returns `'persistent'`, which saves on the server, only when all of these
hold:

| Condition | Why |
| --- | --- |
| The viewer is signed in | The sandbox has an opaque origin and no identity |
| `useFeature('artifacts.storage').active` | Per-viewer flag (includes the global `artifacts` rule) |
| The panel was opened from the viewer's own chat (`source === 'owner'`) | The server resolves the owner. A public link never gives persistent storage (BES-506, below) |
| The artifact is saved (has an id) | A streaming preview has nothing to key rows on |
| The account consent is current and the viewer gave the consent for saved progress | Art. 9(2)(a), see `docs/artifacts.md`, "Consents for saved progress and AI requests" (BES-740) |

Otherwise there are two modes that never send anything to the server:

- **`draft`**: a signed-in viewer with the flag, in their own chat, where only
  the consent or the artifact id is missing. The host answers the storage
  requests from the memory of the page, within the limits of the server. When
  the viewer consents (or the streamed artifact is saved), `persist()` sends
  the values and the same frame goes on, so the viewer keeps everything they
  entered, also what is only typed and not stored yet. If sending fails, the
  viewer sees an error, and the next storage request reads the server again
  and then sends the values, so it never overwrites what another page saved in
  the meantime.
  A draft never replaces progress the server already has (an account that
  saved some before a new version of the consent text, or an edited artifact):
  the frame then starts again with the saved progress.
- **`memory`**: everyone else. The host passes no storage handler, so the
  runtime keeps values in a `Map` inside the frame.

The runtime sees a storage handler in both `draft` and `persistent`, so
`capabilities.storage` and `window.besidka.storage.persistent` say
`persistent` for a draft too. Capabilities are fixed for a frame session, and
a remount loses what the viewer entered, which is why the draft exists. The
Frame remounts for every other change of the mode or the artifact id (the
flag, sign-out, a withdrawn consent). The first mount waits for the consent
state, so an artifact with saved progress does not start twice.

Without the consent, the panel offers **Save progress** (a bar above the
artifact, and an item in the actions menu) when the source of the artifact
calls the storage API (`usesArtifactStorage()`). It opens
`LegalArtifactStorageConsentModal`. The bar can be dismissed until the page is
reloaded; the menu item stays.

Shared chats stay in memory mode in this layer: a chat share is not an
artifact share, and the resolver answers 404 to every non-owner.

Public links are memory-only too (BES-506, owner decision of 2026-11-29: a
shared artifact is for showing, not for working in; a viewer who wants to
interact would copy it into their own account, and no copy flow exists yet).
Until then a link could allow saved progress, and a signed-in non-owner could
write 120 times a minute for as long as they liked, one D1 row plus a KV
limiter write each, paid by the host. Now the storage routes resolve the
artifact for its owner only (`shareToken: null`), so anyone else gets the 404
of an unknown id and no write is reached; `resolveArtifactStorageMode`
returns `memory` for `public-share`; the share dialog, the create route, the
MCP share tool and the public view carry no `storageAllowed` at all; and the
"Sign in to save your progress" caption and its sign-in return flow are
gone. The `artifact_shares.storage_allowed` column stays (no column is
dropped), is always written false and is read by nothing. The owner who opens
their own link is in owner mode and keeps persistent storage.

## Server

`resolveArtifactViewerAccess()` (`server/utils/artifacts/access.ts`) returns
`{ artifactId, artifactInternalId, ownerUserId, viewerUserId,
googleDerived }` for the owner only (a taken-down artifact answers 451).
Unknown, forged or foreign ids answer 404, and a link token is never read, by
the storage routes or the bridge routes (`docs/artifacts/shares.md`).

Routes (session, `requireFeature('artifacts.storage')`, current legal
consent per the A-12 pre-check, then the resolver; every route acts on the
caller's own rows only). `GET` and `PUT` also need the consent for saved
progress; delete and reset work without it, so a user can always delete:

| Route | Result |
| --- | --- |
| `GET /api/v1/artifacts/<id>/storage` | `{ items: { key, value }[], keys, bytes }`, `private, no-store` |
| `PUT /api/v1/artifacts/<id>/storage/<key>` body `{ value }` | `{ keys, bytes }` |
| `DELETE /api/v1/artifacts/<id>/storage/<key>` | `{ keys, bytes }` |
| `DELETE /api/v1/artifacts/<id>/storage` | Reset: `{ keys: 0, bytes: 0, deleted }` |

The ticket named the reset route `reset.post.ts`. It is `index.delete.ts`
instead: a static `storage/reset` segment would collide with a key named
`reset` on `PUT storage/<key>`, and a body-less DELETE is safe (RFC 9110
note in `CLAUDE.md`).

Limits per (artifact, viewer), `shared/utils/artifacts.ts`:

| Limit | Value | Error |
| --- | --- | --- |
| Keys | 64 | 413 `artifact_storage_full`, `why` "64 of 64 keys are used." |
| Total | 100 KB of `JSON.stringify(value)` bytes | 413, `why` with used and limit |
| One value | 32 KB | 413 |
| Key | `^(?!\.{1,2}$)[A-Za-z0-9._:-]{1,128}$` (`.` and `..` are refused: the URL parser would turn `storage/.` into `storage/`, the reset route) | 400 |
| Request body | 40 KB by `Content-Length`, checked before the body is read | 413 |
| Writes (`PUT`, `DELETE`, reset) | 120 per minute, Workers Rate Limiting binding `ARTIFACT_STORAGE_RATE_LIMITER`, keyed by the viewer for all their artifacts together (BES-740; per artifact before, which multiplied the limit) | 429, `Retry-After: 60` |

The write limiter runs before the body is read. Until BES-506 it was a KV
counter, which cost one KV write ($5 per million) per save on top of the D1
row ($1 per million rows), and KV takes one write per second per key. It is
now the Workers Rate Limiting binding `ARTIFACT_STORAGE_RATE_LIMITER`
(`wrangler.jsonc` `ratelimits`, 120 per 60 s, namespace ids 730105 top level
and previews, 730106 production), the same kind of binding as
`CONSENTS_RATE_LIMITER` and `SKILLS_RATE_LIMITER`: no KV write, no extra
charge. It is per location and eventually consistent, so it is a flood guard,
not exact accounting, and it only reports success or failure, so the 429
answers `Retry-After: 60`. When the binding is missing or throws the save goes
ahead (fail open, noted as `storageRateLimit.skipped: 'binding-unavailable'`
or `'limiter-error'`), because the D1 caps still bound what a viewer stores.
What this leaves for an owner is D1 only: at the cap, 120 rows a minute from
one account over all its artifacts, which is about 5.2M rows a month and inside
the 50M included. A value too deeply nested for `JSON.stringify` is a
400.

The caps are enforced atomically in the statement that writes the row:
`putArtifactStorageValue` runs one `INSERT ... SELECT ... WHERE` whose
condition sums the bytes and counts the keys of the viewer's other keys (the
replaced key does not count against itself), with `ON CONFLICT DO UPDATE`
for an existing key and `RETURNING key`. D1 runs a statement atomically, so
parallel writes cannot overshoot a cap; a statement that returns no row means
a cap refused the value, and the 413 `why` (keys used, or bytes used and
needed) is then built from a fresh read of the totals. The same statement
requires the consent for saved progress (`artifactConsentCondition`), and a
refused write checks the consent first, so a withdrawal during a save answers
403 and stores nothing. There is no migration:
the check uses the existing primary key `(artifact_id, viewer_user_id, key)`.
The response totals are read after the write, so under parallel writes they
describe the state at that read.
The protocol still accepts keys up to 256 characters and values up to about
100 KB (A-2), so the host checks the stricter server rules first and answers
`-32602` without a request.

Logs carry ids, counts and bytes only (`attributes.artifacts.storageKeys`,
`storageBytes`, `storageDeleted`), never key names or values. Key names are
chosen by artifact code and can carry personal data, and the key is a path
segment of `PUT|DELETE /api/v1/artifacts/<id>/storage/<key>`, so the
`evlog:enrich` hook in `server/plugins/evlog-request-observability.ts`
rewrites it to `/storage/[key]` (`server/utils/artifacts/log-redaction.ts`,
next to the share-token redaction) in `request.path`, `event.path`, the
derived `message` and every nested string of the wide event, including
percent-encoded forms (`%2F`, `%252F`) and a query string after the key.
Values are opaque JSON: never rendered by the parent, never sent to a model
by Besidka (an artifact can put them into a request that the viewer allows,
`docs/artifacts/llm-bridge.md`), never exposed through MCP, an export or an admin view, not even to the
owner.

## Host side

`createArtifactStorageSession()` loads the snapshot once per frame session
(after any write still in flight from an earlier frame of the same
artifact) and serves `get` and `list` from it. Writes are serialized per
artifact (a superset of the ticket's per-key queue), so a slow response can
never overwrite a newer value, and the snapshot changes only after the
server accepted the write. Errors map to the runtime's codes, which show
their own text to artifact code:

| HTTP | JSON-RPC |
| --- | --- |
| 400, 413 | `-32602` invalid params ("too large or invalid") |
| 429 | `-32012` rate limited |
| 403 with `reason: legal-consent` or `artifact-consent` | `-32010` consent required |
| other 4xx | `-32013` not allowed |
| 5xx, network | `-32603` internal error |

The actions menu of the detail view shows **Reset saved progress** when the
storage is persistent and holds at least one key. It asks for confirmation,
starts the reset (queued behind any write in flight), remounts the frame
at once so the old frame cannot queue a write after the reset, and the new
frame's snapshot waits for the reset.

## Retention

Per the Privacy Policy row "Progress you saved in artifacts" (A-9):

- Kept until the viewer uses Reset, the viewer withdraws the consent for saved
  progress (`withdrawArtifactConsent` deletes all their rows), the artifact is
  deleted
  (`deleteArtifacts` removes every viewer's rows) or the account is deleted
  (purge by `viewerUserId`).
- For someone else's artifact (non-owner viewers through a share link, A-7)
  the hourly sweep `sweepViewerArtifactStorage()`
  (`server/plugins/artifact-storage-sweep.ts`, cron `0 * * * *`) also deletes
  rows 30 days after the last share link to that artifact ended (the
  earliest of revoked, taken down or expired, per link), at the next run
  after a takedown of the artifact, and when the artifact no longer exists.
  Takedowns (A-7, `server/utils/artifacts/takedown.ts`) only set the
  takedown fields, so the sweep is the mechanism; "at once" therefore means
  within the hour.
- Revoking a share does not delete rows by itself, so re-sharing within the
  30 days keeps progress.
- Rows that link viewers saved before BES-506 stay readable by no one (the
  routes answer 404 to them) and are removed by the same sweep 30 days after
  the last link ended. Deleting the artifact or the viewer's account removes them
  sooner.

Restored `artifact_storage` rows after a D1 Time Travel restore are harmless
(no security state).

## Not in this layer

- Owner-visible aggregates (leaderboards): never.
- MCP access to storage: never.
