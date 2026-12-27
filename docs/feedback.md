# Feedback and ratings

Signed-in users send feedback and a 1 to 5 star rating to the owner
(BES-603, plan in the project files under `bes-603/`). This page describes
what is built. The release of the flag waits for the owner (see "Still
open").

## Where it opens

| Place | Channel | How |
| --- | --- | --- |
| Help page, `#feedback` section before "More help", with a "Feedback" link in "On this page" | `help` | the form inline (`<FeedbackForm variant="page">`) |
| Sidebar "⋯" More menu, last item | `sidebar` | the dialog |
| Search popup, Interface group, just before Cookie settings | `search` | the dialog |
| Chat context panel header, after Copy debug info (owned chats) | `chat-panel` | the dialog |

On chat pages slot 5 of the nav pill is the Chat button, so "⋯" is not
there; the search row and the panel action cover those pages. Every entry is
shown only to a signed-in user with the `feedback` flag. On `/help` the
dialog openers scroll to the inline form instead, so two copies of the form
never show at once (`focusHelpFeedbackForm()` in
`app/composables/feedback-modal.ts`).

One draft is shared by the page form and the dialog
(`app/composables/feedback-form.ts`, `useState` keys `feedback-form:*`). It
lives in memory only: nothing goes to local storage or cookies.

## The rules

`validateFeedbackInput()` in `shared/utils/feedback.ts` is the one copy of
the owner's rules, used by the form, the route and (later) the tools:

| Stars | Message | Screenshots | Result |
| --- | --- | --- | --- |
| none | none | none | refused: "Pick a rating or write a message." |
| none | none | some | refused: screenshots need a message |
| 1 or 2 | none | any | refused: a message is required for 1 or 2 stars |
| 3 to 5 | none | none | stored as a rating, no email |
| 3 to 5 | none | some | stored as a rating, screenshots dropped (the form warns first) |
| any | yes | any | stored, emails sent |

A rating alone is closed at once (`status = 'closed'`), so the admin's Open
list holds only messages.

## Limits

- One submission a minute and ten a day per account
  (`FEEDBACK_MINUTE_WINDOW_SECONDS`, `FEEDBACK_DAILY_MAX`). Both are checked
  inside one `INSERT ... SELECT ... WHERE` in `submitFeedback()`, which D1
  runs atomically, so parallel requests cannot pass. The route also runs a
  cheap read first (`findFeedbackLimit()`) so a refused request never reaches
  Turnstile or the body. A refusal is 429 with `Retry-After`; the form shows
  "Send again in N s".
- A retry with the same `submissionKey` returns the first result
  (`duplicate: true`), so a lost response never sends twice.
- Turnstile for every sender (owner decision D1, option B), action
  `feedback`, token in the `x-captcha-response` header so it is checked
  before the body is read. Previews skip it inside `verifyTurnstileToken`.
  The widget renders when the form mounts (like the sign-in forms), so
  Turnstile loads on every Help page view and dialog open by a signed-in
  user, before any send; the Cookie Policy says exactly that. Rendering it
  only on submit would add a visible wait to every send.
- Body: Content-Length required (411), at most five screenshots of 3 MB plus
  64 KiB (413). Message up to 4000 characters, name up to 80.
- At most 30 owner emails an hour over all accounts
  (`FEEDBACK_OWNER_EMAILS_PER_HOUR`). Rows above the cap are stored and show
  in the admin page; only the email is skipped.

## Screenshots

- Browser: `app/utils/feedback-image.ts` takes PNG, JPEG or WebP up to 20 MB,
  scales the longest side to 2560 px and re-encodes to WebP 0.85 (JPEG 0.9
  on white when WebP encoding is missing). The result must be at most 3 MB.
  Re-encoding drops EXIF and location data.
- Server: `prepareFeedbackImage()` checks the declared type, the size and
  the real type of the bytes, and strips metadata without decoding pixels
  (the profile photo helpers, `docs/profile-photo.md`).
- Storage: R2 under `feedback/<feedback id>/<uuid>.<ext>`, never in `files`,
  so screenshots do not count against the user's storage
  (`docs/storage.md`, "What is not counted"). A PNG or JPEG, or a WebP over
  500 KB, goes through the host-paid Cloudflare Images transform (width
  1600, WebP 85) from the global monthly transform pool
  (`reserveGlobalTransformSlot()`, `docs/files.md`); a refused slot or a
  failure keeps the stripped original.
- The chat composer drop zone ignores a drag while another dialog is open
  (`isBlockedByOpenDialog()` in `DropZone.client.vue`), so files dropped on
  the feedback dialog land in the form. The dialog and the Help page each
  have their own drop zone; the page also takes paste.
- The admin serves screenshots only through
  `GET /api/v1/admin/feedback/<id>/images/<name>`: only names listed in the
  row, `private, no-store`, `nosniff`, and `default-src 'none'; sandbox`.

## Emails

`app/emails/FeedbackEmail.vue`, built by `server/utils/feedback/emails.ts`:

| Kind | To | From | When |
| --- | --- | --- | --- |
| owner | `NUXT_PUBLIC_SUPPORT_EMAIL` | noreply | feedback with a message, under the hourly cap; subject has `[preview]` off production, links to `/admin/feedback?id=fb_…` |
| receipt | the account email, if verified | noreply, Reply-To support | feedback with a message; quotes the text so the user sees what was sent in their name |
| reply | the account email | support (falls back to noreply with Reply-To support) | the owner's reply from the admin page |

A rating alone sends nothing. Email failures never fail a submission or a
saved reply; they are logged with the kind and the error code only.
The reply tries noreply only when the support sender itself was refused: a
recipient error (`E_RECIPIENT_*`, `E_VALIDATION*`) or a sending limit
fails the same way from any sender. The reply route returns the code as
`emailErrorCode`, and the admin page says in plain words why the email was
not sent (`describeFeedbackEmailError` in `shared/utils/feedback.ts`). The
code is not stored: after a reload the reply shows only "Email not sent".
On previews the test account has an `@example.com` address. An email to it is
never sent, but the reply shows as sent (`docs/email.md`, "Sending reputation
and test addresses").
`support@besidka.com` is an allowed sender in every `wrangler.jsonc` block
(`docs/email.md`).

## Tables

Migration `20261214142844_free_nuke` (four `CREATE TABLE`, seven
`CREATE INDEX`). No FK to `users` and no cascade on any of them.

- `feedback`: one row per submission. `user_id`, `submission_key`,
  `channel`, `client_id` and `model` (for the tools), `rating`, `message`,
  `name`, `images` (JSON list of `{ name, type, size }`), `context` (only
  the route pattern, device class, standalone flag and build id; never the
  real path, so no chat slug or share token), `status`, `closed_at`,
  `admin_note`, `receipt_sent_at`, `owner_notified_at`.
- `feedback_replies`: the owner's replies with their email status.
- `feedback_ratings`: the account's current rating, one row per account.
- `feedback_rating_history`: every rating with the rating it replaced and
  `change` (`first`, `up`, `down`, `same`). This is how the admin sees users
  change their mind (the owner's addition of 2026-12-14).

Public ids are hashids with the `fb_` prefix (`server/utils/feedback/ids.ts`).

## Retention and deletion

- Hourly sweep `server/plugins/feedback-retention-sweep.ts`, 50 rows per
  step: screenshots go 90 days after closing or 12 months after sending,
  open rows close after 12 months, closed rows are deleted 12 months after
  closing. Ratings and the rating history stay while the account exists.
- Account deletion: `purgeUserFeedback()` from `purgeUserData` (phase
  `feedback-delete`) deletes the rows, screenshots, replies, the current
  rating and the history, and clears the account as the author of replies it
  sent as an admin.
- Admin delete: deletes the screenshots, replies, the history entries the
  row created, and the row. When the row set the current rating, the rating
  falls back to the latest remaining history entry, or goes when none is
  left. This is how the owner removes his own test votes.
- D1 restore: `docs/d1-restore-reconciliation.md`, "Feedback".

## Logging

- Request log: `attributes.feedback` with the channel, `hasRating`,
  `hasMessage`, `messageLength`, `imageCount`, the outcome, the email
  results and `ratingChange`. Never the stars, the text, the name or an
  email address. `attributes.feedbackTurnstile` holds the check result.
- Rating event: a separate Axiom event, action `feedback_rating`, with
  `attributes.feedbackRating` = stars, previous stars, change, channel,
  `hasMessage`, `imageCount`, and the timestamp rounded down to the hour.
  It carries no user id, request id, session, IP or user agent: it is built
  by hand and shipped on its own (`shipWideEventToAxiom`), so no request
  enricher can add them. `attributes` is already a map field
  (`docs/axiom-map-fields.md`), so nothing new is declared.

## Admin

`/admin/feedback` (tab after Reports, `lucide:message-square-heart`):

- Stats (`GET /api/v1/admin/feedback-stats`, its own route because a static
  segment beside `[id]` broke typed `$fetch`): average and accounts from the
  current ratings, stars per value, the last 30 days, the open count, "How
  opinions change" (first, up, down, same for 30 days and all time, accounts
  that changed, the average shift), the from-to transitions and the latest
  ten changes.
- List (`GET /api/v1/admin/feedback`): status (Open by default), rating,
  "has" (message, screenshots), channel and sort filters, 20 per page. The
  account is read live from `users`, so a changed or deleted account shows
  as it is now.
- Detail in the side panel (`?id=fb_…` opens it, the link in the owner
  email): message, screenshots with the image viewer, context, the
  account's rating history, replies with "Send again", the reply form
  ("Close after sending" on by default), a private note, Close or Reopen,
  and two `UiCountdownButton`s: "Delete screenshots" and "Delete feedback".
- Every write is in `feature_audit_log` (`feedback.reply`, `.close`,
  `.reopen`, `.note`, `.delete`, `.delete-images`) and needs an admin with
  2FA, like the rest of `/admin`.

## Flag

`feedback` is a released flag (`releasedFeature`, 2026-12-14): on for every
signed-in account through the registry default, not the rollout gate. The
kill switch, a disabled rule row or a deny grant still turn it off, and the
route and every entry then answer 404 or hide. The retention sweep runs
regardless of the flag.

The owner released it at once with the notice `2026-12-feedback` (banner
only, no email approval in `/admin/legal`): published 2026-12-14T21:00Z,
effective 2027-01-17, `alreadyAvailable: true`. The Privacy Policy and Cookie
Policy text ships in the same deploy as the release.

## The `send_feedback` tool

One definition (`server/utils/besidka-tools/tools/send-feedback.ts`) serves
MCP clients (scope `feedback:write`, MCP 6.0.0) and chats (Besidka tools,
ask every time). `sendFeedbackFromTool` (`server/utils/feedback/tool.ts`)
checks the flag (404 `feature_unavailable` while it is off for the user,
kept out of the toolkit's `enabled` guard so an anonymous `tools/list` still
shows the tool), then calls `submitFeedback` with:

- the channel `chat-tool` for the Besidka chat client id, else `mcp` with the
  app's client id and name (the admin and the emails show "Claude Desktop
  (MCP)", or "Connected app (MCP)" when the client has no name);
- the account name, never a name from the model;
- text and stars only, never a file (a remote client cannot send real bytes
  in a useful size, and a `fileId` input would let a model move the user's
  files to the owner).

Refusals fold `why` and `fix` into the message (`readable`), because an MCP
client prints only the message. In chats the approval shows the exact text
under "Text to send", and the tool is never offered in a send that holds
Google data (`GOOGLE_SPREADING_BESIDKA_TOOLS`, with its own refusal line).
While the `feedback` flag is off for a user, chats do not offer the tool at
all and the Labs permission list does not show it (`feature: 'feedback'` on
the definition, `docs/besidka-tools.md`, "Feature-gated tools").
The handler logs `has_rating`, `has_message` and `message_length` only.

## Still open

