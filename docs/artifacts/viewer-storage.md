# Artifact saved progress (A-5, BES-260)

Quizzes, flashcards and trackers keep progress through
`window.besidka.storage` (`get`, `set`, `delete`, `list`). The runtime has no
network (A-2), so every call is a `besidka/storage/*` request on the frame's
MessagePort, answered by the parent (`Frame.client.vue`) through the API
below. This page covers the server routes, the host side, limits,
retention and how share links (A-7, `docs/artifacts/shares.md`) reach it.

## Who gets persistent storage

`resolveArtifactStorageMode()` (`app/composables/artifact-storage.ts`)
advertises `capabilities.storage = 'persistent'` in `ui/initialize` only when
all of these hold; otherwise `'memory'`:

| Condition | Why |
| --- | --- |
| The viewer is signed in | The sandbox has an opaque origin and no identity |
| `useFeature('artifacts.storage').active` | Per-viewer flag (includes the global `artifacts` rule) |
| The panel was opened from the viewer's own chat (`source === 'owner'`) | The server resolves the owner. A public link never gives persistent storage (BES-506, below) |
| The artifact is saved (has an id) | A streaming preview has nothing to key rows on |

In memory mode the host passes no storage handler, so the runtime keeps
values in a `Map` inside the frame and no storage request reaches the server.
Capabilities are fixed for a frame session, so the Frame remounts when the
mode or the artifact id changes (for example when a streamed artifact is
saved, or the flag changes).

Shared chats stay in memory mode in this layer: a chat share is not an
artifact share, and the resolver answers 404 to every non-owner. The planned
"Sign in to save your progress" caption is not shown yet, because signing in
on a shared chat would not enable storage; it belongs with A-7, where a share
link with `storageAllowed` makes sign-in meaningful.

## Server

`resolveArtifactViewerAccess()` (`server/utils/artifacts/access.ts`) returns
`{ mode, artifactInternalId, ownerUserId, viewerUserId, storageAllowed,
bridgeAllowed, shareId? }`. The owner resolves first (a taken-down artifact
answers 451). Anyone else needs the share token header
`x-besidka-artifact-share` of an active link to that artifact (share mode,
A-7); `storageAllowed` is always false there, so the storage routes answer
403.
Unknown, forged or foreign ids, and dead links, answer 404. The token is
never a query string. See `docs/artifacts/shares.md`.

Routes (session, `requireFeature('artifacts.storage')`, current legal
consent per the A-12 pre-check, then the resolver; every route acts on the
caller's own rows only):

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
| Writes (`PUT`, `DELETE`, reset) | 120 per minute, Workers Rate Limiting binding `ARTIFACT_STORAGE_RATE_LIMITER`, keyed `viewer:artifact` | 429, `Retry-After: 60` |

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
one account, which is about 5.2M rows a month and inside the 50M included. A value too deeply nested for `JSON.stringify` is a
400.

The caps are enforced atomically in the statement that writes the row:
`putArtifactStorageValue` runs one `INSERT ... SELECT ... WHERE` whose
condition sums the bytes and counts the keys of the viewer's other keys (the
replaced key does not count against itself), with `ON CONFLICT DO UPDATE`
for an existing key and `RETURNING key`. D1 runs a statement atomically, so
parallel writes cannot overshoot a cap; a statement that returns no row means
a cap refused the value, and the 413 `why` (keys used, or bytes used and
needed) is then built from a fresh read of the totals. There is no migration:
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
Values are opaque JSON: never rendered by the parent, never sent to a model,
never exposed through MCP, an export or an admin view, not even to the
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
| 403 with `reason: legal-consent` | `-32010` consent required |
| other 4xx | `-32013` not allowed |
| 5xx, network | `-32603` internal error |

The actions menu of the detail view shows **Reset saved progress** when the
storage is persistent and holds at least one key. It asks for confirmation,
starts the reset (queued behind any write in flight), remounts the frame
at once so the old frame cannot queue a write after the reset, and the new
frame's snapshot waits for the reset.

## Retention

Per the Privacy Policy row "Progress you saved in artifacts" (A-9):

- Kept until the viewer uses Reset, the artifact is deleted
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
  routes refuse them) and are removed by the same sweep 30 days after the last
  link ended. Deleting the artifact or the viewer's account removes them
  sooner.

Restored `artifact_storage` rows after a D1 Time Travel restore are harmless
(no security state).

## Not in this layer

- The "Sign in to save your progress" caption on the `/artifacts/<token>` page: the A-7
  client layer.
- Owner-visible aggregates (leaderboards): never.
- MCP access to storage: never.
