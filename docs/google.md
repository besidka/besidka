# Google: Drive, Calendar and Gmail (Phase 3b)

Status: **merged into `main` on 2026-11-28 as the umbrella PR #1015
(`354285ea`); the Google Cloud project is in production (section 4.5)**
(updated 2026-11-28). The four `google.*` flags in
`shared/utils/features/registry.ts` are `available: true`, stage `internal`,
`optIn: 'required'`. Built: the schema child's single migration (section 8);
the chat runtime, approvals, taint and data guard (sections 5.2 and 5.3);
connecting Google and Besidka's client with `drive.file` (section 9); the
own client, open to users who have the flags (BES-478, section 10); the MCP status and disconnect tools
(section 11); the Drive Picker, the Drive tab and Sheets, Docs and Slides
attached as .xlsx, .docx and .pptx files, with the workbook map as the
fallback (BES-519, section 12); Drive tools for chat models (section 13); Gmail, Drive search
and Calendar tools on the own client (sections 14 and 15); the Google entries
on Connectors, per-tool permissions with Always allow for own-client tools,
per-chat service switches and the picker reasons (sections 16 to 18); Drive
writes on the own client: folders, files, rename and move (section 19);
cards, a preview, an Outputs entry and a Download for created files (section
19.14); the setup guide on the own-client card (section 20); and the quotas
note (section 21). Still open:

- Drive writes stay off in production until the rollout is enabled
  (`docs/legal/prechecks/google.md`, rows 12 and 17). The key-management
  question is DECIDED (owner, 2026-11-28): keep `NUXT_ENCRYPTION_KEY` as a
  Worker secret, no KMS (section 9.3).
- The public Privacy Policy and Terms text (G-10); legal notices stay the
  owner's decision.
- DECIDED (owner, 2026-11-28): the attribution sentence that Google's Drive
  branding page asks for when the Drive logo is used ("Google Drive is a
  trademark of Google Inc. Use of this trademark is subject to Google
  Permissions") shows once, in small muted text, in the Google Drive panel on
  the Connectors page (BES-479, section 12.9, `docs/legal/prechecks/google.md`,
  row 9).
- DECIDED (owner, 2026-11-28 and 2026-11-29): the own client is not a
  public-risk call. Users decide (open source, bring your own key). BES-478
  built it: the own client (`google.byo`, `google.gmail`, `google.calendar`)
  is open to every user who has the flags through grants or rollout, with a
  verified email and the Labs opt-in. Until the release of 2026-11-30 nothing
  opened by itself: the flags were `internal` and off by default; since the
  release they are on by default for every account, with the Labs opt-in still
  required (`docs/feature-flags.md`, "Released flags"). The row 1 conditions are
  built: the consent-screen naming guidance, the user's acknowledgement
  stored with the client, the kill switch `NUXT_FEATURES_DISABLED=google.byo`
  and the separate redirect paths (`docs/legal/prechecks/google.md`, row 1,
  section 10).
- DECIDED (owner, 2026-11-28, BES-479): the Partner Marketing Hub request for
  the Gmail, Calendar, Docs, Sheets and Slides icons is knowingly not made
  (section 12.9). Since BES-734 (2026-12-25) the Gmail and Calendar logos are
  Google's own 2026 files too.
- DECIDED (owner, 2026-12-25, BES-734): the home page shows the Gmail and
  Google Calendar logos in color, also without a Partner Marketing Hub request
  (section 12.9).
- BES-476 (the explanation UI for the DeepSeek refusal, sections 5 and 18.6)
  is built.
- Open tickets: BES-477 (a public guide page for setting up your own Google
  client, a key-guide document under `/guides/<slug>`; the route cap in
  `docs/seo.md` does not apply to it, owner decision of 2026-11-28; built as
  `/guides/google-oauth-client`, section 20),
  and BES-478 (the own client opening to users, built; the rollout in the
  admin area is the owner's decision).
- iOS Safari and installed PWA checks (sections 3 and 12.9). BES-483: the
  Picker after a reconnect in the iOS PWA. The profile-scope cause was
  refuted by the owner's check on 2026-11-29 (BES-495). Verified in the iOS
  Simulator the same day: Google's frame first shows "Allow Google access to
  your necessary cookies" in Safari and in the installed app, and after the
  user taps Allow cookies the Picker lists files and a pick imports, also in
  the installed app. The 20 s load timer used to close the Picker on that
  screen; it now only shows the standard info message and leaves the Picker
  open (section 12.17). A relaunch of the installed app took that access
  away again, so iOS, iPadOS and Safari's WebKit now use Google's redirect
  Picker, verified in the Simulator across a relaunch with no reconnect and
  by the owner on his iPhone and macOS web app (section 12.18).
- DECIDED (owner, 2026-11-28): no stricter injection mitigation for Always
  allow. The grant wins and users carry the risk (section 17.7).
- A live check that Word, Excel and CSV exports work for created files
  (section 19.14).
- VERIFIED (2026-11-28, BES-475): a folder inside a parent that is shared
  "Anyone with the link: Viewer" refuses a create, so "no writes into shared
  folders" holds for inherited sharing (section 19.6).

Phase 4 (custom research) does not start until Phase 3b is finished (owner
decision of 2026-11-21). This file grows with every child of the umbrella;
each child replaces a "design" marker below with what was built.

Binding inputs: `docs/legal/prechecks/google.md` (G-11, BES-313) and
`docs/agentic-capabilities-roadmap.md`. Where this file and the pre-check
disagree, the pre-check wins until it is amended.

## 1. Overview and scope

Phase 3b lets a user bring Google content into a chat and, for the owner
only, work with mail and calendar:

| Capability | Flag | Client | Scopes | State |
|---|---|---|---|---|
| Pick Drive files, read them, save one file back | `google.drive` | Besidka's client | `drive.file` and identity | Connection (section 9), Picker (section 12) and the list, read and save tools (section 13) built |
| Calendar: list events, check free and busy time, create one event | `google.calendar` (a child of `google.byo`) | The user's own client only | `calendar.events.owned` and `calendar.events.freebusy` | Built (section 15), open to users with the flags (BES-478) |
| Connect Google with the user's own OAuth client | `google.byo` plus a verified email | The user's own client | Identity plus what the user ticks: `drive.readonly`, `gmail.readonly`, `gmail.compose`, `calendar.events.owned` with `calendar.events.freebusy` | Built (section 10), open to users with the flags (BES-478); the tools of sections 14 and 15 use it |
| Gmail: search, read a thread, create a draft; Drive search | `google.gmail` (Drive search needs only `google.byo`) | The user's own client | `gmail.readonly`, `gmail.compose`, `drive.readonly` | Built (section 14), open to users with the flags (BES-478) |

`google.gmail` and `google.calendar` are children of `google.byo`, which is a
child of `google.drive`:
a child is on only while every flag above it is on. Every flag needs the
user's opt-in because each one sends Google data to Google or, through a chat,
to a model provider.

Delivery: one parent PR into `main` with a preview, children opened with
`--base feat/google-connectors` (`docs/stacked-prs.md`, "Umbrella pattern").
Child one owns every D1 migration. Owner decision of 2026-11-21: nothing else
in the agentic program starts until Phase 3b is finished.

## 2. The two client modes

| | Besidka's client (`besidka`) | Bring your own client (`byo`) |
|---|---|---|
| Who | Every user the flag reaches | Every user who has `google.byo` (a grant, a role or a rollout), a verified email and the Labs opt-in; the flags stay `internal` and off by default (BES-478) |
| OAuth client | The Google Cloud project `chernenko-chat` in production, `besidka-preview-sign-in` on previews and localhost (section 4.6) | A project the user creates and publishes "In production" |
| Scopes | `drive.file` and identity, never a Calendar scope | `drive.readonly`, `gmail.readonly`, `gmail.compose`, `calendar.events.owned`, `calendar.events.freebusy`, identity |
| Picker | Yes: the Picker needs the API key and project number of the project that owns the client | No |
| Restricted scopes | Never | Yes, on the user's own project |
| Callback | `/api/v1/google/oauth/callback` | `/api/v1/google/byo/callback`, a separate path so a block of one does not take down the other |

Why BYO is "users decide" and not public by default: no Google text permits
or forbids a hosted service that runs many users' personal OAuth clients, and
the pre-check recommended NO-GO for a public launch (question row 1 and
"Owner items"). The owner decided on 2026-11-28 and 2026-11-29 that users
decide (BES-478): each user brings their own Google Cloud project, accepts
Google's terms for it (the acknowledgement stored with the client, section
10) and the client opens only to users who have the flags. Nothing opens by
itself. Public Gmail without a user's own project still waits for Google's
official Workspace MCP servers to leave Developer Preview. Hard rule for every
BYO and Gmail route: run `checkGoogleByoAccess` (verified email, `google.byo`
and its Labs opt-in), not only the flag stage; the kill switch is
`NUXT_FEATURES_DISABLED=google.byo` (section 10).

**The client of an organization (BES-828).** A third kind of connection, with
the mode `organization:<id>`, runs on a client that an owner or admin saved
for the whole organization. It has the scopes and the tools of the own client
(sections 14, 15 and 19) and works only in the space of that organization,
where the two modes above never work. Its rules are in "Google" in
`docs/organizations.md`. `server/utils/google/tool-connection.ts` picks the
connection for a tool call.

`shared/utils/google-scopes.ts` is the single map of scope strings. It lists
which client may request each capability, normalizes the short identity names
(`email`, `profile`) to the expanded `userinfo.*` form Google returns, and
exposes `hasScopes(granted, required)` for the comparison after every
callback. A spec asserts that Besidka's client can request no BYO-only scope.
The `calendar` capability is the two narrow scopes of section 15 and is
allowed for the `byo` client only: Besidka's client never asks for a Calendar
scope, so the Drive Picker token can never carry one (and a Picker token
route refuses a grant that holds any).

## 3. G-1 questions: Picker and token

The answers below come from Google's documentation, read by a researcher on
2026-11-22. **None of them has been run against a real Google account.**
Each answer is marked: documented (the docs say it), inferred (the docs imply
it, or show it only for a neighbouring case) or NOT VERIFIED (nothing
documented; a real run settles it, see the owner checklist in section 12.9).
The Picker child built on the documented and inferred answers and put every
NOT VERIFIED one behind a clear failure path.

| # | Question | Answer | State |
|---|---|---|---|
| 1 | Is the Picker's app id the project number of the project that owns the OAuth client? | Yes. `setAppId` takes the Cloud project **number** (not the id), it is required for `drive.file`, and the OAuth client and the app id must be in the same project. What a wrong or missing id does is not documented. | Documented; wrong-id behavior NOT VERIFIED |
| 2 | Can the Picker reuse an access token the server issued, or must the browser run its own token flow? Does that need Google Identity Services and JavaScript origins? | A server-issued access token passed to `setOAuthToken` should work: the docs show Google Identity Services only as one way to get a token, and the component README says an existing token can be passed. No GIS and no JavaScript origins are needed then. The API key needs website restrictions for Besidka's origin and `https://docs.google.com/*`. The token is minted at pick time only, never cached, never the refresh token. | Inferred; only a real pick confirms it |
| 3 | Does the grant for a picked file persist on the token, so the server can read the file later with `drive.file`? | A fresh access token reaches files the user granted through the Picker earlier, and `files.get` and `files.export` accept `drive.file`. How long a grant lasts, and whether revoke plus re-grant restores old grants, is not documented. Revoking removes every scope granted to the project across its clients; refresh tokens also end after six months unused or at 100 per client; a consent screen in Testing gives seven-day refresh tokens. | Documented; duration and re-grant NOT VERIFIED |
| 4 | Do files from shared drives and files shared with the user work with `drive.file` after a pick? | `DocsView.setEnableDrives(true)` shows shared drives; `files.get` takes `supportsAllDrives`; `files.export` has only `mimeType`. Files not owned by the user are expected to work after a pick. Shared-drive files and the children of a picked folder were not documented. | Inferred; shared drives NOT VERIFIED |
| 5 | Which fields does the Picker return, and is the modified time enough to detect a stale snapshot? | `id`, `name`, `mimeType`, `lastEditedUtc`, `sizeBytes`, `url`, `iconUrl`, `parentId`, `resourceKey`, plus `driveSuccess` and `driveError` to check before reading. Staleness is judged on the server from `files.get`: `modifiedTime` is stored (`files.external_modified_at`, whole seconds). `version` is read but not stored: no column was added. `md5Checksum` and `headRevisionId` exist for binary files only. The `resourceKey` goes into the `X-Goog-Drive-Resource-Keys: <fileId>/<key>` header. | Documented |
| 6 | Does the Picker open and return correctly in iOS Safari and in the installed PWA? | The Picker is an iframe on `docs.google.com`, and the user must be signed in to Google in that browser; the token decides which account it shows. Everything about iOS Safari, the standalone PWA, third-party cookies and tracking prevention is not documented. Google documents a redirect picker in a new tab for apps (`trigger_onepick=true`), not verified for a web client, and not built here. | NOT VERIFIED |
| 7 | Does the Picker set cookies the Cookie Policy must list? | Nothing documented. Do not claim zero storage on Besidka's origin; check Web Inspector Storage on a real run (for G-10). | NOT VERIFIED |
| 8 | Can text be extracted from Google-native files through export, and what are the size limits? | Docs export to txt, md, html, docx and pdf; Sheets to csv and tsv (**first sheet only**), xlsx and pdf; Slides to txt, pdf and pptx; Drawings to pdf, png, jpeg and svg. `files.export` is capped at 10 MB. `alt=media` needs `capabilities.canDownload`; native files must use export. Quota: export and download count 200 units, a metadata read 5, 325,000 units a minute per user. That Docs accept `text/markdown` is documented in the export table; Besidka falls back to `text/plain` when Drive answers 400. Since BES-519 the first export is the Office one (xlsx, docx, pptx; section 12.4), and the text exports in this answer are the fallback. | Documented |
| 9 | Does the token endpoint return the expanded `userinfo.*` identity scopes? | `scope` is space-delimited with full URLs for API scopes, and granular consent lets the user untick `drive.file` (so the scope string is checked). Whether `email` or `userinfo.email` appears and whether `openid` is listed is not documented; `hasScopes` accepts both forms. | Documented; the identity forms NOT VERIFIED |
| 10 | Is `calendar.events` sensitive or restricted, and is there a narrower scope? | `gmail.readonly`, `gmail.compose` and `drive.readonly` are restricted; `drive.file` is non-sensitive. Calendar tiers show only in the console. By the per-method scope lists the narrowest Calendar set is `calendar.events.owned` (list and create on the primary calendar) plus `calendar.events.freebusy`; the Calendar child replaced `calendar.events` with them in `shared/utils/google-scopes.ts` (section 15.2 has the method-by-method check, read from Google's reference on 2026-11-22). | Documented; Calendar tier NOT VERIFIED |
| 11 | Does Google's official Workspace MCP work with `drive.file` alone? | Google's Drive MCP is a Developer Preview that needs a special OAuth client type. Not a dependency. | Documented |

## 4. Google Cloud console configuration

Projects: `chernenko-chat` for `https://besidka.com` and
`besidka-preview-sign-in` for previews and local development (section 4.6).
No client id,
client secret or API key is written in this repository; the Picker API key and
project number are public values the owner sends and an agent then commits as
public variables.

### 4.1 Redirect URIs on Besidka's client

The callback path is `/api/v1/google/oauth/callback`. The redirect URI sent in
the OAuth request is built from the request's public origin
(`server/utils/request-public-origin.ts`), not from the configured base URL,
because on a preview the base URL points at the long-lived preview, which runs
`main`.

| Where | Redirect URI |
|---|---|
| Local development | `http://localhost:3000/api/v1/google/oauth/callback` |
| Long-lived preview | `https://preview-besidka.chernenko.workers.dev/api/v1/google/oauth/callback` |
| Pull-request preview | Not registered. Connect Drive on the long-lived preview: every preview shares its D1 database, so the connection works on `pr-<n>` hosts too |
| Production | `https://besidka.com/api/v1/google/oauth/callback` |

JavaScript origins are added only if question 2 above says the Picker needs
Google Identity Services.

The redirect Picker (section 12.18) returns to the same
`/api/v1/google/oauth/callback`, so it needs no new redirect URI.

These URIs go on the client Drive actually uses: the dedicated Drive client
(`NUXT_GOOGLE_DRIVE_CLIENT_ID`, `NUXT_GOOGLE_DRIVE_CLIENT_SECRET`) when it is
set, otherwise the sign-in client (`NUXT_GOOGLE_CLIENT_ID`), which then keeps
its existing `/api/auth/callback/google` URIs too. The dedicated client is
required before `google.drive` leaves `internal` (section 9.12). It lives in
`chernenko-chat` with only the production redirect URI. The Picker key, the
project number and the client must always come from the same project.

### 4.2 Picker API key

| Setting | Preview key | Production key |
|---|---|---|
| Referrers | `https://*.chernenko.workers.dev/*` (the console rejects `*-besidka`), `http://localhost:3000/*`, `https://docs.google.com/*` | `https://besidka.com/*`, `https://docs.google.com/*` (created 2026-11-28) |
| API restriction | Google Picker API only | Google Picker API only |

The Picker also needs the project number as its app id (question 1). Both
values are public: the key goes in `NUXT_PUBLIC_GOOGLE_PICKER_API_KEY` and the
number in `NUXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` (public runtime config
`googlePickerApiKey` and `googleCloudProjectNumber`; `.dev.vars` locally). In
production both are set as Worker secrets, not in `wrangler.jsonc` (section
4.5). While either is empty
the token route answers 503 `google_picker_not_configured` and the chat page
adds no Google frame source.

### 4.3 Data access, verification and branding

| Step | Needed for | State |
|---|---|---|
| Add `drive.file`, `openid`, `userinfo.email` and `userinfo.profile` under Data access and confirm `drive.file` is non-sensitive | Connections child | Done 2026-11-28: exactly these four, all non-sensitive (section 4.5) |
| Brand verification with Search Console proof of the authorized domain | Leaving test users with `drive.file` | Approved 2026-12-23 (section 4.5) |
| Calendar scope verification (now `calendar.events.owned` and `calendar.events.freebusy`; the tier of each is shown only in the console): Limited Use statement live, demo video in English with a test account, consent screen app name and client id visible | Calendar for the public (Calendar runs on each user's own client only, so it needs no verification by Besidka; each user's own project carries its own consent screen) | After the legal child is live |
| Check the Calendar scope table for a narrower scope | Calendar child | Done in section 15.2 (the two narrow scopes replace `calendar.events`); the console tier is still to be read |

### 4.4 Branding

Always "Google Drive" in full, the Drive logo unmodified, a tooltip such as
"Save to Google Drive" on an icon button, and Besidka's logo larger when both
appear. Gmail and Google Calendar follow the same rules: the logo unmodified and
the full product name next to it. The Partner Marketing Hub request for the
other product icons is knowingly not made, neither for the app nor for the home
page (section 12.9).

### 4.5 Production setup (owner decision of 2026-11-28)

Done in the project `chernenko-chat`. No client id, secret, key value, email
or Drive name is written here.

- **Consent screen.** Published: status "In production", user type External.
  Data access lists exactly `openid`, `userinfo.email`, `userinfo.profile` and
  `drive.file`, all non-sensitive, so there is no data-access verification.
  Branding links are fixed to `https://besidka.com`, `/privacy-policy` and
  `/terms-of-use`.
- **Brand verification is approved (2026-12-23).** The consent screen shows
  the name "Besidka" and the logo. The automatic check first refused it with
  "Your home page is behind a login page", which was wrong, and an appeal
  (Branding, "View issues", "I believe the issues found are incorrect") was
  approved the same day. The appeal asks to confirm that the app meets every
  requirement, and each authorized domain must be verified in Search Console,
  so the preview and local clients moved to their own project first (section
  4.6). `besidka.com` is the only authorized domain. Any change to the
  consent screen, a new scope included, needs a new verification request. Do
  not add a `workers.dev` address to a client of this project: the console
  adds its domain to the authorized domains by itself.
- **Dedicated Drive client "Besidka Drive".** Authorized JavaScript origin
  only `https://besidka.com`, redirect only
  `https://besidka.com/api/v1/google/oauth/callback`. Previews and local
  development use their one client for sign-in and Drive (section 4.6),
  because `resolveGoogleClient` falls back to the sign-in client while the
  Drive values are unset (section 9.12). Its "Use this client for an AI-powered agent" box is NOT ticked:
  Google's tooltip ties it to clients that use Google MCP tools, while
  Besidka calls Drive over REST and also serves the Picker, a standard user
  feature. The owner's own client has the box ticked (row 14 of the pre-check).
- **Picker API key "Besidka Drive Picker (production)".** Restricted to the
  Google Picker API and the websites `https://besidka.com/*` and
  `https://docs.google.com/*`.
- **Production Worker secrets,** all set as secrets and none in
  `wrangler.jsonc`: `NUXT_GOOGLE_DRIVE_CLIENT_ID`,
  `NUXT_GOOGLE_DRIVE_CLIENT_SECRET`, `NUXT_PUBLIC_GOOGLE_PICKER_API_KEY` and
  `NUXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER`.
- **Owner's own client.** Got the production and the long-lived preview
  redirect URIs `/api/v1/google/byo/callback` (section 6, step 4).

Still to do: check that the Picker and a Drive connect work on
`https://besidka.com` with a non-owner test account.

### 4.6 Preview and local setup (2026-12-23)

Google asks for test clients in a project of their own, so previews and local
development left `chernenko-chat` and use the project
`besidka-preview-sign-in`. It has no billing account.

- **Consent screen.** App name "Besidka preview", External, "In production",
  the same four scopes as production. It is not brand verified, so Google
  shows `chernenko.workers.dev` instead of the name.
- **Client "Preview and local".** One client for Google sign-in and Drive.
  Hosts: the long-lived preview and `http://localhost:3000`, each with
  `/api/auth/callback/google` and `/api/v1/google/oauth/callback`. Sign-in on
  a `pr-<n>` host returns through the long-lived preview.
- **APIs.** Drive, Picker, Docs, Sheets and Slides.
- **Values.** `NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET`,
  `NUXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` and
  `NUXT_PUBLIC_GOOGLE_PICKER_API_KEY`, all from this project, in `.dev.vars`,
  `.dev.vars.preview` and the previews base config. A Picker key of another
  project makes the Picker answer "The API developer key is invalid".

Google revokes access per project and Google account. With separate projects,
a disconnect on a preview no longer ends the production connection of the
same Google account.

## 5. The data rule

Once a chat holds Google data, every model call in that chat obeys the
allow-list. The pre-check's table is data in
`shared/utils/google-data-policy.ts`, with the source date of each row
(2026-11-07).

| Recipient | Verdict | Condition |
|---|---|---|
| Anthropic, OpenAI, xAI | Allowed | None (xAI: which terms bind a self-serve key is unverified) |
| Google (Gemini API) | Conditional | The user confirmed the key is on a project with billing enabled |
| DeepSeek, Moonshot AI | Refused | Blocked, shown unavailable with the reason |
| Qwen (Alibaba Model Studio) | Refused | Owner decision of 2026-11-29: blocked on every model, direct or through a gateway, even those Alibaba serves itself |
| Vercel AI Gateway | Conditional | Zero data retention sent, and the upstream provider is allowed |
| OpenRouter | Conditional | Zero-data-retention endpoints requested, and the upstream provider is allowed |
| Cloudflare AI Gateway | Conditional | Payload logging off, and the upstream provider is allowed |
| Cloudflare Workers AI | Allowed | Only through the Cloudflare gateway, whose condition still applies |
| Brave, Exa, TypeSafe AI | Refused | Skipped in a flagged chat until the owner checks their terms |

Anything not in the table is refused. The evaluator takes the conditions the
caller has verified; it never assumes one.

Qwen was conditional until 2026-11-29 (Alibaba does not train on inputs for
models it serves itself). The owner then removed it from the list: its rule
is `refused` with `refusalKind: 'owner-decision'`, the `alibaba-served-model`
condition and `isAlibabaServedQwenModel` are gone, and the alias `alibaba`
maps to `qwen` so `alibaba/...` ids on Vercel are judged by the same rule. A
Qwen-named model that runs on Cloudflare Workers AI (`@cf/qwen/...`) is
judged as Workers AI and stays allowed through the Cloudflare gateway.

DeepSeek, checked 2026-11-28 (BES-476): the DeepSeek platform dashboard has no
API training toggle (its settings are General, Account and Service
agreements only), and the Terms allow using inputs "to a minimal extent". So
there is nothing a user could switch off, and the refusal stays. The user
reads why in two places, in the same words (BES-476): on the API key card of
DeepSeek, Moonshot AI and Qwen, at the top of the open card
(`getGoogleDataKeyCardNote`), and in one notice over the Google services in
the connector picker (section 18.6).

Rules that go with the table:

- A chat is flagged as carrying Google data from the first Google part or tool
  result. A flagged chat is excluded from memory extraction, and sharing it
  needs an explicit opt-in that names the Google content.
- Tool results from Drive, Gmail and Calendar are saved as references only
  (id, title or subject, date). The model sees the body only in the turn that
  fetched it.
- Google tools ask before they run ("Allow once" or "Allow in this chat").
  Writes ask once only. "Always allow" exists only as a per-tool setting on
  the Connectors page for the tools of the own client (section
  17.7); no prompt offers it. There is no tool that sends mail.
- Copies of Google files live in the user's files with
  `external_source = 'google'` (`GOOGLE_EXTERNAL_SOURCES`, one value, as the
  pre-check says) and are labeled at attach time ("Saves a copy in your
  Besidka files"; section 12.10 on why the number of days is gone). They
  are kept out of MCP `list_files` and
  `read_file`, and a flagged chat is withheld or marked in `get_chat`.
- Save to Drive is per file and user-initiated, never automatic or bulk.

### 5.1 What is deleted, and when

When Google access ends, Besidka revokes the token at Google, deletes the
stored tokens, and deletes every file with `external_source` in
`GOOGLE_EXTERNAL_SOURCES` together with its R2 object, within 24 hours.
"Access ends" means:

- the user disconnects in Besidka (synchronous);
- a refresh returns `invalid_grant` (the connection becomes `needs_reauth`);
- the account is deleted;
- the hourly sweep finds either of the above that was missed.

A D1 Time Travel restore brings connections back; the post-restore runbook
has a "wipe Google tokens" step (2d) in `docs/d1-restore-reconciliation.md`.

### 5.2 Google tools: approvals, taint and references-only results

Built (child 4, 2026-11-22): the runtime rules every built-in Google tool
registers into. The first Google tools are the Drive tools of section 13;
the rules are proven with fake tool descriptors in `tests/unit/server/utils/tool-approval/google.spec.ts`
and with a fake registered tool through the chat route in
`tests/integration/api/chats-tool-approval-request.spec.ts` and
`chats-tool-approval-continuation.spec.ts`.

**Registering a tool.** A Google tool joins a send only through
`getGoogleSendTools` (`server/utils/tool-approval/google-send-tools.ts`),
the one place the chat route assembles Google tools, with entries built by
`buildGoogleApprovalEntry` (`server/utils/tool-approval/send.ts`):

- Nothing is offered unless tool approvals are active for the send
  (`canOfferGoogleTools`, `shared/utils/google-tool-approvals.ts`):
  `getGoogleSendTools` returns nothing and `buildGoogleApprovalEntry`
  throws, because without approvals no Google rule would run.
- The route removes every other tool named `google__` (any letter case)
  from the send (`withGoogleSendTools`), so no other tool source can slip a
  Google tool in.
- The exposed name must start with `google__` (`GOOGLE_TOOL_NAME_PREFIX`),
  matched in any letter case, or registration throws. The kind is `read`
  or `write`; any other kind is a write. A `google__` tool the send did not
  describe gets a fallback entry that is a Google write asking with Allow
  once only, never the native write entry, which runs without asking.
- The tool's `execute` only runs a call the policy cleared
  (`guardNativeWrites` covers Google reads too).
- Each tool caps its output at `GOOGLE_TOOL_OUTPUT_MAX_BYTES` (64 KiB of
  serialized JSON) and returns `{ references: [{ id, kind?, title?, link?,
  date? }], ...body }` (`GoogleToolOutput`).
- Pass the tool's chat grant hash from `readGoogleChatGrantHashes`
  (`server/utils/tool-approval/google.ts`).

**Rules** (`resolveToolApproval`, `server/utils/tool-approval/policy.ts`):

| Call | Decision | Options | What lifts it |
|---|---|---|---|
| Google tool set to Always allow whose call runs on the own client | Run, no prompt (rule 11, `grant: 'always'`, the step shows "Ran without asking (Always allowed)") | None | The user's per-tool setting, wins over once-only reads and taint; capped (section 17.7). "Runs on the own client" is the client the tool was built for in this send: always for an own-client tool, and for a picked-file Drive tool only when the entry's `googleClient` is `byo` (section 13.2) |
| Google read | Ask (`default`, rule 11) | Allow once, Allow in this chat | A Google chat grant with the same name and definition hash |
| Google write | Ask (`always-ask`, rule 11) | Allow once | Nothing: a chat grant and taint are ignored (only Always allow on an own-client tool lifts it) |
| Connector call while the send holds `google` taint | Ask (`google-egress`, rule 13) | Allow once, Allow in this chat | The tool's Google egress grant in this chat; the call then goes through the ordinary connector rules |
| Besidka tool that is not a plain read, while the send holds `google` taint | Ask (`untrusted-output`, rule 14) | Allow once | Nothing: its Allow mode, Always allow and chat grants are ignored (`create_file`, `add_project_text`, `add_project_note`, `update_project_instructions`, `branch_chat`, `share_artifact` and every other Besidka write) |
| Besidka read after `google` taint | Its existing rules | As before | As before |
| Native write after `google` taint | Ask (`untrusted-output`, rule 2) | Allow once | Nothing (artifact and document writes count `google` taint too, and Always allow for them in Chat tool permissions does not lift it, BES-556) |
| Memory write (`memory_write`, `memory_forget`) after `google` taint | Denied (`google-data`, rule 15), in every mode: no card, no Allow once, no Always allow, no "Ran without asking" marker; the model gets one short instruction that names the cause, says nothing was saved or removed, and says not to call `memory_write` or `memory_forget` again in this chat | None | Nothing: rule 12 (Always allow for `memory_write`) does not apply while the send holds `google` taint, and the denial comes before rule 2 |
| Run code (provider code execution) | Offered in a chat whose Google content is only Drive copies the user attached (BES-519). Not offered once a Google tool returned content in the chat (`chatHoldsGoogleToolContent`); withheld from the steps after such a Google tool is cleared to run in the same send (`googleToolContent` in the approval state), and so is a Besidka `read_file` or `get_artifact` that returns an item with `google_derived_at`. `drive_list_picked` and `drive_read_file` do not count | None | Nothing yet: a user setting for the tool-read case follows in BES-519 step 3 |

The final order inside `resolveToolApproval`: rule 0 (invalid, Blocked),
rule 11 (Google tools), rule 10 (consent gate), the native rules (1, 15, 12,
2, 5, 8; rule 12 is Always allow for `memory_write`, from `main`, see
`docs/memory-architecture.md`, section 3.21; rule 15 denies a memory write
while the send holds `google` taint and is checked before rule 12), rule 13
(Google egress), rule 14 (Besidka writes after Google content), then rules
6, 7, 2, 3, 5 and 9. Rule 15 was added after rule 14 so no number moved. A
memory write after `google` taint is refused by the policy itself, before
`execute`, so an Always allow never reaches a card or a marker. Two lines
stay behind it: the memory tools' own write guard (section 5.3), which
covers a send whose taint the policy cannot see, and a read of
`chats.google_data_at` in the write path of both tools, which refuses a
create, an append and a forget in a chat that already holds Google data. In
a chat that holds Google data at the start of the send the memory write
tools are not offered at all, and the Axiom attribute
`memoryTools.writesEnabled` is false whenever the Google guard blocks them.
One rare race stays: a memory card shown while the step's taint was still
clean, with a sibling Google read recorded in the same step, is not checked
again by rule 15 on the replay path. `execute` still refuses with a 403
through the two guards, so nothing is written, but the user sees a failed
memory step instead of a clean denial.

No Google prompt ever offers Always allow: it is set on the Connectors page,
and counts only for a call that the own client actually runs (section 17.7):
rule 11 checks the name and the entry's `googleClient` together, so a stored
Always allow of a picked-file Drive tool that runs on Besidka's client asks
as before (BES-486). Blocked still denies. The
egress prompt says "Content from Google in this chat may be sent to this
connector". Its Allow in this chat stores only the egress grant, never the
ordinary chat grant: an ungranted write can ask a second time, which keeps
a send or delete tool from running unprompted after one egress answer.

**Run code.** Code execution runs in the provider's own sandbox, inside the
provider's response, so no approval can stop one call. Anthropic documents
its sandbox as having no internet access; OpenAI and Google do not say
whether theirs has it, and Besidka never turns it on where the provider lets
it choose. The files it writes get the derived mark
(`persistContainerFiles` with `googleDerived`, section 5.3). Since BES-519
(owner decision of 2026-11-30) the rule depends on where the Google content
came from:

- Drive copies the user attached (the Picker, a pasted link, the file
  manager's Drive tab: `files.external_source = 'google'`) are the user's own
  choice of input. Run code is offered as in any chat, on every provider that
  may receive Google data (the send has already passed the data guard,
  `assertGoogleDataRecipient`, before it uploads a file to the sandbox), and
  the copies attached to that message (and no other) go to the sandbox like
  any attachment of that message: an upload at Anthropic and OpenAI, inline at
  Google (`docs/chats/code-execution.md`). Everything else keyed on the chat flag
  and on `google` taint stays: web search, URL tools, Brave and Exa
  withheld, memory writes denied, connector egress asks, Besidka writes ask,
  TypeSafe AI skipped, shares, MCP and the derived marks.
- Once a Google tool returned content in the chat, Run code is not offered
  (`withholdCodeExecutionForGoogleToolContent` over
  `chatHoldsGoogleToolContent`: a stored static `tool-google__*` result with
  content whose tool `googleToolWithholdsRunCode`; Gmail, Drive search,
  read found file and list folder, Calendar reads). `drive_list_picked` and
  `drive_read_file` do not count: they only name and read the copies the
  user picked in Besidka, in this chat or another (the `drive.file` copies,
  reachable from any chat by id). A marked artifact or document
  (`holdsMarkedOrigin`) does not count either: it may come from attached
  copies, and a stored tool read keeps its own tool part, which the check
  finds. The check reads the chat's messages and, on a resume, the paused
  reply. Known residual: Google tool content that left no stored part (a
  send killed before its reply was stored, a deleted message whose later
  replies quote it, a marked file from another chat attached here) no
  longer keeps Run code off; a branch copies the parts, so it is covered. A
  Drive save of a Google-derived file (`taintsRun`) taints the send but
  brings no content back, so it keeps Run code. A Besidka read of a file or
  artifact marked as made from Google content (`besidka__read_file` or
  `besidka__get_artifact` that returns an item with `google_derived_at`; the
  handlers take `googleContent`, and a send that holds Google data reads with
  it allowed) sets `googleToolContent` once the handler knows the item it
  returned: `readMcpFile` and `getMcpArtifact` call `onGoogleDerivedRead`,
  which `buildBesidkaChatTools` hands them from the chat route
  (`recordGoogleToolContent`), because the mark is on the item and the
  approval decision runs before the call. `list_files`, `list_artifacts`,
  a read of a Drive copy (`external_source = 'google'`, the user's own picked
  file), other Besidka reads (`get_chat` replaces a flagged chat's text with a
  notice), Besidka writes and attached files with `google_derived_at` do not.
  Besidka tools never read the current chat, so the item comes from another
  chat. The flag lives in the send's approval state: a new tool round
  (`createToolRoundApprovalState`) rebuilds it from stored `google__` results
  only, so a Besidka read does not carry into the next round. On direct Anthropic
  this cannot take Run code out of the rest of that send (the declarations
  stay); there it only keeps the flag for a pause.
  A user setting for this case follows in BES-519 step 3; until then nothing
  lifts it.
- Within one send, a Google tool of that kind that is cleared to run sets
  `googleToolContent` in the approval state (`recordRun`; also the replay of
  an approved call on resume, and `createToolRoundApprovalState` for a new
  round), and the step guard (`withProviderToolEgressGuard`) removes Run code
  from every later step. The flag is serialized with a paused turn; a record
  from before it reads it from its `google` taint, so it fails closed.
- Direct Anthropic keeps every tool declaration (Anthropic rejects tool
  history without them), so the step guard cannot remove Run code there. In
  a chat that holds Google data and declares Run code on direct Anthropic,
  `getGoogleSendTools` therefore offers only the Google tools that return no
  content, `drive_list_picked` and `drive_read_file` (`withoutRunCodeReads`;
  Gmail, Calendar and the own-client Drive reads are not offered, logged as
  `googleTools: 'run-code-reads-withheld'`, with no withheld note: the
  `provider_tool_not_removable` text asks for a Google file the chat already
  holds), so no such Google read can feed a code run in the same send. The
  branch applies only when Run code itself is declared (`declaresRunCode`),
  not for another provider tool such as web search. Revert: drop the
  `providerToolsStayCallable && holdsGoogleData && runCodeDeclared` branch
  in `getGoogleSendTools`. The composer's "+" menu still lists those reads as
  available in that case.

**Taint and the chat flag.** A Google call that runs records `google` taint
and the `google` read source as a tool read, so web search, URL tools and
Brave and Exa are withheld for the rest of the turn and memory writes lock.
The persist step sets `chats.google_data_at` (`markChatGoogleData`) the
first time a reply holds a Google result: a static `tool-google__*` part
with an output; a failed or model-invented `google__` call does not count.
The flag is never cleared. `chatHoldsGoogleData` reads three things: the
flag, a `tool-google__*` result in the stored parts (a chat from before the
flag), and the `holdsMarkedOrigin` extra of the chat query (a marked artifact
or document that names the chat as its origin, see section 5.3). It does not
read file parts: a Google copy or a marked file attached to a message is
found by `resolveSendGoogleContent` at send start, which flags the chat
before the guard runs. It is the one function every send, branch and later
data guard asks. A send in a flagged
chat starts with `google` taint and the Google tool read
(`presetApprovalTaint`), so the egress ask, rule 14 and the web search
hold-back survive deleting the message that held the Google part. A branch
copies the flag (`branchGoogleDataAt` in `server/utils/chats/branch.ts`,
used by the branch route, the MCP and Besidka `branch_chat` tool through
`branchChat`, and the shared-chat branch route), because a branch strips
tool parts. A `{ continue }` round restores `google` taint and the tool
read from the reply's own parts (`createToolRoundApprovalState`,
`server/utils/tool-approval/round-state.ts`).

**Records from another deploy.** A turn record with a taint kind this
version does not know reads it as `google`, the strictest kind. A pending
record with an unknown family loads with family null and the replay denies
that call (`invalid-input`). An unknown reason reads as `default` and the
answer applies to that one call only: its remember options become Allow
once, so no grant is stored.

**Grants** (no D1 change):

| Grant | Where | Key | Value |
|---|---|---|---|
| Google read, Allow in this chat | `besidka_chat_settings.alwaysAllowTools` | The exposed `google__` name | Definition hash |
| Google egress, Allow in this chat | The connector's `connector_chat_settings.alwaysAllowTools` | `google-egress:<exposed connector tool name>` | Definition hash |

The approval card shows the grant as the same short primary button "Allow in
this chat" for every tool (BES-462); "Always allow" is the quieter
`btn-soft`. What a Google read grant covers is the button's `aria-label` and
its `title` (hover), "Allow in this chat: reading events on your Google
Calendar": the `GOOGLE_TOOL_CHAT_GRANT_LABELS` sentence without its leading
"Allow " and trailing " in this chat", behind the visible label so the label
is a prefix of the accessible name (WCAG 2.5.3), and the whole sentence when
an entry does not have that shape. The card's title line says the rest, so
the label stays on one line at 360px. The sentences in the tool tables below
are the `GOOGLE_TOOL_CHAT_GRANT_LABELS` strings those names derive from.

The chat panel lists both under Approvals (`listChatToolApprovalGrants`):
a Google read grant as "Google · Allowed in this chat", an egress grant as
the connector tool with "May receive Google content in this chat". Reset
clears both, and they are deleted with the chat. There is no per-row
revoke for chat grants, as for every other chat grant.

**Caps.** Google calls count against the built-in calls per turn
(`TOOL_APPROVAL_BUILT_IN_CALLS_PER_TURN`, shared with Besidka tools) in the
send and on replay.

**References only.** `redactGoogleToolPartsForPersistence` runs in the
persistence chain of the chat route at every persist, pause and end: a
Google result keeps only its sanitized references, `bodyRemoved: true` and
a short `note` for the model ("kept only for the reply that fetched it");
an error keeps one fixed sentence. The part count, type, state and tool
call id stay, so a resumed reply never shrinks and the flag scan still
finds the call. For a turn paused for approval, the bodies live only in KV
and the continuation gives them back to the model (`stashedResults` in
`buildResumedAssistantMessages`); the stored parts stay references.

What is NOT redacted, and why: a Google tool's input stays in the stored
part. A write's input (a draft, an event title and description) is content
the user and the model composed, not data fetched from Google, and the
approval step shows it to the user. It may still quote Google content the
model read earlier; the data guard child decides what leaves the chat.
Assistant text that summarizes a Google result is not redacted either.

| KV key | Holds | TTL | Deleted by |
|---|---|---|---|
| `google-drive-create:<digest>`, `<digest>` = base64url SHA-256 of `drive-create`, the user id and the approval id (or the execution id of an Always allow run) | The Drive file id that `files.generateIds` returned for one approved create of a folder or a plain text file (sections 19.4 and 19.12; a Doc or a Sheet takes no id and writes no such key), so a second run of the same approval sends the same id | 24 hours | Expiry only |
| `tool-approval:result:<id>`, `<id>` = base64url SHA-256 of message public id and tool call id | One Google result body or error text of a paused turn (also one Brave or Exa output of a paused or multi-round reply, `transient-results.ts`), with user, chat and message ids checked on read | 24 hours | A finished continuation (`deleteResumedTurn`), a new user message, chat deletion and account purge, through the `resultIds` list of the per-chat index `tool-approval:chat:<chatPublicId>` |

The stash is written by `recordToolApprovalPause` with the pause records,
and every id of one pause (pending, turn and result ids) goes into the
per-chat index in ONE write, because KV takes about one write a second per
key. Result ids have their own bounded list (`resultIds`, 200), so stashed
bodies never push pending approvals out of the index. The stash runs only
when a pending record was written, so a pause nobody can answer leaves no
body behind. A body over 64 KiB is stored as its references with a note
that it was too large and the user should narrow the request; a missing,
foreign or unreadable record gives the model the references with a note
that the content could not be kept. The continuation never fails over a
stash.

**Residual gaps** (for the tool children; section 5.3 closed the memory,
share, MCP, web search and model-recipient gaps):

- Google content still leaves through artifact and document writes the
  user approves, an artifact public link, and the user's own copy actions
  (branch, copy, export), all inside the user's control.
- Code execution on direct Anthropic routes within the send of a Google
  read: closed for flagged chats by not offering content reads next to Run
  code (see Run code above); a reply that called Run code before the chat
  came to hold Google data still keeps its declaration on a resume.
- Deleting or regenerating the message that holds a Google read turns Run
  code back on (`chatHoldsGoogleToolContent` reads the stored parts), while
  the sticky chat flag still withholds web search, memory writes, connector
  egress and the rest. A stored Besidka read that returned marked content
  from another chat keeps Run code off only for the rest of its own send.
- Each manual Refresh of an unchanged Google file whose Office export always
  falls back (for example a Doc over Google's 10 MB export limit) makes one
  export call: the copy is a text copy, so `refreshOne` sees an Office
  upgrade to try every time.
- A user with more than 200 chats, or an id the index lost to its bound or
  a write race, keeps a stashed body until the 24 hour TTL.
- A pending record with an unknown access or remember option still reads
  as expired.

### 5.3 Data guard

Built (child 3, 2026-11-22). Once a chat holds Google data
(`chatHoldsGoogleData`: the sticky `chats.google_data_at`, a Google
result in the stored parts of a chat from before the flag, or a marked
artifact or document whose origin is the chat; attached files are read by
`resolveSendGoogleContent`, not by this function), its content
reaches only recipients the pre-check's allow-list accepts, and never leaves
through a side door. The guard runs on the flag and is proven with specs that
set it; the Drive tools (section 13) are the first tools that set it.

**The module.** `server/utils/google/data-guard.ts` wraps
`shared/utils/google-data-recipient.ts`, which wraps the table in
`shared/utils/google-data-policy.ts` (no copy of it). A recipient is a
direct provider and model, or a gateway and a model id. The gateway's
upstream comes from the model id: `@cf/` and `@hf/` are Workers AI,
`vendor/model` names the vendor through the alias map, anything else is
unknown and refused. Unknown, unverifiable or refused means no.

| Condition | How it is established |
|---|---|
| `gemini-paid-tier-confirmed` | `keys.paid_tier_confirmed_at` of the user's Gemini key, set by the user with the pre-check's sentence "This key is on a Google Cloud project with billing enabled". Read from D1 only for a direct Gemini model in a flagged chat. Never carried onto a gateway route: a gateway model has no Gemini key to confirm, so Gemini through a gateway is refused |
| `zero-data-retention` | Sent by Besidka on every gateway call of a flagged chat, and on no other gateway call (`planGoogleSendTools` in `server/utils/tool-approval/google-send-tools.ts` decides the candidates and the safeguards together: on a gateway, Google tools are candidates only when the chat already holds Google data, so a candidate never exists on a gateway call without the safeguards, and an ordinary gateway chat of a connected user sends the request options it always did; on a direct provider candidates need no safeguards; the candidates come from `buildGoogleSendToolCandidates`: the Drive tools for a user with an active Besidka-client connection that holds `drive.file`, the Gmail and Drive search tools of section 14 and the Calendar tools of section 15 for a user who passes the own-client gate (BES-478) with an active `byo` connection): Vercel `providerOptions.gateway.zeroDataRetention: true`, OpenRouter chat setting `provider: { zdr: true }` (the field confirmed in the installed `@openrouter/ai-sdk-provider` types, which the pre-check left to confirm). The condition counts as met only on that path (`gatewaySafeguardsSent`) |
| `payload-logging-disabled` | Sent on the same calls: the header `cf-aig-collect-log-payload: false` on the Cloudflare client |

**Enforcement points.**

| Call site | What is checked | What the user sees |
|---|---|---|
| Send start: Google content in the request (`resolveSendGoogleContent`) | Before the guard, the send looks up the files of every file part (a Google copy, `external_source` in `GOOGLE_EXTERNAL_SOURCES`, or a marked file; this is the only path that reads file parts, `chatHoldsGoogleData` does not) and every attached or referenced artifact (marked). Any hit flags the chat (`flagChatGoogleData`, not best effort) and the guard below runs on it; content new in this message also clears the share opt-in | The guard's answer below |
| Send start: marked origin (`holdsMarkedOrigin`) | A send killed after a marked artifact or document was written, before its reply was stored, leaves the row in a chat with no flag and no `data-artifact` part. The chat query of the send route and of deep research carries one extra (`chatMarkedOriginExtras`: two `exists` subqueries over `idx_artifacts_origin_chat` and `idx_documents_chat`), so a chat without such rows costs no query and no round trip. A hit counts as Google data, flags the chat (`flagChatGoogleData`, not best effort) and the guard runs on it, so a refused model never sees the artifact context or the document titles | The guard's answer below |
| Google data enters a send (`withGoogleDataFlag`, `server/utils/google/send-flag.ts`) | Every function tool of a send under tool approvals is wrapped (inside the cleared-call guard, so continuation replays too). A Google tool flags the chat right after its result exists, and not because of its own failure; the send is Google-derived from the approval of a Google call on, though, so any other tool flags before it runs once that happened (also after a failed Google call, which keeps taint), so a marked write never lands in an unflagged chat, and again after it returned if taint appeared while it ran. The write is `markChatGoogleData` with `failClosed`: one awaited `update chats set google_data_at ... where google_data_at is null` per send (`createGoogleDataFlagger`, shared by parallel callers, skipped when the chat is flagged). If it fails the tool call fails and its result is dropped. The persist step flags a Google-derived send too (flagged chat, or taint from a Google call) when the reply holds a flag trigger (`holdsStickyGoogleFlagTrigger`: a Google result that returned content, a file part or a code run), before generated images and container files are stored, so a stopped reply carries the flag; a reply with only failed or empty Google calls and no such part does not set it. A failed write fails the persist | A tool error, or the usual save error |
| Chat send, `{ continue }` rounds and approval continuations (`server/api/v1/chats/[slug]/index.post.ts`, every request kind takes the same path) | `assertGoogleDataRecipient` right after the provider or gateway is resolved, before any search, TypeSafe AI call, user message persist or model call; this covers every step of the tool loop and the search answer continuation, which reuse the same model | A 403 shown through the chat error: "This model cannot be used in a chat with Google data.", the reason and the fix (pick an allowed model, or confirm the Gemini paid tier). On a continuation the paused reply keeps the model of its pending record, so the message says the reply cannot continue and the fix is a new message on an allowed model |
| Model switch mid-chat | The same check, on the model of each send | The same error; the picker already marks the model |
| Models that search the web by themselves | `decideGoogleDataRecipient` refuses a model id that searches on its own whatever tools the send declares, with the reason `searches-by-itself`, before the provider or gateway rule: `:online` as a suffix, also next to other suffixes (OpenRouter's web plugin on any model), `openrouter/fusion` and `openrouter/fusion-flash` (their models search by themselves), `-search-preview` or `-search-api` in the id (OpenAI's search models, also through a gateway) and `sonar` as a word of the id (Perplexity: `sonar`, `perplexity/sonar-pro`, `sonar-reasoning-pro`; `claude-sonnet` is left alone). The catalogs have no flag for this (`supportsWebSearch` only says a search tool can be switched on, and a flagged chat removes those tools), so `SELF_SEARCHING_MODEL_PATTERNS` in `shared/utils/google-data-recipient.ts` is the check, tested per pattern. Not covered: a self-searching model under another name, a provider that turns search on by a request flag the catalog does not show, and a search backend a gateway adds behind a model id without one of these markers | The picker marks the model ("This model searches the web by itself, so your Google data could reach a search service."), and a send is refused with the fix "Pick the same model without its online or search variant, or a model from Anthropic, OpenAI or xAI that does not search by itself, or start a new chat." |
| Gateway sends | `useGateway(..., { googleDataSafeguards: plan.gatewaySafeguards })`: true exactly in a flagged chat, false otherwise, so a user who only turned on `google.drive` or connected Drive keeps the request options of before | Nothing; the gateway applies its own setting. A Vercel 403 or `zdr_not_attested` on such a call becomes a Google-specific chat error in the stream (`googleSafeguardGatewayErrorOverride`: Hobby teams cannot request zero data retention, or the upstream key is not ZDR-attested). Title, the artifact bridge and deep research never send the safeguards on a gateway call (title skips gateways in a flagged chat; the bridge and research use direct keys only), so they cannot receive that error |
| Google tools (`getGoogleSendTools`) | No candidate unless tool approvals and `google.drive` are active, and on a gateway only when the chat already holds Google data; with a candidate, no tool when the send would register no other function tool either (`toolCallingAllowed` of the send route, the predicate that already gates memory, Besidka and connector tools: false for a model without tool calling, a forced tool choice, exclusive native web search or image generation; logged as `googleTools: 'tool-calling-off'`); no tool when the chat holds no Google data yet and the send declares a provider-run tool that stays callable after a Google read (direct Anthropic with any provider tool, whose route keeps every declaration; `hasUnremovableProviderTool`; Qwen is no longer covered, it may not receive Google data at all); then `mayReceiveGoogleData` (the guard with the plan's gateway condition, and the Gemini key read only for a direct Gemini model), because a Google result would reach the model in the next step of the same send | No Google tool is offered; the "+" menu says in one sentence where the Drive tools work (section 13.2) |
| Title (`title.patch.ts`) | A refused direct provider, or any gateway, when `chatHoldsGoogleData` (flag, or a Google result in the loaded first message) | The fallback title built from the first message (or, with no text in it, from its attached skill), with no model call. For an allowed provider too, a title made from an attached skill never gets the file names, because `chats.title` is returned by `list_chats` and by a share |
| Deep research (`chats/[slug]/research/index.post.ts`) | `chatHoldsGoogleData` over the loaded messages plus the send-start lookup of the new message; the research provider, before the user message is stored | The same 403 |
| Artifact LLM bridge (`artifacts/[id]/complete.post.ts`) | The bridge model, when the artifact carries the derived mark (`artifacts.google_derived_at`), so a deleted origin chat changes nothing | The same 403, before the key and caps are used |
| Derived mark on writes | Every artifact, document and file written in a send whose chat is flagged or whose approval state holds `google` taint gets `google_derived_at`: artifact create and update (native and Besidka tools), `create_document` (the document row, copied to its file at finalize), `create_file`, generated images and code execution files. Connector images are not marked (connector data) | Nothing |
| Documents with images (`resolveOwnedImageFiles`, `loadDocumentImageAssets`) | A Google copy or a marked file is refused as an image (reported as a missing id) unless the document is Google-derived: the chat tool allows it only in a flagged or tainted send, where the document is marked through the send; MCP `create_document` never allows it; the render route allows it only for a document that carries the mark, so a document made outside such a send cannot launder a marked image into an unmarked file | A tool error naming the unknown image id, or `asset_invalid` at render |
| Reading a marked item later | MCP: `list_files`, `list_artifacts` leave marked items out and `read_file`, `get_artifact`, `update_artifact` (so an edit probe and a write alike), `share_artifact` and `rename_file` answer 404 (`403` withheld notice for the Besidka tools of a send without Google data); delete, revoke and the list of shares stay open, because the owner must be able to remove their own marked item or link and they return no content. Besidka chat tools in a send without Google data or taint: listed items are left out and a direct read answers 403 with "This item holds content from Google and is not available in this chat" (withheld, see Decisions). In a flagged or tainted send the read is allowed, because that send's recipient already passed the guard. Attached at send start: flags the chat first (row 1) | The withheld notice, or not found over MCP |
| Project-level spread and free text outside the chat | In a flagged or tainted send `add_project_text`, `add_project_note`, `update_project_instructions`, `update_project_knowledge_item`, `share_artifact`, and the free-text writers `create_project` and `update_project` (the name goes into the system prompt of every chat in the project), `update_chat` (the title is listed by `search_chats`), `rename_file`, `update_settings` (`favoriteModels` takes free strings that `get_settings` reads back in every chat) and `send_feedback` (the text reaches a person, the owner, with its own refusal line) are blocked before the send (`withoutGoogleSpreadingTools`, `GOOGLE_SPREADING_BESIDKA_TOOLS`, which also holds the tools that add, import or rename a skill; `update_skill` stays offered with its own card, see `docs/skills.md`, section 11) and refused if called after taint appears mid-send, on a continuation replay too (the check sits in the tool handler). The other chat-exposed writers take ids, booleans or enums only (`move_chats_to_project`, the delete and revoke tools) or are marked or flagged themselves (`create_file`, `branch_chat`) | The tools are not offered, or a 403 tool error |
| Artifact public links | A marked artifact cannot get a public link (409, `ARTIFACT_SHARE_GOOGLE_DATA_CODE`), and an existing link to an artifact marked later resolves as not found. `artifact_shares` has no opt-in column, so refusing replaced the chat-share-style opt-in | The share action fails with the reason |
| Web search, Brave, Exa | Every web search tool is removed from the send in a flagged chat (`withoutWebSearchForGoogleData`), whatever the tool approvals setting; the Brave and Exa keys are never read | The search tools are not offered; the reply has no search |
| TypeSafe AI roles on the send path | Auto web search, skill selection, past-chat pre-retrieval and the rerank resolver are skipped in a flagged chat; in the send that first brings Google data, the rerank resolver stops once `google` taint appears (`withGoogleTaintRerankStop`); the share personal-data check skips its TypeSafe AI call | Auto web search keeps the chosen tools (minus search); the share check shows the generic reminder |
| Connectors with tool approvals off | A flagged chat offers no connector unless tool approvals are active (`mayOfferConnectorsWithGoogleData`), because only the Google egress ask (rule 13) keeps Google content from a user-added MCP server, and it needs approvals | Connectors are not offered in that chat |
| Flag write with the reply | The assistant message that brings the first Google result and the flag (with the share opt-in cleared) are one `db.batch` (`buildGoogleContentPersistStatements`); if the batch fails the reply is not persisted | The usual save error |
| Flag repair | A send that finds a Google result in the stored parts while `google_data_at` is null sets the flag | Nothing |
| What sets the sticky flag | A Google tool result that returned data (a static `tool-google__*` part with an output, for a tool that returns Google content), a marked write, or a marked file or code run at the persist step (`holdsStickyGoogleFlagTrigger`). A Google call that only failed (an approved read of a bogus id, a Drive error) or an empty Drive list (`emptyListHoldsNoContent`, 13.2) keeps the transient taint for the rest of the send, so the send stays guarded, but never sets the flag by itself; a later tool of the same send that flags after it ran (an artifact or document write) still does, because the send is tainted. A Google tool that returns no Google content (`GOOGLE_TOOL_PROPERTIES`, today the Drive save) taints nothing and flags nothing unless the file it saves carries the derived mark (`google_derived_at`; a Drive copy is refused by the save) | Nothing |
| Memory | Flagged chats leave the extraction sweep, the backfill queue, project memory refresh and settle, the extract-now path (checked before and after the model call), the guarded entry insert, and the `search_chats` and `read_chat` tools of other chats; `memory_write` and `memory_forget` are not offered inside a flagged chat, and a send that was not flagged when its tools were registered re-checks at call time (`allowsWrite` is a function that reads the flag and the send's `google` taint again, BES-467), so Google data that arrives mid-send refuses a later write or forget with a fixed 403 sentence | Memory stays as it was; the chat is never cited |
| Shares | `POST /share` needs `includeGoogleContent: true` for a flagged chat (409 otherwise) and stores it as `chat_shares.google_opt_in_at`, recorded in the wide event as `googleDataGuard.shareOptIn`; a share of a flagged chat is visible only while that column is set (`isShareVisibleForGoogleData`, read with the share in one query in `resolveActiveShareBySlug`, and by the tokened file route). Every write that brings new Google content clears it in the same batch, so the link pauses until the owner opts in again. `indexable` is forced off for a flagged chat (on the stored row, the owner and shared reads, and the dialog). Google copies get no `chat_share_files` grant | The share dialog names the Google items (reference titles and Google or marked file names, at most 20), asks "Share the Google content in this chat", says when a link is paused, disables the indexing toggle, and Generate waits for the box |
| MCP and Besidka tools | `get_chat` replaces every message text with a fixed notice when `chatHoldsGoogleData` (flag, or a Google result in the loaded messages); `list_chats` treats a content match in a flagged chat as no match (only a title match lists it); `list_files`, `read_file` and the `get_chat` context files never include a Google copy or a marked file (`fileHoldsNoGoogleContent`); `list_artifacts` and `get_artifact` hide marked artifacts. The tool descriptions say so (MCP 5.4.1) | The withheld notice in place of the text; the items are not found |
| Project knowledge | Linking a Google copy or a marked file answers 400; knowledge screening and the sweep only ever see linked files, so neither reaches TypeSafe AI with one | "A file with Google content cannot be added to project knowledge" |
| Model picker | The same allow-list on the client (`useGoogleDataRecipientReason`), with the Gemini paid-tier state from the keys summary. The send route writes a transient `data-google-data` chunk at the start of a send in a flagged chat and after the first step with a Google result, so the picker updates without a reload | "Not for Google data" on each refused model, the reason as its tooltip and screen-reader text, and the row cannot be picked |
| Chat context panel | The chat page records the flag (`useChatGoogleData`) | "This chat holds content from Google, so only models on the Google data list can answer here. Memory and TypeSafe AI skip this chat, web search is off for new messages, and a share link needs your confirmation." |

**Decisions.**

- Native web search in a flagged chat is withheld too, not only Brave and
  Exa: a query the model writes can carry Google content to a search
  engine, and Vercel's gateway search is Perplexity, a third party outside
  the table. This also closes the gap of section 5.2 where a chat flagged
  earlier kept web search with approvals off.
- Every TypeSafe AI role of the send path and the share check is skipped in
  a flagged chat, including the ones that read only knowledge or search
  results, as the pre-check says ("TypeSafe AI checks ... are skipped in
  flagged chats"). `add_memory`, `update_memory` and `create_skill` are
  `chat.excluded`, so a chat never offers them.
- Chat search and the FTS index keep flagged chats: the pre-check says
  nothing about them, and the search runs inside Besidka for the owner. The
  model-facing tools that copy another chat into a send exclude them.
- `get_chat` withholds the whole transcript rather than cutting at the flag
  time, because the flag is chat-wide and a branch copies it.
- The share opt-in is stored (`chat_shares.google_opt_in_at`) and cleared
  by every write that brings new Google content, so an opt-in covers only
  the Google content the owner saw named in the dialog. The tokened file
  route (`hasShareTokenFileAccess`) applies the same pause. A legacy chat
  flagged only by a parts scan gets `google_data_at` on its next send (flag
  repair).
- A marked item read inside the tool loop of a send without Google data is
  withheld, not asked about and then flagged as the coordinator's plan
  described: approvals are decided before a tool runs and cannot see which
  item the call will return, and a prompt-injected read would otherwise
  flag a chat permanently. Attaching the item, which the user does, flags
  the chat before the guard instead.
- Files made in a flagged chat keep their share grants when the owner opted
  in: the opt-in covers replies that repeat Google content, and these files
  are such replies. Google copies stay ungranted.
- Names-only rendering of Google items in the shared view is built by the
  Picker child (section 12.7): the `data-drive-file` part reaches a share as a
  name, and the Google copy itself stays without a grant.
- The Gemini paid-tier confirmation is cleared when the Gemini key is
  replaced, because a new key can sit on another project.

**Open after this child.**

- A Besidka read of a marked item from another chat, in a send that already
  holds Google data, does not clear the share opt-in or add the item to the
  names the share dialog lists; only a Google tool result does. Acceptable
  for now: the owner opted in to sharing Google content in that chat, the
  item stays out of MCP and other chats. Still open after the Drive tools
  (section 13): they read only the user's own Drive copies, through their own
  Google result, which flags the chat and keeps references, so they do not
  make a Besidka read of a marked item more common and did not add the
  recording of an allowed marked read.
- CLOSED by not offering the tools (13.2, built option (b)): provider-run
  tools that cannot be removed between the steps of a send. Direct Anthropic
  keeps every declaration (Anthropic rejects tool history without them, so
  the step guard is skipped there), so a search or a code run could follow a Drive
  read in the same send, with the file's text in the query and nobody asked
  (a read under a chat grant does not pause). A send that declares such a
  tool and whose chat holds no Google data registers no Google tool
  (`hasUnremovableProviderTool` in `getGoogleSendTools`). In a chat that
  holds Google data the send withholds search and URL fetch before its first
  step, and code execution once a Google tool returned content (since
  BES-519 an attached copy alone keeps it; then the send offers no Google
  content read with it, see Run code in 5.2), so a Google tool and a search tool are never
  callable in the same call; a route test shows both directions on direct
  Anthropic (`chats-tool-approval-request.spec.ts`). Why not option (a), a
  Google read ending the model call so that the answer continues with
  withheld tools: the round continuation on Anthropic keeps a tool's
  declaration whenever the stored history already called it, so it cannot
  guarantee the tool is gone. A provider tool the stored history of the
  same reply already called stays declared on Anthropic in that continuation,
  so the gap is limited to a reply that called such a tool before the chat
  came to hold Google data (a flagged chat declares none from its first step,
  and an unflagged one gets no Google tool while it declares one); it is not
  widened here. Native web
  search tools of other providers are removed per step by the step guard
  (`withProviderToolEgressGuard`), as before.
- Deep research runs the provider's own agent, which searches the web with
  queries it writes from the conversation. The guard checks the research
  provider, but those searches leave the allow-list's scope. Acceptable
  until the custom research track (Phase 4) replaces the provider agent with
  Besidka's own search loop, where the web search skip applies.
- Rows written before the migration carry no mark. Acceptable: no Google
  tool or Google copy existed in production before this child, so no
  Google-derived row can predate the column.
- A 403 at send start (a Google copy sent to a refused model) flags the chat
  but writes no `data-google-data` chunk, so the picker updates on the next
  load. Acceptable: the server refuses every later send on that model with
  the same reason; the Picker child marks the chat on the client when the
  copy is attached.
- The user can still download a marked artifact or document, copy its
  text, or paste Google content into another chat: the mark follows stored
  items, not what the user retypes.
- Project knowledge text extracted on the client from a Google copy before
  this child cannot be told apart from other text.
- The marked-origin backstop covers artifacts and documents, the two kinds
  the model reads back by origin chat. A marked file (a generated image, a
  container file, a `create_file` result) has no origin chat: a send killed
  after it was written leaves a row that is reached only by id, hidden over
  MCP and withheld from the Besidka tools of a send without Google data, or
  through a file part of a stored message, which flags the chat at send start.
  Files from provider code execution are marked when the stream saves them
  and the chat is flagged at the persist step, so a send killed in between can
  leave an unflagged chat with a marked file nobody references.
- A flag write that fails at the persist step fails the persist, so the user
  sees the save error and retries; the tool-level write has already failed
  the call that would have brought the data in.

## 6. Runbook: bring your own client

For a user who has the own-client flags (BES-478), in a Google Cloud project
of the user's own (never `chernenko-chat`, which carries Besidka's sign-in
and the Picker). The client id and secret are pasted into the app and never
into chat, files, tickets or a terminal.

Before you start: your Besidka email is verified, the owner gave you the
flags (a grant, a role or the rollout in the admin area), and you turned on
"Google Drive" and "Your own Google client" under Labs. Without all of that
the card does not appear and every bring-your-own route answers 404.

1. **Project.** Recommended: create a project in Personal mode through
   https://console.cloud.google.com/auth/overview/personal (Google's help
   page: https://support.google.com/cloud/answer/15544987). Google states that
   Personal mode apps do not require OAuth app verification, are not subject
   to the OAuth user cap or the 7-day test user token expiration, and do not
   display the unverified app screen, and that only the Google account that
   created the app can sign in or authorize scopes; the user type cannot be
   changed afterwards. For a client that a few people you know also use,
   create an External project instead (step 2). In either case create a new
   project (or pick one you own). Under APIs and services, Library, enable the APIs for what
   you will tick: Google Drive API, Gmail API, Google Calendar API, and for
   edits in place (sections 23 and 24) the Google Docs API and the Google
   Sheets API. The
   OpenID and email scopes need no API.
2. **Consent screen** (Google Auth Platform, Branding and Audience). User
   type External (a personal Google account cannot pick Internal). App name
   that shows both you and Besidka, for example "<your name>'s client for
   Besidka", never a name that suggests Google or Besidka itself made it.
   Support and developer email: yours. Homepage `https://besidka.com`, privacy policy
   `https://besidka.com/privacy-policy` and terms of service
   `https://besidka.com/terms-of-use` (the guide on the card shows the
   address of the host you are on). Then **Publish app**
   so the status is "In production": in "Testing" Google expires refresh
   tokens after seven days, and every expiry ends the connection. Leave the
   app unverified; it is for your personal use, and Google shows its
   "unverified app" screen, which you accept for your own account.
3. **Scopes** (Data access). Add `openid`, `.../auth/userinfo.email` and
   only the scopes of what you will tick in Besidka:
   `.../auth/drive.readonly`, `.../auth/gmail.readonly`,
   `.../auth/gmail.compose`, and for Google Calendar the two scopes
   `.../auth/calendar.events.owned` and `.../auth/calendar.events.freebusy`
   (add both: the tools need each). The Gmail and full Drive scopes are
   restricted; that is why this client stays yours and never serves other
   users: Besidka asks you to confirm that the project is yours, that only
   you (and at most a few people you know) use it, and that you accepted
   Google's API terms. If an earlier connection holds the old broad
   `.../auth/calendar.events` scope, Besidka no longer asks for it and does
   not use it; the grant stays at Google until you Disconnect, which revokes
   the whole grant.
4. **Client** (Clients, Create client). Type "Web application". Authorized
   redirect URIs: copy the exact URI the Besidka card shows (it is built
   from the address you opened the page on, path
   `/api/v1/google/byo/callback`). Add one per host you use:
   `http://localhost:3000/api/v1/google/byo/callback`,
   `https://pr-<n>-besidka.chernenko.workers.dev/api/v1/google/byo/callback`,
   `https://preview-besidka.chernenko.workers.dev/api/v1/google/byo/callback`,
   `https://besidka.com/api/v1/google/byo/callback`. (The owner's own client has
   the production and the long-lived preview URIs since 2026-11-28.) No
   JavaScript origins are needed. Create, then copy the client id and the client secret from
   the dialog (Google shows the secret in full only there).
5. **Paste in Besidka.** API Keys, Google tab, "Your own Google OAuth
   client": paste the client id and the secret, Save client. The card then
   says only that a client is saved; it never shows either value again.
   Besidka refuses its own sign-in or Drive client here.
6. **Connect.** Tick what Besidka may request (nothing is ticked for you)
   and press Connect. On Google's screens pick your account, accept the
   unverified-app warning and leave every box you want granted ticked.
   Back in Besidka the card lists what Google granted; "Google granted only
   part of the access" means you unticked something, and only the granted
   part is stored.
7. **Change what is granted.** To add access while connected, tick the
   new boxes under "Add access" and press Add access; what Google granted
   before is kept. To remove access, Disconnect (which revokes the whole
   grant), then Connect again with fewer boxes.
8. **Rotate the secret.** In the console add a new secret to the same
   client, paste the client id and the new secret in Besidka and save (the
   connection stays, its refresh token belongs to the client, not to the
   secret), then delete the old secret in the console. Saving a different
   client id ends the connection made with the old client first.
9. **Remove.** Delete client on the card (it disconnects first: revokes the
   grant at Google, clears the tokens, then deletes the stored id and
   secret), then delete the client or the project in the console. Check
   myaccount.google.com/connections that the app is gone.
10. **Breach.** Revoke and delete as in step 9, delete the client secret in
    the console, and follow `docs/legal/breach-runbook.md`. The runbook has
    no Google line yet; it is to be added with the Google legal text
    (G-10), using the note at the end of section 10.9.

The same steps are written for the user as a collapsed guide inside the card
(section 20) and as the public page `/guides/google-oauth-client` (section 20,
"The public guide page"). There is no video yet.

## 7. Not in this phase

- Media for the launch content (BES-423), a public BYO guide or video, public
  BYO, sending Gmail, Gmail attachment downloads, a Workspace MCP preset
  while the servers are in Developer Preview.
- Folder picking, Docs editing, background or scheduled reads, Cross-Account
  Protection signals, a KMS for token keys, Drive files as project knowledge.
- Any legal notice or consent version change. The Privacy Policy and Terms
  text for Google is written by the legal child, hashed, and then the owner
  decides whether and when to announce it in `/admin/legal`. An agent never
  schedules, approves or sends a notice.
- A `beta` stage or percentage rollout for any `google.*` flag.

## 8. Data model

Two migrations: the phase migration, and the data guard's
`20261122040503_fuzzy_quasimodo` (four `ALTER TABLE ... ADD COLUMN`, below).
Every addition is `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN` (nullable, no
SQL default) or `CREATE INDEX`, so no existing table is rebuilt. Nothing here
has a foreign key to `users`; account deletion removes the rows explicitly.

`google_connections` (`server/db/schemas/google-connections.ts`), one row per
user and client mode (unique `(user_id, client_mode)`, index on `user_id`):

| Column | Type | Consumer |
|---|---|---|
| `user_id` | integer, not null | every lookup; purge |
| `organization_id`, `organization_client_revision` | set only for the mode `organization:<id>`: the organization and the revision of its client that the connection was made with | "Google" in `docs/organizations.md` |
| `client_mode` | text `besidka`, `byo` or `organization:<id>`, not null | the connection flow and the client resolver |
| `google_subject` | text | the callback: a different subject for the same mode revokes the old grant and replaces the row |
| `google_email` | text | the connection card in the Google tab and `login_hint` on reconnect; never returned by MCP |
| `granted_scopes` | JSON array of strings, not null | `hasScopes` after every callback and before every token use; the picker-token gate |
| `refresh_token`, `access_token` | text, encrypted with `useEncryptText`, null after revoke | `server/utils/google/tokens.ts` only |
| `access_token_expires_at` | timestamp | lazy refresh under the KV lock |
| `status` | text `active`, `needs_reauth` or `revoked`, not null | the access-ended sweep and the reconnect prompt |

Columns on existing tables:

| Column | Type | Consumer |
|---|---|---|
| `chats.google_data_at` | timestamp | the provider allow-list guard (child 3): set from the first Google part or tool result, never cleared |
| `files.external_source` | text, one of `GOOGLE_EXTERNAL_SOURCES` | Drive snapshots (child 5); deletion when access ends (child 2) |
| `files.external_id` | text | the Drive file id of a snapshot; reuse of an unchanged snapshot |
| `files.external_modified_at` | timestamp | live sync: re-export when Drive's `modifiedTime` is newer |
| `files.drive_copy_id` | text | the id of the copy saved to Drive, so a second "Open in Google" or "Save to Google Drive" opens the same copy (BES-283 owner addendum); kept apart from `external_*`, which describe files imported from Google. While a save runs it holds a claim `pending:<epoch ms>` (section 13.1), so a reader must use `readSavedDriveCopyId` (`shared/utils/google-drive-tools.ts`), which returns the Drive id or null, and never the raw column |
| `keys.paid_tier_confirmed_at` | timestamp | the `gemini-paid-tier-confirmed` condition of the allow-list |
| `artifacts.google_derived_at` | timestamp | the derived mark (section 5.3): set on create or on any later version written in a flagged or tainted send, never cleared; MCP and Besidka tool filters, the artifact bridge, public links, send-start lookup |
| `files.google_derived_at` | timestamp | the derived mark on generated files (images, code execution output, `create_file`, rendered documents); `fileHoldsNoGoogleContent`, `isGoogleContentFile`, project knowledge refusal, send-start lookup |
| `documents.google_derived_at` | timestamp | carries the mark from `create_document` to the file that `finalize` writes later, because the spec lives in R2 and the file row does not exist yet |
| `chat_shares.google_opt_in_at` | timestamp | the stored share opt-in for a flagged chat; cleared in the batch that persists new Google content |

No index is added: every reader filters rows it already selected by user,
storage key or id.

`idx_files_user_external` is a partial index on
`(user_id, external_source, external_id) WHERE external_source IS NOT NULL`,
so the rows of ordinary uploads add nothing to it. A query that selects Google
files must compare `external_source` with a value (`=` or `IN`), which implies
the predicate.

A connection's `connectedAt` is `created_at`. The end of access has no
timestamp of its own; `status` and `updated_at` carry it. Files carry no
client mode; copies belong to the copy-making modes
(`GOOGLE_COPY_CLIENT_MODES`, only `besidka`), so the cleanup deletes a
user's Google files when no connection of those modes is `active`, whatever
the bring-your-own connection does (section 10.6).

Rotating `NUXT_ENCRYPTION_KEY` without re-encrypting breaks every stored
Google token; users reconnect.

## 9. Connecting Google (connections child, G-3)

Built on `feat/google-connections`. Code: `server/utils/google/`
(`client.ts`, `http.ts`, `oauth.ts`, `oauth-state.ts`, `refresh-lock.ts`,
`tokens.ts`, `store.ts`, `connection.ts`, `access-ended.ts`, `route.ts`),
`server/api/v1/google/`, `server/plugins/google-access-sweep.ts`,
`app/composables/google-connection.ts`,
`app/components/Profile/Google/Connection.vue` and the Google tab of
`app/pages/profile/keys.vue`.

### 9.1 Routes

| Method and path | What it does | Gate |
|---|---|---|
| `POST /api/v1/google/oauth/start` | Body `{ returnTo? }`; answers `{ authorizationUrl }` for the browser to open | Same-origin write guard, session, `google.drive` active, 10 per minute |
| `GET /api/v1/google/oauth/callback` | Google's redirect target; redirects to the return path with `?google=<result>`, or once back to Google with `prompt=consent` | Session, `google.drive` active, 20 failed callbacks per 10 minutes per IP; no `Sec-Fetch-Site` check (Google's redirect is a cross-site navigation) |
| `GET /api/v1/google/connections` | `{ connection, canConnect, dedicatedClient, byo, organization }`: in the space of an organization only `organization` is filled (`docs/organizations.md`, "Google"), and it is null in the personal space; otherwise status, Google email, granted capabilities, connected date, whether `google.drive` is active, whether Drive runs on its own client, and the bring-your-own part (section 10.2); never a token, a client secret or a full client id | Cross-site `Sec-Fetch-Site` refused, session, 60 per minute; no flag |
| `POST /api/v1/google/connections/disconnect` | Body `{ clientMode? }` (`besidka` by default, or `byo`). Revokes, deletes the copies, deletes the row; `{ disconnected, revoked, filesDeleted, filesPending }` | Same-origin write guard, session, 10 per minute; no flag, no gate |

Start and callback answer 404 unless `google.drive` is active (enabled for
the user and opted in). The two callbacks skip the cross-site read guard:
Google returns the browser through a cross-site top-level redirect, which
carries `Sec-Fetch-Site: cross-site`, and the earlier guard refused every
real callback (no test sent that header); the single-use state bound to the
user and the client mode protects them instead. The status read and
disconnect never check the flag:
a user who is connected can always see and end the connection, also after
the flag is turned off or they opt out in Labs. The result values are
`connected`, `denied` (`error=access_denied`), `missing_scope`, `expired`
(no such state) and `error`; the reason is logged, never put in the URL. A
token, the code, the state value or an email never appears in a URL Besidka
generates. `server/plugins/evlog-request-observability.ts` drops the
callback's query from the wide event.

### 9.2 Flow, state and PKCE

1. Start resolves the client (`resolveGoogleClient`: the dedicated Drive
   client when configured, otherwise the sign-in client; the BYO mode reads
   the user's stored client, section 10), builds the redirect URI from
   `resolveRequestPublicOrigin` plus `/api/v1/google/oauth/callback`, creates
   a 32-byte state and an S256 PKCE pair, and stores
   `{ userId, clientMode, codeVerifier, redirectUri, returnTo, forcedConsent,
   createdAt }` encrypted under `google:oauth:<state>` for 600 s. `returnTo`
   must pass `resolveSafeNextPath`; otherwise it is `/profile/keys?tab=google`
   (`google` is a valid tab of `KEYS_PAGE_TAB_IDS`).
2. The consent URL carries `access_type=offline`,
   `include_granted_scopes=true` (incremental authorization, as BES-273
   decided), the scopes `openid`, `userinfo.email` (the email is shown on the
   card), `userinfo.profile` (since BES-483, section 12.17: Google's Picker
   needs it on the token) and `drive.file`, never Calendar or a BYO scope;
   `prompt=consent` when no refresh token is stored for the mode or consent is
   forced, `select_account` when there is no `login_hint`, and on a reconnect
   the stored Google subject (`sub`) as `login_hint`, which Google's OAuth
   web-server guide accepts ("an email address or `sub` identifier"), so no
   email is put in a URL.
3. The callback deletes the state on first read (single use), refuses it
   when it is older than 600 s or belongs to another user, exchanges the code
   with the stored verifier and the exact stored redirect URI, and compares
   the granted scopes with `hasScopes(granted, [drive.file])`. A grant
   without `drive.file` is revoked at once and nothing is stored.
4. The Google account comes from the ID token in the token response: issuer
   `accounts.google.com`, audience equal to the client id, not expired. It
   arrived straight from the token endpoint over TLS, so the signature check
   is skipped (OpenID Connect Core 3.1.3.7); there is no userinfo call.
5. If Google sent no refresh token and none can be kept (a first connection,
   or a different account chosen in Google's account chooser), nothing is
   revoked or deleted: the callback sends the user back to Google once with
   a new state and `prompt=consent`. A second miss answers `error`.
6. Only then does a different Google subject replace the old connection: the
   old grant is revoked, the row marked `revoked` and the old account's
   copies deleted; if that cleanup cannot finish, the new grant is revoked
   and the result is `error`.
7. The row is upserted on `(user_id, client_mode)` with status `active`.

### 9.3 Token storage and key management

Tokens are encrypted with `useEncryptText` (`NUXT_ENCRYPTION_KEY`, the same
path as the `keys` table) and decrypted only in `server/utils/google/tokens.ts`.
`tests/unit/server/utils/google/token-boundary.spec.ts` fails if another
server file names a token column of the table (directly or through an alias,
except inside `isNotNull`), or, in a file that names the table, uses a bare
`.select()` or `.returning()` or a relational query, which would read every
column. Tokens are never logged, never returned by a route and never sent to
the browser (the Picker token of a later child is the one planned
exception). Key-management position (pre-check row 12): a Worker secret is
acceptable for `drive.file`, a non-sensitive scope; a KMS or HSM-backed key
was required before any public restricted-scope path. Decided by the owner on
2026-11-28: `NUXT_ENCRYPTION_KEY` stays a Worker secret and there is no KMS
(Cloudflare has none for Workers, Secrets Store is in beta, and an external KMS
still needs a credential in the Worker). Rotating
`NUXT_ENCRYPTION_KEY` without re-encrypting makes every stored token
undecryptable. `getGoogleAccessToken` then answers 500 and changes nothing,
so a wrong key on one deployment never ends connections or deletes copies;
after a deliberate rotation, wipe the tokens by hand (the restore runbook's
step 2d) and users reconnect.

Better Auth keeps its own Google tokens for sign-in in `accounts`, outside
this boundary. Two settings keep a Drive-scoped token out of that table and
out of the browser: the Google sign-in provider sets
`includeGrantedScopes: false` (Better Auth 1.7 otherwise sends
`include_granted_scopes=true`, so a sign-in after a Drive connection on the
shared client would return a token covering `drive.file`), and
`/get-access-token` and `/refresh-token` are in `DISABLED_AUTH_PATHS`
(`server/utils/auth.ts`); nothing in the app called them.

### 9.4 Getting a token and the refresh lock

`getGoogleAccessToken({ userId, clientMode, requiredScopes })` answers
`ok`, `not_connected`, `needs_reauth` or `missing_scope`;
`requireGoogleAccessToken` turns the last three into 404 or 409. The cached
token is used while it has more than 120 s left. Otherwise one request
refreshes under `google:refresh:<connectionId>` (KV entry of 60 s with its
own 30 s expiry, read-write-read like `connectors:refresh:`). The owner
re-reads the row after taking the lock and skips the refresh when another
request already stored a fresh token. A request that loses the lock waits up
to three times 500 ms for a new access token on the row, then answers 503
instead of spending the refresh token twice. When KV fails, the refresh runs
unlocked. Every write is a compare-and-set on the refresh-token ciphertext
that was read, so a parallel rotation or a reconnect is never overwritten. A
rotated refresh token from Google is stored; otherwise the old one is kept.
Only a parsed `invalid_grant` ends a connection; timeouts, 5xx and other
errors (for example `invalid_client` after a secret rotation) throw 502 or
504 and change nothing.

### 9.5 Outbound requests

`googleFetchJson` (`server/utils/google/http.ts`) is the only way the server
calls Google: HTTPS on an exact host of `GOOGLE_FETCH_HOSTS`
(`oauth2.googleapis.com` and, since the Picker child, `www.googleapis.com`;
`accounts.google.com` is opened by the browser only; the Drive downloads use
the byte fetcher of section 12.4), `redirect: 'manual'` with any 3xx refused and its body
canceled, a 15 s timeout that covers the body, a 64 KiB cap enforced while
the body streams in, form bodies (the revoke token goes in the body, never
the URL). Every caller awaits each call before the next, so a request holds
one Google connection at a time, well under the six simultaneous
connections a Worker allows.

### 9.6 When access ends

| Event | Revoke at Google | Tokens | Copies with `external_source` in `GOOGLE_EXTERNAL_SOURCES` | Row |
|---|---|---|---|---|
| Disconnect | Refresh token (ends the grant), best effort; the answer says whether Google confirmed it | Cleared | Deleted before the answer | Deleted when the cleanup finished and the row is still `revoked`; otherwise left for the sweep |
| `invalid_grant` on refresh | The old access token if it was still valid, best effort | Cleared | Deleted at detection | `needs_reauth` |
| Revoke made at Google | None needed | Cleared by the next refresh | Deleted when the sweep's daily check refreshes and gets `invalid_grant` | `needs_reauth` |
| Different Google account connects | Old refresh token | Replaced | Old copies deleted first | Replaced |
| Account deletion | Every stored grant, one at a time, 10 s deadline, never blocks | Deleted with the row | Deleted with the user's `files` | Deleted (`purgeUserGoogleConnections`) |
| Hourly sweep | No | Cleared on any row that is not `active` | Deleted for users with Google files and no `active` connection | `revoked` rows removed once nothing is left |

`deleteGoogleDerivedFiles` only touches files created no later than the
moment access ended, so a file picked after a reconnect is never deleted,
and it re-checks before every batch that the user still has no active
connection of a copy-making mode: a reconnect while the cleanup runs stops
it (the user regained access, and the copies made under the earlier grant
stay with the new one). An active bring-your-own connection does not stop
it (section 10.6). Each
batch of up to 50 files is one R2 batch delete (with derived Office text
keys), the KV file cache one key at a time, the D1 rows, the documents and
knowledge texts that pointed at them, then the storage cache. An R2 failure
stops before D1 so the sweep can retry.

The sweep runs on the `0 * * * *` cron with no flag on purpose. Each run:
refreshes up to 10 active connections whose access token expired more than
24 hours ago, oldest first (a revoke made at Google is otherwise never
noticed, so it is detected within about a day and the `invalid_grant` path
runs); clears tokens left on rows that are not active; cleans at most 25
users, 2,000 files and 20 seconds, walking users in id order from the KV
cursor `google:sweep-cursor` so a user whose cleanup keeps failing cannot
starve the rest; and removes `revoked` rows with nothing left to clean.
Crons do not run on Cloudflare Previews, so on a preview only the
synchronous paths delete.

What can stay alive at Google: the account purge revokes under a 10 s
deadline and never waits longer, so a slow Google leaves a grant alive until
the user removes it at myaccount.google.com/connections or Google expires
it; the restore runbook's token wipe (`docs/d1-restore-reconciliation.md`,
step 2d) clears tokens without revoking them, so revoke first wherever the
tokens are still readable.

### 9.7 KV keys

| Key | Value | TTL |
|---|---|---|
| `google:oauth:<state>` | Encrypted pending connection | 600 s, deleted on first read |
| `google:refresh:<connectionId>` | Refresh lock owner and time | 60 s entry, 30 s lock |
| `google:callback-failures:<sha256(ip)>` | Failed callback count | 10 minutes |
| `google:sweep-cursor` | Last user id the sweep cleaned | 7 days |
| `google-rate-limit:<userId>` | Writes per minute (start, disconnect) | At least 60 s |
| `google-read-rate-limit:<userId>` | Status reads per minute | At least 60 s |

### 9.8 Logging

Wide events carry `attributes.google` (steps, outcomes, connection ids,
counts of granted scopes, whether the dedicated client is in use),
`attributes.googleToken` (refresh outcome: `refreshed`, `already-refreshed`,
`waited`, `lost-race`, `superseded`, `invalid-grant`, `undecryptable`,
`lock-busy`, `lock-unavailable`, `failed` with Google's error code),
`attributes.googleAccessEnded` and `attributes.googleAccessSweep` (counts,
including the stale-connection check), and `attributes.googlePurge`. Never a
token, a code, a state value, an email or a file name. A caught exception is
logged as its error name and the code and name of its cause
(`exceptionSummary`) next to a fixed code such as `failed`, never as its
message: a message can carry a file name, a Drive title or a bound parameter
(BES-467). `tests/unit/server/utils/google/log-boundary.spec.ts` fails when
`server/utils/google` or the sweep plugin calls `exceptionMessage`.

### 9.9 UI

The API Keys page gets a Google tab, last, while `google.drive` is active or
the user has a connection; it holds one bubble with the Google Drive card.
The status is fetched once per session (`useGoogleConnection`) and fetched
again after a connect or disconnect. States:

- Loading: a skeleton. Load error: an error with Try again, never a Connect
  button.
- Not connected: three plain lines (Besidka gets access only to the Google
  Drive files you pick; picked files are copied into your Besidka files;
  the account's email is read to show which account is connected), one
  sentence before the button (`GOOGLE_CONNECT_SENSITIVE_DATA_NOTE` in
  `shared/utils/google-connections.ts`: "The consent you gave for sensitive
  information in your chats also covers sensitive information that comes from
  your Google account.", added 2026-11-29 with no consent version bump) and
  Connect Google Drive while the flag is active. The same sentence shows
  before the own-client Connect and in the connector detail panel while its
  action is Connect, Reconnect or Add access.
- Connected: the Google account's email, what Besidka can access, and
  Disconnect behind a confirmation that says the copies will be deleted,
  also whenever Google access ends, and, while the sign-in client is shared,
  that Google will ask for consent again at the next Sign in with Google.
- Needs re-authorization: a warning and, while the flag is active,
  Reconnect.

Disconnect (and "Delete client" and Disconnect on the own-client card) is the
same control as Delete on an API key card: `UiButton` with `mode="error"` and
`outline`, default size and radius, an icon (`lucide:unplug`, `lucide:trash`).
It is the existing `btn-error btn-outline` pair, so its contrast follows the
semantic pairs in `docs/ui/semantic-colors.md`; Reconnect next to it uses the
same default size. How both themes render it was not checked in a browser.

After Disconnect a toast says the copies were deleted (or that the deletion
finishes shortly), a second toast with the link to
myaccount.google.com/connections appears when Google did not confirm the
revoke, a polite live region announces the change, and focus moves to
Connect Google Drive (or the card heading). The callback's `?google=` value
becomes a toast and is removed from the URL. The card is on an existing page,
so there is no new profile tab and no search popup row. Focus rings come
from the global `:focus-visible` rule in `main.css` (not checked in a
browser).

### 9.10 Testing locally

Add `http://localhost:3000/api/v1/google/oauth/callback` as a redirect URI on
the client in use (the dedicated Drive client in `.dev.vars` as
`NUXT_GOOGLE_DRIVE_CLIENT_ID` and `_SECRET`, or the sign-in client), add the
scopes of section 4.3 and your account as a test user, give yourself the
`google.drive` flag (a role or a grant) and opt in under Labs, then use
the Google tab on `/profile/keys`. Specs mock Google entirely
(`tests/setup/helpers/google-connections.ts`); no test calls Google.

### 9.11 Open items

- G-1 question 9 (does the token endpoint return the expanded `userinfo.*`
  scopes) is still open; the comparison needs only `drive.file`, so either
  answer works.
- The KV refresh lock is best effort across locations; the D1
  compare-and-set settles the rare double refresh.
- The consent screen is now published and the dedicated client exists
  (sections 4.5 and 9.12). Still unchecked against a real production
  account: the restart with `prompt=consent`, the revoke effect on sign-in
  and the daily revoke detection.

### 9.12 Shared or dedicated OAuth client

Google revokes per OAuth client and Google account. On the shared sign-in
client, revoking the Drive connection (disconnect, account deletion, a
different account replacing it) also ends the user's "Sign in with Google"
consent for Besidka: sign-in still works, but Google shows its consent
screen again. It also ends the Drive connection of any other Besidka user
who connected the same Google account. A dedicated Drive OAuth client
(`googleDriveClientId` and `googleDriveClientSecret`, env
`NUXT_GOOGLE_DRIVE_CLIENT_ID` and `NUXT_GOOGLE_DRIVE_CLIENT_SECRET`) removes
the first problem, and `resolveGoogleClient` uses it whenever both values
are set. The status response's `dedicatedClient` tells the card whether to
warn about the sign-in consent. **The dedicated client is required before
`google.drive` leaves `internal`.** It now exists for production (2026-11-28,
"Besidka Drive", section 4.5): only the production origin and redirect, with
its secrets set on the production Worker. Previews and local development
leave the Drive values unset and use their own sign-in client (section 4.6)
through the fallback. Switching clients makes stored
connections unusable (their refresh tokens belong to the old client): the
next refresh answers `invalid_grant` or `invalid_client`; wipe the tokens and
have users reconnect when switching.

## 10. The user's own OAuth client (BYO child, G-7)

Built on `feat/google-byo-client`, opened to users by BES-478. It began
owner-only, as the pre-check recommended (`docs/legal/prechecks/google.md`,
row 1: a public bring-your-own client is an owner risk call, recommended
NO-GO). The owner decided on 2026-11-28 and 2026-11-29 that users decide, and
BES-478 removed the admin requirement: every user who has `google.byo` (and
`google.gmail` or `google.calendar` for those tools) through a grant, a role
or the rollout in the admin area, with a verified email and the Labs opt-in,
can use their own client. Nothing opens by itself: the flags stay `internal`,
off by default, opt-in required. The row 1 conditions are built:
consent-screen naming guidance in the setup guide (10.7), the user's
acknowledgement stored with the client (10.1), the kill switch (10.3) and the
separate redirect paths (section 2). Code:
`shared/utils/google-byo.ts`, `server/utils/google/byo-access.ts`,
`server/utils/google/byo-client.ts`, `server/utils/google/callback.ts`, the
`byo` branches of `client.ts`, `connection.ts` and `tokens.ts`, the routes
below, and `app/components/Profile/Google/OwnClient.vue`. The user steps are
section 6.

### 10.1 Where the client lives

One `keys` row per user with provider `google-oauth-client`
(`GOOGLE_BYO_KEY_PROVIDER`). Its `api_key` is one value encrypted with
`useEncryptText` (`NUXT_ENCRYPTION_KEY`, as every BYOK key): the JSON
`{ clientId, clientSecret, acknowledgedAt }` (`acknowledgedAt` is the ISO time
the user confirmed that the Google Cloud project is theirs, written by the save
route; a value stored before BES-478 has no `acknowledgedAt` and still works,
so no re-acknowledgement is forced; `readGoogleByoClient` returns it as an optional field and ignores a malformed one; saving the same client id and secret again keeps the original `acknowledgedAt`, a new pair or a client stored before the acknowledgement gets a new one). The acknowledgement is the user's own attestation (the project is theirs, only they and at most a few people they know use it, and they accepted Google's API Terms of Service and API Services User Data Policy for it). The save route requires it (`acknowledged: true`), it is stored with the client, and it is not re-asked for clients saved before it existed. The same shape idea the Cloudflare gateway
key uses for its three values. No migration: `keys.provider` is a plain `text`
column in D1 (the Drizzle enum is a TypeScript list, not a CHECK and not in
the migration snapshot, so `db:generate` produces nothing), and the unique
`(user_id, provider)` index allows one client per user. The new kind stays
out of every provider list: it is not in `providerMeta`, and the keys
summary route (`GET /api/v1/profiles/keys`) leaves it out.

- Decrypted only in `server/utils/google/byo-client.ts`
  (`readGoogleByoClient`), and only to start, exchange or refresh.
  `token-boundary.spec.ts` fails if another server file reads that row's
  value, and also if any other `keys` value read names its provider with
  anything but a literal or a reviewed expression (research, gateways,
  Jev, code execution), so no generic reader can be handed this kind.
- Write-only: no route returns the secret or the client id. The status
  answers only `hasClient`, read without decrypting (an id-only select),
  so a status read never touches the secret.
- Saved in one upsert on `(user_id, provider)`, so two saves at once never
  collide on the unique index.
- Validation: the client id matches
  `^[0-9a-z][0-9a-z-]*\.apps\.googleusercontent\.com$` (at most 200
  characters) and is neither Besidka's sign-in client nor the dedicated
  Drive client (`isBesidkaGoogleClientId`, also re-checked when the client
  is resolved); the secret is 20 to 128 visible ASCII characters with no
  spaces. Errors never echo the input; logs carry `byoClient` (`saved`,
  `deleted`, `missing`), `clientReplaced` and `connectionEnded` only.
- Deleted with the account: the `keys` row cascades with `users`, and the
  account purge revokes every stored Google grant first (revoking needs only
  the token, not the client secret).
- Deleted when the user turns off Your own Google client (`google.byo`) or
  Google Drive (`google.drive`) in Labs (BES-486): the opt-out route first
  removes the stored client server-side (`removeGoogleByoClient`: revoke at
  Google, clear every Google Always allow, delete the row, then a fail-closed
  clear of the Always allow again), idempotent, and only when that finished
  stores the opt-out. When the cleanup fails it answers 503 asking to turn
  it off again and stores nothing, so the Labs switch stays on and the next
  try repeats the whole removal. A connect callback that saves after the
  client row is deleted, or after the client changed, is refused, because a
  bring-your-own connect re-reads the stored client right before saving
  (`GOOGLE_CLIENT_CHANGED`, fresh grant revoked) and saves only when it is
  still the client that made the grant. It checks the client once more right
  after saving and ends its own connection when the client is gone (BES-494).
  The
  `DELETE` of the client fails the same way when the last clear fails; a
  retry then answers 404 (nothing left to delete) after clearing again.
  Saving a client also ends an own-client connection row that has no client
  stored. Labs asks for
  confirmation before turning either off while a client is saved. Turning a
  flag off through the admin area or MCP deletes nothing: the call-time gate
  refuses the client, and the hourly sweep ends its connection (section
  10.6).

### 10.2 Routes

| Method and path | What it does | Gate |
|---|---|---|
| `POST /api/v1/profiles/keys/google-oauth-client` | Body `{ clientId, clientSecret, acknowledged }`; `acknowledged` must be `true` (400 "Confirm that the Google Cloud project is yours" otherwise); saves or replaces the client and stores `acknowledgedAt` inside the encrypted value; `{ saved, connectionEnded }` | Same-origin write guard, session, `google.byo` and a verified email, 10 writes per minute |
| `DELETE /api/v1/profiles/keys/google-oauth-client` | Removal only: ends the bring-your-own connection (as Disconnect), then deletes the client; `{ deleted, connectionEnded, revoked }`, 404 when there was neither; every Google Always allow is cleared even when there was no connection (BES-486); a failure to read the connection fails the request and deletes nothing | Same-origin write guard, session, 10 writes per minute; no flag and no gate, so a user who lost the flag can remove the secret |
| `POST /api/v1/google/byo/start` | Body `{ capabilities, returnTo? }` with capability names only (`drive-read`, `gmail-read`, `gmail-compose`, `calendar`, at least one); answers `{ authorizationUrl }`; 409 when no client is saved | Same as the save route |
| `GET /api/v1/google/byo/callback` | Google's redirect target for the owner's client; redirects with `?google-byo=<result>`; a refused gate (signed out, unverified email, flag off or killed) redirects to the Google tab with `?google-byo=error` instead of an error page | Session, a per-user counter (20 callbacks in 10 minutes, KV prefix `google-callback-rate-limit`) that runs before the gate so the gate's D1 reads cannot be driven without bound (a caller over it is redirected with the same `?google-byo=error`, logged as `reason: 'rate-limited'`), then `google.byo` and a verified email, the callback failure budget; no `Sec-Fetch-Site` check |
| `GET /api/v1/google/connections` | Adds `byo`: `null` for a user with nothing; `{ canManage: true, redirectUri, hasClient, connection }` for a user who passes the gate; `{ canManage: false, redirectUri: null, hasClient, connection }` for a user who no longer passes it but still holds a client or a connection | Section 9.1 |
| `POST /api/v1/google/connections/disconnect` | `{ clientMode: 'byo' }` ends the bring-your-own connection. A JSON body is always parsed (411 without `Content-Length`); only a clearly bodyless request means Besidka's client; any other body is refused (400), so the destructive direction is never guessed | Section 9.1: no flag and no gate, so access can always be ended |

The callback path is separate from Besidka's, so the user's client
registers its own redirect URI, a block of one path never takes down the
other, and the state check refuses a code from one flow on the other path.

### 10.3 The own-client gate and the kill switch

`checkGoogleByoAccess({ db, userId })` in
`server/utils/google/byo-access.ts` is the one gate. It answers `allowed`
only when the user's email is verified and `google.byo` is active for the
user through the real evaluator (the flag and its parent `google.drive`
resolved through a grant, a role or the rollout, and both Labs opt-ins on).
Otherwise it answers `not-eligible` (no verified email) or `flag-off`. A flag
grant without the Labs opt-in is never enough. Since BES-478 there is no admin
requirement, so the two-factor rule that came with the admin check (2FA
outside dev and CI) no longer applies to this gate. It needs no request, so
it runs:

- in the save, start and callback routes (`requireGoogleByoAccess`, an
  early 404; the callback redirects instead) and in the created-file
  download; removal (Delete client, Disconnect) never needs it;
- in the hourly sweep (`endUngatedGoogleByoConnections`,
  `server/utils/google/byo-sweep.ts`, section 10.6), which ends the
  connection of a user who no longer passes it;
- inside `resolveGoogleClient('byo')`, so start, the code exchange in the
  callback and every token refresh (including the hourly stale check) pass
  it again;
- at the top of `getGoogleAccessToken` for the `byo` mode, so even a cached
  token is never handed to a later tool for a user who no longer passes it;
- when the tools of a send are offered (`resolveGoogleToolClients`,
  `buildGoogleSendToolCandidates`), in the tool permissions routes and in
  the MCP status.

A refusal is the same 404 as an unavailable feature and logs
`attributes.google.byoGate` (`not-eligible` or `flag-off`) only.
`tests/integration/api/google-byo.spec.ts` proves it with a non-admin whose
flag grants make `google.byo` active (save, start and the callback work),
with a non-admin without a grant, with a user whose email is not verified and
with a user who did not opt in. The registry no longer carries `adminOnly` on
`google.byo`, `google.gmail` and `google.calendar`, so Labs lists their
toggles for anyone who has the flags; the `adminOnly` field and its handling
in `GET /api/v1/profiles/features` stay for later flags.

**Kill switch (owner runbook).** `NUXT_FEATURES_DISABLED=google.byo` (a
comma-separated list; `google.byo` alone is enough because `google.gmail` and
`google.calendar` are its children) turns the flag off for every user,
admins included. Set it as a variable on the production Worker and redeploy.
What it stops at once: saving a client, starting a connection, the callback
(it redirects with `?google-byo=error` and exchanges no code), every token
hand-out and refresh for the `byo` mode (even a cached token), the Gmail,
Drive search, Drive write and Calendar tools in a send, the own-client rows of
the tool permissions routes, the created-file download, and the own mode in
the MCP status and in the Google tab status. Within the hour the sweep
(section 10.6) then ends every own-client connection exactly like Disconnect
(revoke at Google, tokens cleared, access-ended cleanup); on Cloudflare
Previews crons do not run, so there only the gate itself refuses. What it does
not do: stored clients stay encrypted in `keys` until the user deletes them
(Delete client always works, because removal needs no gate) or turns off
"Your own Google client" in Labs, which deletes the client (10.1), or the
account is deleted. Removing the variable reopens the flag for users who
still have the grant and the opt-in; connections the sweep ended need a
reconnect. `tests/integration/api/google-byo-kill-switch.spec.ts` covers
every path above.

**Personal mode (finding of 2026-11-29).** Google now offers a "Personal"
user type. Per https://support.google.com/cloud/answer/15544987: Personal mode
apps "do not require OAuth app verification", are "not subject to the OAuth
user cap or 7-day test user token expiration" and "do not display the
unverified app screen"; "only the Google Account that created the Personal
mode application can sign in or authorize scopes for its OAuth clients"
(another account fails with `client_user_mismatch`); a Personal project cannot
be switched to External or Internal, and the project and client are created
through the Personal mode onboarding page
(`https://console.cloud.google.com/auth/overview/personal`).
https://support.google.com/cloud/answer/13464323 says that if you are the only
user of your app you can create the project and client in Personal mode, with
no verification and no unverified-app warning. This is Google's own documented
path for a client used only by its creator, which supports the "users decide"
reading of pre-check row 1. The setup guide shows the home page, privacy and
terms addresses and the authorized domain from the origin of the server-resolved
redirect URI of the card (`getGoogleByoGuideSite` in
`shared/utils/google-byo-guide.ts`), so SSR and the client agree and a preview
shows its own host; the authorized domain is the registrable domain, and on a
`workers.dev` preview (a public suffix) or an IP address the guide says to use
the production host `besidka.com` instead; a bad value falls back to
`https://besidka.com`. The setup guide on the card recommends Personal
mode (a new Personal project, then the same API, scope and client steps) and
keeps the External path (publish to "In production", unverified, the
unverified-app screen, the unverified-app user cap, Testing's 7-day expiry) as
the alternative for a few known people. The guide does not claim that
External in production keeps refresh tokens forever (Google does not state
it) and does not quote UI labels as Google's words. For the External path it
tells the user to register the host (`besidka.com` in production, the shown
host elsewhere) under Authorized domains, because Google's Branding page says
every domain used in the project must be registered; Search Console ownership
verification is needed only to submit the app for Google's verification.
Whether Personal mode asks for an authorized domain is not documented, so the
guide says nothing about it beyond the generic instruction.

**Security position after BES-478.** The audit of the diff found:

- 2FA is no longer required for the own client. It only came from the admin
  gate, and passkey and OAuth sign-ins never had a 2FA challenge anyway. A
  stolen session of a connected user can therefore use the own-client tools
  within their caps (5 reads a tool and 10 writes a message, 30 writes an
  hour, approvals, the data guard).
- Three steps need a sign-in from the last ten minutes (BES-509), so a stolen
  session cannot widen that access: saving or replacing the client, starting
  a connection whose request holds `gmail-read`, `gmail-compose` or
  `drive-write`, and Always allow on a write tool that runs on the own
  client. `assertRecentSignIn` (`server/utils/auth-recent-sign-in.ts`) reads
  `createdAt` of the D1 session row, not the cached session. Better Auth sets
  it once per sign-in, with any method (password with 2FA, passkey, OAuth),
  and keeps it when it extends the session or when the user turns on 2FA. The
  answer is a 403 with the code `recent_sign_in_required`; the app shows a
  dialog that signs the user out and brings them back to the same place.
- Adding a passkey needs a sign-in from the last ten minutes too, on the
  server, because a passkey is a new way to sign in: a stolen session could
  add one and sign in with it. Better Auth alone accepts a session up to a day
  old there. The other ways to a new sign-in need the password, the mailbox or
  a Google or GitHub account with the same email.
- The own client's granted capabilities are sent again with every connect, so
  adding Calendar to a grant that holds Gmail also needs the recent sign-in.
- What only takes access away never needs it: Disconnect, Delete client, "ask"
  and "blocked". Always allow on a read tool, a connection with only
  `drive-read` or `calendar`, and Besidka's own client do not need it either.
- The own-client card also asks a user without 2FA to turn it on. It is a
  hint, not a condition.
- Known limits: (L2) there is no per-user daily cap on failed token
  exchanges; (L3) the KV rate limiter is read-then-write, a flood guard and
  not exact accounting; (L4) the check that a pasted client is not Besidka's
  own covers only the client ids Besidka has configured, not every Google
  project of the operator.
- Added by the review: the callback counter before the gate (10.2), and the
  paged gate sweep (10.6).

### 10.4 Scopes and capabilities

The user ticks capabilities; nothing is ticked by default, and the browser
never sends scope strings. `getGoogleByoScopes` maps them through the scope
map (`shared/utils/google-scopes.ts`), and `filterByoCapabilityScopes` drops
anything the map does not allow for the `byo` client, also when it reads the
requested set back from the stored state on a restart with consent. The
request always adds `openid` and `userinfo.email` (the email is shown on
the card), never `drive.file` or `userinfo.profile`.

| Capability | Scope | Tool today |
|---|---|---|
| `drive-read` | `drive.readonly` (restricted) | `google__drive_search` (section 14) |
| `drive-write` | `drive` (restricted; Google's scope for everything in Drive, which includes deleting and sharing, a limit of the permission, not of Besidka: it has no code that deletes or shares). Needs `drive-read` in the union of the requested and the already granted capabilities, or the start route answers 400 | `google__drive_list_folder`, `google__drive_create_folder`, `google__drive_create_file`, `google__drive_rename`, `google__drive_move` (section 19); not part of the Drive entry's capabilities on Connectors, so a read-only owner never shows as "partial" |
| `gmail-read` | `gmail.readonly` (restricted) | `google__gmail_search`, `google__gmail_read_thread` (section 14) |
| `gmail-compose` | `gmail.compose` (restricted; Google's scope for managing drafts and sending mail) | `google__gmail_create_draft` (section 14); Besidka has no send tool and creates drafts only, a limit of the product, not of the permission |
| `calendar` | `calendar.events.owned` and `calendar.events.freebusy` (both, or the capability is not granted; each tool needs only its own, section 15.2) | `google__calendar_list_events`, `google__calendar_free_busy`, `google__calendar_create_event` (section 15); offered on the card and accepted by the start route only while `google.calendar` is active for the user |

Scope minimization (pre-check row 10, "smallest set of scopes"): the card
offers every capability that has a tool, unticked (Calendar only while
`google.calendar` is active for the user), and says what each one allows.

Adding and narrowing (choice for the stored set): the request keeps
`include_granted_scopes=true`, so adding a capability later works without
a disconnect. While connected the card shows the capabilities not granted
yet under "Add access" and sends the union of what is granted and what is
ticked, and the start route adds the scopes already stored on an active
connection to the request as well. What is stored is only the granted
scopes that were requested plus identity (`scopesToStore`): Google's answer
can list earlier grants of the same client that this flow never asked for,
and those are not recorded. A refresh may narrow the stored set but never
widen it (`refreshedScopes`). To narrow a grant the user disconnects
(which revokes the whole grant) and connects with fewer boxes.

After the exchange the granted set is compared with the requested
capability scopes: none granted is refused and revoked (`missing_scope`);
some granted is saved with exactly what Google granted and reported as
`partial`, never as a full connection; all granted is `connected`. Tools
check `hasScopes` against the stored set before each use
(`getGoogleAccessToken({ requiredScopes })`).

### 10.5 Flow

The same code as Besidka's client (section 9.2): `startGoogleConnection` and
`completeGoogleConnection` with `clientMode: 'byo'`, one callback handler
(`handleGoogleOAuthCallback`) parameterized by the mode. The KV state also
holds `requestedScopes`; a state whose mode differs from the callback path
is refused (`state-mode-mismatch`) before any token request, in both
directions. The ID token's audience must be the user's client id.

### 10.6 Ending access, and two connections

Disconnect, `invalid_grant`, account deletion and deleting or replacing the
stored client all end the bring-your-own connection through the same code
as section 9.6: revoke at Google (no client secret needed), clear the
tokens, run the access-ended cleanup. Deleting the client ends the
connection first and always clears every Google Always allow; saving a
different client id, a new secret for the same client id, or a client over
a stored value that can no longer be read ends it (revoke, clear the grants)
before the new client is saved, because the refresh token belongs to the old
client and a grant given under one client is not kept for another (BES-486;
only saving the identical pair again keeps the connection).

Losing the gate also ends access. Every hour, before the stale check, the
sweep reads up to 25 active bring-your-own rows in id order from a KV cursor
(`google:byo-gate-sweep-cursor`, wrapping to the start after the last page, so
rows that pass the gate never starve the ones behind them; the cursor is the
raw row id, compared with SQL because `id` is a public-id column) and runs `checkGoogleByoAccess` for each user; a refusal (the email not
verified any more, the flag off or killed, a grant or role removed, the Labs
opt-in withdrawn) ends that connection exactly like Disconnect. A gate check
that cannot run (KV or D1 down) leaves the row for the next hour. The user
then sees the reduced card and can delete the stored client.

A user can hold both connections (unique `(user_id, client_mode)`). Files
carry no client mode, and no schema change was allowed, so the rule is
attribution by mode: copies belong to `GOOGLE_COPY_CLIENT_MODES =
['besidka']`. The Picker needs the project of Besidka's client, and the
bring-your-own tools of section 14 keep references only. Since BES-486 the
read of a picked file can run on the own client (section 13.2); its refresh
still makes an ordinary Google copy (`external_source = 'google'`) of a file
Besidka's connection picked, with the same lifecycle and deletion rules, so
it stays a copy of Besidka's mode.

| Event | Besidka's copies |
|---|---|
| Besidka's connection ends while the bring-your-own one is active | Deleted (pre-check row 4: the grant they came from is gone) |
| The bring-your-own connection ends while Besidka's is active | Kept |
| The bring-your-own connection ends and Besidka's is not active | Deleted (they were orphans already; the hourly sweep would delete them too) |
| A reconnect of Besidka's client during a cleanup | Stops the cleanup, as before |

`deleteGoogleDerivedFiles`, the sweep's user selection and its revoked-row
pass all read `hasActiveCopyConnection`. An earlier version of this section
said a tool that saves copies under the bring-your-own client must first
give them their own `external_source` value. That was reversed for the
picked-file read (decided 2026-11-29, section 13.2): a read without a
`google` copy would break paging (every later page reads the copy whose id
the model passes) and the Refresh of a copy, and the file came from
Besidka's Picker in the first place, so its copy keeps `external_source =
'google'`. A tool that copies files the Picker never picked would still need
its own value and a rule here.

### 10.7 The card

On the Google tab of API Keys, inside the same bubble as the Google Drive
card, below a divider, only when the status carries `byo`:

- For a user who passes the gate: one paragraph (the own client uses the
  user's own Google Cloud project; they set it up, Google's terms apply to
  them, the consent screen and its verification status are their
  responsibility, and the sections "Google Drive, Gmail and Calendar" of the
  Privacy Policy and the Terms describe what Besidka does), the redirect URI
  to register with a copy button, the client id and secret fields (the secret
  is a password field, never prefilled, `autocomplete="new-password"`, both
  with the page's Paste button), a required checkbox (`data-testid=
  "google-byo-acknowledge"`: "This Google Cloud project is mine. Only I use it
  (and at most a few people I know), and I accepted Google's API Terms of
  Service and the API Services User Data Policy for it", with both Google
  policy names as links) that keeps Save disabled until it is ticked, Save
  client and, once saved, "A client is saved" and
  Delete client behind a confirmation. With a client saved and no active
  connection: the capability checkboxes (three always, Calendar only while
  `google.calendar` is active), unticked, a sentence about what each allows
  and Connect (Reconnect after access ended).
- Connected: the Google account's email, what Google granted, Disconnect
  behind a confirmation, and "Add access" with only the capabilities not
  granted yet.
- A user who no longer passes the gate but still holds a client or a
  connection (the flag, the opt-in or the verified email is gone): one line
  ("not available for your account"), Delete client (when a client is saved) and the
  connection with Disconnect; no fields, no Connect.

A save failure shows in an alert with `role="alert"`; changes are announced
in a polite live region; focus returns to the card heading after Delete and
Disconnect. The callback result arrives as `?google-byo=`, a key of its own
so the Drive card never shows a "Google Drive connected" toast for it. The
Google tab also stays visible for a user whose only connection is the
bring-your-own one.

### 10.8 What is not offered

- No bring-your-own client that Besidka runs for users (each user's client
  is their own Google Cloud project), no video, no entry in `providerMeta` or
  any provider list. The public guide page `/guides/google-oauth-client` is a
  guide-only subject of the key guides (section 20), not a provider.
- No Gmail, Calendar or full Drive tool in this child; nothing called those
  APIs then (the Gmail and Drive search tools came with section 14).
- No KMS: the client secret and the tokens are encrypted with the Worker
  secret. The pre-check (row 12) expects HSM-grade key management for
  restricted scopes; decided by the owner on 2026-11-28: the Worker secret
  stays and there is no KMS (see section 9.3).

### 10.9 Open items

- Nothing has been checked against a real Google project: the consent
  screens of an unverified client, whether Google returns the expanded
  `userinfo.email` scope, the scope list on a partial grant, and the
  `invalid_client` answer after a secret rotation.
- A user who loses the flag (a grant or role removed, the opt-in withdrawn,
  the kill switch set) loses the connection within the hour (section 10.6); the stored client stays until
  they delete it from the reduced card or the account is deleted. On
  Cloudflare Previews crons do not run, so there only the next use of the
  token refuses it.
- Closed (BES-494): a bring-your-own connect that finishes at the same moment
  as the removal or the replacement of the client no longer leaves a live grant
  behind. `changeGoogleByoClient` ends the connection, changes the client, and
  looks for a connection once more: one that was saved in between is ended too.
  The callback checks the client again after its save, so a connection saved
  after that look ends itself. The connection ends before the client changes, so
  a request that is cut while Google answers the revoke leaves the client in
  place and the user can try again. Every disconnect clears the tokens only
  while the row still holds the ones it read (`endStoredGoogleConnection`); when
  a connect or a refresh saved others, it revokes those as well, so no token is
  wiped before it was revoked. After three changes in a row it stops with a 409
  and changes nothing more.
- The breach runbook now has the Google lines (`docs/legal/breach-runbook.md`,
  section 2.8, BES-513, 2026-11-30): revoke every grant, clear the tokens,
  delete the stored own clients and tell their users to rotate the secret, the
  `drive` steps for the owner of a stolen token, and the notice to Google
  (its channel is unconfirmed).

## 11. MCP and the Besidka tools (status and disconnect, child 11)

Built (2026-11-22, MCP 5.5.0). The user's Google connection is visible and
removable through the `/mcp` server, and Google data stays out of it
(pre-check row 5: a user-authorized MCP app is a third party). The tool
design, the scope choice and the guard rails are in `docs/mcp-server.md`,
"Google connections (5.5.0)".

| Tool | Scope | Destructive | Chat |
|---|---|---|---|
| `list_google_connections` | `connectors:read` | no | Read tier |
| `disconnect_google` | `connectors:write` | yes | Excluded |

- **Status.** One entry per client mode: `clientMode`, `connected`, `status`
  (`active` or `needs_reauth`), `capabilities` (names such as `identity` and
  `drive-picked`, never scope URLs) and `connectedAt`. Never the Google
  account's email or subject, the connection id, a token, the client id or
  secret, a file name or any Google content. Besidka's mode is always listed;
  the user's own client only for a caller who passes `isGoogleByoAllowed`
  (section 10.3), so no other caller learns that the mode exists. Unlike the
  Google tab, a user who lost the flag does not see a leftover connection
  over MCP.
- **Disconnect.** `{ clientMode, confirm: true }` calls
  `disconnectGoogleConnection`, the function behind the disconnect route
  (section 9.6), so revoke, cleanup and logging are the same. It needs no flag
  and no gate, so a user who lost the flag can still end their own client's
  connection (section 10.6). The description says the copies of Drive files are deleted
  and that the user connects again in the app.
- **What MCP does not do.** It cannot connect Google (OAuth needs the browser
  and a consent screen) and cannot store, replace or delete the user's
  client secret.
- **Chat.** The status read is a Besidka read in the read tier: no Google
  taint, not a Google read, not in the tools withheld for a Google-derived
  send. `disconnect_google` is excluded from chats: in a chat that holds
  Google data it would delete the copies the chat is using.
- **A `revoked` row.** It lists as not connected, and `disconnect_google` on
  it still runs and finishes the cleanup.
- **Consent wording.** `connectors:write` now also covers a Google
  disconnect for apps that already hold it. The consent label and
  description (`app/components/OAuth/ScopeLabel.vue`) and the scope phrase of
  the security email (`server/utils/account/security-emails.ts`) are updated
  in this change: they say the scope can disconnect Google, which revokes the
  grant and deletes the copies of Google Drive files that Besidka made, and
  that it cannot connect Google.
- **Open owner item.** The Privacy Policy sentence about what a connected app
  can reach still names connectors only. It stays an owner item for the
  Google legal text (legal files are not changed here).

## 12. The Drive Picker (Picker child, G-4)

Built on `feat/google-drive-picker`. A connected user picks files in Google's
own Picker; Besidka copies each into its own storage as a snapshot and
attaches it to the message like an uploaded file. Code:
`server/api/v1/google/drive/`, `server/utils/google/{download,drive,
drive-import,drive-parts,picker-token}.ts`, `shared/utils/google-drive.ts`,
`app/composables/{google-picker,chat-drive-files}.ts`,
`app/components/Chat/DriveFiles.vue`.

### 12.1 The flow

1. The user opens "+", Add, "Google Drive" (shown while `google.drive` is
   active and the model takes files). Nothing from Google has loaded yet.
2. `useChatDriveFiles().attachFromDrive()` asks for send consent, reads the
   file limit of the account and computes how many files still fit.
3. `useGooglePicker().pick()` first asks Besidka's own status route,
   `GET /api/v1/google/connections` (a plain `$fetch` on the click, never a
   cached answer, so a connection ended in another tab is seen at once). Only
   when Besidka's connection is `active` and holds the `drive-picked`
   capability does it load `https://apis.google.com/js/api.js` and
   `gapi.load('picker')` (with `referrerPolicy = 'no-referrer'` on the script
   tag), and only when that worked call the token route, so a token is never
   minted for a page whose script is blocked. The order is therefore
   status, script, token. No connection reads as `not-connected`, a
   `needs_reauth` connection or one without the capability as `reauthorize`
   (both show the connect dialog at once, with no request to Google and no
   token request, so a user who is not connected never sends their IP
   address to Google for a script they cannot use), and a failing status
   request is an error toast with nothing loaded. The token route's 404 and
   409 stay as a backstop. When the status request takes longer than 300 ms
   `isCheckingConnection` turns true (the delayed-indicator rule) and the
   "Google Drive" row shows a small spinner if the menu is open; the menu
   closes on the click, so it is visible on reopen and the Drive tab button
   already shows its own spinner. The picker then opens the classic
   `google.picker.PickerBuilder` with the server's access token, the public
   key and the project number. The file manager's "Pick from Google Drive"
   button uses the same `pick()`, so it gets the same check even when its
   cached status was stale.
4. The picked files go to `POST /api/v1/google/drive/files`, which copies them
   one by one. Each result becomes a chip, or stays beside the chips with its
   reason. While a pick or a copy is in flight the composer's send button is
   disabled with the reason "Google Drive files are still being copied", and
   a send that gets past it (Enter) answers with the same warning.
5. On send, the message holds the usual `file` part for each copy and a
   `data-drive-file` reference after it. A pick or copy still running when the
   message is sent, or when the composer is torn down, is dropped (a
   generation counter in `useChatDriveFiles`): its result never attaches to
   the next message, and the Picker is closed when its component goes away.

Ordinary uploads are not blocked while they upload: `useChatFiles` aborts
them on `chat:submit` instead. A Drive copy cannot be aborted server-side once
the request has started, so a copy that finishes after the send is an
orphan row that counts against the allowance until it expires or the user
deletes it from Files.

### 12.2 Routes

| Method and path | What it does | Gate |
|---|---|---|
| `POST /api/v1/google/drive/picker-token` | Answers `{ accessToken, expiresInSeconds, apiKey, appId }` with `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer` | Same-origin write guard, session, `google.drive` active, 30 per minute (`google-picker-rate-limit:<userId>`) |
| `POST /api/v1/google/drive/files` | Body `{ items: [{ id, resourceKey? }] }`, 1 to 5 items, unique ids; answers `{ results }`, one per file | Same gate, 10 per minute (`google-drive-import-rate-limit:<userId>`), body at most 8 KiB, legal consent; 404 or 409 before any read when Google is not connected or needs re-authorization |
| `POST /api/v1/google/drive/files/link` | Body `{ link }`, one Google file link parsed again on the server (section 12.15); answers `{ item, kind, results }`, no retry | The same gate, with its own bucket, 20 a minute (`google-drive-link-rate-limit:<userId>`) |
| `POST /api/v1/google/drive/files/refresh` | Body `{ ids }`, 1 to 5 unique Besidka file ids; answers `{ results }`, one per copy (section 12.12) | The same gate and the same `import` rate bucket |

Ids match `^[A-Za-z0-9_-]{10,128}$` and resource keys `^[A-Za-z0-9_-]{1,128}$`
(both go into a URL or a header), checked by the route and again before every
Drive call. Both routes keep a flat name for the token (`picker-token.post.ts`)
and a directory for the files route, as the layout rule says.

### 12.3 The picker token, and why only Besidka's client

`createGooglePickerToken` (`server/utils/google/picker-token.ts`) is the one
place a Google token leaves the server. It:

- refuses any client mode but `besidka` in code (403
  `google_picker_client_refused`), so the user's own client, whose grant can
  carry restricted scopes, never reaches a browser; the route also hard-codes
  `besidka`;
- hands out the access token only, never the refresh token, minted through
  `getGoogleAccessToken` (refresh lock and all), at pick time, with no
  caching on any layer; the client keeps it for the one Picker call and drops
  it when the call ends;
- refuses a stored grant that holds any scope besides identity and
  `drive.file` (409 `google_picker_scope_too_wide`), because an access token
  cannot be narrowed. The scopes are read before the mint and again after
  it, because a refresh can store a different set; the log says which stage
  refused (`stage: before-mint` or `after-mint`);
- answers the specific cases: 404 `google_not_connected`, 409
  `google_reauthorize` (needs re-authorization, or `drive.file` missing), 503
  `google_picker_not_configured` (key or project number empty);
- logs `attributes.googlePicker` (`issued` or the refusal), never the token.

**Lifetime.** The token is the cached one while it has more than two minutes
left, else a fresh one (about an hour, Google's fixed life; a Google access
token cannot be minted shorter). That is the shortest lifetime available
without an extra Google call per pick. The route answers `expiresInSeconds`,
and the client's idle timeout for an open Picker is the smaller of 15 minutes
and that remaining life, so the Picker is never left open on an expired
token.

**Residual risk: the route is a token oracle.** Any script that runs on the
app's origin can call this same-origin POST (30 per minute) and read a token
that can read and write the files the user picked through Besidka so far
(`drive.file` is per-file and per-app: no file the user did not pick with
Besidka, and nothing else in Drive). A CSP `script-src` is the real
mitigation and the app sends none (section 12.8, "Content Security Policy");
what the route does itself is the same-origin guard, the session, the flag,
the rate limit, the Besidka-client-only rule and the scope check, and the
token never reaches a log or a stored value.

### 12.4 Import: export choices, limits and downloads

| Drive file | Stored as | Note |
|---|---|---|
| Google Sheet | `<name>.xlsx`, the Excel media type (`files.export` to `.xlsx`, `GOOGLE_DRIVE_OFFICE_EXPORTS`) | The first try since BES-519; an ordinary Office file, so its chip and kind are Office |
| Google Doc | `<name>.docx`, the Word media type | Same |
| Google Slides | `<name>.pptx`, the PowerPoint media type | Same |
| Other Google-native types (Forms, Drawings, Sites, Maps) and folders | not copied | `unsupported_type` and `folder` |
| PDF, PNG, JPEG, WebP, text, Markdown, CSV, TSV | as is, through `alt=media` | needs `capabilities.canDownload`; images are not transformed |
| Word, Excel, PowerPoint (`.docx`, `.xlsx`, `.pptx`) that already sit in Drive | as is, through `alt=media` | only while `files.office` is active, and only after the same ZIP and main-part checks as an upload; legacy and macro files are `unsupported_type` |

The Office export is stored through `persistFile` like an upload, after
`assertOfficeUploadBytes`, with the Office media type. The text the model
reads is extracted by the code an uploaded Office file uses
(`extractAndStoreOfficeText`: the workbook map with formulas and number
formats for every tab of an `.xlsx`, BES-370 and BES-448; Markdown for a
`.docx`). The export is tried only while `files.office` is active for the
user (`isOfficeAttachmentsEnabled`, evaluated once per import or refresh call
and failing closed), the same flag that gates the Office files that already
sit in Drive. With the flag off a Google file takes the text path below
directly, and Refresh does not upgrade a text copy. As for an upload, the text comes from the renderer Worker: when
it is down the text status stays empty and the next send retries.

**The text fallback.** Only when the Office export is not possible does the
import run the text copies that were the only path before BES-519
(`GOOGLE_DRIVE_TEXT_EXPORTS`, renamed from `GOOGLE_DRIVE_EXPORTS`):

| Drive file | Fallback copy |
|---|---|
| Google Sheet | the workbook map of every tab, `<name> (workbook map).md`, `text/markdown`, read through the Sheets API (section 12.16); only when the Sheets API cannot be read: `<name> (first tab).csv`, `text/csv` (Google's CSV export is the first tab only; the notice "Only the first tab of this spreadsheet was imported." says so, and only then) |
| Google Doc | `<name>.md`, `text/markdown` (export `text/markdown`); on a 400 from Drive, `<name>.txt`, `text/plain` |
| Google Slides | `<name>.txt`, `text/plain` |

The fallback runs on exactly four reasons, logged as
`attributes.googleDrive.officeExportFallback` (one code per fallback, at most
five a request):

| Code | When |
|---|---|
| `export_too_large` | Google answers 403 `exportSizeLimitExceeded`, or the export is over 10 MiB or over the cap of the request (the Drive tools read 8 MiB) |
| `export_over_storage` | the export is over the storage the user has left, which is smaller than those caps: the much smaller text copy is tried |
| `export_unsupported` | HTTP 400: Google does not offer this export |
| `export_invalid` | the bytes fail `assertOfficeUploadBytes` |

Anything a text copy would hit as well is the item's result, not a fallback:
no access, storage full, a rate limit, reauthorize, an empty export, a deleted
file. No storage left at all is `storage_full`; an export over the storage
that is left (but not zero) falls back to the smaller text copy, which then
decides (`export_over_storage`). With `files.office` off for the user there is
no Office export and no fallback code: the text path runs directly.

Decision (BES-519, 2026-11-30): Sheets, Docs and Slides are exported as Office
files first. This reverses the choice recorded here under BES-448, which
replaced the first-tab CSV with a Sheets API map because the CSV lost tabs
and formulas. BES-448 never tried the `.xlsx` export. It was checked on
2026-11-30 with a demo Sheet: Google's `.xlsx` export keeps every formula
(VLOOKUP, a cross-tab SUMIF), the number formats and all tabs. The task that
led here (fixing a timesheet with formulas and formatting) needs the real
file: the model, and Run code where it is allowed, can open it with
openpyxl, and a corrected `.xlsx` can be saved back to Drive. The workbook
map stays as the text the model reads (now extracted from the `.xlsx` by the
same code as an upload) and as the fallback for a file whose export is not
possible, such as one over 10 MiB. The earlier note that an `.xlsx` export
"would lose the formulas" is wrong: a formula comes through as written. The
plan's "Office binaries link-only" default is still not what Office files do
here: Office files that already sit in Drive are copied as bytes (when
`files.office` is on), because the existing upload extraction handles them
without a new dependency.

Decided (BES-519, owner, 2026-11-30): a Google copy the user attached reaches
the Run code sandbox like any attachment; Run code stays off only once a
Google tool returned content in the chat
(`withholdCodeExecutionForGoogleToolContent`, section 5.2, Run code).

For a user with Besidka's client connected (`drive.file`) and Run code
access, three built-in skills (`google-sheets`, `google-docs`,
`google-slides`) guide that edit and the save back to Drive; see
`docs/skills.md`, section 5.10.

Limits, each enforced twice (from the metadata when Drive reports a size, and
while the body streams in):

| Limit | Value | Where |
|---|---|---|
| Files per pick | 5 (`GOOGLE_DRIVE_PICK_MAX`), further capped by the message's free file slots | Picker `setMaxItems`, route schema |
| One file | 20 MiB (`GOOGLE_DRIVE_FILE_MAX_BYTES`, the Office upload cap) | `too_large` |
| One export | 10 MiB (`GOOGLE_DRIVE_EXPORT_MAX_BYTES`, Google's own `files.export` cap) | `export_too_large`; Drive's own `exportSizeLimitExceeded` maps to the same code. For an Office export it is the fallback reason above, and only a text export that is also too large fails the file |
| The account's storage | what is left of the allowance, checked before the download and as the stream cap | `storage_full` (a refused write never deletes anything) |
| A download | 60 s (`GOOGLE_DOWNLOAD_TIMEOUT_MS`), covering the body | 504 becomes `failed` |

Files are copied one at a time, each with a fresh `getGoogleAccessToken`, so a
slow import never uses a token past its life and a request holds one Google
connection at a time.

**Redirects.** `googleFetchBytes` (`server/utils/google/download.ts`) uses
`redirect: 'manual'`. A 3xx is followed at most once, only to HTTPS without
credentials or a port, and only to an exact host of `GOOGLE_FETCH_HOSTS` (the
bearer token stays) or a `*.googleusercontent.com` host (the bearer token and
the `X-Goog-Drive-Resource-Keys` header are both dropped: such links carry
their own authorization, and neither credential may reach a content host). A
second redirect, a missing `Location` or any other
host fails the file with 502. Whether Drive answers `alt=media` or
`files.export` with such a redirect at all, and whether the content host
needs the bearer token, is NOT VERIFIED: the Drive download guide could not be
read during this build (the research tool was out of quota). The code covers
both outcomes and fails closed; the owner checklist settles it.

**Names.** A copy's name is cleaned before it is stored
(`sanitizeDriveFileName`): control and invisible direction characters and
path separators become spaces, runs of whitespace collapse, and a name over
255 characters is cut in its base so a short extension survives. Export
names go through the same cleaning before `buildDriveCopyName` adds the
suffix and extension.

**What the user is told.** Drive answers map to plain reasons
(`GOOGLE_DRIVE_FAILURE_REASONS`): `too_large` and `export_too_large` state
the real limit (20 MB, 10 MB); 403 without a known reason is `no_access`
("Besidka has no access to this file. Pick it again in Google Drive to give
access."); 429 or a rate-limit reason is `rate_limited`; a zero-byte file is
`empty`.

**Reuse.** A file already copied by this user, with the same `external_id`
and the same `modifiedTime` (whole seconds, as `files.external_modified_at`
stores it), is returned as `reused` and not downloaded again (the metadata
call still runs, so access is checked) only when all of these hold: the copy
has more than an hour of retention left, its R2 object still exists (a
`head` call; up to three candidates are tried, newest first), and the copy
was made after the second of the edit it carries. The last rule exists
because the stored time has one-second resolution: a copy made in the same
second as an edit could not be told apart from a second edit in that second,
so it is copied again once. Drive's `version` is read but not stored: no
schema change was allowed.

A Google-native file has up to three kinds of copy, and each reuse lookup
(`findReusableCopy`) asks for its own: `office` matches only the Office media
type of the export (`.xlsx`, `.docx` or `.pptx`), so an older `.md`, `.txt`,
`.csv` or workbook map copy of an unchanged file is never reused while the
Office export is possible; the file is exported again as an Office file.
`map` and `csv` (a Sheet) and `any` (a Doc or Slides file) are looked up only
on the text fallback.

### 12.5 What a copy is in storage

A normal `files` row and R2 object, made by `persistFile` (the upload path:
quota check before and after, `storage-stats` cache, retention, text
extraction for Office files, deletion hooks). `persistFile` takes
`externalSource`, `externalId` and `externalModifiedAt` and writes them in the
same insert, so there is no window where a copy is a plain upload. `source` is
`upload`. A copy expires with the account's retention, like any upload. The
attach-time label no longer names a number ("Saves a copy in your Besidka
files"): the period is the account's own retention setting, and a fixed "30
days" was wrong for an account with another one. Disconnect, `invalid_grant`
and account deletion delete
copies as section 9.6 describes; nothing new was needed. A Google Sheet, Doc or
Slides file exported as `.xlsx`, `.docx` or `.pptx` (section 12.4) is the same
kind of row with an Office `type`, its text columns filled by the Office
extraction, and `external_source` `google`; it counts in the `googleDrive`
category like any copy.

The Storage page and `get_settings` show one extra category,
`googleDrive` ("Google Drive copies"): `files.source = 'upload'` and
`external_source IS NOT NULL`. `uploads` now excludes those rows, so the
categories still partition `files` and the total is unchanged
(`docs/storage.md`).

### 12.6 In a message

A sent copy is a normal `file` part, so models receive it by the usual
modality and text rules, and a `data-drive-file` reference part:
`{ driveFileId, name, mimeType (the copy's media type), link }`, no content.
The link is built on `https://drive.google.com/open?id=<id>`. The server never
trusts the client's part: both `POST /api/v1/chats/[slug]` and
`PUT /api/v1/chats/new` drop every `data-drive-file` part of the request and
rebuild one after each `file` part whose stored row is the sender's own
Google copy (`resolveDriveFileParts`, one more `getOwnedFilesByStorageKeys`
lookup only when the message has file parts). So a copy attached later from
the library gets its reference too, and a forged id, name or link never
reaches storage. The composer builds the same parts (`withDriveFileParts`) so
the live message shows the link before a reload.

The data rules (section 5.3) are unchanged and tested end to end:
`resolveSendGoogleContent` finds the Google copy at send start and flags the
chat before the guard, so a send on a refused model answers 403 before the
file is converted or any message is stored, and on an allowed model the chat
becomes flagged (`tests/integration/api/chats-google-data-guard.spec.ts`).
When a copy is attached in an existing chat the composer also marks the chat
as holding Google data (`useChatGoogleData`), so the model picker greys the
refused models at once. In a new chat there is no slug yet, so the picker
updates after the first send; the server refuses a refused model with the same
reason either way.

`PUT /api/v1/chats/new` runs the same resolvers as the send route: it calls
`resolveSendGoogleContent` on the new message and inserts the chat with
`google_data_at` already set when the message holds a Google copy, so a chat
created with a Drive file is flagged from its first row (it was not before,
and the flag then waited for a second send). It also refuses a research send
(`research: true`) whose message has file parts, with 400 "Deep research only
supports text-only prompts for now", so a Google copy is never put in a
research job.

### 12.7 Shared chats and the context panel

- A public share shows a Drive file by its name only: `filterPublicParts`
  rewrites the reference to `{ driveFileId: '', name, mimeType: '', link: '' }`,
  so a visitor gets no id and no link, and `Chat/DriveFiles.vue` renders no
  anchor. The Google copy itself is never granted to a share (section 5.3), so
  there is no file download in a share even with the stored Google opt-in; the
  brief that asked for a download with the opt-in contradicts section 5.3 and
  that section was kept.
- The chat context panel lists a Drive file under Inputs as kind
  `drive-file` (the `drive-files` section, `public`): the Drive icon, the name,
  and for the owner a link that opens it in Google Drive. The plain
  "Attached file" row of the same copy is skipped. In a share the item is the
  name only.
- Matching is by id, not by position. A public share drops the copy's `file`
  part (it is never granted) and keeps the reference with an empty id, so the
  part before such a reference is another file. The context builder pairs a
  reference with the `file` part before it only while the reference carries
  its Drive id (the send routes insert it there from the stored row with that
  id); a name-only reference neither borrows the previous file's tokened URL
  nor hides that file's own row (`isPairedDriveReference` in
  `server/utils/chats/context/sections.ts`).

### 12.8 Content Security Policy

The app sends one policy on chat pages, `frame-src` (artifact frames, section
`docs/artifacts/panel.md`), and no `script-src`, `connect-src` or `img-src`.
Adding any of those would restrict every script and request of the app, so
none was added; the Picker's script, its API calls and its images already
work. What blocks the Picker is the existing `frame-src`, so only that
directive grows, and only by a path:

```
frame-src 'self' <artifacts origin> https://challenges.cloudflare.com https://docs.google.com/picker https://docs.google.com/picker/
```

`GOOGLE_PICKER_FRAME_SOURCES` holds the last two. In CSP, a source with a
path and no trailing slash matches that exact path, and one with a trailing
slash matches everything below it; the query is ignored in both. So the
Picker page (`https://docs.google.com/picker?...`) and anything under
`/picker/` load, and the rest of `docs.google.com` (Forms and its
`formResponse`, Docs, Sheets) and `drive.google.com` do not. A page with no
trailing-slash form would not match `picker?foo=bar`, and one with only the
slash form would not match the Picker page itself; both are listed for that
reason, and a matcher spec pins both outcomes (`formResponse` not matched,
`picker?foo=bar` matched).

Who gets it: only a response for `/chats/...` (`applyArtifactFrameSrc` in
`server/plugins/artifacts-frame-src.ts`), only while
`NUXT_PUBLIC_GOOGLE_PICKER_API_KEY` is set, and only for a user whose
`google.drive` flag is active when the render already loaded the user's
feature state (`isGooglePickerFrameAllowed`, which never loads the state
itself, so there is no extra D1 or KV read). The SSR features plugin
normally loads that state through the page's own event context, which
memoizes it on `event.context.features`; that this holds for every render
path of a chat page is NOT VERIFIED. When the render left no state on the
event, the answer falls back to the key alone, which is the earlier
behavior. Shared chats, `/artifacts/<token>` and the admin pages never get
the Google source.

The fallback stays `true` on purpose (BES-467, audit item G). Reading Nitro
2.13 and h3 1.15 (not run on a preview): the SSR plugin calls
`/api/v1/features` through `useRequestFetch()`, which hands the page's
`event.context` to the inner request as `req.__unenv__`, but Nitro's
`onRequest` builds a new context object for the inner event from
`_platform` only (`event.context = { _platform, ...fetchContext._platform,
...event.context }`). The feature state that the inner request memoizes is
therefore most likely on the inner event, not on the page's event, so the
page's `render:response` hook usually finds no state and the fallback is the
normal case. Making the no-state answer `false` would then remove the Picker
frame source for every user, flagged or not. What the fallback allows is only
a `frame-src` entry for `docs.google.com/picker` in the HTML of `/chats/...`
for a user without the flag, when the public key is set; that user cannot open
the Picker, because its token route, the `+` menu entry and the tools all
need the flag and a connection. The alternatives, each an owner decision:
load the state in the hook with `useFeatureContext(event)` (one more D1 batch
and KV read per chat page render, which also repeats the work of the SSR
plugin), or have the SSR plugin's request share the page's context. Neither
was built.

The same sources are added by the meta tag the artifact frame inserts on a
client-side navigation into a chat (`ensureArtifactFramePolicy`, which can
only add restrictions after it is inserted), under the same conditions: the
public key is set, the `google.drive` feature is active for the user, and
the route is a chat route. The server header and the client tag agree
because both read the same `GOOGLE_PICKER_FRAME_SOURCES` and
`isGooglePickerPagePath`. A meta policy that was inserted without the Google
sources stays for the life of the document, so a user who gains access
mid-session needs a reload (the `blocked` message says so).

To verify: open `/chats/new` on a preview with the key set, open DevTools,
Console and Network, press "+", Google Drive. The Picker's frame must load
from `docs.google.com/picker` with no "Refused to frame" message. Whether
the Picker loads its UI from another frame host (for example
`content.googleapis.com`) is NOT VERIFIED; a console message names the
missing host, and the owner checklist below lists it.

A known gap: a document loaded on a shared chat, an artifact link or an admin
page keeps its own `frame-src` after a client-side navigation into a chat (for
example after branching a share), so the Picker frame is blocked there. The
composable listens for `securitypolicyviolation` during a pick and answers a
`blocked` failure, "Reload the page and try again", at once, instead of
waiting 20 seconds and blaming the Google sign-in. A related residue: a meta
policy inserted on a chat page persists after a client-side navigation to
`/shared/...`, where the Google source stays allowed until the next full
load. The source is path-scoped, no Google script runs there, and a
public viewer never has the Picker, so this is accepted.

### 12.9 UI states and the owner's real-account checklist

Menu row and chips: the row is one line, "Google Drive", hint "Saves a copy in
your Besidka files", with a badge while files are being copied.
Not connected or needing re-authorization: one dialog, "Connect Google Drive on
the API Keys page to attach files from it.", with Open API Keys (the Google
tab) and Not now. A file being copied shows a chip with the Drive icon and an
indeterminate progress bar; a failed file stays beside the chips with its
plain reason and a dismiss button (also reported in a toast); a copy shows the
Drive icon and can be detached like any attachment. A Sheet, Doc or Slides file
that was exported as Office is an ordinary Office chip (`<name>.xlsx`,
`.docx`, `.pptx`). Only a text fallback copy keeps the Sheets notes: a Google Sheet that could only be read as its first tab adds
a toast that says so (section 12.16).
Failures of the Picker itself (script
blocked or timed out, the Picker not opening, which is how a missing Google
sign-in in this browser shows, a Drive refusal, idle for 15 minutes) are
toasts with what to check.

Branding: the text is always "Google Drive" in full. The mark is Google's
official multicolor Drive logo, unmodified (owner decision of 2026-11-22: the
generic `lucide:hard-drive` icon was also Besidka's own Storage icon, and a
colored mark gives the association). Since BES-468 it is `google-brand:drive`,
Google's own `drive_2026` SVG in the local `google-brand` collection (see
`docs/nuxt-icon-collections.md`); it replaced `logos:google-drive` from the
Iconify `logos` collection, which is no longer used for Drive. Google's rules:
resize only, no other change, no tint, a tooltip on an icon button, and
Besidka's own logo larger when the two appear together. The marks live in
`shared/utils/google-brand-icons.ts` (`GOOGLE_DRIVE_ICON`, `GOOGLE_GMAIL_ICON`,
`GOOGLE_CALENDAR_ICON`), never take a `text-*` color, opacity or filter, and
render as a background image, not a mask. Google's Drive branding page also asks
for the sentence "Google Drive is a trademark of Google Inc. Use of this
trademark is subject to Google Permissions" in the app title or description
when the logo is used; Besidka now shows it once, in small muted text, in the Google Drive panel on the
Connectors page (`GoogleDetailPanel.vue`, under the description; owner decision
of 2026-11-28, BES-479; row 9 of the pre-check). The Storage page and its search row keep
`lucide:hard-drive`; they are not Google Drive.

Partner Marketing Hub (BES-479, owner decision of 2026-11-28). Google's
Partner Marketing Hub page "How to show Google's brand" asks apps to create a
Hub account and request permission to use Google product icons (Gmail,
Calendar, Docs, Sheets, Slides), and it has no in-app exemption; the Hub's
co-branding page allows icons in a UI that indicates an action. The Drive logo
needs no pre-approval (the Drive API branding page covers it), and the
trademark sentence above ships (#1121). The Hub request is knowingly NOT made:
the icons only show which Google service a tool action uses, not to promote
Besidka or to mislead.

Home page (BES-734, owner decision of 2026-12-25). The feature grid on the
public home page has one tile each for Google Drive, Gmail and Google Calendar,
with the product's own color logo next to its full name. The Hub request is
knowingly NOT made for these either: the logos point at integrations that the
app really has, they do not advertise Besidka with Google's name or suggest a
partnership. The risk is known and accepted: the Hub page has no exemption for
this use, and a public page is more visible than the app. If Google asks, act
then: remove the Gmail and Calendar logos from `content/index.md` (a line icon
in the style of the other tiles takes their place) or request the permission.
The Drive logo needs no pre-approval.

NOT VERIFIED without a real Google account, to check on the preview (a test
account with `drive.file` consent; the consent screen is "In production" since
2026-11-28, section 4.5):

1. Connect, press "+", Google Drive: the Picker opens, and no
   "Refused to frame" message appears (section 12.8).
2. Pick a Doc, a Sheet, a PDF, a PNG, a file someone shared with you, a file
   from a shared drive: each becomes a chip; the Sheet, the Doc and a Slides
   file are Office chips named `.xlsx`, `.docx` and `.pptx` (BES-519), and only
   a Sheet whose export is over 10 MB or refused shows the tab count of the
   workbook map (or "First tab only" with a technical code).
3. Pick a file you have no access to, or one the owner locked from download:
   a plain per-file reason, the others still attach.
4. Ask about each file; check the Drive link under the message and in the
   context panel.
5. In the Network tab, note whether a download answers with a redirect and to
   which host (section 12.4); a failure shows as a file that "could not be
   copied".
6. iOS Safari and the installed PWA: signed in to Google, signed out, and with
   a second Google account in the browser; does the Picker open, return to the
   chat, and keep the draft? Then Web Inspector, Storage, for cookies the
   Picker leaves (for G-10).
7. Wrong or missing app id: what the Picker shows (question 1).
8. After a revoke at Google and a reconnect, whether an earlier file can still
   be picked and read (question 3).
9. Disconnect: the copies are gone from Files and Storage.
10. The exact frame URL the Picker loads, in DevTools, Network, filter
    "picker": it should be `https://docs.google.com/picker?...` (matched by
    the path-scoped source). If it is another path or host (for example
    `docs.google.com/picker/v2/...` is fine, but `content.googleapis.com` or
    `docs.google.com/static/...` is not covered), add that exact path to
    `GOOGLE_PICKER_FRAME_SOURCES` and nothing broader.
11. The 20 s "the picker did not open" timer: a slow network or a first
    Google sign-in can take longer to show the frame. If real users hit it,
    raise `GOOGLE_PICKER_LOAD_TIMEOUT_MS` in
    `app/composables/google-picker.ts`; the timer stops at the Picker's own
    `loaded` event, so it only covers the time before the frame reports in.
12. Frame hosts, once more with the browser console open on a full pick and
    import: no "Refused to frame" for any host other than the Picker path.
    This is the item that decides whether `frame-src` needs one more entry.

### 12.10 Against the pre-check, the ticket and the plan

Pre-check rows 4, 8, 9 and 15 (`docs/legal/prechecks/google.md`): the
attach-time label keeps the row 4 sentence but no longer the number of days
("Saves a copy in your Besidka files"): the retention is the account's own
setting and the number was wrong for an account with another one, so the
label is now shorter than the row 4 sentence, a point for the owner to
settle with the pre-check (reading the real period client-side is possible
through the file policy route and was not built). Deletion on disconnect or
`invalid_grant` is section 9.6 (copies are also removed with the account).
There is no "keep as an ordinary
file" option. Row 8: the key and project number are public values, the Picker
runs only on Besidka's client, and the owner's client has no Picker. Row 9:
"Google Drive" in full on the row and in every label; the mark is a generic
icon, not the logo (section 12.9), a point for the owner. Row 15 concerns Save
to Drive and is built in section 13.

Where BES-278 differs from what was built, and the brief won:

- The ticket sends a `data-drive-file` part from the client with an id and a
  mode, and re-fetches metadata on send. Here the copy is made before the
  send as a normal `file` part, and the server rebuilds the reference from
  the stored row (section 12.6). There is no live sync, no link-only mode and
  no pasted-link detection. The Drive tools (section 13) refresh a copy on
  read; there is still no link-only mode and no pasted-link detection.
- The ticket sets a 5 MB snapshot cap. This build uses 20 MiB, the Office
  upload cap, because copies are normal files (section 12.4).
- The ticket hides snapshots from the Uploaded list behind a `drive` source.
  Copies stay in the Uploaded list here and have their own storage category;
  the Drive tab (section 12.12) is a filtered view of the same rows and did
  not move them. They stay out of MCP `list_files` and `read_file` as before
  (`fileHoldsNoGoogleContent`).
- The ticket and the plan mention a CSP with script, connect and image
  sources. The app has no such directives, so only `frame-src` grows
  (section 12.8).
- The plan's default "Office binaries link-only" is not followed (section
  12.4), and the brief's "download with the opt-in" for a share is not built
  (section 12.7).
- `version` is read from Drive but not stored (section 12.4).

### 12.11 Not built, and known limits

- No Drive search, no Gmail or Calendar. The file manager has a Google Drive
  tab (section 12.12); the Drive tools for the model and the one-file save to
  Drive are section 13.
- When the Calendar child adds `calendar.events` to Besidka's client, the
  Picker token route will refuse every grant that holds it (section 12.3):
  an access token cannot be narrowed, so that child must give the Picker a
  Drive-only grant (a second client or a separate consent), not widen this
  route.
- A copy is a snapshot: a Drive edit shows up when the file is picked again,
  refreshed from the Drive tab (section 12.12) or read by the model (section
  13 refreshes a changed original and makes a new copy; the older copy stays
  with the messages that used it).
- A resource key is used for the copy but not stored, so a later "Open in
  Google Drive" for a file shared only by link may ask for access, and a
  refresh of such a copy, from the Drive tab or by a Drive tool, may answer
  "no access" until the file is picked again.

Section 12.12 (the Drive tab) follows section 13 in this file, because the two
children were merged in that order.

## 13. Drive tools (tools child, G-5)

Built on `feat/google-drive-tools`. Three tools for the chat model and a
"Save to Google Drive" button. Code: `shared/utils/google-drive-tools.ts`,
`server/utils/google/{drive-tools,drive-picked,drive-save,drive-upload,
tool-output}.ts`, `server/utils/tool-approval/google-send-candidates.ts`,
`server/api/v1/google/drive/saved-files/index.post.ts`,
`app/composables/google-drive-save.ts`,
`app/components/Chat/{SaveToGoogleDrive,Reasoning/GoogleStep}.vue`,
`app/utils/google-step.ts`.

### 13.1 The tools

Every tool is a `google__` tool built by `buildGoogleDriveTools` with
`buildGoogleApprovalEntry` (section 5.2) and wrapped with `withFollowUpTurn`,
so the model can use the answer in the next step. Each description carries
the untrusted-content sentence, and every result that carries Drive text wraps
it in `<untrusted_tool_result connector="google" tool="...">` through the
same `frameUntrustedResult` the connector results use (a copy of the closing
tag inside the text is neutralized). File names reach the model only inside
the frame: each tool has a `toModelOutput` that hands the model the output
without its `references` (the stored part keeps the name and link for the
card). The stored parts are turned into model messages in one place,
`buildResumedAssistantMessages`, for an approval resume and for a `{ continue }`
round alike, and that seam strips every Google reference's title and link
(`withoutReferenceNames`, the same function the stash uses) from every Google
part, whether its body came from the stash, is missing or the part is a plain
stored one, because `toModelOutput` does not run when stored parts are
converted without their tools. The search answer continuation drops tool
history altogether (`withoutToolHistory`), so no Google part reaches it. Tests:
the seam (`google.spec.ts`), a round and an approval resume through the route
(`chats-tool-approval-continuation.spec.ts`) and the search answer
continuation (`search-answer-continuation.spec.ts`). Every input schema is
strict, and an id of the wrong shape answers the "not one of the files the
user picked" sentence instead of a schema error. The model's file id is the
`file_id` of the list or the `fileId` of an earlier page, never a Drive id.

| Tool | Kind | Input | Output | Limits |
|---|---|---|---|---|
| `google__drive_list_picked` | read | none | `references` (for the card), `count`, `files` (one framed line per file: `file_id`, name, type, size, copied at, changed in Drive) | One D1 query, no call to Google; newest copy per Drive file, at most 50, the 64 KiB cap |
| `google__drive_read_file` | read | `fileId` (the `file_id` the list returned, or the `fileId` of the previous page), optional `offset` | `references`, `readable`, `file` (`fileId`, type, size, `totalCharacters`), `content` (framed text), `isTruncated`, `nextOffset`, `truncationNote`, `note` | Text and Office files: the extracted text of an Office copy (`loadOfficeText`; since BES-519 a Google Sheet, Doc or Slides file is an `.xlsx`, `.docx` or `.pptx` copy, a spreadsheet read as the workbook map of every tab with values, formulas and number formats, a document as Markdown), and `text/*` (the text fallback copies: Docs as Markdown, Sheets as a workbook map or the first tab in CSV, Slides as text; plain text, Markdown, CSV), JSON, XML, YAML and `+json` and `+xml` types; 40 KiB of text per call and the whole JSON under 64 KiB (`fitGoogleToolOutput` halves the text budget until the serialized output fits), copy or extracted text up to 8 MiB; a PDF or image is not readable |
| `google__drive_save_file` | write | `fileId` (a Besidka file id), optional `name`, `convert`, `nextTo` | `references`, `saved`, `alreadySaved`, `converted`, `placedNextTo`, `link`, `message` | One file per call, up to 5 MB, Allow once only (Always allow only on the own client, 13.2) |

Since BES-486 the save tool's description says "The user may be asked to
approve a call" instead of "the user is asked to approve every call", because
an Always allow on the own client runs it without a prompt. Only the save's
description changed: its definition hash changes once, which drops nothing
lasting (a write has no chat grant; only an approval pending across the
deploy is denied as changed). The list and read descriptions still say the
user is asked, and stay as they are on purpose: a new hash would drop every
existing "Allow in this chat" grant of those two tools.

A refusal or a Google failure is a thrown error with a sentence the model can
read, never a result: only real Drive data or a finished save is an
`output-available` part, so a failed call never sets the sticky chat flag
(`holdsStickyGoogleFlagTrigger`, section 5.3), while the send keeps its
transient taint. A file that is neither text nor an Office file (a PDF or an
image) answers `readable: false` with no call to Google, its name framed.

**Cost and pacing.** Calls of one send run one at a time (a per-send chain), so
a step that batches calls never runs them in parallel. At most 30 Google Drive
tool calls count for one message across its rounds and approvals
(`GOOGLE_DRIVE_CALLS_PER_MESSAGE`; the calls the reply already holds are read
from its stored parts, `priorGoogleCalls`): enough for a list, a dozen files
with a few pages each and a save or two, where the shared per-turn cap
(12 per turn, 10 rounds) would allow up to 120. The call after the limit is a
thrown sentence that tells the model to report what it did. Only the first
page (`offset` 0) of a file may refresh the copy, and the send remembers the
copy it refreshed, so a second first page of the same Drive file does not call
Google again. Every later page reads exactly the copy whose `fileId` the model
passes, with no call to Google, so all pages of one read come from one
version. A refresh never downloads or exports more than the 8 MiB the tool
reads (`maxBytes` of `importDriveFiles`), so a larger file is refused from its
metadata or cut off the stream, never copied just to be refused.

**Reading.** The tool reads only files the user picked: the id must be one of
the user's own `files` rows with `external_source = 'google'`, checked before
any call to Google (and before the token is read). The Drive id always comes
from that row, never from the model. For text, the copy is made current
through `importDriveFiles`, the code the Picker uses: an unchanged original
(same `modifiedTime`) is one metadata call and the stored copy is read; a
changed one is exported again as a new copy. Since BES-519 that import makes a
Google Sheet, Doc or Slides file an Office copy, and an older text copy of an
unchanged file is replaced by an Office one on the first page too (an Office
export over 8 MiB, the tool's cap, falls back to the text copy, section 12.4).
What is read is decided by the copy that is current after the refresh: for an
Office copy, the text Besidka extracted from it (`loadOfficeText`), paged like
stored text; a copy whose text could not be extracted, has none or is over
8 MiB answers a plain sentence, never the raw file. The read description
changed again with BES-519 (as it did with BES-448), so its definition hash
changed and the chat grants for this tool lapse once and ask again. When
Google answers busy or is
unreachable, or the user's storage is full, the last copy is read and the
answer says which of the two reasons it was and that the copy may be out of
date. Other failures map to sentences (no longer returned, reconnect Google
Drive, no access, too large, no download right, empty). An offset past the end
explains itself, and an answer that could make no progress (the output budget
reached zero) is an error instead of a loop. Pages are cut on character
boundaries, tested by reassembling every page of a text with 1-, 2-, 3- and
4-byte characters against its source.

**Saving.** `saveFileToGoogleDrive` is the one function behind the tool and
the button. The file must be the user's own and not a copy of a Drive file
(it already lives in Drive: refused). It never overwrites: the request is
`files.create`, always a new file in My Drive, named by the optional `name`
(cleaned) or the Besidka name, with the stored media type. A file with
`files.drive_copy_id` answers `alreadySaved` with that link and makes no call.
The save takes the file with one atomic D1 update of `drive_copy_id` to
`pending:<epoch ms>` (a claim older than two minutes is abandoned and can be
taken over), so two parallel saves cannot both reach Google; the loser gets
"already being saved". The claim is released when Google answered with an
error (nothing was created) and replaced by the Drive id on success. When a
timeout or a throw comes after the upload started, the claim stays until it
expires and the answer says the outcome is unknown (`unconfirmed`), so the
model cannot create a duplicate at once; if a takeover replaced the claim
while the first upload ran, the first saver answers that the file may exist
twice (`not_recorded`), never `saved`. No column was added. When no Besidka
connection is active any more (a disconnect, an `invalid_grant`, a different
Google account replacing the connection), `deleteGoogleDerivedFiles` also
clears `files.drive_copy_id` for the user (`clearSavedDriveCopyIds`), so
"already saved" never returns a link into an account that is no longer
connected. Readers of the column use `readSavedDriveCopyId`.

The upload (`server/utils/google/drive-upload.ts`) is the documented
multipart upload of `files.create` (Google Drive "Manage uploads": "POST
https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", body
`multipart/related` with a JSON metadata part, then the file part; multipart is
for files of 5 MB or less, which is why saves stop at 5 MB). We add
`supportsAllDrives=true` and send only `{"name": ...}`. The host
`www.googleapis.com` was already in `GOOGLE_FETCH_HOSTS`, so no allow-list
change; `googleFetchJson` got one new optional field, `rawBody`, with a 60 s
timeout for the upload. Drive answers `storageQuotaExceeded` as "your Drive
storage is full".

**Saving an Office file back (BES-519).** Two optional inputs of the save
(`convert` and `nextTo` on the tool and the function; the route takes only
`convert`). The "Save to Google Drive" button posts only `{ storageKey }`.
Since BES-531 the button variant on a DOCX, XLSX or PPTX (document cards,
the document preview, Office output files) is one "Save to Google Drive"
menu with two choices, the Google file (Doc, Sheet or Slides), which posts
`{ storageKey, convert: true }`, and the Office file as it is; the click is
the consent, as for a plain save, and the same content check below applies. A file keeps one Drive
copy, so after either save the button shows "Open in", naming Google Docs,
Sheets or Slides for a converted copy. A PDF and the icon variant offer no
conversion. `convert: true` on an `.xlsx`, `.docx` or `.pptx`
(`getDriveConversionTarget`, `shared/utils/google-drive.ts`) adds the Google
target type to the multipart metadata (`application/vnd.google-apps.`
`spreadsheet`, `document` or `presentation`, the Office bytes stay the file
part), so Drive makes a Google Sheet, Doc or Slides file, and the Drive name
drops the Office extension (`stripOfficeExtension`). Any other type answers
`not_convertible` (400) with no claim and no call to Google. After the bytes
are read and before any upload, a converting save runs
`checkOfficeConvertContent` (`server/utils/google/drive-convert-check.ts`):
it reads the ZIP with `OFFICE_UPLOAD_ZIP_LIMITS`, inflates only the parts it
scans through `fflate`'s streaming `Inflate` with the declared size as a cap
and 50 MB in all (more is `unreadable`), and streams them through a small
XML scanner (comments, processing instructions and CDATA handled, tags and
formulas over 64K characters fail closed). A decoded chunk with no element
the scanner decides on (`INTEREST_PATTERN`: a formula element, `cfvo`,
`Relationship`, `webPr`, or any `<!` or `<?`) is skipped while the scanner is
idle, from its start to its last `<`, so a tag split across two chunks is
still read whole; a NUL character is refused before that. It refuses with
`convert_external_content` (400, `invalid_input` in the tool-call log, the
claim released) when a spreadsheet formula (cell `<f>`, conditional and
validation formulas, table `calculatedColumnFormula` and `totalsRowFormula`,
the `val` of a `<cfvo type="formula">`, defined names in `xl/workbook.xml`)
calls IMAGE, IMPORTXML, IMPORTHTML, IMPORTDATA, IMPORTFEED or IMPORTRANGE,
when the package has `xl/externalLinks/` parts, when `xl/connections.xml`
holds a web query (a `<webPr>` element or a `url` attribute), or when any
`.rels` part, in any of the three formats, has a `TargetMode="External"`
relationship whose type does not end in `/hyperlink` (an image, an OLE
object, an attached template, a frame). Only the unprefixed `Type` and
`TargetMode` (and `type` and `val` of a `cfvo`) are read: a prefixed
attribute with one of those local names, or an attribute that repeats, is a
tag a parser could read another way and answers `unreadable`. A
package it cannot check answers `not_convertible`. A save without
`convert` is not checked. `nextTo` is the
Besidka file id of one of the user's Google copies (a `files` row of this
user with `external_source = 'google'` and a Drive `external_id`; anything
else answers `next_to_not_found`, 404, before the claim and the token). After
the bytes are read, one `fetchDriveFileParents` call (`fields=parents,driveId`)
reads the original: exactly one parent and no `driveId` names the folder; an
unreadable original, no or several parents, or a shared drive leaves it out.
Then one `fetchDriveFolderAccess` call (`fields=ownedByMe,shared,driveId,`
`capabilities(canAddChildren)`, `server/utils/google/drive.ts`) reads the
folder, and only a folder that is readable, `ownedByMe: true`, with
`shared` exactly `false` (a missing value is not allowed), no `driveId` and
`canAddChildren: true` goes into `parents`
(logged as `folderRead: 'refused'` or `'shared_or_not_own'` otherwise), so
the save never writes into a shared folder or a shared drive, as the
Privacy Policy says. When the upload with a parent is still refused as
`no_access` (403 or 404), the save uploads once more without it. Every
fallback answers `placedNextTo: false` with "Saved to My Drive, not next to
the original, because that folder is shared or not yours." On Besidka's
`drive.file` client the parent folder is usually not readable (the app was
never granted it), so `nextTo` then saves to My Drive there; NOT VERIFIED
against the live API. Quota,
rate-limit and reauthorize failures are not retried. The one-save rule is
unchanged: a row with a Drive copy answers `alreadySaved` (with `converted`
and `placedNextTo` false, nothing applied), so a changed version is a new
file. Logs carry booleans and status codes only, never a name or an id. Only
the save's description and input schema changed: its definition hash changes
once, which drops nothing lasting (a write has no chat grant; only an approval
pending across the deploy is denied as changed). The approval text names the
conversion and the folder choice. Not verified against the live Drive API:
whether `drive.file` can read `parents` of a picked file and what status
Google answers for an ungranted parent folder (the retry covers 403 and 404).

**Run code files and the save (BES-519 preview run).** A file Run code makes
is stored only at the end of a step, and on OpenAI only when the reply cites
it (`container_file_citation`), so the model cannot save it to Drive in the
same reply; a model that tried saved an older file with a similar name from
another chat instead. The fix is guidance only, no stream change: the Run
code instruction (`CODE_EXECUTION_INSTRUCTION`,
`server/utils/code-execution/send.ts`) says a file reaches the user only when
the reply links it by its sandbox path, that it is stored after the reply
ends, and to point the user to Save to Google Drive on the file or a next
message; the save's description says a file Run code made in this reply
cannot be saved until the reply has ended, never to save a different or older
file in its place, and to find an earlier one by its exact name with
`besidka__list_files` (newest first). The description changed again, so the
save's definition hash changes once more, with the same effect as above (only
an approval pending across the deploy is denied as changed).

The model finds the id of a file an earlier reply made in the history line
"Files made in this reply: <name> (file_id: <id>)"
(`docs/chats/model-switch-context.md`), and the `drive_copy` refusal points
to that line, to `besidka__list_files` and to the file Run code or
`create_document` made, instead of telling the model to open the original.

### 13.2 When the tools are offered

`buildGoogleSendToolCandidates` runs only when `planGoogleSendTools` calls it:
tool approvals active and `google.drive` active (so a user without the flag,
and every send with approvals off, costs no query and gets no gateway
safeguards), and on a gateway only when the chat already holds Google data (a
Drive file attached through the Picker flags it; decision D2 of 2026-11-22).
It then reads one `google_connections` row (Besidka's client) and offers the
three tools only when its status is `active` and the granted scopes hold
`drive.file`. No candidate (and so no tool, and no gateway safeguards) for no
connection, `needs_reauth`, `revoked`, a missing `drive.file`, or a
bring-your-own connection. When a connection is `needs_reauth`, the
candidates carry it in `expiredClients` and the system prompt gets one fixed
sentence (`buildGoogleReconnectInstruction` in
`shared/utils/google-tools-withheld.ts`, BES-650): which tools are missing,
that the connection has expired, and where to reconnect it. Before that the
model did not know, and made a local file in place of the Google one. The
sentence holds no account data and gives way to the refused-model sentence.
On a direct provider nothing about the gateway
changes. After that `getGoogleSendTools` offers nothing when the send would
register no other function tool (`toolCallingAllowed`, the route's predicate
for memory, Besidka and connector tools: a model without tool calling, a
forced tool choice, exclusive native web search or image generation),
nothing when the chat holds no Google data and the send declares a provider-run tool that stays callable
after a read (direct Anthropic with any provider tool; section 5.3, built option (b)), withholds all of them from a
model that may not receive Google data, and `withGoogleSendTools` removes any
other `google__` tool. The "+" menu says it in one sentence behind an info
button on the Google Drive row (`GOOGLE_DRIVE_TOOLS_HINT`, a click-to-open
note like Web search and Use memory, never an always-visible paragraph): the
model can list and read the Drive files you picked, and save a Besidka file to
Drive, each time you allow it; with Anthropic web search or Run code
or in a gateway chat, attach a Drive file first. The wording
follows the code: the save tool saves a Besidka file (it refuses a Drive
copy), and the Anthropic block applies only while the chat holds no
Google data yet (`hasUnremovableProviderTool` with `holdsGoogleData`), after
which the send withholds web search instead; Run code stays with attached
copies only (BES-519), and then only the Google tools that return no content
and the picked-file list are offered with it (section 5.2, Run code). The chat route also counts them as
approval-gated tools (`isApprovalGatedToolName`), so a paused Google tool
never starts the answer guarantee continuation that web search uses. Calls
count in the shared built-in cap (`TOOL_APPROVAL_BUILT_IN_CALLS_PER_TURN`, 12
per turn) and in the per-message cap of 13.1.

Approvals (section 5.2): the list and the read ask with Allow once or Allow in
this chat; the save asks every time with Allow once only (a chat grant never
runs it). Always allow runs one of the three without a prompt only while the
owner's own client runs it (below and section 17.7); on Besidka's client a
stored Always allow reads as Needs approval. "Allow once" is first and the
only primary button. The chat option says what it covers for these two tools
(`GOOGLE_TOOL_CHAT_GRANT_LABELS`, read by `getApprovalButtons`): "Allow
reading any file you picked from Google Drive in this chat", and "Allow
listing the files you picked from Google Drive in this chat", because the
grant covers every Drive copy of the account, every page and every batched
call, not the one file the card names. The approval text names the file:
`Read "Plan.md" from Google Drive`, and for the save the cleaned name with its
size and date so two files with one name differ: `Save "Report.md" (12 KB,
created 2026-11-22) to your Google Drive as "Final.md"` (one lookup at the
pause, `describe`; the summary without a name when the file is gone).

**Which client runs them (BES-486, decided 2026-11-29).**
`resolveGoogleToolClients` (`server/utils/google/tool-client.ts`) decides
once per send, from the rows and the gate verdict the send already read (no
extra query; a user without `google.byo` costs none), whether the three tools
run on the owner's own client. They do only when all of these hold:

1. the own client's connection is `active`;
2. Besidka's Drive connection is `active` with `drive.file`. It is still
   needed to offer the tools at all: the files come from its Picker, and the
   allow-list is the user's `files` rows with `external_source = 'google'`,
   whichever client runs the call;
3. both connections are on the same Google account (`googleSubject` equal
   and not empty), so a grant given for one account never reads or writes
   another account's Drive;
4. `checkGoogleByoAccess` answers `allowed` (verified email, `google.byo`);
5. the own connection grants the scope the tool needs: the list and the read
   take `drive.readonly`, else `drive` (any of them, `drive.readonly`
   preferred); the save needs `drive`. With `drive.readonly` alone the list
   and the read run on the own client and the save on Besidka's.

Otherwise the tools run on Besidka's client exactly as before. The read binds
the chosen token at build time (`readPickedDriveFile` and `importDriveFiles`
take a `token` spec; the default stays Besidka's `drive.file`), and so does
the save (`saveFileToGoogleDrive({ token })`). The Picker routes, the Drive
tab Refresh and the "Save to Google Drive" button (13.4) keep Besidka's
client. Each entry carries the client as `googleClient`, which never enters
a definition hash or the pending record. Logs carry
`attributes.google.driveToolClient` (the state: `usable`, `no-flag`,
`not-eligible`, `flag-off`, `none`, `revoked`, `needs_reauth`, `no-scope`,
`besidka-not-active`, `other-account`), never an id or an email.

The token spec of a tool bound to the own client also carries the Google
account the send resolved (`expectedGoogleSubject`, the own connection's
`googleSubject`). `getGoogleAccessToken` answers `needs_reauth` with no
token, and changes nothing, when the own connection is now on another
Google account, and a row read again during a refresh must stay on the
account of the first read. So a reconnect of the own client to another
account during a send never lets an Always-allowed save or first-page read
run on that account's Drive. The Gmail, Calendar, Drive search and Drive
write tools carry the same account from the own connection row the send
read (`buildByoCandidates`).

No fallback to Besidka's token inside a call: a read or a save bound to the
own client that finds it gone at execute (`not_connected`, `needs_reauth`,
`missing_scope`, another account, or the gate refusing with a 404) fails
with the usual model-readable error ("reconnect Google Drive") and never
retries on Besidka's token. A gate refusal and every token answer that is
not `ok` are mapped to `reauthorize`, not to the transient `failed` code, so
the read does not fall back to the last stored copy either. A token refresh
that throws for another reason (a Google 5xx, a timeout, a busy refresh
lock) is mapped to `failed` as on Besidka's client, so a read may then
answer from the user's last stored Besidka copy, as before: no Google
access happens and no other account is touched. The next send resolves
again and runs on Besidka's client, which asks.

Not every call bound to the own client touches a token: the list (a D1
query), a read past its first page (it reads the copy the model names) and a
`readable: false` answer never ask Google for a token, so their Always allow
rests on the send-time resolution alone and is not re-gated at call time.
They read only the user's own Besidka copies. Flagged for the owner.

A read on the own client refreshes a changed original into an ordinary
Google copy (`external_source = 'google'`, section 10.6), so paging, the
Drive tab and the deletion rules work the same.

Taint. A read and the list taint the send and record the Google read source
as every Google tool did. The save returns no Google content, so it is
registered with a static property, `returnsGoogleContent: false`
(`GOOGLE_TOOL_PROPERTIES` in `shared/utils/google-tool-approvals.ts`, default
true for every tool that is not listed there, so an unregistered or
undescribed `google__` tool still taints): `buildGoogleApprovalEntry` gives it
no taint and no read source, `hasGoogleToolResult`,
`isGoogleToolResultContent`, `createToolRoundApprovalState` and
`withGoogleDataFlag` read the property, and its part does not re-flag the chat
on the next send or clear a share opt-in. Exception: when the file being saved
carries the derived mark (`files.google_derived_at`, set on a file written in
a Google-derived send), the entry's `taintsRun` lookup (one D1 read, run by
the cleared-call guard before the tool) taints the send like any Google call,
because the answer names that file. The exception reads that one column. A
Drive copy (`external_source = 'google'`) is not part of it: the save refuses
a Drive copy before anything is sent (13.4), so it never reaches the lookup.

**Empty list.** `google__drive_list_picked` is listed in
`GOOGLE_TOOL_PROPERTIES` with `emptyListHoldsNoContent`: a result with no
reference (nothing picked, or a list too long to show, which carries a count
and a note but no name, id or text) is not a Google result.
`googleToolResultHoldsContent` decides it for the part, the stream chunk that
tells the picker the chat holds Google data, the round state and the flag
wrapper, so an empty list does not set `chats.google_data_at`, announce
Google data or make the chat refuse a model. The send itself still carries
the transient taint of the approved call (no web search, connector calls ask),
which is harmless but not nothing: a later tool of the same send (an artifact
or document write, whose output is then marked Google-derived) still flags the
chat, because the send is tainted. Memory writes are locked by the taint. A list output of an
unexpected shape, and every other Google tool, counts as content.

### 13.3 What is stored, and what the user sees after a reload

D1 holds the references only: Drive id, `kind`, name, https link and the date
of the Drive edit, with `bodyRemoved: true` and the note of section 5.2. A
paused turn keeps the framed body 24 hours in KV and gives it back to the
model on the answer, as for every Google tool (the stash round trip is
tested with the real read tool). A stash record written before the name
stripping existed may still hold reference titles until its 24 hour expiry;
the resume seam (13.1) strips them on the way to the model, so no title
reaches it. The tool step shows "Google Drive" in
the title ("Read a file from Google Drive") with the Google Drive logo
(`GOOGLE_DRIVE_ICON`), and after a reload one line per reference: the
file name and "Open in Google Drive" (`Chat/Reasoning/GoogleStep.vue`), never an
empty box. A public share drops every tool part (`filterPublicParts`), so a
Drive tool step never reaches a shared chat.

### 13.4 "Save to Google Drive" as a user action

`POST /api/v1/google/drive/saved-files` with `{ "storageKey": "<key>" }` (one
file, the key the card already holds; a list is a 400). Gate: same-origin
write guard, session, `google.drive`, legal consent, 10 per minute
(`google-drive-save-rate-limit`). It calls `saveFileToGoogleDrive`; no model, no
approval card: the click is the consent. The button's request body has no
`convert` or `nextTo` (the route would take `convert`), so the button saves the file as it is, never as a Google file and
never next to an original. Answers `{ status: saved |
already_saved, fileId, driveFileId, name, link }`, or 404 (not the user's, not
connected), 409 (a Drive copy, needs reauthorization, Drive full, busy), 413
(over 5 MB), 429, 502.

The button (`Chat/SaveToGoogleDrive.vue`) is an icon button on a file card in
the owner's chat (assistant files), the generated image card, and a "Save to
Google Drive" button beside Download on a ready document card. It shows only
while `google.drive` is active and the user holds an active Drive connection
with `drive-picked` (one cached read of the connection status, only when the
flag is active, never once per card), spins while saving, and becomes "Open
in Google Drive" with the link. The link is remembered for the session by
storage key; after a reload the first click on a file saved before answers
`already_saved` at once and shows the link (no preloading: a card holds only
its storage key, and the saved state would need a request per card). The
result is announced in a polite live region, focus moves to the link when the
button that had it turns into one, the connection is read when the flag turns
active even after the card mounted, and the session caches are cleared at
sign-out (`GOOGLE_DRIVE_SAVE_STATE_KEYS`). It is not shown on shared chats or
on a message the user sent.

**Data decision.** Saving a Google-derived file (a marked document or
file) back to the user's own Drive is allowed: it goes to the same Google
account the user connected, not to a third party, and nothing here sends it to
a model. A copy of a Drive file is refused (it is already in Drive). There is
no "save automatically" and no "save all": one file per call or click
(pre-check row 15).

### 13.5 Where the guards did not fit, and open items

Against the ticket (BES-283), the plan and the pre-check, the brief won:

- Not built, from the ticket: converting an upload to a Google Doc, Sheet or
  Slides (`mimeType: application/vnd.google-apps.*`, the owner addendum "Open
  in Google"; the file is saved as the file it is), the resumable upload for
  5 to 10 MB (saves stop at 5 MB), the allowlist "files attached to this
  chat" (the read allowlist is every file the user picked), and injection
  screening of returned text (the frame plus a per-call approval are the
  measures of pre-check row 13). "Save automatically" stays dropped.
- Closed after the first version of this section, by owner decisions of
  2026-11-22: a connected user on a gateway no longer sends the gateway
  safeguards in chats that never use Drive (D2: on a gateway the Drive tools
  are candidates only in a chat that already holds Google data, and the
  safeguards go out exactly then); a Drive save that returns no Google
  content no longer taints the send or flags the chat (D1, 13.2).
- The chat route lists Google tools as approval-gated tools, so a turn that
  ran only Drive tools does not start the answer guarantee continuation; on
  direct Anthropic routes such a turn can end without text.
- The pre-check says "file id, title, modified date" for references; the
  stored reference also keeps the https link and `kind`. The model never sees
  the name outside the frame (13.1).
- The tool does not check that a file to save belongs to "this chat": files
  made with `create_file` carry no origin message, so ownership is the check
  and the approval card names the file.
- A refreshed copy is a new `files` row each time the original changes; the
  older copies expire with retention.
- NOT VERIFIED without a real Google account (owner checklist): the
  multipart request shape and that `drive.file` may create a file this way
  (the `files.create` reference lists `drive.file` among its scopes and
  `supportsAllDrives` among its parameters; the multipart page read does not
  mention either), the `storageQuotaExceeded` and 403 reasons on create,
  that a file picked earlier is still readable and refreshable with a fresh
  token, that a Doc or Sheet export of a refreshed file works without the
  resource key, and the link opening the saved file
  (`drive.google.com/open?id=`).

### 12.12 The Drive tab (tab child, G-6)

Built on `feat/google-drive-tab`. A "Google Drive" tab in the file manager
lists the Drive copies the user already made, picks more, refreshes a copy
whose original changed, attaches copies to the message and removes them.
Code: `app/components/ChatInput/Files/Modal/Select/Drive.client.vue`,
`app/composables/google-drive-library.ts`, `app/utils/{google-drive-tab,
file-manager-dialog,file-manager-sources}.ts`,
`server/api/v1/google/drive/files/refresh.post.ts`, `refreshDriveCopies` in
`server/utils/google/drive-import.ts`, the `google` source in
`server/utils/files/source-filter.ts`. The modal's tab contract is in
`docs/files.md`, "Source Tabs".

**Registration and visibility.** `getFileManagerExtraSourceTabs()` returns one
entry (`id: 'google-drive'`, label "Google Drive", `data-testid`
`files-source-google-drive`, a lazy component). It resolves
`useFeature('google.drive')` when `Select.client.vue` sets up and reads it in
`isEnabled`, so the tab shows only while the flag is active for the user
(enabled and opted in) and appears or goes away live. The tab label has no
icon (the tabs are radio inputs); the Google Drive logo (`GOOGLE_DRIVE_ICON`)
marks the states, the empty state and the pick button, and rows use
the existing MIME icons, never Google's `iconLink`.

**Requests.** A user without `google.drive` sees no tab and no request. For a
user with the flag, nothing is requested when the modal opens: the tab's
component, `GET /api/v1/google/connections` (the cached status, the same as the
API Keys page) and `GET /api/v1/files?source=google` start only when the tab is
selected. Google is never called when the list opens, and the Picker script
loads only when "Pick from Google Drive" is pressed and Besidka's own status
route says the connection is active (section 12.1, step 3).

**States.**

| State | What shows |
|---|---|
| Status loading | The grid skeleton |
| Not connected | "Connect Google Drive on the API Keys page to pick files from it." and "Open API Keys" (closes the dialog, goes to `/profile/keys?tab=google`) |
| Needs re-authorization | "Google no longer accepts the connection. Reconnect Google Drive on the API Keys page." and "Reconnect" |
| Status failed | "The Google Drive connection could not be checked." and "Try again" |
| Connected, no copies | "No Google Drive files yet", "Pick files in Google Drive and Besidka saves a copy here, ready to attach to a message." and "Pick from Google Drive" |
| Connected, copies | The list, a "Pick from Google Drive" button above it, "Load more" below, the footer when something is selected |
| Search with no match | "No files found", "Try a different search term" |

**List source.** The existing `GET /api/v1/files` got one more `source` value,
`google`: `source = 'upload'` and `external_source` in
`GOOGLE_EXTERNAL_SOURCES`, for the signed-in user only, newest first, the same
search, `offset` and `limit` (at most 100), and the connector-image exclusion
every source gets. Decision: copies are filterable, not excluded elsewhere.
They still show in Uploaded, as before, because hiding them would change the
list of a user without the flag and the Picker child left them there; the
Drive tab is a view of the same rows, so deleting a copy in either place
removes it in both (Select reloads its list when the user returns from the
Drive tab after a change). MCP `list_files` keeps its own source list
(`all`, `upload`, `assistant`, `project`) and cannot reach the new value; Drive
copies stay out of MCP by `fileHoldsNoGoogleContent`, out of shares and out of
project knowledge (section 5.3). The tab uses its own `useFileManager()`
instance with `source = 'google'`, so the rows, selection (click, Shift range,
select all), pagination, search, skeletons, `Load more`, rename and the delete
and bulk-delete routes are the Uploaded tab's own code. Touch-swipe range
selection is the same code too: `useFileTouchSelect`
(`app/composables/file-touch-select.ts`), extracted from `Select.client.vue`
and used by both. The `/` shortcut and the search field belong to
`Select.client.vue`, which hands the tab its search text. A row is the existing row: in the list view the
name, type and size, the date it was copied ("Added", from `lg` up) and the
expiry; the grid tile shows the icon or image and the name, with no type, size
or date. That is a deviation from "name, type, size, when copied" on every
width, kept so the tab has exactly the Uploaded tab's rows. Whether the Drive
original changed since the copy is NOT shown: D1 holds only the `modifiedTime`
at the copy, so knowing it would take one Google call per row. The answer comes
from Refresh.

**Pick more and the dialog stacking decision.** The button runs the same
`useGooglePicker().pick()` as the composer (consent first, at most 5 files),
then `POST /api/v1/google/drive/files`, then reloads the first page. It does
not use `useChatDriveFiles`, which attaches to the composer and counts message
slots. The Picker is Google's iframe appended to `body`; the file manager is a
`showModal()` dialog in the top layer, which covers everything outside it, and
no z-index changes that. So the tab suspends the dialog: `Modal.client.vue`
provides `FILE_MANAGER_DIALOG_KEY` (`close`, `suspend`, `resume`), `suspend()`
closes the dialog without resetting the modal state (the open tab, its search
and its pending Picker stay mounted, the same idea as `closeForPreview`), and
`resume()` shows it again on every outcome (picked, canceled, failed, even a
throw) before the copy request starts, so progress shows in the tab ("Opening
Google Drive", then "Copying"). The send consent comes first, while the dialog
is still open: both consent dialogs are `showModal()` dialogs opened later, so
they sit above the file manager. The pick, copy and refresh buttons are
disabled while any of them runs. Failures use the Picker's own messages as
toasts; a Picker `not-connected` or `reauthorize` answer, or a 404 or 409 from
a route, re-reads the connection status so the tab switches to the matching
state. NOT VERIFIED without a browser and a Google account: that the dialog
closing and reopening around the Picker behaves on iOS Safari and in the
installed PWA (focus return, keyboard, scroll position of the list).

**Refresh.** `POST /api/v1/google/drive/files/refresh`, body `{ ids }` with 1
to 5 Besidka file ids, unique. Gate: the same as the import route (same-origin
write guard, session, `google.drive`, the `import` rate bucket of 10 a minute
shared with the import route, body at most 8 KiB through the shared reader,
legal consent, 404 or 409 before any read when Google is not connected or needs
re-authorization). `refreshDriveCopies` first loads the user's own rows with
`external_source = 'google'`; an id that is not one (another user's, missing,
or an ordinary upload) fails as `not_a_copy` with no Google call and no token.
For each remaining copy, one at a time, with a fresh token, it makes one
metadata call and:

| Result | When |
|---|---|
| `up_to_date` | The Drive `modifiedTime` equals the one stored with this copy, to the second, and the copy needs no upgrade (see the Office upgrade rule below). Nothing is downloaded. Also the answer when the copy attempt reuses the selected copy itself (for example when the Office export always falls back and the text copy is already current). |
| `updated` | It differs, or the copy needs the Office upgrade: the file is copied again through the import code (same limits, export choices, Office checks and storage rules). The answer carries the new file. |
| `newer_copy` | It differs, but a copy of the current version already exists (the reuse rule of section 12.4 found one), so nothing is copied and that copy is returned. This is what refreshing an older row again answers. |
| `failed` | With `code` and `reason`: `deleted` (in the trash in Drive), `unknown_version`, `no_access`, `not_downloadable`, `too_large`, `export_too_large`, `storage_full`, `unsupported_type`, `rate_limited`, `reauthorize`, `empty`, `failed`, `not_a_copy` |

**The Office upgrade rule (BES-519).** For a Google Sheet, Doc or Slides file,
Refresh no longer answers `up_to_date` when the selected copy is not of the
Office type the export would make (`.xlsx`, `.docx` or `.pptx`): an older
`.md`, `.txt`, `.csv` or workbook map copy of an unchanged file is copied
again, as a new row, even though its `modifiedTime` matches. This is how a
copy made before BES-519 becomes an Office file; the earlier copy stays for
the messages that used it, as for any refresh. If the copy attempt only finds
the selected copy again (the Office export falls back to a text copy that is
already current), the answer is `up_to_date`, so a file whose export is never
possible does not get a new row on every Refresh.

The two null cases of the time comparison. Drive gives no `modifiedTime`: the
version is unknown, so nothing is copied (a copy could be a duplicate of up to
20 MiB each time) and the file fails as `unknown_version` ("Google Drive did
not say when this file last changed, so Besidka cannot tell whether your copy
is current. Your copy is unchanged."). The copy has no stored time (made when
Drive gave none): Drive's `version` is not stored (no schema change was
allowed), so there is nothing to compare it with, and the file is copied once;
the new copy carries the time, so refreshing the older row again answers
`newer_copy` and nothing more is downloaded.

Decision: a refresh never rewrites a copy in place. The R2 object, the
extracted Office text, the KV file cache, the storage statistics and a possible
change of name or type (the Office upgrade, or the export fallback) all hang off a stored copy, and
messages already sent point at its storage key. So a changed original becomes a
new copy and the selected one stays: old messages keep showing (and sending
to models) the earlier snapshot, as section 12.11 says, and new attachments use
the new copy. The toast says "Copied the new version of <name>" with "The
earlier copy stays in your files for the messages that used it." The list then
shows both copies, newest first.

Each refresh of a changed file adds one more copy; earlier copies stay until
the user deletes them (the trash button on the row, or select them and press
Delete, in the Drive tab or in Uploaded) or retention removes them (the
account's file retention, as for any upload). Copies count against the storage
allowance until then. A change within the same second as the stored time is not
noticed (the stored time has one-second resolution, as in section 12.4).

An attached copy is swapped. When the refreshed (or already newer) copy
replaces one that is currently attached in the composer, the tab emits
`replace`, `Select.client.vue` and `Modal.client.vue` forward it, and
`ChatInput.client.vue` puts the new file in the same position of the attached
files (one assignment, so the chip does not flicker; if the new copy is already
attached, the old chip is dropped; a copy the model cannot read is not
swapped). Copies in earlier, sent messages are never touched. The toast says
"It replaced the copy attached to your message." before the earlier-copy
sentence.

A copy of a file that was shared only by link was made with a resource key that
is not stored (no column, and no schema change was allowed), so refresh asks
Drive without it and Drive may answer "not found" for such a file. A refresh
cannot tell that case from a file whose access was lost, so every metadata 404
is reported as `no_access`: "Besidka has no access to this file. Pick it again
in Google Drive to give access." Picking it again stores a copy with the key
the Picker returns. Whether Drive answers a file whose access was lost under
`drive.file` with 404 or 403 is NOT VERIFIED; both give `no_access`. Requests
from the UI carry at most 5 ids and go one after the other (a larger selection
is split); results are reported per file by name.

**Attach and remove.** "Attach" in the footer attaches the selected copies
through the same `attach` event as the Select tab, so they become ordinary
chips. The tab applies the composer's own model rules (the unsupported-file
reasons and captions of Select, from `canAttachMediaType` and
`resolveDelivery`, which the host now passes to every extra tab) and detaches
copies that are deselected. The modal now keeps `externalSource` and
`externalId` on an attached file, so the composer builds the Drive reference
part live and, in an owned chat, marks it as holding Google data right away
(`ChatInput.client.vue`), which greys the models the data rule refuses. The
send path is unchanged and still flags the chat before the data guard
(section 12.6). Remove uses `DELETE /api/v1/files/[id]` and
`POST /api/v1/files/delete/bulk`, with the file manager's confirmation:
"Delete "<name>" from Besidka? The original in Google Drive is not deleted."
(for a selection: "Delete N files from Besidka? The originals in Google Drive
are not deleted."). Deleting never calls Google, and deleted attachments are
detached through the existing `files:deleted` hook.

**Tests.** Google and the Picker are mocked everywhere: the refresh route
(`tests/integration/api/google-drive-refresh.spec.ts`: gates, ownership, each
result, sequential calls and tokens, the shared rate limit), the list filter
(`files-index-google-source.spec.ts`), the composable
(`google-drive-library.spec.ts`: suspend and resume order on every outcome,
the single pick, chunking), the tab (`Drive.client.spec.ts`), the host
(`Modal.client.spec.ts`, `Select.client.spec.ts`) and the additive row, menu
and footer actions.

NOT VERIFIED without a real Google account or a browser, for the owner:

1. Open the file manager as a user with `google.drive`: the "Google Drive" tab
   is there after Projects; for a user without the flag it is not, and
   DevTools, Network shows no Google or `source=google` request when the modal
   opens.
2. Not connected, then connected with no copies, then after a pick: the states
   above, and the list in grid and list view, search and "Load more".
3. "Pick from Google Drive": the file manager closes, the Picker opens and is
   usable, and after a pick or Cancel the file manager is back on the Drive tab
   with the same search; on a pick, "Copying" shows and the new copies appear.
   Repeat on iOS Safari and in the installed PWA (the Picker must receive
   taps, and the dialog must reopen with the keyboard closed).
4. Edit a picked Doc in Drive, then Refresh the row and a selection: the new
   copy appears above the old one, the old one is still attachable, and an
   older chat message still shows the earlier version. Refresh again: "<name> is
   up to date" (or "A newer copy of <name> is already in your files" on the old
   row). With the old copy attached to the message before refreshing, its chip
   becomes the new copy in the same position.
4a. BES-519, NOT VERIFIED on a real account beyond the 2026-11-30 demo Sheet:
   pick a Sheet, a Doc and a Slides file: the chips are `.xlsx`, `.docx` and
   `.pptx`, and the model answers from formulas and number formats. Refresh a
   copy made before BES-519 (an `.md`, `.csv` or workbook map copy of an
   unchanged file): a new Office copy appears. Pick a Sheet over 10 MB: the
   workbook map or first-tab copy arrives, and the log has
   `officeExportFallback: export_too_large`.
5. Trash a file in Drive and refresh it; remove a file's sharing and refresh it
   (the "no access" wording either way); refresh a file that was shared only by
   a link (picked with a resource key).
5a. Touch-swipe over several rows in the Drive tab on a phone, in the list and
   the grid view, on iOS Safari and in the installed PWA.
6. Select copies and "Attach": they become chips; the model picker greys the
   models the data rule refuses; send once.
7. Delete one copy and a selection: the confirmation names the Drive original,
   Uploaded no longer lists them and the storage bar updates.
8. Disconnect Google on the API Keys page and reopen the tab: the copies are
   gone and the "not connected" state shows.

### 12.13 The Picker tabs (BES-451)

The Picker used to open on one view built with `setEnableDrives(true)`, which
Google fills with shared drives and their files: a user without shared drives
saw "No documents." and had to search. `buildPickerViews` in
`app/composables/google-picker.ts` now adds up to five views in this order,
each labeled and each built on its own (an exception in one drops that tab
and nothing else; with none left the plain `ViewId.DOCS` view opens):

| Tab | Built with |
|---|---|
| Recent | `new DocsView(ViewId.DOCS)`, `setIncludeFolders(false)`, `setMode(DocsViewMode.LIST)`; no owner filter, so files shared with the user are included |
| Shared with me | `new DocsView(ViewId.DOCS)`, `setIncludeFolders(false)`, `setOwnedByMe(false)`, `setMode(DocsViewMode.LIST)` |
| My Drive | `new DocsView(ViewId.DOCS)`, `setIncludeFolders(true)`, `setSelectFolderEnabled(false)`, `setParent('root')` when the namespace has it, `setMode(DocsViewMode.LIST)` |
| Shared drives (Workspace accounts only) | `setEnableDrives(true)` with folders, plus `setMode(DocsViewMode.LIST)` |
| Upload | `new DocsUploadView()` |

Shared drives is conditional because a personal Google account can never
have a shared drive, so on a personal account the tab only ever said "No
documents." (BES-451). The server decides: `toGoogleConnectionSummary` adds
`isWorkspaceAccount` to the connection that `GET /api/v1/google/connections`
already returns, from the domain of the stored account email (`gmail.com` and
`googlemail.com` are personal, any other domain is Workspace; no email, or
one that is not an address, counts as personal). The hosted-domain (`hd`)
claim is not stored, so it is not used, and nothing new is asked of Google or
stored. `buildPickerViews(picker, fileIds, { hasSharedDrives })` stays pure:
the composable passes the flag from the status check it already makes before
the Picker loads, and without the flag the tab is left out. A personal
account on its own domain would lose the tab by mistake, and a Workspace
account whose admin turned shared drives off would see an empty one; neither
is a guess the code can avoid without a Google call. That the tab shows
shared-drive files for a Workspace account is NOT VERIFIED: no Workspace
account was available.

What Google's reference says about each (read 2026-11-22 on
`developers.google.com/workspace/drive/picker/reference/`): `DocsView` "Use
`DocsView` to select files from Google Drive." `setMode(mode)` "Selects which
mode the view will use to display the documents"; `DocsViewMode.LIST` is
"Display documents in a detailed list" and `GRID` "Display documents in a
thumbnail grid". `setOwnedByMe(me)` "Filters the documents based on whether
they are owned by the user, or shared with the user"; the page warns that
with `setEnableDrives(true)` and `setOwnedByMe(true)` there are no results,
and the method is ignored when `setIncludeFolders(true)`, which is why Shared
with me has no folders and never `setEnableDrives`. `setEnableDrives(enabled)`
"Shows shared drives and the files they contain." `DocsUploadView` "Use
`DocsUploadView` to upload files to Google Drive." The web guide recommends
list mode when the token's scope is narrower than full Drive, because
thumbnails are not accessible "as the user hasn't granted access to
thumbnails", which matches the blank checkerboards seen with `drive.file`.
Every view is list mode for that reason.

An upload through the Upload tab is a pick: Google uploads the local file into
the user's Drive and returns it, and the normal import then runs (copy,
chip). That it works with the `drive.file` scope is NOT VERIFIED: the guide
says users "can select and upload files with the Google Picker" and names
`drive.file` as the scope for these views, without a sentence that ties the
two together. The upload runs inside the Picker's own frame, so no source was
added to the content security policy (section 12.8); whether the upload view
loads another frame host is NOT VERIFIED, and the `securitypolicyviolation`
listener turns a block into the "Reload the page" message.

The first version of Recent was the My Drive view with folders. On a real
account on a preview the four tabs, their labels and
list mode rendered and the list sorted by "Last modified" descending, but
Google lists folders before files, so the whole first screen of Recent was
folders that cannot be picked. Recent is now files only and the folder view
is its own My Drive tab (BES-451). That Recent now fills with files, and that
`setParent('root')` opens My Drive at the top, are NOT VERIFIED against
Google: only a real session can show them.

Three things are NOT VERIFIED and need a real account. The tab labels:
`View.setLabel` is marked deprecated in the reference with no replacement,
so it is called only when it exists (`view.setLabel?.(label)`) and the Picker
may show its own names. "Recent": no method sets a sort order and the
reference marks `ViewId.RECENTLY_PICKED` deprecated, so "most recent first"
rests on how the plain Drive view orders its list, which is not documented.
And whether multi-select works across tabs, including Upload.

Besidka cannot draw its own list of recent Drive files. The `drive.file`
permission only reaches files the user created with Besidka or picked in the
Picker; it does not allow listing, so a list of recent files would need a
broader scope (`drive.readonly` or `drive.metadata.readonly`, which are
restricted) and Besidka asks for neither. Only Google's Picker can show those
files.

Opening the Picker for one file: `pick({ fileIds })` builds a single view
with `setFileIds` and list mode and nothing else. The reference: `setFileIds`
"Sets the file IDs included in the view", takes a comma-separated string,
leaves out IDs the user cannot access, and must not be used with
`setEnableDrives` or `setParent` (each call overrides the earlier ones). The
ids are checked against the Drive id pattern first.

### 12.14 A failed import: the diagnosis, the retry and the chip (BES-452)

The owner picked two Google Sheets in one Picker session on the preview; one
imported and the other showed "Google Drive did not return this file...", the
`not_found` sentence. The preview has no log drain, so **the root cause is NOT
VERIFIED**. What the code and Google's documentation settle:

- `not_found` is any 404 from the three Google requests an import can make:
  the metadata read (`files.get`), the export of a Google-native file
  (`files.export`, the path both Sheets took) and the media download.
  `classifyDriveFailure(404, ...)` gave all three the same sentence, so the
  owner could not tell a missing grant from a failed export. The result now
  carries `google: { stage, status, reason }`, where `stage` is `metadata`,
  `export` or `download`, `status` is Google's HTTP status and `reason` is
  Google's `error.errors[0].reason` only when it matches
  `^[A-Za-z][A-Za-z0-9_]{0,63}$` (a file name or any text is dropped to
  `null`). The wide event holds `attributes.googleDrive.failureDetails`
  (for example `export:404:notFound`, at most five) and `metadataRetries`;
  nothing else of Google's answer is logged.
- Nothing in the callback drops or mangles a second pick: `collectPickedItems`
  copies each `id` and `resourceKey` as the Picker returned them, the client
  sends one request with all items (not one request per file, so nothing
  races), the server imports them one at a time, each with a fresh token, and
  every id is checked against the Drive id pattern before any call. No code
  path that loses the second item was found.
- Google's documentation of `drive.file` (read 2026-11-22): per-file access
  that users grant "while using the Google Picker API or the app's file
  picker". It says nothing about a delay between a pick and the access, about
  shared drives, or about the app id; sections 3 (questions 1, 3 and 4) keep
  what is and is not documented. A short propagation delay right after a pick
  is therefore a hypothesis, not a finding.
- Candidates a real run can tell apart now: a metadata 404 (grant not visible
  yet, or the file in a shared drive picked through search), an export 404
  (the Sheet could not be exported as CSV) and a download 404.

**The retry.** Only the metadata read of a fresh pick is repeated, and only
for a 404: up to three retries after the first request (so up to four
requests), after 0.5, 1 and 2 seconds, one at a time, in
`fetchPickedMetadata` in `server/utils/google/drive-import.ts`. The route
`POST /api/v1/google/drive/files` passes `retryFreshPick: true`; the refresh
route, the Drive tools (`drive-picked.ts`) and the link route never do. Any
other answer, and a 404 of the export or the download, is final at once.
"Up to three attempts with the waits 0.5, 1 and 2 seconds" was read as three
retries after the first try. The waits of all files of one request come out
of one budget of 6 seconds (`FRESH_PICK_RETRY_BUDGET_MS`), so a batch of ten
files that all answer 404 waits 6 seconds in total, not 35.

**The sentences.** `describeDriveFailure(code, google)` keeps one sentence
per code and replaces it when Google's reason says what the user should do:
`notFound` (pick it again; if it is still missing it was deleted or moved),
`appNotAuthorizedToFile` (Besidka has not been given access yet, pick it
again) and `insufficientFilePermissions` (the account may not read it, ask
the owner). Any other 403 keeps the generic "no access" sentence.

**The chip.** `ChatInput/Files/Attached/DriveImport.vue` is one chip for
copying and failed files: the same box as an attached file (`size-14` icon,
the name), and for a failure one short line, "Could not import", in the error
color. That line is a button (`aria-expanded`, `aria-controls`); it opens
`DriveImportNote.vue` under the row of chips, outside the carousel that
clips its children: the full sentence, then the technical code in small text
("(Google: notFound, export)"), "Pick again" and "Remove". A note is not an
overlay, so it reads the same on a 375 px screen and for a screen reader (a
labeled region after the chips). "Pick again" shows when the code can be
fixed that way (`canPickDriveFileAgain`: not found, no access, rate limit,
other) and opens the Picker on that file (section 12.13). Failed upload
chips are a different component with their own one-word status and retry and
were not changed. The per-file warning toast that repeated the sentence was
removed; the chip and its note carry it.

### 12.15 A pasted Google link attaches the file (BES-453)

While `google.drive` is active, a link to a Google Doc, Sheet, Slides file or
Drive file in the composer text becomes an attachment without the menu.

**Parsing, twice.** `shared/utils/google-drive-links.ts`
(`parseGoogleDriveLink`, `extractGoogleDriveLinks`) is strict: HTTPS, no
credentials or port, host exactly `docs.google.com`
(`/document/d/<id>`, `/spreadsheets/d/<id>`, `/presentation/d/<id>`) or
`drive.google.com` (`/file/d/<id>`, `/open?id=<id>`), the Drive id pattern
(`^[A-Za-z0-9_-]{10,128}$`), an optional `resourcekey` that matches the
resource key pattern, at most 2048 characters. Folder links, forms, other
paths and other hosts are ignored. The composer extracts links from the text
(at most five a message, one per file id, trailing punctuation and Markdown
parentheses stripped) and sends the link as written to the server, which runs
the same parser again; only the file id and the resource key ever reach
Google. An uppercase scheme or host is read (URL parsing lowercases it), the
default port written out (`:443`) counts as no port, any other port is not
Google's, and an `open?id=` link with more than one `id` parameter is
refused, so Besidka and Google can never read different ids. Links inside
fenced code blocks (an unclosed one runs to the end) and inline code are not
links. A link that ends the text right after an id shorter than 28
characters is skipped, because a half-typed id already matches the id
pattern. Google documents no length for a Drive id (`files.generateIds` and
the file resource say nothing); 28 is the shortest form seen in practice
(newer ids are 33 or 44), a choice and not a documented minimum, and it only
delays a link that ends the text right after a shorter id until more text
follows.

**The route.** `POST /api/v1/google/drive/files/link`, body `{ link }`, answers
`{ item, kind, results }` with one result in the shape of the import route. It
is the import route for one file: same gate (same-origin write guard,
session, `google.drive`, its own `link` bucket of 20 a minute so that probes
ending in 404 never use up the Picker's `import` budget of 10, legal consent,
a connection that is active with `drive.file`, 404 or 409 before any read), the
same copy, export and reuse rules (an unchanged copy is `reused`; a Sheet, Doc or Slides file is exported as Office first, section 12.4), and a 400 for a
link that is not a file. It never retries: a file that was not just picked
has no grant on its way. `logger` gets `attributes.googleDrive.fromLink`.

**When the composer looks** (`useChatDriveFiles().detectLinks`, called from
`ChatInput.client.vue`): 800 ms after typed text stops changing, and at once
for a paste. The `paste` handler (`onComposerPaste`) sets a flag when the
clipboard's plain text holds a recognized Google link and then runs the
Markdown paste as before; the next change of the message consumes the flag
and calls `detectLinks` in the same tick, with no timer, so a paste never
runs the detection twice. The flag expires after 500 ms if the message did
not change (a long paste becomes a chip and changes nothing). The watcher is
a plain `watch` with the timer cleared in `onCleanup`; typed text after a
paste waits again. Pasted text with no Google link takes the 800 ms path.

**The highlight (BES-455).** While `google.drive` is active (and the model is
not a deep research model), every link the parser recognizes in the textarea
text gets the badge look of a typed `/command` in the composer
(`findGoogleDriveLinkRanges`, the same scan and rules as the extraction but
every occurrence, with no per-file or per-message limit). It follows the text
at once, with no 800 ms wait and no connection check, and the link text is not
shortened; see `docs/chats/chat-input-markdown.md`, "Google link highlight".

**The placeholder.** From the moment a link passed the client parser, the
connection check and the queue, until its answer, the attachments row shows
one placeholder per link (at most five). It always has the outer size of an
attached-file chip (64 px), the same shell and preview box as the chip that
replaces it, so the row does not grow when the file arrives (BES-667). While
a link is checked the setting tiles are square too (`isSquareRow` in
`Files/Attached/Preview.client.vue`), as they are next to a file or an image.
A check that attaches nothing (the Google Drive tile, or no result) returns
the tiles to pills. The composer height reaches the spacer through the existing
`useElementSize` watcher, with no timer. `role="status"`, the name "Checking Google link", not
focusable, `skeleton skeleton--default` blocks (daisyUI's `.skeleton`
animates only under `prefers-reduced-motion: no-preference`),
`data-testid="google-link-skeleton"`. `useChatDriveFiles` keeps the ids in
`checkingLinkIds`: it adds one when the link is queued, removes it when its
probe ends (attached, suggestion, error, blocked or rate-limited answer),
and clears all of them when the queue stops, when the message is sent
(`chat:submit`) and when the composer is torn down. The real chip is
appended to the files, where the placeholder was, so nothing jumps. From a
paste to the placeholder is the same tick when the connection status is
already cached (`await isGoogleConnected()` is one microtask) and otherwise
one request to `GET /api/v1/google/connections`, as before. The first paste
of a session can therefore show the placeholder a network round trip late.
Not connected, an unrelated URL and a link inside code never show one. The
visual result is NOT VERIFIED until the preview is looked at.

**What the composer does with the answer:**

| Answer | Result |
|---|---|
| Copied or reused | The file is attached like a pick (same chip, same rules, the chat marked as holding Google data) |
| 404 not found or 403 no access | The Google Drive tile (below) |
| Too large, empty, storage full, unsupported, locked | The failed chip of section 12.14 |
| 401, 404, 409, 429 on the request, consent missing, `reauthorize`, rate limit, other failure | Nothing: no toast, no dialog, no chip |

The first 404, 409, 401 or 429 on the request stops every later request until
the next message.

**A link never leaves the browser unless Google Drive is connected.**
Detection needs, in this order: the `google.drive` feature active, the menu
row's own gates (the model takes files, so not a deep-research model:
`options.isAvailable` from `ChatInput.client.vue`), and a connection that is
`active` with the `drive-picked` capability. The connection is read from the
status the API Keys page keeps under the fetch key `google-drive-connection`
(`useNuxtData`); when nothing is cached it is requested once from Besidka's
own `GET /api/v1/google/connections` and stored under that key, and a failed
answer counts as not connected until the next message. A disconnect on the
API Keys page refreshes that same entry, so detection stops at once; a
connect is a full page return. No status request is made for text without a
link. Not connected, or the feature not active: no request to the link route
and no hint.

**What is remembered for the page session.** A link that was answered "not
found" or "no access" is kept in `useState('google-drive-unreadable-links')`
until the user picks the file; the same link in a later message shows its
suggestion again with no request, so unreadable links cannot use up the
bucket. A link already attached (a copy with that Drive id) or being copied
is ignored, a link is asked about once a message (five at most), and sending
forgets the suggestions and the handled links but not that memory. Removing
the link text removes nothing already attached; dismissing a suggestion keeps
it dismissed for the message.

**Time limits.** Each request has a 15 second timeout (the `timeout` option of
`$fetch`) and one run of the queue has 15 seconds in all: links still queued
after that are dropped. The send button waits for a probe only while it runs;
a message sent while a probe is out lets go of the composer at once
(`invalidatePendingWork` clears the flag), and a request that times out ends
silently.

**Typed and sent at once (BES-453, 5a).** `sendMessage` awaits
`detectLinks(message)` before its busy check, so Enter pressed within the
800 ms debounce still runs the detection once and waits for it (an
in-flight probe is awaited, not repeated, and the wait is bounded by the
time limits above). A link that Besidka can read is therefore attached to the
message that carries it. A link that needs the Picker only shows its
suggestion, and the message is sent as text.

**A copy that arrives after the send (BES-453, 5b).** When the answer of a
probe comes back after the message was sent or the composer was torn down
and the result is `imported` (a new copy), the copy is deleted again through
`DELETE /api/v1/files/<id>` (a failure of that delete is ignored); a `reused`
copy was there before and is left alone. Not attaching it to the next
message was chosen because that message may be unrelated. A request that the
timeout aborts can still leave a copy on the server that nothing deletes: it
counts against storage until it expires or the user deletes it from Files.

**The Google Drive tile.** A link that needs the Picker is offered as a tile
in the same row as the setting tiles, first in the row, built by
`buildGoogleLinkTile` (`app/utils/chat-input-tiles.ts`, never by
`buildChatInputTiles`, so the tools menu does not repeat it) and drawn by the
same `ChatInput/SettingTile.vue` as "Web search / Built-in": the accent tone,
the same height, radius, border, type and remove button. The official
multicolor Drive logo (`GOOGLE_DRIVE_ICON`, unmodified, no color class or
opacity) sits where the other tiles have their icon; the caption is "Google
Drive" and the value "Attach file". Several links are one tile with the
value "Attach 3 files". A tap opens the Picker on every suggested file
(`setFileIds` takes the ids comma separated, `acceptAllLinkSuggestions`) and
does nothing while a pick or copy is in flight (the tile is `aria-disabled`);
its remove button dismisses all of them for the message
(`dismissAllLinkSuggestions`). The accessible name says what it does:
"Attach the Google file from the link" or "Attach the Google files from the
links". The row is a sideways-scrolling carousel and the tile is one of its
items, so at 375 px it sits in the row like the others and adds no line. There is no helper text,
tooltip or note: the line "If the Picker shows nothing, open the file in
Google Drive with the connected account first." (a gray sentence under the
old pill) was removed on the owner's instruction, and a Picker that comes
back with nothing picked shows nothing extra. `setFileIds` leaves out ids the
account cannot open, so for a file shared with another Google account the
Picker is still empty; that is now unexplained in the interface.

**Keyboard and screen readers.** `GoogleLinkAnnouncement.vue` is one
persistent visually hidden live region that receives "A Google file link in
your message can be attached." (or the count), outside the row so it exists
before its text does. The tile is a button in the row's tab order, first; a
dismiss goes through `removeTile`, which moves focus to the first tile or the
tools button (`focusAfterTileRemoval`). The failed-chip note of
section 12.14 takes focus when it opens, is announced through the attachments
row's status region, closes on Escape back to its chip button, and after
"Pick again" or "Remove" focus goes to the chip, the next failed chip or the
textarea.

**Why a first-time link needs one confirmation.** The `drive.file` permission
only reaches files the user created with Besidka or picked in the Picker, so
Google answers 404 or 403 for a file Besidka has never been given, however
valid the link. Google's documented way to grant access is the Picker, which
`DocsView.setFileIds` pre-navigates to that file (section 12.13): the user
confirms it once and the normal import runs. Reading the file from the link
alone would need a broader scope that Besidka does not ask for.

### 12.16 A Google Sheet as a workbook map (BES-448)

**Since BES-519 (2026-11-30) the map is the fallback, not the first try.** A
Google Sheet is now exported with Drive `files.export` as an `.xlsx` and
stored as an ordinary Excel file (section 12.4); the text the model reads is
the workbook map that the upload extraction makes from that file. This
section describes the Sheets API map, which now runs only when the `.xlsx`
export is not possible (over 10 MiB or over the request's cap, refused by
Google, or invalid bytes; `officeExportFallback` in section 12.4) and then
falls back again to the first-tab CSV. Why the choice was reversed: BES-448
replaced the first-tab CSV because CSV lost tabs and formulas, and it never
tried the `.xlsx` export. Checked on 2026-11-30 with a demo Sheet, Google's
`.xlsx` keeps every formula, the number formats and all tabs, and a task such
as fixing a timesheet needs the real file: the model, and Run code where
allowed, can open it with openpyxl, and a corrected `.xlsx` can be saved back.
Everything below (the fields, the request plan, the limits, the partial map
rule, the fallback sentences) is unchanged for that fallback. Where it says a
Sheet "is reused only as a map" or that "a new pick makes a map", read it as
the fallback path.

A Google Sheet picked from Drive used to arrive as the CSV export of its first
tab, so a model never saw the other tabs, a formula, a dropdown or a rule. It
arrived (BES-448) as the workbook map of `@besidka/doc-renderer/workbook-map`
(`docs/chats/documents-renderer-worker.md`, "Workbook map"), the format an
uploaded `.xlsx` already produces, filled by a second adapter: Sheets API JSON
to `WorkbookModel`. The CSV export stays as the second fallback.

**Verified against Google on 2026-11-22, with a real account:** a
`drive.file` grant from the Picker works on `sheets.googleapis.com`
(`spreadsheets.get` answered 200 for a picked Sheet) with the Drive-only token
Besidka already holds, so no new scope and no new consent are needed. The
size of the answers for an 11-tab estimate workbook was a few MB of JSON
decoded, which is why the reader is sized as below. Nothing else about that
workbook is recorded in this repository. The engineering rules it led to:
a rule repeated on many cells dominates the size of an answer, so a repeated
validation rule is printed as one line; the used range comes from the rows
and cells that come back, never from `gridProperties`; and formulas are
printed as `userEnteredValue.formulaValue` gives them, with no translation.

**Fields read** (always with a `fields` mask and `prettyPrint=false`; a mask
also makes `includeGridData` unnecessary, because Google ignores that
parameter when a mask is set, so it is never sent):

- request 1, the structure: `spreadsheetId`, `namedRanges(name,range)`,
  `sheets(properties(sheetId,title,index,sheetType,hidden,gridProperties(
  rowCount,columnCount,frozenRowCount,frozenColumnCount)),merges,
  conditionalFormats(ranges,booleanRule(condition(type,values(
  userEnteredValue,relativeDate))),gradientRule(minpoint(type))),
  protectedRanges(protectedRangeId),charts(chartId))`. Protected ranges and
  charts are counted, never read; a gradient rule counts as a color scale;
  colors are never requested.
- one request per tab, with `ranges` (`'Tab name'!A1:GR1000`, the title
  quoted with inner quotes doubled): `sheets(properties(sheetId),data(
  startRow,startColumn,rowData(values(userEnteredValue,formattedValue,
  userEnteredFormat(numberFormat),dataValidation(condition(type,values(
  userEnteredValue,relativeDate)),inputMessage,strict),note,hyperlink,
  pivotTable(source)))))`. `data[].startRow` and `startColumn` are added to
  the indexes (Google omits them at zero) and rows and cells are trimmed
  from the end. The value is `formattedValue`; `userEnteredValue.formulaValue`
  gives the formula (the leading `=` is stripped); the number format is
  `userEnteredFormat.numberFormat.pattern`; `note` becomes a note;
  `hyperlink` and `pivotTable` are counted.

**What the adapter writes** (`server/utils/google/sheets-model.ts`,
`sheets-conditions.ts`, `sheets-grid.ts`): a `GridRange` becomes A1 text (zero
based, end exclusive, a missing start is the first row or column, an open end
is closed with the grid size, whole columns `B:D` and whole rows `3:9`, a
reversed or empty range is dropped); named ranges become
`'Sheet name'!$A$1:$B$2`; conditional rules keep their `condition.type`
(`CUSTOM_FORMULA` is a formula rule, `NUMBER_*` and `DATE_*` are comparisons,
`TEXT_CONTAINS` and its relatives text rules, `BLANK` and `NOT_BLANK`, every
other type `other`, never dropped); validation rules keep theirs
(`ONE_OF_RANGE` is a dropdown of a range, `ONE_OF_LIST` a dropdown of values,
`BOOLEAN` a checkbox, `NUMBER_*` a number rule, `DATE_*` a date rule,
`CUSTOM_FORMULA` a custom rule, anything else a custom rule written as
`TYPE(values)`), and the rule that Sheets repeats on every cell is grouped
into the rectangles that cover those cells, then the cells that carry a
formula relative to each cell are grouped as a fill. Every string goes through
the map's own cleaning when it is rendered. A spec compares the output with
the XLSX reader on the same invented workbook in every section both can
express (`tests/unit/server/utils/google/sheets-parity.spec.ts`; the
differences by nature are named in it: values, used range, Excel's
whole-number rule, `{array}` lines, image counts). Two small additions to the
shared module: a sheet cut `not_read` (a tab whose cells were not read keeps
its structure and says so) and an optional `notRead.protectedRanges` count.

**The request plan** (`server/utils/google/sheets-read.ts`), through the same
guarded fetch as Drive (exact host `sheets.googleapis.com` added to
`GOOGLE_FETCH_HOSTS`, `redirect: 'manual'`, a streaming byte cap, the bearer
token of the Drive-only path):

| Budget | Value |
|---|---|
| Requests per import | 22 (structure, at most 20 tabs, two retries); never retried on 429 |
| Tabs | the first 20 in tab order; the rest are named ("Only the first 20 tabs of this spreadsheet were imported.") |
| Rows and columns per tab | 1,000 and 200 (columns after GR are not read) |
| One answer | 6 MiB in the first pass, 8 MiB for a tab asked again alone, then a quarter of its rows once |
| All answers | 24 MiB decoded |
| Time | 20 s for a Picker import, 10 s for a pasted link (the composer gives up on a link after 15 s); each request gets the time that is left, at most 15 s |
| Concurrency | two tabs at a time after the structure request, so at most 12 MiB of answers is in flight in the first pass; the output keeps tab order |
| Map size | `OFFICE_TEXT_INLINE_MAX_BYTES` (200 KiB), like an uploaded workbook |

Memory is the constraint, not time: a parsed answer costs several times its
text. Each answer is converted to its tab's cells and dropped before its lane
asks again, and the structure answer is dropped as soon as it is parsed. A
tab over 6 MiB is asked again alone, so two large tabs are never parsed
together.

Measured in Node, on synthetic fixtures, with the command
`NODE_OPTIONS=--expose-gc pnpm vitest run tests/unit/server/utils/google/sheets-weight.spec.ts`
(add `SHEETS_WEIGHT_REPORT=1` to print the numbers; without `--expose-gc` the
spec checks the CPU and the request counts but not the heap). The heap is
sampled after every `JSON.parse`, not during the conversion, so the true peak
is somewhat higher, and the spec asserts under 64 MiB above the baseline. On
2026-11-22: one 3.9 MiB tab plus ten small tabs peaked about 32 MiB above the
baseline (27 MiB when the case runs alone), 130 to 160 ms of CPU, 12 requests;
one 7.2 MiB tab (read alone after the 6 MiB first pass) plus ten small tabs
peaked about 22 MiB (23 MiB alone), 160 to 230 ms of CPU, 13 requests. The
8 MiB case is not higher because its large tab is the only answer being
parsed while the 4 MiB case runs next to a small tab. Memory inside the
Workers runtime (the 128 MB isolate limit, workerd's own heap accounting) is
NOT measured: these numbers are V8 heap in Node.

**Rules for what comes back.** A failed or empty structure request is a
fallback. A tab that is still too large, or that a budget did not reach, is
named as not read and the map is kept ("Only 4 of 5 tabs of this spreadsheet
were imported."). Only when no tab's cells were read at all (every request
failed, or the API cannot be read) is the result a fallback to the CSV. A
workbook of chart tabs only is a map with no cell request.

**A partial map is never reused.** A map with fewer imported tabs than the
Sheet has (a Google error, the time budget, the rate limit, a tab that is too
large, or the 20-tab limit) is stored without `external_modified_at`, the one
column the reuse query matches on, so no later pick or link returns it as
"reused" without the notice, and a refresh treats it as outdated. The next
import of the unchanged Sheet reads again and says "Only N of M tabs" again;
a complete map from a later try carries the Sheet's version and is reused
from then on. The partial copy stays where it is (messages that used it keep
it) until it expires. The cost: a Sheet with a tab that can never be read is
read, and counted by the limiter, at every pick.

**How the stored fallback copy is marked as a map**, with no schema change and never
from the text: `files.type` `text/markdown`, `external_source` `google`,
`text_status` `ready` and `text_version` 2 (the workbook map version) and
`text_bytes` the size. `isGoogleWorkbookMapFile` in
`shared/utils/google-sheets.ts` is the one predicate, used by the send route
(the carried-turn charge), `convertFilesForAI` (the wrapper), the attach chip
and the Drive read tool. A Google Doc copy has no text version, the older
first-tab copy is `text/csv`, and an uploaded Markdown file has no
`external_source`, so none of them matches. The R2 object is the map text
itself (no `.text.md` sidecar, no ZIP extractor). The model gets the same
kind of wrapper as for an uploaded workbook (the name and "Google Sheet", a
note saying values are as displayed and formulas are as written), a map
carried into a later turn is fitted with `fitWorkbookMap` to 64 KiB (structure
first), the chip shows "5 tabs · formulas" and, when something was cut, what,
and `google__drive_read_file` pages over the map text like any copy.

**Reuse and refresh.** On this fallback path an unchanged Sheet is reused
only as a map: the reuse query asks for `text/markdown` with `text_version` of
at least 2, so a first-tab CSV copy of an unchanged Sheet is not reused once
the map can be read, and a new pick makes a map. The CSV copy is reused only
while the map cannot be read. Since BES-519 the Office lookup runs first and
matches only the `.xlsx` media type, so a map or CSV copy is never reused while
the export is possible, and Refresh no longer answers "up to date" for such a
copy: it copies the Sheet again as `.xlsx` (section 12.12). Picking the file
again upgrades it too, and so does the first page of `google__drive_read_file`
(it runs the same import; when the export falls back, the Sheets read, up to
20 seconds, happens once inside that tool call and the map copy is reused
afterwards; with the Sheets API unreadable the CSV copy is read as it is).
Storage accounting, the Google data flag on the chat, the 24 hour deletion
when access ends and the new-copy-per-edit rule are the same, because the
copy is an ordinary `files` row with `external_source` `google`.

**The fallback and what the user is told** (`GOOGLE_SHEETS_FALLBACK_SENTENCES`,
fixed sentences; the technical code is shown in the toast and in the chip's
note the way a Drive failure code is):

| Code | When | Sentence |
|---|---|---|
| `sheets_api_off` | 403 whose `error.details[].reason` (ErrorInfo) or `error.errors[0].reason` is `SERVICE_DISABLED`, `accessNotConfigured`, `ACCESS_NOT_CONFIGURED` or `API_DISABLED` | The Google Sheets API is not turned on or not set up for Besidka's Google project. |
| `sheets_no_access` | any other 401, 403 or 404 (the Drive metadata of the file was readable) | Google did not let Besidka read this spreadsheet through the Google Sheets API. |
| `sheets_quota` | 429, a rate or quota reason, `error.status` `RESOURCE_EXHAUSTED`, or Besidka's own bucket (`besidka_user_limit`, `besidka_app_limit`) | Google asked Besidka to slow down on the Google Sheets API. Try again in a minute. |
| `sheets_too_large` | an answer over its cap after the retries, a timeout, or a spent request, byte or time budget with nothing read | This spreadsheet is too large or too slow to read in full through the Google Sheets API. |
| `sheets_unavailable` | everything else (400, 5xx, unreachable, not JSON, no sheets) | The Google Sheets API could not be reached or did not answer as expected. |

The sentences give the reason only; the sentence before them says what the
user got. When the structure request itself failed, the number of tabs is
unknown, and the notice is "Only the first tab of this spreadsheet could be
read." (the detail carries `isTabCountUnknown`, so the chip says the same);
it never claims that other tabs exist.

The notice "Only the first tab of this spreadsheet was imported." appears only
when the CSV fallback really ran, and not when the structure request
already showed a spreadsheet with exactly one tab. The wide event gets
`googleDrive.sheetsDetails`, next to `failureDetails`, one string per Sheet
read with machine strings only: `map` or `fallback:<code>`, the request, byte
and not-read counts, whether KV could not count, and for each failure
`stage:status:error.status:reason`. Free text from Google is never kept: a
status and a reason are kept only when they look like identifiers.

**The limiter** (`server/utils/google/sheets-rate-limit.ts`): 30 Sheets
requests a minute per user and 200 for the whole app, reserved in two steps per
import (the structure request, then the tabs), never per request, because KV
takes about one write a second per key and the app-wide key is shared. The
counts live in the isolate and are written to KV at most once a second per
key, like `consumeIconRateLimit`. An isolate reads the stored value once, when
it first counts a bucket in a minute, and overwrites the key with its own
total after that, so isolates share the count only best effort (a later write
can hide what another isolate counted). A KV error never refuses a request
and is logged as `kv=true`; a refusal names its bucket. It is a flood guard
per isolate with a best-effort shared count, not exact accounting.

**Side effects.** Adding `sheets.googleapis.com` to `GOOGLE_FETCH_HOSTS` also
lets a download redirect stay on that host. The wording of
`google__drive_read_file` changed, so its definition hash changed and the
chat grants for that tool lapse and ask again (and again with BES-519).
`google__drive_read_found_file` (the owner's own client, `drive.readonly`)
still exports a Sheet as the first tab in CSV and says "tab" only in this
document; it was not given the Sheets API because that token's use of the
Sheets API was not checked. BES-519 did not change it either: it still uses
`GOOGLE_DRIVE_TEXT_EXPORTS` and stores nothing.

**NOT VERIFIED** (needs a real account): the exact error bodies of a disabled
API and of a refused file (the reasons above are from Google's error model,
not from a live answer), that `ranges` with a mask returns only the requested
tab's data (the reader selects by `properties.sheetId` and tolerates the
others), 429 behavior at the quotas (300 reads a minute per project, 60 per
user), and the look of the chip and the toast on the preview.

### 12.17 The Picker after a reconnect (BES-483)

On WebKit the frame Picker described here is replaced by Google's redirect
Picker (section 12.18).

**Symptom.** Production, iPhone, installed PWA, 2026-11-28. The Picker worked
after the first connect. After a disconnect and a second connect it showed
Google's page "Can't access your Google Account … allowing cookie access to
proceed" inside its frame, and nothing on screen closed it.

**What the logs and the database showed** (read-only, Axiom `besidka-prod`
and the production `google_connections` row, scope names only):

| Time (UTC) | Event |
|---|---|
| 21:55 | Connect: callback `connected`, 4 granted scopes |
| 21:57 to 22:07 | Three Picker tokens issued, two imports succeed |
| 22:11 | Disconnect: the grant is revoked at Google |
| 22:12 | Connect: `missing_scope` with 2 scopes (`drive.file` unticked), then `connected` with 3 scopes |
| 22:15 | Two Picker tokens issued (200), no import follows |

The row after the reconnect held `openid`, `userinfo.email` and `drive.file`.
Besidka's client asked for exactly those three (section 9.2 before this
change); the first grant's fourth scope, `userinfo.profile`, came in through
`include_granted_scopes=true` from an earlier grant to the same client, and
the revoke removed it. Every token the Picker had been tested with until then,
including the previews', carried an inherited `userinfo.profile`, because the
previews connect on the sign-in client, whose sign-in grant includes it.

**What a browser with no Google cookies shows** (headless Chromium on the
long-lived preview, the classic Picker built by hand, no Google session in the
browser, which is the state of the Picker frame in an iOS PWA that blocks
third-party cookies):

- an invalid token: Google's "403. That's an error." page;
- no token: "Sign in to your Google Account", in the same layout as the
  owner's screenshot (Safari, which offers the Storage Access API, words the
  same state as "allowing cookie access");
- neither page posts a callback: no `loaded`, no `cancel`, no `error`. Only
  Besidka's own timer or controls can end it. In the same run, Escape on the
  page closed the dialog on `main` (observed in Chromium; most likely Google's
  host-page script), and an iPhone has no Escape key. Google's nodes had
  z-index 1000 (`.picker-dialog-bg`) and 1001 (`.picker-dialog`), and
  `dispose()` removed all of them (observed in Chromium only).

Why "nothing closed it" when `main` already had the 20 s load timer: in the
Chromium run the timer did close the error page after 20 s. On the owner's
iPhone the page was reloaded about 30 s after the token request, so either
the timer had not visibly helped or Google's frame reported `loaded` before
it showed the error page, which swaps the 20 s timer for the idle timer of up
to 15 minutes. Which one is NOT VERIFIED (it needs Web Inspector on the
device); the close button covers both, and nothing could be tapped during
those 20 s either.

So the owner's token was accepted (no 403), and the frame then fell back to a
Google cookie session it could not have.

**Cause, as far as it was known (REFUTED on 2026-11-29, see "Result of the
owner's check" below).** A Picker token without `userinfo.profile`
makes Google's frame fall back to the Google cookie session, which an iOS
standalone web app never gives a third-party frame; with the profile scope the
token alone is enough. This fits every observation above, but it is **NOT
VERIFIED** with a valid token in a cookieless browser: the preview test
account's Besidka connection had an expired Testing refresh token, and the
iOS Simulator runtime was not installed. The owner verifies it on production
by disconnecting, connecting again and opening the Picker in the iOS PWA.

**The fix.**

- Besidka's client asks for `userinfo.profile` itself
  (`GOOGLE_CONNECTION_SCOPES.besidka` in `server/utils/google/client.ts`), so
  the Picker token never depends on an inherited scope. It is non-sensitive and
  has been on the consent screen's Data access list since 2026-11-28 (section
  4.5); Besidka does not read the name or picture. The required set stays
  `drive.file` only. A connection made before this change, with three scopes,
  keeps them until the user disconnects and connects again (one production
  row on 2026-11-28, the owner's).
- The Picker can always be closed (`showPicker` in
  `app/composables/google-picker.ts`): a Besidka close button
  (`js-google-picker-close`, "Close Google Drive") above Google's nodes
  (z-index 1000 and 1001 in the Chromium run above), clear of the status bar
  and the right safe area; Escape on the document (ignored while an input
  method is composing, and not passed on to other Escape handlers); Google's
  documented `Action.ERROR`; a failure of `setVisible`; and the idle timer
  (since 2026-11-29 the 20 s load timer no longer closes it, see below). Every way out also removes any `.picker-dialog-bg` or
  `.picker-dialog` node this pick added that `dispose()` left in the body
  (nodes that were there before the pick are kept); that WebKit's `dispose()`
  can leave nodes is NOT VERIFIED, the sweep is a safeguard. Escape pressed
  while focus is inside Google's frame never reaches the page, so the button
  is the one path that always works.

**If the owner's check fails.** The remaining candidates are the Picker frame
needing the cookie session whatever the token holds (then the fallback is a
message instead of the Picker on iOS, or Google's redirect picker, which
Google documents only for desktop and mobile apps), and state that WebKit
keeps for the frame across the revoke. The next step is a run in the iOS
Simulator with Web Inspector on the frame.

#### Result of the owner's check (2026-11-29, BES-495)

**The hypothesis above is REFUTED.** Production Axiom (`besidka-prod`,
read-only), after the owner's reconnect at 09:16:19Z on 2026-11-29 with four
granted scopes, `userinfo.profile` among them:

- three Picker tokens were issued (09:17:31, 09:19:33 and 09:21:44Z), and no
  `POST /api/v1/google/drive/files` followed any of them: nothing was picked;
- on 2026-11-28 two imports did succeed from an iPhone (21:58 and 21:59Z).
  The user agent cannot tell Safari from the installed app, so it is unknown
  whether those were in the installed app.

So a token that carries `userinfo.profile` does not make the Picker work in
the installed app. The `userinfo.profile` change of BES-483 stays (it is
harmless and keeps the token independent of inherited scopes), but it is not
the fix.

**What Google documents** (read 2026-11-29):

- Picker overview
  (`developers.google.com/workspace/drive/picker/guides/overview`): says the
  user must be signed in while accessing the Google Picker.
- Web Picker guide
  (`developers.google.com/workspace/drive/picker/guides/web-picker`): says
  nothing about third-party cookies, Safari, Intelligent Tracking Prevention
  or the Storage Access API.
- Desktop and mobile Picker guide
  (`developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker`):
  describes the redirect Picker (`trigger_onepick=true`), a top-level page
  navigation instead of an iframe. It is documented for desktop and mobile
  apps only.

**Simulator verification (2026-11-29).** Run in the iOS Simulator against the
preview `pr-1171`, in the installed home-screen app and in Safari:

- Google's frame first shows its own screen "Allow Google access to your
  necessary cookies" with an "Allow cookies" button (the Storage Access API
  prompt), in Safari and in the installed app.
- After the user taps Allow cookies the Picker lists files, and a pick
  imports, also in the installed app.
- While that screen shows, Google's frame sends no `LOADED` callback. The old
  20 s load timer therefore closed the Picker on the Allow screen, before most
  users could tap the button.
- "Can't access your Google Account", with no Allow button, means the frame
  has storage access but there is no Google sign-in in that browser or app
  (cookie jar). It also sends no callback.
- Safari and the installed app have separate cookie jars. iOS copies Safari's
  cookies once, when the app is added to the home screen.

The earlier working inference in this section, that the installed app
cannot share the Google sign-in and the Picker therefore cannot work there,
was WRONG: the Picker works in the installed app once the user allows
cookies and the app's own jar holds a Google sign-in. The fix for a missing
sign-in is to sign in to Google inside the app, which the connect flow does
(Disconnect, then Connect again in the app).

**What Besidka does now.** `showPicker` never closes the Picker on its own
because of a missing callback, in every context (installed iPhone app, per
`isIosInstalledApp()` in `app/composables/ios-in-app-browser.ts`, and normal
browsers):

- When the 20 s load timer fires without `LOADED`, it shows the standard info
  message (`useInfoMessage`, the same layer as every other message, at the
  top) and leaves the Picker open. Only the user closes it: Besidka's close
  button, Escape or Google's Cancel. Title: "Google Drive needs one more
  step". Description in the installed app: "Google asks to allow cookies? Tap
  Allow cookies. Google says it can't access your account? Disconnect Google
  Drive on the Connectors page, then Connect it again in this app." In other
  browsers: "Google asks to allow cookies? Tap Allow cookies. Google says it
  can't access your account? Sign in to Google in this browser, then try
  again." The message auto-dismisses after 10 s like every standard message
  (the API offers no longer or sticky duration) and has its own close X.
  It is dismissed on `LOADED` and on every exit of the Picker.
- While the Picker is open `<html>` carries `js-google-picker-open`
  (added before `setVisible`, removed in `finish` on every exit). One rule in
  `main.css` raises `.js-messages` to `z-index: 1002` in that state, because
  the message layer is `z-[70]` and Google's nodes sit at 1000
  (`.picker-dialog-bg`) and 1001 (`.picker-dialog`), so the message would
  otherwise render behind the Picker. Below `sm` the rule also moves the
  message below the close button (`top` = the close button's safe-area top
  plus 2.75rem), because the close button uses `z-[2147483647]` and would
  cover the message's X on a full-width message. The layer is unchanged when
  no Picker is open.
- Besidka's close button before `LOADED` answers the same guidance:
  `installed-app` in the installed app, `not-signed-in` in a browser, both
  with message "Google Drive needs one more step" and the description above
  as `why`. After `LOADED` a close is a plain `{ status: 'canceled' }` in
  every context, which also removes the false "may not work" toast after a
  working pick. Escape, Google's own Cancel, a pick, a Google error and the
  15 minute idle timer (started on `LOADED`) are unchanged.

The callers (`useGoogleDriveLibrary`, `useChatDriveFiles`) show `installed-app`
with `useInfoMessage` and `not-signed-in` with `useErrorMessage`. Files picked
in Safari are still copied into the user's Besidka files, so they show up in
the file manager of the installed app (section 12.12).

**NOT VERIFIED:**

- whether `LOADED` arrives after the user taps Allow cookies (the Picker
  listed files in the Simulator; the callback itself was not logged);
- whether the user remembers the one-time Allow cookies choice across app
  launches.

**Google's redirect Picker is now built** behind a switch: see section
12.18. The frame Picker described above stays for every browser outside
WebKit and as the fallback when the owner sets the switch to `iframe`.

### 12.18 Redirect Picker for WebKit (BES-495)

**Why.** The frame Picker needs Google's cookies inside a third-party frame,
which WebKit gives only through the Storage Access API. In the iOS
Simulator on 2026-11-29 the installed home-screen app showed Google's "Allow
cookies" screen, the Picker worked after the tap, and after the app was
killed and opened again the frame showed "Can't access your Google Account"
with no Allow button: WebKit grants storage access per page, and Google's
frame does not ask again. It also failed on the owner's real iPhone and in a
macOS Safari web app. Google's redirect Picker
(`developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker`)
is a top-level page on `drive.google.com` and needs no frame: an
authorization URL with `scope=drive.file` only, `prompt=consent` and
`trigger_onepick=true` opens it, and Google then redirects to the redirect
URI with `code`, `scope` and `picked_file_ids` (comma-separated), or with
`error` when the user cancels. It was verified on the preview with
Besidka's web OAuth client, but Google documents it for desktop and mobile
clients only, so the frame Picker is kept.

**The switch.** Public runtime config `googlePickerMode`
(`NUXT_PUBLIC_GOOGLE_PICKER_MODE`, default `auto`):

| Value | Picker |
|---|---|
| `auto` | Redirect on every iOS and iPadOS browser and installed app (`isIosDevice`) and on Safari's WebKit elsewhere (`AppleWebKit/` without a `Chrome`, `Chromium`, `CriOS`, `Edg`, `EdgiOS`, `EdgA`, `Firefox`, `FxiOS` or `Android` token, so macOS Safari and Safari web apps), the frame Picker everywhere else |
| `redirect` | Redirect everywhere |
| `iframe` | The frame Picker everywhere (the state before BES-495) |

`resolveGooglePickerMode` in `shared/utils/google-drive-pick.ts` decides;
`readGooglePickerMode` in `app/composables/google-picker.ts` reads the
switch and the user agent. The owner sets the value per environment.

**The flow.**

1. `useGooglePicker().pick()` keeps its signature and options and adds
   `isReplyStreaming` and `onBeforeRedirect`. In redirect mode it refuses
   while a reply is streaming (`reply-streaming`, "Wait until the reply
   finishes, then pick from Google Drive."), runs the same status check as
   the frame Picker, and calls
   `POST /api/v1/google/drive/pick/start` with `{ returnTo, maxItems,
   fileIds }`. `returnTo` is the current route path plus its plain query
   parameters (`buildGoogleDrivePickReturnPath`, so a new chat keeps its
   `projectId`) and must pass `isGoogleDrivePickReturnPath`: `/chats/` plus
   segments of letters, digits, `_` and `-`, then at most five query
   parameters with names and values of the same characters, at most 200
   characters in all, so no scheme, host, `//`, backslash, dot segment,
   encoded character or fragment. The link suggestions and "pick again"
   pass their file ids, which become `file_ids`.
2. The start route runs the gates of the Picker token route: the same-origin
   write guard, a session, `google.drive`, the legal consent, an active
   Besidka connection with `drive.file` (404 `google_not_connected`, 409
   `google_reauthorize`), and a rate bucket of its own
   (`google-drive-pick-rate-limit`, 10 a minute). It stores a single-use
   state through `saveGoogleOAuthState` with `purpose: 'drive-pick'`, the
   user, the PKCE verifier, the redirect URI, the return path, the
   connection's row id, Google subject and email (encrypted, ten minutes,
   like the connect flow) and answers `{ url }`. The URL
   (`buildGoogleDrivePickUrl` in `server/utils/google/drive-pick.ts`) holds
   `client_id`, `redirect_uri` (the existing
   `/api/v1/google/oauth/callback` built from the request's public origin,
   exactly like connect), `response_type=code`, `scope` = `drive.file` only,
   `access_type=online`, `prompt=consent`, `trigger_onepick=true`, `state`,
   PKCE S256, `login_hint` (the stored Google subject; never the email, like
   every reconnect), `allow_multiple=true` when more than one file fits, and
   `file_ids` when given. It never sends `include_granted_scopes` or
   `access_type=offline`.
3. Before the page leaves, the caller saves its draft (`onBeforeRedirect`):
   `ChatInput` writes the composer's text and attached files under the
   sessionStorage key `google-drive-pick-draft` for that chat path and the
   signed-in user id, kept 15 minutes (`saveGoogleDrivePickDraft` in
   `app/composables/google-drive-pick-return.ts`; sessionStorage because the
   round trip is a top-level navigation in the same tab, like the OAuth
   connect flow, so a shared browser or another tab never sees it; the draft
   is restored only to the same user, and removed on sign-out, on account
   deletion and on every app start without `?google-drive-pick=` through
   the `google-drive-pick-draft-cleanup.client` plugin, which also removes
   the localStorage entry earlier builds wrote), with `source` `composer`
   or `library` (the file manager's Drive tab, which gets the context
   through `GOOGLE_DRIVE_PICK_CONTEXT_KEY`). Then the whole page navigates to
   Google (`navigateTo(url, { external: true })`) and `pick()` answers
   `redirecting`, which callers ignore.
4. Google redirects to Besidka's callback. `handleGoogleOAuthCallback`
   checks the state as before (well formed, the per-IP failure budget,
   unused, under ten minutes, the signed-in user, the client mode of the
   path), and a `drive-pick` state then leaves for `completeGoogleDrivePick`
   before any connection logic. The callback answers a redirect to the
   return path with `?google-drive-pick=<value>`:

   | Case | Value |
   |---|---|
   | Google sent `error` (a cancel) | `canceled` |
   | No valid id left after the Drive id pattern, de-duplication and the cap of five | `canceled` |
   | The account that picked is not the connected one | `other-account` |
   | No code, the connection changed since the start (another row id or subject, or not active), the code exchange failed, the account check could not reach Google, an exception | `error` (counts against the failure budget) |
   | Otherwise | a fresh pick id (43 base64url characters) |

5. On return, `useGoogleDrivePickReturn` (called once, in `ChatInput`) is the
   only reader of the parameter: it removes it with `router.replace` and
   restores the draft for that path (text only when the composer is empty,
   files merged by storage key). A pick id from the composer goes first to
   `useChatDriveFiles().importPickResult`, which calls the result route and
   feeds the results into the same attach path and progress chips as a
   frame Picker pick (a file whose metadata could not be read shows as
   "Google Drive file"), and the draft is restored after it: a Drive link
   in the restored text then finds its file attached and is not probed by
   the link detection again. A pick id from the Drive tab is copied into the
   library with the tab's own messages (`reportDriveLibraryImport`) and the
   file manager opens on the Google list (`useFilesModalHandoff`);
   `canceled` shows nothing; `other-account` shows the warning "Pick the
   files with the connected Google account" / "Google Drive is connected to
   another Google account than the one you picked with."; `error` shows
   "Google Drive files could not be picked".
6. `POST /api/v1/google/drive/pick/result` with `{ pickId }` runs the gates
   of the files import route (write guard, session, `google.drive`, the
   import rate bucket, legal consent, `requireGoogleAccessToken`), reads the
   pick (another user's pick is refused before it is deleted, the owner's
   read deletes it, an entry older than ten minutes is refused), and imports
   through `importDriveFiles` with `retryFreshPick: true` and the stored
   Besidka connection's token: the `drive.file` grant belongs to the user
   and the client, so it does not matter which device picked. It answers the
   files route's `{ results }` plus `items` (id, name and type from the
   Drive metadata the import already reads, through its `onMetadata`
   option). An unknown, used or expired pick answers 404 "This Google Drive
   pick has expired".

   Single use is best effort: `consumeGoogleDrivePick` reads the KV entry and
   then deletes it, and KV has no atomic get-and-delete, so the same user
   submitting one pick id twice at the same moment could import its files
   twice. Accepted: the files are the user's own, the import rate bucket
   limits the repeats, and the storage allowance and file dedupe still
   apply.

**Guarantees.**

- The stored connection is never created, updated or replaced by a pick: no
  tokens, scopes, subject or status change, and nothing is revoked (a revoke
  of the fresh token would end the whole grant of Besidka's client for the
  user, connection included). The fresh access token from the code exchange
  is used only for the account check and then dropped; it is never stored or
  logged.
- The account check (`checkGoogleDrivePickAccount`): first Google's
  `tokeninfo` with the token in a POST form body (never in a URL). An
  audience (`aud`, else `azp`) other than Besidka's client id is a mismatch,
  and a `sub` is compared with the stored subject. When `tokeninfo` fails or
  names no subject, Drive's `about.get?fields=user(permissionId,emailAddress)`
  (bearer header) gives the email, compared with the stored email ignoring
  case. Fails closed: when nothing can be compared the answer is
  `other-account`; only a request that fails is `error`.
- Purpose isolation: states saved before BES-495 have no `purpose` and are
  read as a connection; an unknown purpose is refused; a pick state can only
  be finished by Besidka's callback (its client mode is `besidka`, so the
  bring-your-own callback refuses it), and a connect state never produces a
  pick.
- Logging: the callback path is logged without its query
  (`QUERY_FREE_PATH_PREFIXES` in `server/plugins/evlog-request-observability.ts`
  already covers `/api/v1/google/oauth/callback`, so `code`, `state` and
  `picked_file_ids` never reach the wide event), and on every other path the
  value of `google-drive-pick` is replaced with `redacted` (`toLoggedPath`),
  so the page Google returns to never logs a pick id. The routes log only
  `attributes.googleDrivePick: { step, outcome, reason, count }`, and the
  callback adds `accountCheck` (`tokeninfo` or `about`, the request that
  decided the account check), so the first live pick shows which leg
  works.
- A pick id is single use, bound to the user, and kept ten minutes
  (`google:drive-pick:<pick id>` in KV, ids only).

**Taps per pick.** Because `trigger_onepick` requires `prompt=consent`,
Google shows its access screen on every pick: Allow access, then the file,
then Insert (Select), plus Google's account chooser when several Google
accounts are signed in and the hint does not settle it.

**Cookie Policy.** The draft key `google-drive-pick-draft` has its own row
(session storage, removed on return, sign-out or tab close, at most about 15
minutes, never sent to the server). The revision is
classified minor (no new purpose or recipient).

**Verified on the preview (2026-11-29, iOS Simulator, iOS 27.2, pr-1171,
the owner's Google account connected to the preview test account):**

| Run | Result |
|---|---|
| Safari: Google Drive, Allow access, a Doc, Insert | back on `/chats/new`, Doc attached with the Drive badge |
| Installed app: the same | Google opens in the app's in-app browser sheet, already signed in; back full screen, draft kept, Sheet attached after the import finished (the send button stays disabled until then) |
| Installed app: quit, relaunch, pick again, no reconnect | consent screen again with no sign-in, picker, Insert, Doc attached, draft kept |
| Installed app: close Google's sheet with its X | back on the composer, draft kept, nothing attached |
| The same Doc picked in Safari, then in the installed app | one Besidka copy, reused (unchanged file) |
| The copy read from a separate signed-in session | 200, same size; no Google call |

So the live account check passed for a `drive.file`-only token, and a
relaunch of the installed app no longer breaks picking: the Picker no
longer depends on Storage Access, and the app's own Google cookie survives
the relaunch. After a deploy, the installed app may run the previous bundle
first and show "The app has been updated"; until Refresh it still opens the
frame Picker.

**Rollout.** The owner checked the redirect Picker on his own iPhone and
macOS web app on the preview, and approved `auto` for production
(2026-11-29): picking works across his accounts, and the full-page round
trip is an accepted trade-off. Production sets no
`NUXT_PUBLIC_GOOGLE_PICKER_MODE`, so the `auto` default in `nuxt.config.ts`
applies; setting it to `iframe` rolls back without a code change.

**Not carried across the round trip:** pasted-text chips, attached
artifacts and tool settings (the draft holds the text and the attached
files only); and the draft is restored only when Google sends the user back
with the parameter, so Back from Google followed by a reload, or an expired
state, leaves it unused until it expires.

**NOT VERIFIED:**

- which branch of the account check decided the live picks (`tokeninfo`
  `sub` or the Drive email): preview logs are not in Axiom; if `tokeninfo`
  gives no `sub`, a connection without a stored email answers
  `other-account`;
- the exact `error` value Google sends on cancel (every `error` is treated
  as a cancel);
- `resourceKey`: the redirect gives none, so a link-shared file that needs a
  resource key may fail to import through the redirect Picker.

## 14. Gmail tools and Drive search (Gmail tools child, G-8)

Built on `feat/google-gmail-tools`. Five `google__` tools for the user's own
Google client ("BYO", section 10): `google__gmail_search`,
`google__gmail_read_thread`, `google__gmail_create_draft`,
`google__drive_search` and `google__drive_read_found_file`. Mail and shared
files are written by other people, so every byte of them is untrusted input
and other people's personal data; the design below follows from that. Code:
`shared/utils/{google-gmail-tools,google-gmail-draft-view,mail-address}.ts`,
`server/utils/google/{byo-tools,gmail-api,gmail-text,html-entities,gmail-message,chat-references,drive-search,drive-found-read,send-guard}.ts`,
`server/utils/tool-approval/google-send-candidates.ts` (the BYO branch),
`app/components/Chat/Reasoning/{ApprovalStep,GoogleStep}.vue`,
`app/components/Profile/Google/OwnClient.vue`, `app/utils/google-step.ts`.

### 14.1 The tools

Every tool is built by `buildGoogleByoTools` with `buildGoogleApprovalEntry`
(section 5.2), wrapped with `withFollowUpTurn`, serialized through the per-send
guard and cut to `GOOGLE_TOOL_OUTPUT_MAX_BYTES` (`fitGoogleToolOutput`). Each
input schema is strict. Every description carries the untrusted-content
sentence, and every result that carries mail or file text wraps it in
`<untrusted_tool_result connector="google" tool="...">` through
`frameUntrustedResult`. The model receives each result through
`toModelOutput` (`googleToolModelOutput`) without its `references`, so the
thread ids, dates and file names it works with come from the framed text only.

| Tool | Kind | Input | Output | Limits | Approval options |
|---|---|---|---|---|---|
| `google__gmail_search` | read | `query` (Gmail search syntax, 1 to 300 characters), optional `limit` (1 to 10, default 5) | `references`, `count`, `threads` (one framed line per thread: `thread_id`, `message_id`, date header, sender, subject, snippet of the newest message by Gmail's `internalDate`), `note` (no hit, threads left out to fit, threads too long to list) | `users.threads.list` (exactly up to `limit` threads, spam and trash excluded) then one `users.threads.get` with `format=metadata` and a `fields` mask per thread, one at a time, read with a 512 KiB cap (a thread over it is skipped and counted in the note); 24 KiB of text; the 64 KiB cap | Allow once, "Allow searching all your Gmail in this chat" (at most 5 granted calls per message, then it asks again) |
| `google__gmail_read_thread` | read | `threadId`: only a `thread_id` that a `google__gmail_search` result of this chat holds (shape `[A-Za-z0-9_-]{1,64}` and membership checked before any request; any other id is refused without asking, see below) | `references`, `thread` (`threadId`, `messageCount`, `shownMessages`, `omittedMessages`, `skippedMessages`), `content` (framed: for each message the from, to, cc, date and subject headers, an attachment line and the plain text, oldest to newest by `internalDate`), `isTruncated`, `truncationNote` | One `users.threads.get` with `format=full` and `fields=id,messages(id,internalDate,payload)`, read with a 3 MiB cap; over the cap, one `format=minimal` call for the ids and then `users.messages.get` newest first, one at a time, until 36 KiB of text or 20 messages (a message over 3 MiB is skipped and named); the newest 20 messages; 8,000 characters per message; older ones counted and named as left out; a newest message that alone overflows is cut and says so; no paging | Allow once only |
| `google__gmail_create_draft` | write | `to` (1 to 20), `cc`, `bcc` (20 recipients in total, each address once in any letter case), each `{ email, name? }`; `subject` (200 UTF-16 units); `body` (10,000 UTF-16 units, plain text); optional `replyToThreadId` (only a `thread_id` a search of this chat returned) | `references` (the draft id, kind `gmail-draft`, the Drafts link), `created`, `draftId`, `link`, a message that says it was not sent | One `users.drafts.create` (`fields=id,message(id,threadId)`); for a reply one `users.threads.get` with `format=metadata` first, and a reply whose thread holds no valid `Message-ID` is refused instead of drafted unthreaded | Allow once only |
| `google__drive_search` | read | `query` (1 to 200), optional `kind` (`any`, `document`, `spreadsheet`, `presentation`, `pdf`), `modifiedAfter` (`YYYY-MM-DD`), `limit` (1 to 15, default 8) | `references` (file id, name, link, modified time), `count`, `files` (framed lines: `file_id`, name, type, modified), `note` (pass a `file_id` to `google__drive_read_found_file`) | One `files.list` over My Drive and shared drives; 24 KiB of text; the 64 KiB cap | Allow once, "Allow searching any file in your Google Drive in this chat" (at most 5 granted calls per message, then it asks again) |
| `google__drive_read_found_file` | read | `fileId`: only a `file_id` that a `google__drive_search` result of this chat holds (never a picked, read or saved file, which share the `drive-file` kind) | `references` (file id, cleaned name, link, modified time), `readable`, `file` (`fileId`, `type` (only a plain lowercase `type/subtype` of at most 100 characters, parameters dropped, else `application/octet-stream`), `totalCharacters`, `modified`), `content` (framed: the name and the text), `isTruncated`, `truncationNote`, `note` | `files.get` metadata, then `files.export` (Docs as Markdown with a plain-text fallback, Sheets as the first sheet in CSV, Slides as text) or `files.get?alt=media` for a text type only; 8 MB streaming cap; 40 KiB of text from the start; no paging; nothing stored but the reference (section 14.8) | Allow once only |

Since BES-460 `google__drive_search` also asks Drive for `parents` (the
`fields` mask is `files(id,name,mimeType,modifiedTime,parents)`) and, for a
file with exactly one parent that has the shape of a Drive id, adds
`parent_folder_id` to its framed line and `parentId` to its reference. This
changes the output only: the tool's name, description and input schema are
unchanged, so `hashGoogleTool` gives the same hash and existing "Allow in
this chat" grants stay valid (section 19.3).

A refusal or a Google failure is a thrown sentence the model can read, never a
result, and never repeats Google's own message text (it can echo the request,
which holds a search the user wrote): `classifyGmailFailure` maps the status and
reason to a fixed sentence (401 reconnect, `accessNotConfigured` "the Gmail API
is not turned on in your Google Cloud project", 403, 404, 429, too large, 400,
anything else); in `google__gmail_search` a thread whose metadata answers 400,
a 5xx, a timeout or a body that is not JSON is skipped and counted in the note
(never the whole search), the search stops asking Gmail after three such
threads, and it fails with the generic sentence only when no thread could be
read, while 401, `accessNotConfigured`, 403 and quota answers still fail the
whole search; the `failed` and `bad_request` sentences of every Gmail tool end
with a fixed tail built by `gmailFailureSuffix` (` (Gmail answered 500, reason
backendError.)`, the reason kept only when it matches
`^[A-Za-z][A-Za-z0-9_]{0,40}$`, or ` (Gmail did not answer in time.)`,
` (Gmail answered with something that was not JSON.)`, ` (Gmail could not be
reached.)`), never Google's message text, exception text, an id or the search,
and a search whose threads were all unreadable names the first one's status; the
log keeps the count per status under `gmailSearch.unreadableCodes`; a thread
list that answers with an empty 200 body (what a search with no match can
return under the `fields` mask) is no match, not "not JSON", while HTML, text,
an array and a bare `null` stay "not JSON"; Drive
search has its own wording of the same codes
(`DRIVE_SEARCH_FAILURE_TEXT`, "the Google Drive API is not turned on"). A failed call keeps the send's transient taint but never sets
the sticky chat flag (section 5.3). HTML mail is converted to text by a linear
scanner (`htmlToPlainText`): `script`, `style`, `head`, `title`, `svg` and
comments are dropped with their content, a `blockquote` (a quoted earlier
message, with nesting matched in one pass) becomes one "[quoted text omitted]"
note, block elements become line breaks and table cells are spaced apart, a
link keeps its address after its text (only `http`, `https` and `mailto`),
images and everything else vanish, a `<` that cannot start a tag stays text,
entities are decoded (decimal, hex and the 253 HTML 4 names with their letter
case, `server/utils/google/html-entities.ts`, generated once from the
`entities` package that is only a transitive dependency, so no dependency was
added), and nothing is ever fetched. Text from mail (and from a found Drive
file) is also stripped of control characters, every invisible format
character (zero width, bidi, and the zero width joiners too, so
a closing tag with a U+200D inside it becomes the real closing tag and
`neutralizeFrameTags` defuses it), lone surrogates and line separators, quoted
lines (`>`) become one note per run, and encoded-word headers (RFC 2047) are
decoded. A blank `text/plain` part falls back to the HTML part, and plain text
is cut to the HTML limit (400,000 characters) before it is cleaned.
Attachments are listed by name, type and size only; there is no attachment
download and no function for it.

**Charsets.** Bodies and encoded words are decoded with `TextDecoder` by the
declared charset (an RFC 2231 language tag such as `koi8-r*ru` is dropped). On
workerd 1.20261119.1 (the repo's wrangler 4.166.0, `compatibility_date`
2026-01-28 and the repo's flags), checked on 2026-11-22 with a scratch Worker,
`windows-1251`, `koi8-u`, `koi8-r` and `iso-8859-5` all decode, and all 256
bytes of each match Node's tables, so no own decoder was added. An unknown
label throws a `RangeError` there as in Node (also checked), and such a
charset becomes the visible line `[unsupported text encoding: <label>]` (the
label cut to `[A-Za-z0-9._:-]`), never a silent UTF-8 guess. Base64 that
`atob` would refuse (a stray `=`, an impossible length) leaves the encoded
word as written and a body empty, and never throws.

**Which ids a read accepts.** `google__gmail_read_thread`, a reply draft's
`replyToThreadId` and `google__drive_read_found_file` accept only an id that a
search of this chat returned (`GoogleReferenceIndex`,
`server/utils/google/chat-references.ts`): thread ids only from
`google__gmail_search` results and file ids only from `google__drive_search`
results, collected from the chat's stored parts (one query joined to the chat
and its owner, filtered by tool name, so another user's chat yields nothing),
from the parts of the reply being resumed (`priorParts`, a pause or a
"Continue" round) and from every search of the current send, whose results are
not in D1 yet. An unknown id is refused without asking the user: the entry's
`failsWithoutRunning` clears it, and a latch makes `execute` refuse that call
even if a granted search in the same step adds the id before it runs (tested).
The answer is a fixed sentence that tells the model to search first. Before
this, the model could pass any id of the right shape.

**Why these grant options.** Gmail reads ask, as the pre-check requires (row 14,
and the plan's "no always approvals"). A search returns only short headers and
snippets, so it takes "Allow in this chat" with a label that says what it
covers. A thread read puts whole messages written by other people into the
model's context, so a chat grant would let an instruction inside one email
start the next read with no prompt: it asks every time with Allow once only
(`GOOGLE_ONCE_ONLY_READ_TOOL_NAMES`; rule 11 in `resolveGoogleApproval` ignores
any chat grant for it, a tightening of the policy, tested). The read of a found
Drive file is on the same list, because a shared file is writable by whoever
shared it. The draft is a write: Allow once only, whatever chat grant or taint. A card
never offers Always allow for any of the five; the user can set each tool to
Always allow on the Connectors page (section 17.7), and that setting wins
over the once-only rule. The draft
needs both `gmail.compose` and, to reply in a thread, `gmail.readonly`.

**Granted searches are capped.** A search under "Allow in this chat" runs
without asking at most 5 times per message
(`GOOGLE_GMAIL_SEARCH_GRANTED_CALLS_PER_MESSAGE`,
`GOOGLE_DRIVE_SEARCH_GRANTED_CALLS_PER_MESSAGE`, both in
`shared/utils/google-gmail-tools.ts` next to the other limits, as
`GOOGLE_CHAT_GRANT_RUNS_PER_MESSAGE`); each later call of that search in the
message asks again with the usual options. The count lives in
`createSendToolApproval` (`chatGrantRunsMax` on the entry) and starts from the
`data-tool-grant` markers with the `chat` scope that the stored reply already
holds (`countChatGrantRuns`), so a pause or a "Continue" round does not reset
it and no state record changed shape.

**Cost and pacing.** The Drive tools and these tools share one per-send chain
and one count (`createGoogleSendGuard`): calls run one at a time and at most 30
Google tool calls count for one message (`GOOGLE_DRIVE_CALLS_PER_MESSAGE`; the
sentence says "Google tool calls"). The cap counts tool calls (one
`consumeCall` per `execute`), not HTTP requests. They also count in the shared
built-in cap of 12 per turn, which is kept in the approval state across rounds,
so one send invocation runs at most 12 Google tool calls. The HTTP requests per
call are bounded: a search at most 11 (one list and up to 10 thread
listings), a thread read 1 or, over the response cap, at most 22 (the failed
full read, the id listing and 20 messages), a draft 2, a Drive search 1, a
found-file read at most 3 (metadata, export and the Docs fallback export),
plus at most one token refresh. That is under 300 requests per invocation in
the worst case, far below the 10,000 subrequests of Workers Paid
(`docs/connectors.md`, the Workers ceilings), and every request runs one at a
time through the chain, so the 6-connection limit is never approached. No
separate request budget was added.

### 14.2 When the tools are offered

`planGoogleSendTools` plans candidates only when tool approvals are active and
`google.drive` or `google.byo` is active for the user (two more keys in the
send's one feature read; a user without them costs no query), and on a gateway
only when the chat already holds Google data (the gateway safeguards go out
exactly then, unchanged). `buildGoogleSendToolCandidates` then builds the BYO
branch only when: `google.byo` is active; the `byo` connection is `active`
(read first, so a user without one costs that one read);
`checkGoogleByoAccess` allows the user (a verified email, the flag and its
Labs opt-in; a flag grant without the opt-in never passes; section 10.3), judged on
the send's own memoized feature context (`featureState`, from
`useFeatureContext`), so the gate costs no further read; and its granted
scopes hold what each tool needs. `google.gmail` adds the three Gmail tools;
the two Drive tools need only `google.byo` and `drive.readonly`. A missing
scope removes only the tools that need it. After
that the unchanged rules apply: `getGoogleSendTools` offers nothing for a
model without function tools (`toolCallingAllowed`), for a send that declares a
provider-run tool that stays callable (`hasUnremovableProviderTool`) while the
chat holds no Google data, and withholds all of them from a model that may not
receive Google data. `getGoogleAccessToken({ clientMode: 'byo' })` runs the
own-client gate again before every call on fresh state (one user-state read serves
every flag checked), so a tool built before the user lost the flag answers
"not available for this account"; a Gmail tool passes
`requiredFeatureFlags: ['google.gmail']`, so turning Gmail off in Labs in the
middle of a send stops the next Gmail call the same way while the Drive tools
keep working (tested). `google.gmail` is
`available: true` (Labs lists it for anyone who has the flag since BES-478,
no `adminOnly`), stage `internal`, `optIn: 'required'`, `spend: 'none'`, still a child of
`google.byo`.

### 14.2a When no tool is offered: the note (BES-459)

The two withholdings above were silent: the model answered that it had no
calendar, and nothing told the user why. When the user has Google candidates
(an active connection and the flags, so `planGoogleSendTools` found tools) and
`getGoogleSendTools` offers none, its decision carries `withheldReason`:

| Code | When | Note (collapsed line) |
| --- | --- | --- |
| `model_may_not_receive_google_data` | `mayReceiveGoogleData` refused the model (for example a Gemini key not confirmed as paid) | "Google tools were not offered to this model." |
| `voice_may_not_receive_google_data` | the chat model may receive the data, but the voice provider of the running voice chat may not (a Gemini key not confirmed as paid, or a voice model under a gateway, `docs/chats/voice-chat.md`) | "Google tools were not offered in this voice chat." |
| `provider_tool_not_removable` | a provider-run tool stays callable (`hasUnremovableProviderTool`) and the chat holds no Google data yet | "Google tools were not offered with a built-in provider tool." |

There is no code for a user without candidates, nor for a model without tool
calling (`toolCallingAllowed === false`). The route writes one
`data-google-tools-withheld` part (`{ reason }`, nothing else) once per
assistant message: on the live stream next to the connector notice, and into
the persisted parts through `persistAssistantMessageFromStream`, so it
survives a reload. A resumed send (an approval continuation) writes none; the
stored message keeps the one from the first send. The part comes from
`shared/utils/google-tools-withheld.ts`, which also holds the fixed texts, so
no model output and no server text is rendered, and an unknown code renders
nothing.

For `model_may_not_receive_google_data` (BES-466) and, with its own sentence
(`GOOGLE_TOOLS_VOICE_REFUSED_INSTRUCTION`), `voice_may_not_receive_google_data`
(BES-703), the send also adds one fixed sentence to the system prompt (`GOOGLE_TOOLS_MODEL_REFUSED_INSTRUCTION`
in `shared/utils/google-tools-withheld.ts`, added by `buildChatInstructions`
before the date line, on the main model call and on the search answer
continuation of the same send): "The user has Google
services connected in Besidka (Drive, Gmail, Calendar), but they are not
available to this model. If the request needs them, say so and suggest
switching to another model; do not suggest connecting a service." Without it
the model told a user whose Google was connected that no calendar was
connected. It holds no Google data, name, count or request text, and it is
written exactly when the withheld part is (the user has candidates and the
recipient was refused), also on a resumed send, never for the other reason or
for a user without candidates. The knowledge-budget estimate at the start of
the route does not count it (about 50 tokens).

`Chat/GoogleToolsWithheld.vue` shows it above the answer as a collapsed
`<details>` line (the pattern of `Chat/OmittedContextFiles.vue`) whose
expanded body is a `ChatInputToolsMenuInfoNote`. The text of the first reason
depends on the model that answered, read from the message's
`metadata.usage.provider` (the part itself still holds only the code, and the
usage arrives when the answer finishes, so a message shows the neutral text
until then): only a direct Gemini message gets the paid-tier wording and the
link to `/profile/keys?provider=google`, because that confirmation lifts the
refusal for Gemini and for nothing else; DeepSeek and Moonshot AI name the
provider and say it may use API inputs for training, Qwen (a rule with
`refusalKind: 'owner-decision'`) says Besidka does not send Google data to it,
and a gateway or unknown model gets the neutral text. None of those has a
link. All of this is
`getGoogleToolsWithheldNote` in `shared/utils/google-tools-withheld.ts`,
driven by `GOOGLE_DATA_PROVIDER_RULES` (the verdict and conditions of the
rule, never provider names). The assistant bubble stays hidden until it
has visible content (`hasVisibleAssistantContent` in `app/composables/chat.ts`),
and this part is not visible content, so the note appears in the same render
as the first text and never later; only a user opening the details changes
the height. A reply that consists of the note only is not stored: the
server's `hasMeaningfulAssistantParts` in
`server/utils/chats/persist-user-message.ts` is a whitelist and the part does
not count, which matches the other notices. The second reason fires for the
provider tools that cannot be removed between steps: Anthropic web search,
and Anthropic Run code (`hasUnremovableProviderTool`).

The model is told nothing: the part is dropped by the history sanitizer
(`buildModelContextMessages` keeps text only), no reason text enters the
system text or the tools, and the part is removed from a public share
(`filterPublicParts`, so the shared view never has it) and from a branch.

### 14.3 What is stored, and what the user sees after a reload

D1 holds references only (`redactGoogleToolPartsForPersistence`), plus the
tool input, which is composed by the user and the model (section 5.2):

| Tool | Stored in `messages.parts` | Why each field, against pre-check row 6 |
|---|---|---|
| `gmail_search`, `gmail_read_thread` | per thread: the Gmail thread id, kind `gmail-thread`, `https://mail.google.com/mail/#all/<id>`, and the date from Gmail's own `internalDate` (not the `Date` header, which is free text from the sender); `bodyRemoved: true` and the fixed note. Never a subject, sender, address, snippet, attachment name or body | The id and link are needed for "Open in Gmail" after a reload; the date lets the user tell threads apart. The subject and sender are third parties' data and the pre-check lists them only as allowed, not required, so they are not kept (stricter than the pre-check) |
| `gmail_create_draft` | the draft id, kind `gmail-draft`, the fixed Drafts link; the input (recipients, subject, body) | The input is what the user approved on the card and is the user's own composition (the recorded decision of section 5.2); it may quote mail the model read earlier, which is why the chat is flagged whenever a read happened (below) |
| `drive_search` | per file: the Drive id, kind `drive-file`, name (cleaned), the Drive link, modified time | The name is needed to tell results apart after a reload; this is the same set the Drive tools keep (section 13.3), and a Drive file name is far less sensitive than mail |
| `drive_read_found_file` | the same single reference (id, kind, cleaned name, link, modified time); `bodyRemoved: true` and the fixed note. Never the text, no `files` row, no R2 object, no `external_source` value | The text lives only in the turn (and the 24 h KV stash of a paused turn, like every Google body) |

A paused turn keeps the framed bodies 24 hours in KV and gives them back on the
answer, exactly as for the Drive tools (section 5.2). The resume seam
(`buildResumedAssistantMessages`, `withoutReferenceNames`) strips every
reference title and link from every Google part on the way to the model, on an
approval resume and a `{ continue }` round alike, so no mail-derived string
reaches the model outside the frame on any path. Tests prove it through the
route (`chats-tool-approval-continuation.spec.ts`: a paused reply, a missing
stash and a round). The approval part persists a summary in D1
(`Search your Gmail for "<query>"`, `Read the email thread from <day> in your
Gmail`, `Create a Gmail draft "<subject>" to <first recipient> and N more`
with `, a reply in the email thread from <day>` for a reply, `Read "<file
name>", found by a Google Drive search, from your Google Drive`); none holds
text from mail (the query and the draft are composed by the user and the
model; the day is Gmail's own timestamp from the stored reference). The thread
read and the reply word their card with `describe` from the reference index
only, so no Gmail call is made to word a card and no subject can reach a
stored summary. The part also carries one `link` (`describeLink`, kept only by
`readApprovalLink`: HTTPS with no credentials or port in exactly one of two
shapes, `https://mail.google.com/mail/` with an optional `?authuser=` and
`#all/<thread id>`, or `https://drive.google.com/open?id=<file id>`, so a path
such as a `docs.google.com` viewer URL is refused; checked on the server and
again in the browser by the same function): the thread link names the connected account with
`?authuser=<email>` (`buildGmailThreadAccountLink`, from the `byo`
connection's stored address; the stored references keep the plain link), so
the owner can look at the thread before approving. Approval parts are private
(shares and branches drop them) and the address is never logged.

Taint and the chat flag: `gmail_search`, `gmail_read_thread`, `drive_search`
and `drive_read_found_file` return Google content (a found-file read flags the
chat through `markChatGoogleData`, and outputs generated after it get the
derived mark, exactly as for the other reads) (taint, read source and sticky flag as in section 5.3);
a search that returns nothing is not a Google result (`emptyListHoldsNoContent`),
so an empty search flags nothing. `gmail_create_draft` is registered with
`returnsGoogleContent: false`: its answer holds a draft id and a link, no mail
content, so it neither taints the send nor flags the chat. This is sound only
because the draft's own text comes from the user and the model: a model that
quotes mail has read it in this send (tainted) or in a chat that is already
flagged (a flagged chat starts every send with Google taint, so the draft asks
anyway and every Besidka write asks after it). The share dialog names an email
thread as "Email thread from <day>" (`listChatGoogleItemNames`), since a stored
thread has no subject to name; one thread is one name however often it was
found, and a second thread of the same day is "Email thread from <day> (2)",
so two threads never collapse into one name and no mail text is needed. A
public share drops every tool part.

The reasoning step reads "Searched Gmail", "Read an email thread in Gmail",
"Created a draft in Gmail", "Searched Google Drive" or "Read a found file from
Google Drive" with Google's official marks from
`shared/utils/google-brand-icons.ts` (`GOOGLE_GMAIL_ICON` for the Gmail tools,
`GOOGLE_DRIVE_ICON` for the Drive tools), unmodified and never tinted, under
the branding rules of section 12.9. After a reload each
reference is one line: "Email thread from 2026-11-21" with "Open in Gmail", or
"Draft saved in Gmail" with "Open drafts in Gmail", or the Drive file name with
"Open in Google Drive" (`describeGoogleStepReference`).

### 14.4 The approval cards and the owner's card

A draft approval shows a dedicated block (`reasoning-approval-step-gmail-draft`)
read from the tool part's input with `readGmailDraftApprovalView`: every
recipient address with its display name (To, Cc and Bcc rows), the subject, the
whole body (a scrolling box, never clipped, as text and never as markup) and
the line "This only saves a draft in your Gmail. Besidka cannot send it." Above
the body the card says how many lines it has, and in the card view only a run
of more than two blank lines (a line of only white space, format characters,
combining marks and the blank letters U+3164, U+2800, U+115F, U+1160 and
U+FFA0) becomes one "[N blank lines]" line (`collapseBlankLinesForCard`), so text cannot hide below a screen
of empty lines; the draft keeps the body exactly as given (tested). The
scrolling body is a keyboard-reachable region (`tabindex="0"`, `role="region"`,
`aria-label="Draft message"`). A reply's card names its thread like a thread
read does (the day in the summary, "Open in Gmail" for the connected account).
The user answers on exactly the input that runs, because the input comes from
the KV pending record and is validated again by the same function before
anything is sent, and the builder refuses instead of repairing (section 14.5),
so the card, which reads the raw input, never shows a recipient, name or
subject that differs from the message. The input schema refuses an unsafe
draft before any approval is asked, so the card never shows a draft that cannot
run. The largest draft (20 maximum-length addresses, a 200-unit subject,
10,000 units of 3-byte text) stays under the 64 KiB approval payload.

Enter on a focused approval card runs "Allow once" for reads, as before, but
never for the two Google writes (the Gmail draft and the Drive save,
`isGoogleWriteToolName`): their card needs the button. No other tool changed.

On the Google tab of API Keys, the owner's card says what each access is for,
shows where the tools work (`getGoogleByoToolsHint`: Gmail is named only while
`google.gmail` is active for the owner, flag and Labs opt-in), says once Gmail
drafts access is granted that Google's `gmail.compose` permission technically
also allows sending and that Besidka only creates drafts and has no code that
sends, and, once connected, lists the tools that are off because their access
was not granted (the Gmail notes only while Gmail is on; Drive search and
reading found files need Google Drive read access). There is no new page, no
"+" menu row. The per-chat switches that came later (BES-454, section 18)
live in the connector picker, not in the "+" menu (see 14.7).

### 14.5 The draft builder

`buildGmailDraftMessage` (`server/utils/google/gmail-message.ts`, pure) and the
address parser (`shared/utils/mail-address.ts`) are the part that gets a
separate security review. Rules:

- Header names are fixed in the function (`MIME-Version`, `To`, `Cc`, `Bcc`,
  `In-Reply-To`, `References`, `Subject`, `Content-Type`,
  `Content-Transfer-Encoding`); no input is ever a header name. No `From`,
  `Date` or `Message-ID` (Gmail adds them).
- An address is a plain ASCII `local@domain` (`parseMailAddress`: dot-atom
  local part up to 64 characters, at least two domain labels, a top-level label
  with a letter, 254 characters in all). No display name inside it, no quoted
  local part, no comment, no address literal, no internationalized form, no
  `=?` or `?=` (an encoded-word look-alike in the local part), and no
  whitespace of any kind: a trailing newline is a refusal, not trimmed.
- A subject or display name that holds a control character (CR, LF, tab, NUL
  included), a line or paragraph separator, a lone surrogate, a letter that
  renders blank (U+3164, U+2800, U+115F, U+1160, U+FFA0) or an invisible format
  character (zero width, bidi controls) other than the two emoji joiners is
  refused, never stripped or repaired. A body is refused for the same set
  except tab, line breaks and the blank letters, and a CR that is not followed
  by LF is refused too (the card would show it as a space, the message as a
  line break). A display name may not hold `@`, `<` or `>` either, so a
  name cannot pose as another address in the mail client
  (`CEO <ceo@corp.example>` with an attacker's address is refused); the owner
  still approves every recipient card.
- Nothing is repaired, so the card (which reads the raw input) always shows
  what is sent: the same address twice (any letter case, across to, cc and
  bcc), a subject or name with a leading or trailing space and an empty or
  blank name are refusals, not silent trims or drops.
- Non-ASCII or long text in a header becomes RFC 2047 encoded words
  (`=?UTF-8?B?...?=`, at most 45 bytes of text each, split between characters
  and never inside one, folded with `CRLF SPACE`); a short plain display name
  becomes a quoted string with `\` and `"` escaped. The body is normalized to
  CRLF and written as base64 in 76-character lines with
  `Content-Type: text/plain; charset="UTF-8"` and
  `Content-Transfer-Encoding: base64`, so no body line can start a header or
  overrun a line limit.
- At least one `to` recipient; 20 recipients in total; subject 1 to 200 and
  body 1 to 10,000 UTF-16 units (an emoji counts as two; the input schema
  advertises and enforces the same maxima in the same unit); the whole message
  at most 100,000 bytes.
- `In-Reply-To` and `References` come from other people's mail, so each value
  must match a strict `<local@domain>` pattern (`parseMessageId`); a value that
  does not is left out, and when no message of the thread has a valid
  `Message-ID` the reply is refused ("no message id Besidka can reply to
  safely") instead of being drafted unthreaded behind a card that said
  "reply". The builder refuses a bad id it is handed directly. At most the last
  10 references are kept; the card never shows references (they come from
  Gmail, not the input), so that cut is no card-versus-message gap.
- The `users.drafts.create` call is the only write in `gmail-api.ts`: there is
  no function for send, modify, trash, delete or an attachment, and
  `gmail-boundary.spec.ts` fails if one appears. `drafts.create` never sends a
  message.

Tests (`gmail-message.spec.ts`): CR, LF, CR LF and a line separator in the
subject; CR LF in a display name and in an address (also a smuggled `Bcc:`);
address forms (display name, quoted, literal, Unicode, comma, spaces); a body
that contains a header-looking line; Unicode, emoji and 4-byte characters in
encoded words (no split character, words at most 75 characters); bidi,
zero-width and format characters; an over-long subject and body line; an empty
recipient list, cc or bcc only, 21 recipients, duplicates refused; padded
subjects and names refused; the blank letters and lone surrogates; a lone CR;
multi-byte text exactly at the subject and body caps; encoded-word look-alike
addresses; reply ids with CR LF and spaces; the last ten references; the
base64url `raw` round trip.

### 14.6 Outbound

`gmail.googleapis.com` joined `GOOGLE_FETCH_HOSTS` (exact host, HTTPS, no port,
no credentials, `redirect: 'manual'`, 15 s timeout, the answer read through a
byte cap). Drive search uses the already allowed `www.googleapis.com`.
`googleFetchJson` got one optional `maxResponseBytes` for the thread read.
Endpoints (documentation read 2026-11-22):

- `GET /gmail/v1/users/me/threads?q=&maxResults=&includeSpamTrash=false&fields=threads(id)`
  (users.threads.list; `gmail.readonly` allowed; returns threads, so a search
  that hits one long thread many times still returns up to `limit` threads,
  which the earlier `messages.list` plus de-duplication did not).
- `GET /gmail/v1/users/me/threads/{id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&fields=id,messages(id,internalDate,snippet,payload/headers)`
  for each search hit (512 KiB cap).
- `GET /gmail/v1/users/me/threads/{id}?format=full&fields=id,messages(id,internalDate,payload)`
  (3 MiB cap), `?format=minimal&fields=id,messages(id,internalDate)` and
  `GET /gmail/v1/users/me/messages/{id}?format=full&fields=id,internalDate,payload`
  for a thread over the cap, and
  `?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References&fields=messages(internalDate,payload/headers)`
  for a reply
  (https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get;
  `format=full` not available with the `gmail.metadata` scope).
- `POST /gmail/v1/users/me/drafts?fields=id,message(id,threadId)` with `{"message":{"raw":"<base64url>","threadId"?}}`
  (https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/create
  and https://developers.google.com/workspace/gmail/api/guides/drafts: create
  an RFC 2822 message, base64url encode it, send it in `message.raw`;
  `gmail.compose` allowed).
- `GET /drive/v3/files?q=&pageSize=&corpora=allDrives&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,modifiedTime)`
  (https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list;
  `drive.readonly` allowed). The query is `fullText contains '<text>' and
  trashed = false and mimeType != 'application/vnd.google-apps.folder'` plus an
  optional exact type and `modifiedTime > 'YYYY-MM-DDT00:00:00'`; the text
  escapes `\` and `'` as the "Search for files and folders" guide says
  (https://developers.google.com/workspace/drive/api/guides/search-files).
  `fullText` covers the name, the description and the content, so there is one
  search, not a name search and a content search.
- For a found file: `GET /drive/v3/files/{id}?supportsAllDrives=true&fields=`
  (metadata), then `GET /drive/v3/files/{id}/export?mimeType=` for a Google
  Doc, Sheet or Slides file, or `GET /drive/v3/files/{id}?alt=media&supportsAllDrives=true`
  for a text file, through the same `googleFetchBytes` as the Picker import
  (one redirect hop to `*.googleusercontent.com` without the token, a byte cap
  while streaming).
- A request that throws (a timeout, a refused redirect, an answer over its
  cap) maps to a code with `classifyGoogleRequestException`, also for Drive
  search, so an oversized answer says "too large" instead of "failed".

### 14.7 Where the ticket (BES-295) and the brief differ

The brief and the plan override the ticket:

- No "+" menu "Google" section, no per-send toggles or tiles (the owner
  later chose one switch per service per chat in the connector picker, with
  every call still asking: section 18), no `chatToolSchema` entries (`google_gmail`, `google_drive_search`), no
  `google_scope_missing` 409: the tools are candidates like the Drive tools
  (14.2), and the owner sees missing access on the API Keys card. Nothing is
  hidden from the "+" menu because the Drive row's hint covers where the tools
  work only for Besidka's own client.
- Approvals: no "always" option anywhere; Allow once for a draft (the ticket
  said "allow once / always in this chat / always"); a thread read is once
  only. Results are references only (the ticket framed and screened them).
- No injection screening (`injection-screening.ts`): the untrusted frame, a
  per-call approval, drafts only and no send tool are the measure for the
  pre-check's row 13.
- Search returns threads (one per thread, at most 10), not messages (20).
  `gmail_read_thread` has no `maxChars` and no paging: it keeps the newest
  messages, drops quoted lines instead of keeping 2,000 characters of them and
  says how many older messages it left out.
- `drive_search` has `kind` and `modifiedAfter`, at most 15 results, and returns
  no owner. Its results are read by a separate once-only tool that stores
  nothing, not through `drive_read_file` and not as copies, see 14.8.
- Drafts can reply in a thread only with `gmail.readonly` as well.
- Telemetry is Axiom counts only (`attributes.googleByoTools`: thread, message
  and recipient counts, flags); there is no Analytics Engine event.
- `drive_search` is offered with `google.byo` alone (as the ticket says), the
  Gmail tools with `google.byo` and `google.gmail` (as the brief says).

### 14.8 Drive search: how a found file is read

Decided: option (b), a read that stores nothing. A BYO copy (option (a)) would
need its own `external_source` value and a cleanup, storage, share and
data-guard rule (section 10.6: copies belong to Besidka's mode, so a BYO copy
would be swept as an orphan or outlive the BYO grant), so it was not built.
`google__drive_read_found_file` (`readFoundDriveFile` in
`server/utils/google/drive-found-read.ts`) instead:

- accepts only a file id that a `google__drive_search` result of this chat
  holds (14.1, "Which ids a read accepts"); `drive_read_file` still refuses a
  found id as "not one of the files the user picked" without a call to Google
  (tested);
- asks every time with Allow once only (`GOOGLE_ONCE_ONLY_READ_TOOL_NAMES`): no
  chat grant and no Always allow on the card, because a shared file is
  writable by whoever shared it (the user's own per-tool Always allow on the
  Connectors page, section 17.7, does run it, with its own warning);
- applies the rules of `importDriveFiles` without its copy: metadata on all
  drives first, a folder or trashed file refused, Docs exported to Markdown
  (plain text when Markdown is refused), Sheets to the first sheet in CSV,
  Slides to text (`GOOGLE_DRIVE_TEXT_EXPORTS`; BES-519 did not give this read
  the Office export, which stores a copy), any other file only when its type
  is text
  (`isGoogleDriveTextMediaType`; a PDF, image or Office file answers "not
  readable here" without downloading), a refused download, a byte cap of 8 MB
  enforced while streaming, `redirect: 'manual'` and the exact-host allow-list
  (the shared `googleFetchBytes`); it never calls `importDriveFiles`, which
  writes a `files` row and an R2 object;
- cleans the text like mail (controls, invisible characters, joiners and lone
  surrogates removed; tabs kept for TSV), frames it as untrusted and cuts the
  whole output to `GOOGLE_TOOL_OUTPUT_MAX_BYTES` with 40 KiB of text from the
  start and a truncation note; there is no paging in this version;
- stores only the reference (id, kind, cleaned name, link, modified date),
  which `withoutReferenceNames` and `toModelOutput` strip from what the model
  sees on the first call, a resume and a "Continue" round, like every Google
  reference; the result taints the send and flags the chat, generated outputs
  get the derived mark, and a paused turn keeps the body 24 hours in KV;
- needs `drive.readonly` on the BYO connection and runs the own-client gate and the
  scope check again on every call; logs hold counts and failure codes only.

The existing picked-file read (`google__drive_read_file`) reads the stored copy
as it is and does not run the mail cleaning, so a joiner inside a picked text
file reaches the frame unchanged; noted here, not changed in this child.

### 14.9 Not built

Sending mail, labels, deleting or modifying mail, attachment download, thread
paging, paging through a found Drive file, the "+" menu toggles, injection
screening, Calendar (section 15), and any MCP exposure:
`config/mcp-surface.json` is unchanged, the MCP
modules import none of this code, and a chat that used Gmail is withheld from
`get_chat` through the sticky flag (tested through `chatHoldsGoogleData`, not
through an MCP tool call).

Known limits: the refresh of an expired `byo` access token is not exercised
by these tests (they cover a connection that needs re-authorization, a 401, a
missing scope and a lost gate); thread reads that need an approval each
are bounded by the 5 approval rounds per message (section 5.2); assistant text
that summarizes mail is not redacted (section 5.2); a draft's input, which may
quote mail, stays in D1 like every Google write input; no Snyk scan was run
on the new code.

### 14.10 Owner checklist, with a real Google project

Nothing here was run against Google; Google is mocked in every test. NOT
VERIFIED, to check once with the owner's own project (a restricted-scope
client that is "In production" or the owner as a test user; "Testing" gives
7-day refresh tokens):

1. Connect with "Your Gmail, read only", "Gmail drafts" and "All your Google
   Drive files, read only" ticked. The card lists all three and shows no
   missing-tools note; untick one on a second connection and see the matching
   note.
2. Ask "what did <name> send me about <topic>". Allow the search. Check the
   threads, the "Email thread from <day>" lines after a reload, and that Open
   in Gmail opens the thread (the `#all/<threadId>` form is NOT VERIFIED).
3. Ask to read one thread: the card allows once only. Check an HTML-only mail,
   an attachment (listed, not downloaded), a long thread (older messages
   named as left out) and a non-ASCII subject (whether Gmail returns headers
   decoded or encoded is NOT VERIFIED; both are handled).
4. Ask for a reply: the card shows every recipient, the subject and the whole
   body, Allow once only. Check the draft in Gmail Drafts: UTF-8 subject and
   display name, the body, Bcc kept, threading with the original thread (the
   `threadId` plus `In-Reply-To` and `References` form, and padded base64url
   `raw`, are NOT VERIFIED), no `From` problem. Deny one and see nothing created.
5. Ask for a Drive search ("find my budget spreadsheet"): My Drive and a shared
   drive file both appear (`corpora=allDrives` with `fullText` and no ordering
   is NOT VERIFIED); an apostrophe in the words works.
6. Turn the Gmail API off in the Google Cloud project and search: the answer
   says the API is not turned on (the `accessNotConfigured` reason is NOT
   VERIFIED).
7. Remove the user's grant or role, or turn the kill switch on, and send again: no Gmail tools are offered.
8. Open a paused draft card on an iPhone (Safari and the installed PWA): the
   long body scrolls inside the card and the buttons stay reachable.
9. On a thread read card and a reply card, press "Open in Gmail": it opens the
   thread in the connected account (the `?authuser=<email>#all/<threadId>`
   form is NOT VERIFIED), also when the browser is signed in to a second
   Google account first.
10. Ask to read a thread id the model invents, or one from another chat: it is
    refused without a card and the model is told to search first.
11. Search Drive, then ask to read a found Google Doc, a Sheet, a text file and
    a PDF: the card asks every time with Allow once only; the Doc reads as
    Markdown, the Sheet as CSV, the PDF says it is not readable; nothing new
    appears in Files (NOT VERIFIED against real Drive exports).
12. Read a mail from a Ukrainian sender in `windows-1251` or `koi8-u`: the text
    is readable, not mojibake (decoding is verified on local workerd, the
    real mail is NOT VERIFIED).
13. Allow Gmail search in a chat and ask for more than five searches in one
    message: the sixth asks again.

## 15. Calendar tools (Calendar tools child, G-9)

Built on `feat/google-calendar-tools`. Three `google__` tools for the user's
own Google client ("BYO", section 10) and its primary calendar:
`google__calendar_list_events`, `google__calendar_free_busy` and
`google__calendar_create_event`. Calendar runs only on the user's own client
in this child: Besidka's client never asks for a Calendar scope, so the Drive
Picker token never carries one. Event titles, descriptions, locations and
organizer names are written by other people (an invitation from a stranger
lands on a calendar), so every byte of them is untrusted input and other
people's personal data, as mail is (section 14). Code:
`shared/utils/{google-calendar-event,google-calendar-tools}.ts`,
`server/utils/google/{calendar-api,calendar-tools}.ts`,
`server/utils/tool-approval/google-send-candidates.ts` (the BYO branch),
`app/components/Chat/Reasoning/{ApprovalStep,GoogleStep}.vue`,
`app/components/Profile/Google/OwnClient.vue`, `app/utils/google-step.ts`.

### 15.1 The tools

Every tool is built by `buildGoogleCalendarTools` with
`buildGoogleApprovalEntry` (section 5.2), wrapped with `withFollowUpTurn`,
serialized through the per-send guard that Gmail and Drive share
(`createGoogleSendGuard`: one at a time, 30 Google tool calls per message) and
cut to `GOOGLE_TOOL_OUTPUT_MAX_BYTES` (`fitGoogleToolOutput`). Each input
schema is strict, so an unknown key is refused before anything runs. The model
receives each result through `toModelOutput` (`googleToolModelOutput`) without
its `references`.

| Tool | Kind | Input | Output | Limits | Approval options |
|---|---|---|---|---|---|
| `google__calendar_list_events` | read | `from` and `to`: RFC 3339 date-times with an explicit offset, `to` after `from`, at most 31 calendar days apart (see "The window" below) | `references`, `count`, `calendarTimeZone` (only when it is a known time zone), `events` (one framed JSON object per line, the same keys in the same order for every event: `allDay`, `start`, `end` (timed events, else null), `endExclusive` and `lastDay` (all-day events, else null), `title`, `location`, a short `description` (each null when empty), `organizerIsYou`, `organizerName` (the display name only, or null), `myResponse`, `showsAsBusy`, `guests` (a number), `videoCallLinks` (a number), `attachments` (a number), `type` and `status` (null unless not the plain ones)), `note` | `events.list` on the primary calendar only, `singleEvents=true`, `orderBy=startTime`, `maxResults=50`, a `fields` mask; one request; the answer is read with a 1 MiB cap (over it: "use a shorter window"); 24 KiB of text; the 64 KiB cap | Allow once, "Allow reading events on your Google Calendar in this chat" (at most 5 granted calls per message, then it asks again) |
| `google__calendar_free_busy` | read | the same window | `references` (one), `window`, `count`, `busy` (UTC start and end times, sorted, merged and cut to the window, at most 100 intervals), `note` | `freeBusy.query` for `primary` only, one request, a `fields` mask, a 256 KiB cap; times only, no event text | Allow once, "Allow checking when you are busy in your Google Calendar in this chat" (at most 5 granted calls per message) |
| `google__calendar_create_event` | write | `title` (1 to 200 characters), `start` and `end` (RFC 3339 with an explicit offset, or two dates for an all-day event), `timeZone` (an IANA name), optional `description` (4,000 characters) and `location` (300) | `references` (the event id, its start day and its Google link, for the card only), `created`, a fixed message with the day that nobody was invited and no email was sent; no Google link | One `events.insert` on the primary calendar with `sendUpdates=none` and a client-supplied `id` | Allow once only |

The three descriptions carry no date and no year in their examples: they say
that relative days such as tomorrow come from the date given in the system
text (`docs/providers/general.md`, "The current-date line"), so the tool
definitions stay byte-stable in the cached prefix.

There are no attendees, no video call, no repeat, no reminders and no
attachments in a created event, and no tool edits, moves or deletes one, reads
another calendar or reads one event by id. A refusal or a Google failure is a
thrown sentence the model can read and never repeats Google's own message
text (`classifyCalendarFailure`: 401 reconnect, `accessNotConfigured` or
`SERVICE_DISABLED` "the Google Calendar API is not turned on in your Google
Cloud project", 403, 404, 429 and the 403 reasons `rateLimitExceeded`,
`userRateLimitExceeded` and `quotaExceeded` "slow down", too large, 400,
anything else). A free and busy answer that carries an error for the
calendar gets its own sentence: `notFound` "could not find the primary
calendar of this account", any other reason "could not answer for the primary
calendar". `SERVICE_DISABLED` is read from `error.details` by
`readCalendarReason` in `calendar-api.ts`, because the shared `readReason`
only reads `error.errors`.

**The window.** `validateCalendarWindow` allows a window of up to 31 calendar
days. The span is compared in real time, so one hour is allowed on top of 31
days: a whole October in a European zone, whose clocks go back, is 31 days
and one hour long and is accepted (tested for Europe/Warsaw in March and
October and America/New_York in November), and 31 days and 61 minutes is
refused.

**What a listed event says.**

- An all-day event carries `endExclusive`, which is Google's end date and is
  not part of the event, and `lastDay`, the last day it covers (a one-day
  event has `lastDay` equal to `start`). The tool description says so.
- `organizerIsYou` is Google's own `organizer.self`. `organizerName` is the
  cleaned display name and nothing else. An organizer's address is never
  asked for (the `fields` mask is `organizer(self,displayName)`), never
  returned and never used as a name: with no display name `organizerName` is
  null.
- `myResponse` is the response of the user's own entry in the guest list
  (`accepted`, `declined`, `tentative`, `needsAction` or null; any other value
  is null), asked as `attendees(self,responseStatus)`. A declined event is
  listed, with `myResponse: "declined"`. `showsAsBusy` is false only when
  Google's `transparency` is `transparent`. No guest name or address is asked
  for.
- A canceled event is not listed and is counted in the note as "N canceled
  events not shown" (an event that cannot be shown for another reason is
  counted as "could not be shown").
- One event is one JSON object on its own line with `JSON.stringify` after
  the cleaning below, so a title with a pipe or a quote, or an organizer
  whose display name is "you", cannot forge another field: `organizerIsYou`
  is a separate boolean that no text can set.

**Why these approvals.** The two reads put text written by other people into
the model's context, but only short fields (the pre-check's row 14 asks for an
approval per read, not for once-only reads), so they take the same "Allow in
this chat" grant as `google__gmail_search`, with the same cap of 5 granted
calls per message (`GOOGLE_CALENDAR_GRANTED_CALLS_PER_MESSAGE`, in the same
`GOOGLE_CHAT_GRANT_RUNS_PER_MESSAGE` map, counted from the stored
`data-tool-grant` markers so a pause or a "Continue" round does not reset it).
The write asks every time with Allow once only, whatever chat grant or taint
(rule 11, `isGoogleWriteToolName`), and Enter on its card never approves it.
A card never offers Always allow for any of the three; the per-tool setting
of section 17.7 is the only way to run one without asking.

**Untrusted text.** Titles, locations, descriptions and organizer names go
through `cleanMailField`, the same cleaning as mail: control characters,
every invisible and bidi format character (the joiners too, so a closing tag
with a U+200D inside it becomes the real closing tag and
`neutralizeFrameTags` defuses it), lone surrogates and line separators are
removed, and every field is collapsed onto one line, so one event is one
framed line and no text can forge another event. An HTML description
(Google Calendar often stores one, and a description with an entity is
treated as HTML) goes through the same linear `htmlToPlainText` as mail
(`script`, `style` and comments dropped with their content, entities
decoded, nothing fetched), then the cleaning. Lengths are capped (title and
location 200, description 500, organizer 100 characters). Everything is
framed by `frameUntrustedResult` as
`<untrusted_tool_result connector="google" tool="calendar_list_events">`. A
time is passed on only when it has exactly the shape of a date or an RFC 3339
date-time (`readCalendarResponseTime`), so no free text rides on a time; an
event whose start or end is not one, whose id is not `[A-Za-z0-9_-]{1,256}`
or that is canceled is left out; a canceled event is counted in the note as
"N canceled events not shown" and any other is counted as "could not be
shown".

**Guests.** The attendees of a listed event are other people's addresses. The
`fields` mask asks Google for `attendees(self,responseStatus)` only, so no
address or name enters the Worker; the model gets the number of guests, the
response of the user's own entry (`myResponse`), whether the owner is the
organizer (`organizerIsYou`) and the number of video call links and
attachments (the `fields` mask leaves out their addresses too). The tool
description says so. The organizer of an event someone else created is shown
by display name inside the frame, and never by address: with no display name
`organizerName` is null (decided 2026-11-22, replacing the earlier fallback to
the address).

### 15.2 Scopes

`shared/utils/google-scopes.ts`: `calendar.events` is gone. The `calendar`
capability is `https://www.googleapis.com/auth/calendar.events.owned` and
`https://www.googleapis.com/auth/calendar.events.freebusy`, for the `byo`
client only, and the capability counts as granted only when both are. Each
tool needs only its own (`GOOGLE_CALENDAR_TOOL_SCOPES`): listing and creating
need `.owned`, free and busy needs `.freebusy`, so a grant of one gives the
tools of that one and the card says Calendar access is missing. Checked
against Google's Calendar API reference on 2026-11-22, the "Authorization"
section of each method:

| Method | Documented scopes (the ones relevant here) |
|---|---|
| `events.list` (https://developers.google.com/workspace/calendar/api/v3/reference/events/list) | `calendar.readonly`, `calendar`, `calendar.events.readonly`, `calendar.events`, `calendar.app.created`, `calendar.events.freebusy`, **`calendar.events.owned`**, `calendar.events.owned.readonly`, `calendar.events.public.readonly` |
| `events.insert` (https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) | `calendar`, `calendar.events`, `calendar.app.created`, **`calendar.events.owned`** |
| `freebusy.query` (https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) | `calendar.readonly`, `calendar`, **`calendar.events.freebusy`**, `calendar.freebusy` |

`events.list` also lists `calendar.events.freebusy`; what that scope returns
from `events.list` (free and busy detail only, by its name) is not used here
and not verified: Besidka asks for `.owned` for listing. `sendUpdates` values
are `all`, `externalOnly` and `none` (the same page); Besidka always sends
`none`. An old connection that holds the broad `calendar.events` scope keeps
it at Google until the owner disconnects (the grant is revoked as a whole);
Besidka neither asks for it nor uses it, and the connection lists no Calendar
capability until the two new scopes are granted.

The owner's connect flow requests the two scopes only while `google.calendar`
is active for the owner (the flag and its Labs opt-in): the card does not
offer the Calendar box otherwise, drops `calendar` from the capabilities of a
reconnect, and `POST /api/v1/google/byo/start` answers 403 "Google Calendar
is not turned on" for a body that names `calendar` while the flag is off
(`checkGoogleByoAccess` with `requiredFlags: ['google.calendar']`; the
existing own-client gate runs first). The route also leaves the two Calendar
scopes out of the request while the flag is off even when the stored grant
holds them (the start route normally adds the scopes of an active connection,
section 10.4; `excludedScopes` of `startGoogleConnection` removes them), so
"Add access" never re-requests Calendar without the flag (tested by reading
the authorization URL). The connection does not drop the scopes: the request
keeps `include_granted_scopes=true`, so Google keeps every scope the owner
granted earlier until the owner disconnects, and the next token can still
carry them. What the flag off changes is Besidka's side: it stops requesting
the Calendar scopes and stops using them, through the exact-scope checks
(`hasScopes` on the stored scopes per tool) and the per-call flag check in
`getGoogleAccessToken`. The OAuth behavior is unchanged. A connection
without the scopes simply gets no Calendar tools, as with a missing Gmail
scope.

### 15.3 When the tools are offered

`google.calendar` is `available: true` (no `adminOnly` since BES-478), stage `internal`,
`optIn: 'required'`, `spend: 'none'`, and a child of `google.byo` (the same
level as `google.gmail`). The send reads it with the other Google flags
(`'google.calendar'` in the feature list of the chat route,
`googleCalendarActive` through `planGoogleSendTools`), and
`buildGoogleSendToolCandidates` builds the Calendar tools in the BYO branch
under the unchanged conditions of section 14.2 (an active `byo` connection,
the own-client gate, tool calling, no unremovable provider tool in a chat without
Google data, a model that may receive Google data, gateways only in a chat
that already holds Google data) when `google.calendar` is active and the
stored scopes hold what the tool needs. Every call runs the gate again
(`getGoogleAccessToken` with `clientMode: 'byo'` and
`requiredFeatureFlags: ['google.calendar']` in one fresh feature read), so
turning Calendar off in Labs in the middle of a send stops the next Calendar
call while Gmail and Drive keep working (tested), and a lost gate,
ended connection or missing scope answers with a fixed sentence and no
request to Google.

### 15.4 Creating an event: nothing outward, and the card is the body

`validateCalendarEvent` (`shared/utils/google-calendar-event.ts`, pure, also
used by the input schema, `execute` and the card) refuses instead of
repairing:

- Times: both RFC 3339 date-times with an explicit offset, no fraction of a
  second, real calendar and clock values (a round trip catches `02-30`), or
  both real dates for an all-day event; mixed forms are refused; the end must
  be after the start as an instant (an all-day end date is exclusive, Google's
  meaning: one day on 2026-12-01 is start 2026-12-01 and end 2026-12-02, which
  the tool description and the card both say).
- Time zone: an IANA name the runtime knows in the letter case people write it
  (`Europe/Kyiv`, `America/New_York`, `UTC`); a name the runtime resolves to
  the same name only in another letter case, an unknown name and an offset
  are refused (an alias the runtime resolves to an older name, such as
  `Europe/Kyiv` against `Europe/Kiev`, is accepted when every part starts with
  a capital letter and none is shouted).
- The offset in a date-time must equal the offset the time zone really has at
  that instant (`getTimeZoneOffsetMinutes`, from `Intl.DateTimeFormat`), so a
  stale offset after a daylight saving change is refused, and so is a local
  time that falls in the hour skipped when the clocks go forward; both
  occurrences of a repeated time after the clocks go back are accepted, since
  the offset tells them apart (tested for Europe/Berlin and America/New_York
  around the 2026 changes on Node, and the zone and offset checks were also
  run on local workerd 1.20261119.1 through a scratch Worker with the same
  results).
- Text: the title is 1 to 200 UTF-16 units on one line with no leading or
  trailing space and no control, invisible or bidi character; the location is
  at most 300 on one line with the same rules; the description is at most
  4,000 of plain text with line breaks and tabs allowed (the body rules of the
  Gmail draft: no lone CR, no invisible or bidi character, no lone
  surrogate). An empty description or location is left out of the body.
- Markup (BES-467, the final audit): Google Calendar renders HTML in a
  description (an `<a href>` becomes a live link on an event other people can
  see), so a description that holds a `<` followed by a letter, `/`, `!` or
  `?` is refused, never stripped or escaped. The sentence is fixed: "The
  description must be plain text: Google Calendar shows HTML in a
  description, so it cannot contain a "<" followed by a letter, a slash, "!"
  or "?". Nothing was created." A lone `<` (`a < b`, `<3`, `<10`), `&lt;` and
  `>` stay allowed. The same function runs in the input schema, in `execute`
  and in the card, so a description with markup never reaches an approval
  card or Google. The title and the location are not checked for markup (how
  Google renders them is not verified against a real account).

Only after all of that does it return the request body. `CalendarInsertBody`
has the keys `summary`, `description`, `location`, `start` and `end` and no
other; `buildCalendarInsertPayload` in `calendar-api.ts` copies those fields
one by one (so an object that carried an `attendees` property at runtime
would still lose it) and adds one key of its own, the client-supplied `id`
(below), which is kept out of the validated body so the card is still built
from the body alone. The call always sends `sendUpdates=none`, and no
parameter that turns on video calls or attachments is ever sent.
`calendar-boundary.spec.ts` proves it: the module has no PUT, PATCH or
DELETE, no other calendar, no `/acl`, `/move`, `quickAdd`, `/import` or
`/watch`; two POSTs only (the free and busy query and the insert); the body
type has no attendee key; the payload of a hostile object has only the
whitelisted keys plus `id`; and no byte of any request body in the tool specs
holds an attendee, conference, recurrence, reminder or attachment.

**An insert that is safe to repeat.** The approved call can run twice (a
Worker that died after Google answered, or a lease that expired), so the
insert carries an `id` that is derived, not random: `buildCalendarEventId`
hashes the user id and the approval id (SHA-256) and writes the digest in
base32hex, 52 lowercase characters. The approval id is the one the owner
answered; `wrapApprovedExecutions` (`continuation.ts`) now passes it to the
approved call as `approvalId` in the `execute` options, for that call only.
It is not the provider's tool call id, which is unique only within one reply
and could repeat for the same user (a repeat would make Google answer 409 and
the tool report an event that was never created). A call with no approval id
(never the case for a write that went through an approval) is refused before
any token or Google request, with the fixed sentence "The event could not be
created. Nothing was sent to Google Calendar." (`CALENDAR_CREATE_NO_APPROVAL_TEXT`):
the earlier fallback to a random id could not be repeated and so could not
protect against a double insert. The option is read as
`options?.approvalId`, so a call with no options object is refused the same
way. Google's reference for `events.insert`
(read 2026-11-22) says of the id: "characters allowed in the ID are those
used in base32hex encoding, i.e. lowercase letters a-v and digits 0-9", "the
length of the ID must be between 5 and 1024 characters" and "the ID must be
unique per calendar", and adds that "we cannot guarantee that ID collisions
will be detected at event creation time". Google's Calendar error guide
documents the answer for an id that already exists: HTTP 409, reason
`duplicate`, "The requested identifier already exists". A 409 with the reason
`duplicate` (and no other 409) is therefore counted as success (the reference is built from the id that was sent and the
validated start, with the day view link, since a 409 carries no event). What
is not verified: the 409 against the real API, and that a collision is always
detected (Google says it is not guaranteed), so a rare double insert is still
possible and the sentence below stays honest about it.

**A failed insert.** An answer with no confirmation (no answer, a timeout, a
5xx, an answer without an id) may still have created the event, so the
sentence is not "try again": it says Google did not confirm the event, that
it may or may not have been created, and that the user should check their
calendar before trying again. A refusal that proves nothing was created
(401, 403, 404, 429, 400) keeps its own sentence.

The approval card (`reasoning-approval-step-calendar-event`) reads the
tool part's input with `readCalendarEventApprovalView`, which is built from
the same `validateCalendarEvent` body that the tool sends, so it cannot show
a title, time or time zone that differs from the request (a spec compares the
view with the parsed request body for timed, all-day and daylight saving
cases). The view skips the two checks that need the runtime's time zone data
(the name is known, the offset is the zone's at that instant; the server ran
them before the approval was asked), so a browser whose time zone data
differs from the Worker's never turns a valid card into raw arguments; every
other check still runs. It shows the title, "Timed event" or "All-day event",
the start and the end the way a person reads them (weekday, date, 24-hour
time and the offset, for example "Tue, Dec 1, 2026, 10:00 (UTC+01:00)",
worked out from the digits and the offset of the string itself, never from
the browser's time zone), the length ("1 hour 30 minutes", counted in real time
across a clock change), and under each time, as a secondary line, the exact
string that is sent (also the `datetime` of a `<time>` element). For an
all-day event the labels are dates, "First day", "End (not included)", the
last day and its length in days. Then the time zone, the location, the
description in the same keyboard-reachable scrolling region as the Gmail
draft with the line count and `collapseBlankLinesForCard` (a run of more than
two blank lines becomes one "[N blank lines]" line on the card only), and the
sentence "Nobody is invited and no email is sent. The event is created only
on your own primary calendar." The text is rendered as text, never as markup.
An input that cannot run never reaches an approval: the schema refuses it
first, and the card shows nothing for it.

The card is the component `Chat/Reasoning/CalendarEvent.vue`, and the
"View details" panel of an approval (`ApprovalDetails.vue`, in the side panel)
shows the same component for a create-event call, built by the same
`readCreateEventApprovalView`, so the two never differ. The details panel has
no way to allow anything: it has no button and no key handler, and Enter in
the side panel does nothing (the panel's only key handling is the Tab focus
trap). The one place that answers an approval is `ApprovalStep.vue`, whose
`onEnter` refuses every Google write through `isGoogleWriteToolName` (Drive
save, Gmail draft, Calendar event); `ApprovalDetails.spec.ts` proves the
details view has no path for each of the three. The Gmail draft view is not
shown in the details panel (it shows the raw arguments), which is a gap
outside this child.

The approval summary of a read names its window the way the owner would say
it: "from Dec 1, 2026 to Dec 7, 2026" for whole days (the exclusive `to` is
shown as the last day that is read) and "from Dec 1, 2026, 10:00 to Dec 1,
2026, 18:30" when a time is not midnight (`describeCalendarWindow`).

### 15.5 What is stored, and what the user sees after a reload

D1 holds references only (`redactGoogleToolPartsForPersistence`), plus the
tool input, which is composed by the user and the model (section 5.2):

| Tool | Stored in `messages.parts` | Why |
|---|---|---|
| `calendar_list_events` | per event: the Google event id, kind `calendar-event`, Google's own link in its exact `eid` shape (else the day view link of the event's start day) and the start day (`YYYY-MM-DD`); `bodyRemoved: true` and the fixed note. Never a title, description, location, organizer, guest count or time | The id and link are for "Open in Google Calendar" after a reload and the day tells events apart; the title is a third party's data and the pre-check lists it as allowed, not required, so it is not kept (stricter than the pre-check, as for Gmail subjects) |
| `calendar_free_busy` | one reference: `free-busy-<first day of the window>`, kind `calendar-free-busy`, the day view link and that day; never an interval | So a reload can say that free and busy time was read, without keeping when the owner was busy |
| `calendar_create_event` | the new event id, kind `calendar-event`, its link and start day; the input (title, times, time zone, description, location) | The input is what the user approved on the card and is the user's own composition (the recorded decision of section 5.2); it may quote events or mail the model read earlier, which is why the chat is flagged whenever a read happened |

`withoutReferenceNames` and `toModelOutput` strip every title and link from
what the model sees, on the first call, on an approval resume and on a
"Continue" round (a stored event link never appears in a prompt). The result
of a create gives the model no Google link at all: the link of the new event
(`eid` encodes the calendar id, which for the primary calendar is the owner's
email address) stays only in the stored reference for the card, and the model
gets a fixed message with the day. A paused turn keeps the framed
bodies 24 hours in KV like every Google result (section 5.2), and the route
specs show the model gets no event text outside the frame, and none at all
when the stash is gone.

Taint and the chat flag: `calendar_list_events` and `calendar_free_busy`
return Google content (the send is tainted and the chat is flagged;
`GOOGLE_TOOL_PROPERTIES`). Neither has `emptyListHoldsNoContent`: an empty
listing still returns the calendar's time zone, and free and busy time with no
busy interval still says something about the calendar, so every Calendar read
flags the chat, empty or not. `calendar_create_event` is
registered with `returnsGoogleContent: false`: its answer holds an id and a
link, no calendar content, so it neither taints the send nor flags the chat.
Like the Gmail draft, this is sound only because the event's own text comes
from the user and the model: a model that quotes a calendar read it in this
send (tainted) or in a chat that is already flagged (every send of a flagged
chat starts with Google taint, so the write asks anyway and every Besidka
write asks after it).

The share dialog names a stored event as "Calendar event on <day>" and a free
and busy answer as "Free and busy times from <day>"; two items of the same day
get distinct names ("Calendar event on <day> (2)"), and one item is one name
however often it was found. A public share drops every tool part. A reloaded
step reads "Read Google Calendar", "Checked free and busy time in Google
Calendar" or "Created an event in Google Calendar" with Google's official
Calendar mark (`GOOGLE_CALENDAR_ICON` from
`shared/utils/google-brand-icons.ts`, unmodified, no color class), and each
reference is one line with "Open in Google Calendar". All product marks are
square (192 by 192) since BES-734, so the square box of the step icon does not
stretch them; `StepIcon.vue` also adds `bg-contain!` and `bg-center!` (and the
mask forms) for icons that are not square. The owner card (`OwnClient.vue`) lists Calendar access like Gmail, under the label
"Your Google Calendar events", only while `google.calendar` is active, with
the same mark beside the box (no color class, no opacity) and a short note
about what the two permissions allow, in short sentences. While
`google.calendar` is not active the card says "Google Calendar tools need
Google Calendar turned on in Labs", as it does for Gmail. The connected card
lists Calendar in the tools hint and, when the access was not granted, in the
"some tools are off" note; when only one of the two permissions was granted
(`partialCalendar` in the connection summary, `events` or `free-busy`), the
note says which tools work and which permission the others need, since the
`calendar` capability itself counts only when both are granted.

### 15.6 Outbound

`www.googleapis.com` is already in `GOOGLE_FETCH_HOSTS`; the Calendar paths
go through the same `googleFetchJson` (exact host, HTTPS, no port, no
credentials, `redirect: 'manual'`, 15 s timeout, streaming response cap), one
request at a time, with a `fields` mask on every request. Endpoints
(Google's reference, read 2026-11-22):

- `GET /calendar/v3/calendars/primary/events?timeMin=&timeMax=&singleEvents=true&orderBy=startTime&maxResults=50&fields=timeZone,nextPageToken,items(id,status,eventType,summary,description,location,start,end,htmlLink,transparency,organizer(self,displayName),attendees(self,responseStatus),hangoutLink,conferenceData(entryPoints(entryPointType)),attachments(fileId))`
- `POST /calendar/v3/freeBusy?fields=calendars/*/busy,calendars/*/errors` with
  `{ timeMin, timeMax, items: [{ id: "primary" }] }`; the single entry of the
  answer's `calendars` object is read whatever its key is, and the key is never
  echoed (it can be the account's address). Each busy value must be a UTC
  RFC 3339 time (ending in `Z`) or the interval is counted as skipped; the
  valid ones are sorted, merged where they overlap or touch, cut to the
  window and capped at 100 after merging. The tool description tells the model
  that the times are UTC and that the calendar's time zone is the
  `calendarTimeZone` of `google__calendar_list_events`, or to ask the user;
  no request is added for it, because reading a calendar's time zone through
  `calendars.get` or `settings.get` would need another scope.
- `POST /calendar/v3/calendars/primary/events?sendUpdates=none&fields=id,htmlLink,start,end`
  with `{ id, summary, description?, location?, start, end }`, where a boundary
  is `{ dateTime, timeZone }` or `{ date, timeZone }` and `id` is the derived
  client id of section 15.4.

Logs hold counts and codes only (`attributes.googleByoTools.calendarListEvents`
with the event, skipped, canceled and more-pages counts, `calendarFreeBusy`
with the interval counts, `calendarCreateEvent` with four booleans, the last
one saying that the id already existed), never titles, times, addresses or
links.
Each of those objects keeps only the last call of a send. The outcome of
every call, a failed one included, is in `attributes.googleToolCalls`
(section 22).

### 15.7 Where the ticket (BES-297) and the pre-check differ

- Scope: the narrow pair of section 15.2 instead of `calendar.events`, and the
  user's own client only: Besidka's client and the Picker are not widened, so
  the pre-check's "Besidka client ... later `calendar.events`" is not done.
- Branding: the pre-check says Calendar appears as text with no logo until its
  brand page is checked (row 9). The brief for this child asked for Google's
  official Calendar mark on the steps, as Gmail's mark is used for Gmail; the
  Calendar brand guidelines page has not been fetched or read, so the
  placement and the word "Google Calendar" next to the mark are NOT VERIFIED
  against it.
- Persistence: no event title is stored (the pre-check allows one).
- No attendees, conferencing, recurrence, reminders override or attachments in
  a created event; no edit or delete.
- Approvals as in section 14: reads ask (or take the capped chat grant), the
  write asks once; Always allow only as the per-tool setting of section 17.7.
- MCP is unchanged: no Calendar tool, `config/mcp-surface.json` unchanged, the
  MCP modules import none of this code, and a chat that read Calendar is
  withheld from `get_chat` through the sticky flag.

### 15.8 Not built, and known limits

Attendees and invitations, editing, moving or deleting events, other
calendars than the primary, reading one event by id, paging past 50 events,
recurrence rules, working locations beyond what `events.list` returns,
conference links, Besidka's own client and the Picker for Calendar, a
Calendar tab or toggles in the "+" menu, MCP exposure and any D1 change.
Known limits: a created event gets the calendar's default reminders (the
body sets none); assistant text that summarizes events is not redacted
(section 5.2); an event's input, which may quote events or mail, stays in D1
like every Google write input; no Snyk scan was run on the new code.

### 15.9 Owner checklist, with a real Google project

Nothing here was run against Google; Google is mocked in every test. NOT
VERIFIED, to check once with the owner's own project:

1. In the owner's Google Cloud project enable the Google Calendar API and add
   the two scopes `calendar.events.owned` and `calendar.events.freebusy` under
   Data access (section 6, steps 1 and 3). Turn on Google Calendar in Labs,
   tick "Your Google Calendar events" and connect. If the connection came
   from before this child and holds the old `calendar.events` scope,
   disconnect and connect again so the old grant is revoked.
2. Ask "what is on my calendar next week". Allow once. Check the events, that
   a repeating event is listed once per day, that an all-day event has
   `allDay: true` with its `lastDay` equal to its last real day, the guest
   counts and `myResponse` (and that no address appears, not even an
   organizer's), that a declined event shows `declined`, and that the
   "Calendar event on <day>" lines after a reload open the event
   (Google's `htmlLink` shape `https://www.google.com/calendar/event?eid=`
   is NOT VERIFIED; otherwise the link is the day view).
3. Ask "when am I free on Thursday". Check the busy intervals in UTC and the
   one stored reference. Whether the key of the `calendars` object is `primary`
   or the address, and the `calendars/*/busy` field mask, are NOT VERIFIED.
4. Ask for an event with a time zone and a time on a daylight saving change
   day: the stale offset or the skipped hour is refused with a sentence, and a
   valid time creates the event at the time on the card. Check the event in
   Google Calendar: the title, the time in its zone, the description and
   location, no guests, no video call, no email sent to anyone, the default
   reminders. Whether Google accepts `date` together with `timeZone` for an
   all-day event, `sendUpdates=none` on an event without guests, a
   client-supplied event `id` of 52 base32hex characters and the 409
   `duplicate` answer for the same id (the event id stays the same when an
   approved call runs again), are NOT VERIFIED.
5. Press Deny on a create-event card: nothing is created. Press Enter on the
   card: nothing happens; the button creates it. Open "View details" on the
   card: it shows the same event and has no button.
6. Allow reading events in this chat and ask for more than five reads in one
   message: the sixth asks again.
7. Turn the Google Calendar API off in the project and read events: the
   answer says the API is not turned on (the `accessNotConfigured` reason is
   NOT VERIFIED).
8. Turn Calendar off in Labs and send again: no Calendar tool is offered, and
   the card no longer offers the Calendar box. The consent screen text and
   the tier (sensitive or restricted) of the two scopes in the console are
   NOT VERIFIED.
9. Open a create-event card on an iPhone (Safari and the installed PWA): the
   long description scrolls inside the card and the buttons stay reachable.

## 16. Google entries on Connectors (BES-454, child 1)

The UI half of moving Google from the API Keys tab to the Connectors page.
No server route, no migration and no change to the oauth, byo, connections or
disconnect routes. Google is still not a row in `connectors`: it is a fixed
group, like the Besidka row.

### 16.1 What the user sees

- **Yours.** A "Google" group (visually hidden heading) right under the pinned
  Besidka row and above the user's own connectors: Google Drive, Gmail and
  Google Calendar as `list-row` entries with the official logos
  (`shared/utils/google-brand-icons.ts`), a "Built in" badge, one state line
  and one action (`min-h-11` on a phone). The badge belongs to
  `ProfileConnectorsGoogleRow` only; a user-added connector titled "Gmail"
  never gets it.
- **Discover.** "Built into Besidka" is the first section with the same
  entries and visibility rules. A search for google, gmail, calendar, drive,
  docs, sheets or slides (`findGoogleEntriesForSearch`) puts the matching
  cards above the results. The cards are their own component and never enter
  the directory items, so the total, the live text and the "Added" state do
  not count them.
- **Panel.** `ProfileConnectorsGoogleDetailPanel` in `UiSidePanel` (a bottom
  sheet below `md`): header, state, Connect or Reconnect or Add access,
  Disconnect, one click-to-open info note and a read-only tool list from
  `shared/utils/google-tool-catalog.ts` (Read and Write, each tool "Needs
  approval" or "Asks every time"; no permission control yet). A spec checks the
  catalog against the three tool builders.
- **Query.** `?panel=google-drive|google-gmail|google-calendar` opens a panel.
  The page also handles `?google=` and `?google-byo=` (toast, polite live
  region, refresh, open the panel; both keys are in `HANDLED_QUERY_KEYS`).

### 16.2 Who sees what

`resolveGoogleEntries` (`app/utils/google-entries.ts`) is the one place:

| Entry | Listed when | States |
| --- | --- | --- |
| Google Drive | `google.drive` is available to the user (`enabled`), or a connection is left over | Not connected, connected (email), needs reconnect, Off in Labs |
| Gmail, Google Calendar | `byo.canManage` (the server's verified email and `google.byo` gate), or a leftover own-client connection that holds that service | Needs your own Google client, Off in Labs, not connected, connected, partial ("Drafts access not granted", "Event access not granted" ...), needs reconnect, "Not available for this account" with Disconnect only |

Disconnect on Gmail or Calendar ends the one own-client grant that Gmail,
Calendar and whole-Drive search share, because Google cannot revoke one
service alone; the confirmation names all three. Connect and Add access send
what the connection already holds plus the new capabilities
(`getGoogleByoRequestedCapabilities`), and never `calendar` while Google
Calendar is off in Labs. The Drive panel offers "Add access" for Drive read
access to the owner.

### 16.3 Return path and the keys fallback

The entries send `returnTo=/chats/connectors?panel=<entry>`.
`resolveSafeNextPath` (`shared/utils/auth-redirect.ts`, also the sign-in
`next` guard) now allows that exact pathname and keeps only a `panel` value of
the three entry ids. `GOOGLE_CONNECT_DEFAULT_RETURN_PATH` is the Connectors
page, so the server's fallback when the state holds no valid return path
lands there too.

A user without the `connectors` flag has no such page, so the Drive card keeps
its place on the API Keys tab (and passes `/profile/keys?tab=google`). The
Google tab shows when the status carries the own-client part, or in that
fallback (`isGoogleTabVisible`). With the Connectors page the tab holds only
"Your own Google OAuth client" (`reduced`), the line "Connect Gmail, Google
Calendar and whole-Drive search on the Connectors page." and, for a former
owner, Delete client and Disconnect for a leftover connection. Its mark is the
Google G (`GOOGLE_G_ICON`).

### 16.4 Not done in this child

- Server messages that still say "API Keys page, Google tab"
  (`server/utils/google/*`, `picker-token.ts` links): the child is UI only.
  Fixed in child 2 (section 17.1).
- Per-tool permissions (child 2, section 17), per-chat switches and the
  picker rows (child 3 of BES-454, section 18).

## 17. Per-tool permissions (BES-454, child 2)

Each Google tool can be Blocked from the panel of its entry. No migration, no
table and no column: the rows live in `besidka_tool_permissions` under the
exposed `google__` name.

### 17.1 Messages and links after the move

Server text that sent users to "the API Keys page, Google tab" now says "in
your Besidka settings" (the wording of `shared/utils/google-drive.ts`), so it
is right with and without the `connectors` flag: the tool failure texts of
Drive, Gmail, Calendar and Drive search, and the `fix` of the token errors.
The Picker token errors keep a `link`: the Drive panel
(`getGoogleDriveSettingsPath`, `/chats/connectors?panel=google-drive`) for a
user with the `connectors` flag, `/profile/keys?tab=google` for one without
(the route evaluates the flag and passes `isConnectorsActive`). "Save your
client id and secret on the Google tab of API Keys" stays: the own client
card is still there. The `disconnect_google` MCP description still names API
Keys, because it is part of `config/mcp-surface.json` and an MCP change needs
a version bump (not part of this child).

### 17.2 Modes

`blocked`, `ask` and `allow` exist for a Google tool
(`GOOGLE_TOOL_PERMISSION_MODES` in `shared/utils/google-tool-catalog.ts`), in
every chat. `allow` (Always allow, BES-465) counts only for a call that the
own client actually runs (BES-486); section 17.7 has the rule. No
row means Needs approval. `readGoogleToolPermissionMode(toolName, stored,
client)` reads a stored `allow` as `allow` for a tool that can be always
allowed on `client` (the client that runs it now, from
`resolveGoogleToolClients`; without it the catalog client, which fails closed
for the picked-file Drive tools) and as `ask` for any other (a picked-file
tool on Besidka's client, a restored or hand-written row; the row stays), and
any unknown value as `blocked`, so an unreadable setting never lets a tool
run. "Allow in this chat" is still the
approval card's chat grant (at most 5 granted runs per message); once-only
reads (`google__gmail_read_thread`, `google__drive_read_found_file`) and the
writes ask every time unless the user set the tool to Always allow. Rule 0
of `resolveToolApproval` denies `blocked` first, and rule 11 runs a tool set
to Always allow and decides every other mode as before.

The Besidka loader and `PUT /api/v1/besidka-tools/permissions` are
unchanged. Besidka rows use bare registry names and Google rows start with
`google__`, so the namespaces never meet; the Besidka `PUT` answers 400 to a
`google__` name (not in its registry), and a `google__` row never changes a
Besidka mode.

### 17.3 Resolver and routes

`server/utils/google/tool-permissions.ts`: `loadGoogleToolPermissionModes`
reads the user's rows once and keeps only `google__` names, reading each
`allow` for the client the caller resolved (`clients`);
`setGoogleToolPermissions` upserts `blocked` and `allow` rows in one batch
(`allow` only for the tools `isGoogleToolAlwaysAllowable` accepts on the
client that runs them) and, for `ask`, deletes the rows (the default needs no
storage). Both routes resolve the clients once
(`resolveGoogleToolPermissionClients`, from the gate verdict the reachability
check already has, so a user the gate refuses costs no connection read).

`GET` and `PUT /api/v1/google/tool-permissions` (directory form). Gate, in
this order (`requireGoogleToolPermissionsAccess`): the same-origin guard (the
write guard for a `PUT`), a session, then the tools the user may reach, then
for a `PUT` the write limit.

| Tool | Reachable when |
| --- | --- |
| Drive tools of Besidka's client | `google.drive` active |
| Drive search and the read of a found file | the own-client gate with `google.byo` (`checkGoogleByoAccess`) |
| Drive tools of section 19 (`google__drive_list_folder`, `google__drive_create_folder`, `google__drive_create_file`, `google__drive_rename`, `google__drive_move`) | the same: the own-client gate with `google.byo`; the catalog entries name `neededCapability: 'drive-write'` and flag `google.byo`, so the routes, the panel rows, the per-chat Drive switch and the Blocked rows cover them through the existing mechanisms with no code of their own |
| Gmail tools | the own-client gate plus `google.gmail` |
| Calendar tools | the own-client gate plus `google.calendar` |

A user who reaches none gets 404 on both routes. `GET` answers
`{ tools: [{ name, service, mode, alwaysAllowable, client }], ownDriveClient }`
for the reachable tools: `client` is the client that runs the tool now and
`alwaysAllowable` is true only when Always allow counts there.
`ownDriveClient` says why the picked-file Drive tools do or do not run on the
own client: `usable`, `not-available` (no own-client gate or flag), `no-own-client`,
`own-client-needs-reconnect`, `no-drive-access`, `besidka-needs-reconnect` or
`other-account`. `PUT` takes `{ tool, mode }`, `{ service, mode }` (every reachable tool
of the service) or `{ service, kind, mode }` (its reachable read or write
tools; the panel's Read and Write group selects send this, one request per
group change, one slot of the budget) with `mode` `blocked`, `ask` or
`allow`, and answers the `GET` shape plus `unchanged`. `allow` for one tool
that cannot be always allowed on its client is a 400 before the rate limit
counts (for a picked-file Drive tool on Besidka's client the 400 says "Always
allow needs your own Google client on the same Google account with Drive
access", but only to a user the own client's gate allows; everyone else gets
the generic "Always allow is not available for this Google tool", so the
own client is never named to them); the 409 for an own-client tool without an active own connection
stays; in a group
request `allow` applies to the members that can take it and `unchanged` names
the rest (a 400 when none can). An unknown mode, an unknown or Besidka tool
name, a body with both fields, or a body over 1 KiB (413 by `Content-Length`)
is refused; a known tool the user cannot reach is 404. The limit is 60 changes a minute per user and target (the tool, the
service or the service and kind), in KV on the key `<user id>:tool:<name>`,
`:service:<service>` or `:kind:<service>:<kind>`, counted after the target is
resolved against the catalog and failing closed (a KV error is a 429, never an
allow); section 18.5 says why the key carries the target. The log holds the
action, the scope, the target, the mode and the counts of changed and
unchanged tools, nothing else.

### 17.4 Send path and replay

`buildGoogleSendToolCandidates` runs its gates as before (approvals and
flags, connection and scope, the own-client gate), reads the user's
Google modes once (only when some tool survived; a D1 error fails closed and
treats every tool as Blocked), then `dropBlockedGoogleTools` removes the
Blocked tools. Each dropped tool keeps an entry-only record from
`buildBlockedGoogleEntry` (`permissionMode: 'blocked'`, no hash, no grant),
and the resolved modes ride on `GoogleSendTools.permissionModes`.
`getGoogleSendTools` is unchanged except that a send whose candidates are all
Blocked is not "withheld": no reason code, no note (a Blocked tool is the
user's own setting), and the Blocked records still reach the continuation.

The data guard, `chatHoldsGoogleData`, `google_data_at`, the gateway
safeguards, the recipient check and the 403 depend on the chat only. Blocking
never lifts them, and a chat that already holds Google data still answers 403
for a refused model whatever the user blocked.

`resolveReplayPermissionMode` has a Google branch fed by those modes
(`decideContinuation({ googlePermissionModes })`): a call approved before the
Block reads `blocked` and the model gets "This tool is blocked in the user's
settings, so the action did not run." instead of "no longer available".
A stashed body is removed when the continuation finishes, like for any
answer (the 24-hour expiry is the fallback when the delete fails).

The modes are read for the clients `resolveGoogleToolClients` resolved for the
send (BES-486), and `googlePermissionModes` carries those same modes. A
continuation is a new run of the send route, so it resolves the clients again
and rebuilds the tools, their bound tokens and their `googleClient` from that
one resolution: a call the user approved replays on the tool the rebuild made
(the replay itself never applies rule 11; it only denies Blocked, changed
definitions and spent caps), and a later call in the continued stream meets
rule 11 with the client its token actually uses. When the own client stopped
running a picked-file tool between the pause and the answer, that later call
asks.

### 17.5 The panel

`ProfileConnectorsGoogleDetailPanel` replaces the read-only list with
`UiToolPermissions` (Read and Write groups). Whether a tool takes Always allow
comes from the `GET` (`alwaysAllowable` and `client` of each tool, BES-486),
not from the static catalog: all three modes for a tool the own client runs,
and `['blocked', 'ask']` otherwise, so its Always allow shows disabled with
the hint "Needs approval: this connection goes through Google's app review."
(`getGoogleToolAlwaysAllowHint`), or, for the save while the own client runs
only the reads, "Needs approval: Always allow needs Change files access on
your own Google client." A group shows the warnings of its tools that take
Always allow (`getGoogleToolAlwaysAllowWarning` with the client), the same
markup as the Besidka "Delete and share" group, and "Custom" when its tools
differ. The save's warning: "Always allow lets the model save Besidka files
to your Google Drive without asking. Each save creates a new file, and a file
made from other content can carry that text into your Drive."

For a user who sees the Always allow note on the Drive panel, the note adds
one line naming the missing condition for the picked-file tools
(`GOOGLE_OWN_DRIVE_CLIENT_LINES`, from `ownDriveClient`). Each line states
the condition, its effect and the fix, in plain short sentences (BES-495):
`no-own-client` "Your own Google client is not connected, so List the files
you picked and Read a file you picked run on Besidka's Google app and ask
every time. Connect your own client with Google Drive read access in API Keys
→ Google."; `own-client-needs-reconnect` "Your own Google client needs to be
connected again, so the tools for files you picked run on Besidka's Google app and ask
every time. Reconnect it in API Keys → Google."; `no-drive-access` "Your own
Google client is connected without Google Drive read access, so List the files
you picked and Read a file you picked run on Besidka's Google app and ask
every time. Use Add access below to give it Drive read access." (the state
means the own connection is active without a Drive scope, and the panel's own
client section, `google-detail-own-client-add-access`, then shows its Add
access button for the user who sees the line); `other-account` "Your own
Google client and Besidka's Google Drive connection use different Google
accounts, so the tools for files you picked run on Besidka's Google app and
ask every time. Both connections must use the same Google account: reconnect
one of them."; `besidka-needs-reconnect` "Besidka's Google Drive connection is
not active, so the tools for files you picked are not offered on your own
client. Connect Google Drive again on this page." Users without the own-client flags see
nothing new. The permissions are fetched again after a Google disconnect and after the own
client is saved, deleted, connected or disconnected
(`refreshGoogleToolPermissions`).
`useGoogleToolPermissions`
saves optimistically and rolls back on an error, skips the tools whose
`alwaysAllowable` is false when it sets a group, keeps `ownDriveClient` from
each answer, and a polite live region
names the saved change ("Search your Gmail: Blocked.", and "N stayed as they
were." after a group request that left some). The tool list is the
panel's catalog filter intersected with what `GET` returns. A user whose `GET`
is 404 sees no tools section. The own-client hints ("Needs your own Google
client", "Needs Drive read access") are unchanged.

Nothing in this child adds an element inside a chat message or the composer,
so `docs/chat-scroll-spacer.md` is not affected.

### 17.6 Not done

Per-chat service switches, the connector picker rows and the "not available
with this model" state (child 3, section 18). Google tool permissions are not
readable or writable over MCP (`docs/mcp-server.md`, "What MCP does not do",
item 8). A restore: `docs/d1-restore-reconciliation.md`, "Tool approvals".

### 17.7 Always allow (BES-465, owner request of 2026-11-23)

The user can set a Google tool to Always allow on the Connectors page. It
turns "ask" into "run" and nothing else: the per-chat service switches
(`google_services_off`, which win over it), Blocked, the replay denial after
an approval, the verified email and `google.byo` gate at call time, the data guard
and the recipient check, taint, withholding and the boundary specs are exactly
as before.

**Which tools (the legal decision).** `isGoogleToolAlwaysAllowable(tool,
client)` in `shared/utils/google-tool-catalog.ts` is the one rule: the client
that actually runs the call is the own client (`byo`). That is always true for
Gmail (search, read thread, create draft), Calendar (list events, free/busy,
create event) and the Drive tools of the own client (search, read found file,
list folder, create folder, rename, move). Since BES-486 it is also true for
the picked-file Drive tools (list picked, read file, save file) while the own
client runs them (section 13.2: same Google account as Besidka's Drive
connection, the gate, the scope each needs). While Besidka's own Google client
(`drive.file` and the Picker) runs them they keep asking with Allow once or
Allow in this chat, show Always allow disabled with "Needs approval: this
connection goes through Google's app review.", and a stored `allow` reads as
`ask` everywhere (send, continuation replay, policy, `GET`, the chat panel
list) and is never deleted on the send path. Without a client the catalog
client counts, so a caller that resolved nothing fails closed. The routes,
the resolver, the policy and the panel all call that one function; the policy
calls it with the name and the entry's `googleClient` again, so an `allow` on
an entry that is not allowable, or on a picked-file tool built for Besidka's
client, never runs.

**Policy.** Rule 0 stays first. Rule 11 (`resolveGoogleApproval`) has one new
branch: `permissionMode === 'allow'` for an allowable tool returns the run
decision with `grant: 'always'`, which `send.ts` turns into the
`data-tool-grant` marker with scope `always` ("Ran without asking (Always
allowed)", the same marker connector and Besidka tools show). It wins over
once-only reads (`GOOGLE_ONCE_ONLY_READ_TOOL_NAMES`) and taint, because the
2026-11-20 rule says the user's grant wins over taint. The mode reaches the
policy through `dropBlockedGoogleTools`, which stamps `permissionMode: 'allow'`
on the kept entries of such tools; the per-chat switches overwrite the mode map
with `blocked` before that, so an off service still wins. A card for a tool
set to Needs approval is unchanged: Allow once, plus Allow in this chat for
reads, never Always allow.

**Warnings and the real blast radius.** The user's grant wins over taint (the
owner's rule of 2026-11-20), so an always-allowed write can carry text from
other content into the user's account, and no mitigation was added. The
warning says so: a Calendar write "may carry text from other content (such as
an email) into your calendar, where people who can see your calendar can read
it"; the Drive write group says a rename of a shared file shows the new name to
the people it is shared with, next to the sentence that Google's permission
also allows deleting and sharing while Besidka has no code that does; the
Gmail write says a draft can be addressed to anyone and that drafts are never
sent. Once-only reads keep their own warning. The texts are
`getGoogleToolAlwaysAllowWarning` in `shared/utils/google-tool-catalog.ts`.

**Model-facing text.** The descriptions of the draft, event, folder, rename
and move tools no longer say the user "must approve each": they say the user
may be asked first and that a result saying it ran means it ran, because a
run under Always allow shows no card. Only those write tools' definition
hashes changed; a write never has a chat grant, so no grant is invalidated.

**A refused claim.** The sentence the model reads when the claim already
exists fits both cases (a repeat of the call, or a provider that reused one
tool call id for a different write in the same message): "This tool call id
was already used in this message, so nothing was sent. If you meant to run a
different action, ask again in a new message." The hourly cap refuses the
write the same way (never a card), with no marker.

**When the own client's connection ends.** `clearGoogleAlwaysAllow`
(`server/utils/google/tool-permissions.ts`) deletes the user's `allow` rows of
the Google catalog tools, so a permission given for one Google account never
runs against another. It runs when the own (`byo`) connection is disconnected
(`disconnectGoogleConnection`, which the Disconnect route, the own-client
delete, the MCP `disconnect_google` and the own-client sweep all call), on
`invalid_grant` (`endAccessAfterInvalidGrant`) and when a different Google
account replaces it. Blocked rows and every row of another user or of a
Besidka tool stay. When Besidka's own Drive connection ends or changes account
(disconnect, `invalid_grant`, a different account replacing it),
`clearGoogleDriveToolAlwaysAllow` clears the `allow` rows of only the three
picked-file Drive tools (BES-486; non-blocking at the end paths, fail-closed
through `clearGoogleDriveToolAlwaysAllowOrThrow` at every Besidka connect
that is not an update of an active connection of the same Google account: a
new row, a revoked or `needs_reauth` row, or a different account; so an
`allow` a failed clear left at the end of the old connection never comes
back). At
disconnect and on `invalid_grant` a failure is logged and never stops the
connection from ending (those paths must finish). At every own-client connect
that is not an update of an active connection of the same Google account (a
new row, a revoked or `needs_reauth` row, or another account, including a
different account that replaces the old one) the clear is fail-closed
(`clearGoogleAlwaysAllowOrThrow`, BES-467): it runs before the old connection
is touched or the new one is saved, and when the delete fails the connect is
refused with the retryable code `GOOGLE_PERMISSION_RESET_FAILED`, the fresh
grant is revoked at Google, nothing is saved, and the log holds the error name
only. A clear that failed at the disconnect is therefore always made up for
before any new connection exists. A reconnect of the same account while the
connection is still active keeps the settings. A D1 restore brings deleted
`allow` rows back and does not reset them by itself: only the manual step 2b of
`docs/d1-restore-reconciliation.md` turns them to ask, and until it runs a
restored `allow` on a tool of Besidka's own client still reads as `ask`
(`readGoogleToolPermissionMode`) while one on an own-client tool applies.

**The chat panel.** The Approvals list of the chat panel
(`listChatToolApprovalGrants`) shows each Google tool set to Always allow
(except those of a service switched off in that chat) as "Always allowed, in
every chat" with a Manage link to that service's panel on Connectors, as it
does for Besidka tools set to Allow. It has no Remove button, and the Reset
button never touches it: the setting lives on Connectors.

**Caps.** Past a cap the call asks again with its usual options, and a chat
grant on the same tool does not stretch the cap (the capped call is decided
as Needs approval without it).

| What | Cap | Where |
| --- | --- | --- |
| Always-allowed reads | 5 a tool in one message (`GOOGLE_ALWAYS_ALLOW_READS_PER_MESSAGE`, the number of the chat-grant searches) | `createSendToolApproval`, counted from the `always` markers of the reply so a pause or a "Continue" round does not reset it |
| Always-allowed writes | 10 in one message across all Google write tools (`GOOGLE_ALWAYS_ALLOW_WRITES_PER_MESSAGE`) | the same |
| Always-allowed writes | 30 an hour for a user (`GOOGLE_ALWAYS_ALLOW_WRITES_PER_HOUR`), a KV counter per clock hour, written at most once every 1.1 seconds, failing closed | `createGoogleRunGate`; over it the call is refused with a sentence the model reads ("Always allow has reached its limit of 30 Google write calls an hour ...") and writes no marker |

The existing backstops still apply: 12 built-in calls a turn and 30 Google
calls a message (`createGoogleSendGuard`).

**Execution id.** A call that runs without asking has no approval, so no
`approvalId`. The wrapper `guardNativeWrites` already wraps every Google tool;
for a write that the policy cleared as always allowed it takes the claim and
the hourly slot first (`createGoogleRunGate`,
`server/utils/tool-approval/google-run-gate.ts`), then calls the tool with
`executionId` in its options, derived on the server from the user, chat,
message and the provider's tool call id (`exec_` and a SHA-256, never from the
model's input). The claim is a row in `tool_approval_claims`, the table that
gives "one approval, one write": the same call can claim only once, so it can
never create two folders or two events, including when a resumed stream
replays it, and the claim is marked done or failed after the write. A claim
that is lost, a spent budget, an unreadable counter or a missing gate refuses
the write and drops its marker. `readExecutionId`
(`server/utils/google/execution-id.ts`) reads `approvalId` or `executionId`,
and `create_folder` and `create_file` (the retry digest), `create_event` (the
client event id), rename and move accept either. Gmail has no client-side id for a draft: the
claim is its only guard against a second draft from one call. A fresh call
the model makes after an interrupted run has a new tool call id and is not
covered; the card path has the same limit.

**Differences from the Besidka precedent (`docs/besidka-tools.md`).** Kept on
purpose, with the reason:

- Always allow is per tool and only for a call the own client runs, because
  the legal decision limits it there; Besidka's tiers take it for every
  tool.
- It lives only on the Connectors page. A Google approval card never offers
  it, where a connector or Besidka card offers it: the Google cards stay as
  the pre-check wrote them.
- A write needs the claim and the hourly cap, which no Besidka tool has:
  Google writes create things in the user's account that cannot be undone from
  Besidka.
- Reads are capped at 5 a tool in a message; a Besidka Allow has no cap.
- It runs after taint of any kind, as a Besidka Allow does, but it never
  touches the data guard, the recipient check, rule 13 or rule 14: those
  protect where Google content may go, and Besidka's own Allow mode is
  bypassed by rule 14 in the same way.
- A restored row reads as `ask`, not `blocked`, for an unlisted tool.
- The warning lines say what each group lets the model do; the own-client Drive
  write group names the broader Google permission ("also allows deleting and
  sharing; Besidka has no code that deletes or shares").
- No MCP tool reads or sets it (`docs/mcp-server.md`).

**Decided (owner, 2026-11-28).** No stricter injection mitigation: the grant
wins, the risk is accepted by the owner, and users decide and carry it. The
limits that stay are the caps, drafts that are never sent, no Calendar guests
and memory writes refused after Google content.

**Decided 2026-11-29 by the orchestrator under the owner's delegation, owner
may reverse (BES-486).**

1. The picked-file Drive tools run on the own client only while both
   connections are on the same Google account (`googleSubject`).
2. A read on the own client keeps making the ordinary Google copy
   (`external_source = 'google'`, same lifecycle and deletion rules); section
   10.6 was reversed for it (paging and Refresh need the copy).
3. Besidka's Drive connection stays required to offer the three tools at all.
4. The "Save to Google Drive" button route stays on Besidka's client; only
   the model tool can run on the own client.
5. Only the save tool's description changed (neutral about asking); the list
   and read descriptions stay, because a new hash would drop their existing
   chat grants.
6. Turning `google.byo` or `google.drive` off through the admin area or MCP
   deletes no client: the call-time gate refuses it and the hourly sweep ends
   the connection. Only the user's own Labs opt-out deletes the client.
7. Besidka's Drive connection ending or changing account clears only the
   three tools' Always allow (`clearGoogleDriveToolAlwaysAllow`).
8. No fallback to Besidka's token inside a call: a call bound to the own
   client that finds it gone, or on another Google account than the send
   resolved, fails, and the next send resolves again on Besidka's client. A
   refresh that throws a transient error may still serve the user's stored
   copy (13.2).

**Legal records** (engineer-drafted): `docs/legal/prechecks/google.md` rows
14 and 19 (the research finding, the verdict "go with changes", and what to
re-check if the own client is verified; the own client opened to users in BES-478),
`docs/legal/dpia.md` risks 101 and 102, `docs/legal/art30-record.md` row 33.
No notice, no consent version and no public legal text changed: whether the
Privacy Policy needs a word about it is the owner's decision.

**Not verified.** Nothing here was seen in a browser or run against Google:
the panel, the marker and the caps are covered by unit and integration specs
with mocked Google calls only.

## 18. Per-chat Google switches and picker rows (BES-454, child 3)

One switch per service per chat: Google Drive, Gmail and Google Calendar.
Every switch is on for a new chat and every call still asks (sections 5.2 and
17). A switch only removes tools; it never lifts or changes the data guard.

### 18.1 Data: the one migration

`besidka_chat_settings.google_services_off` is a nullable `text` column with no
default and no `NOT NULL` (migration `20261123025143_hesitant_inhumans`, the
single statement ``ALTER TABLE `besidka_chat_settings` ADD `google_services_off` text;``,
no table rebuild). It holds a JSON list of `drive`, `gmail` and `calendar`,
or null; null and an empty list mean every service is on, and the setter
stores null when the last service is switched on again, so the default needs
no stored value. The column is `text()` and not `text({ mode: 'json' })` on
purpose: Drizzle's JSON mode parses on read and a corrupt value would throw
inside `readBesidkaChatSettings` and take Besidka tools and the grants read
down with it.

`parseGoogleServicesOff` (`server/utils/besidka-tools/chat-settings.ts`)
reads it:

| Stored value | Reads as |
| --- | --- |
| null, `[]` | every service on |
| a list of strings | the ids it knows, in catalog order; any other string is ignored |
| text that is not JSON, a JSON value that is not a list, a list with a non-string entry | every service OFF |

Off is the restrictive direction, so a corrupt value never offers a tool the
user may have switched off; it is tested and the next toggle rewrites it.
`readBesidkaChatSettings` returns `googleServicesOff` with the rest of the row,
and `readGoogleChatSettings` (`server/utils/tool-approval/google.ts`) gives
the send both the Google grants and the switches from that one read; when the
read fails it answers no grants and every service off (logged), so a D1 error
never offers a tool. `setGoogleServicesOff` and `setGoogleServiceEnabled`
write only this column and `updated_at` on an existing row (a row they create
starts with Besidka on and no grants); `upsertBesidkaChatSettings` never lists
the column, so a Besidka toggle or a grant cannot overwrite the switches.
`resetChatToolApprovalGrants` and the restore runbook SQL blank
`always_allow_tools` only and do not touch the column (a unit test resets a
chat's grants and reads the switches back unchanged).

### 18.2 The shared reason predicate

`getGoogleToolsUnavailableReason` (`shared/utils/google-tools-availability.ts`,
pure) is the one place that says why a send offers no Google tool. Inputs:
`toolCalling`, `gateway`, `holdsGoogleData`, `providerToolsStayCallable`, the
`recipient` with `geminiPaidTierConfirmed` (or the send's own verdict,
`recipientAllowed`). It returns null or a reason, checked in this order:

1. `gateway_needs_google_data`: a gateway route in a chat that does not hold
   Google data yet. The send has no Google candidates there (the gateway
   safeguards are sent only once Google data is in the chat), so the picker
   says "Attach a Drive file first". The server never writes this reason on a
   message: it is not in `GOOGLE_TOOLS_WITHHELD_REASONS`, so the persisted part
   type is unchanged.
2. `tool_calling_off`: no text; a model without tool calling gets no tools of
   any kind and the picker does not exist.
3. `provider_tool_not_removable`: web search or Run code on direct Anthropic,
   in a chat without Google data. In a chat with Google data and Run code on
   direct Anthropic, the server offers only the Google tools that return no
   content and no reason is shown (section 5.2, Run code); the menu does not
   reflect that yet.
4. `model_may_not_receive_google_data`: the recipient is not on the data
   list.

`getGoogleSendTools` uses it for its reason and keeps its behavior and its
laziness: it calls the predicate once with `recipientAllowed: true` for the
checks that need no read, and only then asks the data guard (which reads the
user's keys) and calls it again with the verdict. A table test replays every
combination of tool calling, provider tool, Google data and verdict against
the order the function had before. The browser computes the same predicate in
`useComposerGoogleTools` from the selected model (`useUserModel`), the chat's
Google flag (`useChatGoogleData`), the enabled tools of the composer and the
Gemini paid-tier flag. Two known differences: auto web search
(`resolveWebSearchMode`) can add native search at send time, which the picker
cannot see; and a gateway route to Anthropic never shows the provider-tool
reason (the gateway reason comes first, and with Google data the check is
skipped). The server stays authoritative; the picker is advice.

### 18.3 Send path

`buildGoogleSendToolCandidates` runs its gates as before, then builds one
modes map: the stored modes (section 17) plus `blocked` for every catalog
tool of a service switched off in this chat (`withGoogleServicesOffBlocked`;
a name the catalog does not know is blocked too), and calls
`dropBlockedGoogleTools` once. The tools of an off service are removed, each
keeps an entry-only Blocked record, and the same map rides on
`GoogleSendTools.permissionModes`, so an approval given before the service
was switched off is denied on resume with the Blocked text ("This tool is
blocked in the user's settings, so the action did not run."). Two filters in
a row would overwrite the map, which is why there is one pass. A send whose
candidates are all off is not "withheld" (no reason, no note), exactly like
all Blocked.

The Google-data flag of the chat is all the data guard reads: the gateway
safeguards (`planGoogleSendTools`), the recipient check, the withholding and
the 403 are the same with every service off, tested in
`chats-google-data-guard.spec.ts`.

### 18.4 A new chat's first send

The send body takes `googleServicesOff` (at most three unique ids from
`GOOGLE_SERVICES`, 400 otherwise). A non-resume send that carries it, with
tool approvals and `google.drive` or `google.byo` active, calls
`applyRequestedGoogleServicesOff` before the plan: it stores the list when it
differs from the stored one and returns it, and the send runs with that list
even when the write fails (logged). A resume ignores the field. A send
without it reads nothing extra. The client sends it only while the choice was
handed over from the new-chat page (`shouldSend`), and clears that flag
(`settleFirstSend`, called from `onFinish` before anything else) as soon as a
send finished without an error or a disconnect. Later sends of the chat never
carry the field (`getGoogleServicesOffField`, a pure function with its own
spec), so the picker's `PUT` is the only writer of an existing chat's choice
and an old tab cannot overwrite a choice made in another tab. A first send
that failed keeps the flag, so its retry still carries the choice.

### 18.5 Routes

`GET` and `PUT /api/v1/chats/[slug]/google-tools` (directory form, next to
`besidka-tools`). `GET` answers `{ drive, gmail, calendar }`, each true while
the service is on. `PUT` takes `{ service, enabled }` (strict) and answers the
same three booleans. Gate, in this order (`requireGoogleChatToolsAccess`): the
same-origin guard (the write guard for a `PUT`), a session, chat ownership
(404 for a chat of another user or a malformed slug), `google.drive` active
(404). A `PUT` then has a body of at most 256 bytes (413 by
`Content-Length`) and the limit of 60 changes a minute, counted after the body
is read in its own bucket (`google-chat-service-rate-limit`) on the key
`<user id>:<service>` (`enforceGoogleRateLimit` with a target). KV takes about
one write a second per key (`docs/connectors.md`, section 6.6, "the KV
one-write-a-second trap"), and the old key per user made two quick switches of
different services answer 429 in production only (miniflare does not enforce
it). The limit is now 60 a minute per service, so at most 180 a minute per
user, and it still fails closed (a KV error is a 429, never an allowed
change). The client spaces two saves of one service at least 1.1 s apart
(`googleServicePutQueue`, `app/utils/spaced-keyed-queue.ts`: queued, never
dropped, measured from the end of the earlier save). The Workers Rate Limiting
binding that two other routes use was not an option, because those limiters
skip the check when the binding is missing or throws, and this one must fail
closed. The same change applies to `PUT /api/v1/google/tool-permissions`
(bucket `google-tool-permission-rate-limit`, key `<user id>:tool:<name>`,
`:service:<service>` or `:kind:<service>:<kind>`, counted after the target is
resolved against the catalog, so an unknown name never creates a key).

The write is a compare-and-swap (`setGoogleServiceEnabled`): it updates only
while `google_services_off` still holds the text it read (`IS NULL` for a null
read) and inserts a missing row with `ON CONFLICT DO NOTHING`; a swap that
changed no row re-reads and retries, three times at most, and then answers 409
("Could not save the Google switch"), which the picker rolls back. Two tabs
switching different services at once both stick. The log holds the service id
and the boolean, never the chat id.

Known limit: the gate is `google.drive`, as planned, so a user who has the
own-client flags but not `google.drive` gets no switches (the picker rows need
the same flag). Their chats keep every service on.

### 18.6 The picker rows

`ConnectorPicker.client.vue` shows up to three rows after the Besidka row
(`ConnectorPickerGoogleRow.vue`), outside the five-connector limit, not in
"Turn all on" and "Turn all off" and not in the connector count. The picker
exists only with the `connectors` flag and tool calling; the rows need tool
approvals and `google.drive` too (`useGoogleToolsAvailability`). They come
from the same `resolveGoogleEntries` the Connectors page uses, so a user never
sees a row for a service that page hides from them; the connection status is
fetched when the picker opens, not before, so a user with no Google flag costs
no request.

| Entry state | Row |
| --- | --- |
| connected, partial grant | switch (`role="switch"`, aria-label "Use Gmail in this chat"); sub-line is the account, or "Off in this chat" |
| not connected | "Not connected" and a Connect link to `/chats/connectors?panel=...` |
| needs reconnect | "Needs reconnect" and a Reconnect link |
| needs your own client (flag required) | "Needs your own Google client" and a link to the Google tab |
| off in Labs | "Off in Labs" and a link to Labs |
| leftover connection the account may not use | no row |

When the predicate gives a reason, every switch is off and disabled, the
sub-line reads "Off for now", and one notice over the whole group
(`ChatInput/ConnectorPickerGoogleNotice.vue`, BES-476) says "Google is off in
this chat for now", the reason text from `getGoogleToolsUnavailableNote` and
that the switches of this chat are kept and come back. There is no note per
row. The Drive "+" hint names the connector list.
The switch of such a row is drawn unchecked and plainly `disabled` (daisyUI's
own disabled look, no custom opacity): `:checked="row.isOn && !row.reasonNote"`
changes only what is shown, the stored per-chat choice is untouched and no
`PUT` is sent, so an allowed model brings the user's switches back as they
were. Under the text the notice carries the actions of
`getGoogleToolsUnavailableActions` (BES-466), computed per row in
`buildComposerGoogleRows` as `reasonActions`:

| Reason | Actions |
| --- | --- |
| `model_may_not_receive_google_data`, direct Gemini with a saved key that is not confirmed | "Open API Keys" (`/profile/keys?provider=google`, the Google card) and the API Keys page's own paid-tier confirmation (`ProfileKeysGeminiPaidTier`: the same statement "This key is on a Google Cloud project with billing enabled", the same note and the same `POST /api/v1/profiles/keys/google/paid-tier`, so no new legal text; once ticked the reason lifts and the row becomes a normal switch) |
| `model_may_not_receive_google_data`, direct Gemini without a saved key | "Open API Keys" |
| `model_may_not_receive_google_data`, a Gemini model that is refused although its key is confirmed (the confirmation can no longer help and is never shown again), or a gateway model | "Open API Keys" and "Choose another model" |
| `model_may_not_receive_google_data`, DeepSeek, Moonshot AI or Qwen (verdict `refused`) or an unknown direct model | "Choose another model" only: nothing on the API Keys page can unlock them, so a link there would mislead |

The note text differs by provider for the same reason, and comes from
`getGoogleToolsWithheldNote` (`shared/utils/google-tools-withheld.ts`) through
`getGoogleToolsUnavailableNote(reason, { providerId, isGateway })`. Gemini and
gateways keep "confirm on the API Keys page that your Gemini key is a paid
one". DeepSeek and Moonshot AI read "{Provider} may use API inputs for
training, so Besidka does not send Google data to it. Pick Anthropic, OpenAI,
xAI or Gemini on a paid key." (the names come from `providerMeta` and the
allow-list, not from a hard-coded list). Besidka refuses those two because
their API terms allow training on inputs, and Google's Limited Use policy
forbids using Google user data to train models; the allow-list source is
`docs/legal/prechecks/google.md`, "Provider allow-list for Google data".
Qwen reads "Besidka does not send Google data to Qwen. Pick ..." because the
owner decided on 2026-11-29 that no Qwen model receives Google data (not a
training finding). The picker and send-error reason for it is "This provider
is not allowed to receive your Google data." (`GOOGLE_DATA_NOT_ALLOWED_REASON`),
chosen by `googleDataRefusalReason` from the rule's `refusalKind`.
| `provider_tool_not_removable`, `gateway_needs_google_data`, `tool_calling_off` | none (text only. The web search and Run code toggles live in the "+" menu and their state in `ChatInput.client.vue`, but the picker has no one-call control to turn the provider tool off for one message, so no link was built) |

"Choose another model" emits `choose-model` up through
`ConnectorPicker.client.vue` to `ChatInput.client.vue`, which closes the
connector dialog, waits one tick so its `close()` has run, and then calls the
`chat-input:open-model-picker` hook that `ModelsTrigger.vue` listens to (the
dropdown at md+, the bottom sheet below; a repeat while it is open does
nothing). The chat's withheld note (`Chat/GoogleToolsWithheld.vue`) carries
the "Open API Keys" link only for a message a direct Gemini model answered
(section 14.2a); that note is a record of a past send and has no inline
confirmation.
The rows keep the keyboard order logo, text, switch, `min-h-11`
on a phone, and a polite live region (text from the composable, set after the
save settles) says "Gmail is now off in this chat", or after a rollback "Gmail
is back on in this chat. Saving failed.".
While a service saves, only its own switch is inert: it gets `aria-disabled`
and ignores clicks and changes (the click is cancelled, so the native checkbox
does not flip), but it is never `disabled`, so keyboard focus stays. Other
services can be saved at the same time; a response decides only the services
with no save of their own pending, so overlapping saves that settle out of
order cannot erase each other's choice, and a failure rolls back that service
only. While the stored choice is unknown (the `GET` has not answered) the
switch rows are `aria-disabled`, dimmed, with a spinner and the sub-line
"Checking this chat", and a toggle does nothing; after a failed `GET` the rows
stay disabled and the Google group shows a one-line error with a "Try again"
button (`min-h-11` on a phone). The answer of the `GET` and of the connection
status fetch is ignored when a newer request exists (sequence counters). A new chat keeps the choice in state
(`useGoogleToolsSelection`) and `new.vue` hands it to the chat slug with the
Besidka choice.

### 18.7 Scroll spacer

The picker is a modal `<dialog>`, out of flow like the model picker, so rows
that appear after the status loads change only the dialog's own height and
never the message list or the composer. No timer, no composer chip. The
affected-test map sends every changed file here to the spacer suites
(`getAffectedTests` checked for each).

### 18.8 Not done

MCP is unchanged (`docs/mcp-server.md`, item 8: the switches are not readable
or writable there). No account-wide switch, no per-tool switch per chat (a
tool is Blocked per user, section 17). A restore:
`docs/d1-restore-reconciliation.md`, "Tool approvals".

## 19. Drive writes on the own client: files, folders, rename and move (BES-460, PR1 to PR3)

Status: PR1 to PR3 of three (PR3 on `feat/google-drive-write-3`). The
approved design is the plan of 2026-11-23 (owner questions Q1 and Q2 decided
"refuse in v1"; Q3, the legal rows, is the owner's). PR1 added the scope, the
checkbox, one read tool (`google__drive_list_folder`) and one write tool
(`google__drive_create_folder`). PR2 added `google__drive_rename` and
`google__drive_move` (sections 19.9 to 19.11): `PATCH` is in `http.ts`, used
only by `drive-write-api.ts`. PR3 adds `google__drive_create_file` (section
19.12): a Google Doc from Markdown, a Google Sheet from CSV or a plain text
file, through one multipart upload. Nothing here can delete, trash, copy or
share.

### 19.1 Scope, capability and the checkbox

`drive` (`https://www.googleapis.com/auth/drive`, restricted) is the
capability `drive-write` of the `byo` client only (section 10.4). Besidka's
client and the Picker never ask for it. The tools need both `drive` and
`drive.readonly` (`GOOGLE_DRIVE_WRITE_TOOL_SCOPES`, because `hasScopes` matches
exactly), and `POST /api/v1/google/byo/start` answers 400 when `drive-write` is
in the union of the requested capabilities and the capabilities of an active
stored connection without `drive-read`. `drive-write` is not in
`GOOGLE_BYO_SERVICE_CAPABILITIES.drive`, so the Drive entry on Connectors
never turns "partial" for an owner who did not tick it; it is offered only
on the own-client card (`Profile/Google/OwnClient.vue`).

The card shows "Change files in Google Drive" nested under "All your Google
Drive files, read only": disabled with a hint until the read box is ticked or
read access is already granted, and cleared again when the read box is
unticked, so the client never sends the pair the route refuses. Its note says
"Lets Besidka create files and folders, and rename and move files and folders
you own, each time you approve, unless you set that tool to Always allow." and
"Google's permission for this also allows deleting and sharing; Besidka has no
code that deletes or shares." (the same shape as the
`gmail.compose` note; once granted the second sentence stays on the card).
The missing-tools note lists "Changing files needs Change files access." like
the other capabilities, but only for an owner who has Drive read access granted
and no Change files access, so a Gmail-only or Calendar-only owner never sees
it; an owner with read access only now sees that line.

With the `connectors` flag the own-client card is the reduced variant (client
id and secret only), so the permission is asked in the Google Drive panel on
Connectors instead (`GoogleDetailPanel.vue`, shown for `byo.canManage` with a
saved client; `resolveGoogleDriveWriteAccess` in `app/utils/google-entries.ts`
picks the state). With Drive read access granted on an active connection and
Change files missing it shows the "Change files in Google Drive" checkbox
with the same two notes and an "Add access" button, enabled once the box is
ticked. The button (`addDriveWriteAccess`) posts to
`/api/v1/google/byo/start` with the held capabilities plus `drive-write` and
`returnTo` `/chats/connectors?panel=google-drive`, so the result message
lands on the Drive panel and not on Gmail. Without read access (or while the
connection needs a reconnect) the box is disabled with "Needs Drive read
access first" next to the existing read "Add access"; once granted the panel
shows "Change files access granted". The Drive entry itself never turns
"partial" for this capability.

### 19.2 The tools

| Tool | Kind | Input | Result |
|---|---|---|---|
| `google__drive_list_folder` | read | exactly one of `folderId` (`root` or a folder id this chat knows, section 19.3) and `query` (words a folder name contains, at most 100 characters) | `references` (the listed folder as `drive-folder`, or the root as `drive-root` with the fixed title "My Drive" from our code; each child as `drive-folder` or `drive-file` with `parentId`), `count`, `folder_id`, `items` (framed JSON lines: `item_id`, name, `kind`, `ownedByYou`, `shared`, `inSharedDrive`), `note` |
| `google__drive_create_folder` | write | `name` (1 to 200 UTF-16 units, one line, no leading or trailing space, no `/` or `\`, not `.` or `..`, no control, invisible or bidi character), optional `parentFolderId` (`root` or a known folder id; missing and `root` both mean the top level of My Drive and send no `parents`) | `references` (the new folder with its name, link and `parentId`), `created`, `folder_id`, a fixed `message`; no Drive name is echoed to the model |
| `google__drive_create_file` | write | `name` (the same name rule), `kind` (`document`, `spreadsheet` or `text`), `content` (at most 12,000 UTF-16 units: Markdown, CSV or plain text), optional `folderId` (`root` or a known folder id, like `parentFolderId`); the model never sends a media type | `references` (the new file with its name, link and `parentId`), `created`, `file_id`, `name` (the approved name from the validated input, never one that Drive answered with), a fixed `message`, a `note` only when Drive stored another type than approved; no Drive text is echoed to the model (section 19.12) |
| `google__drive_rename` | write | `itemId` (an item of `writableItems`), `newName` (the same name rule) | `references` (the item with its new name), `renamed`, `alreadyDone`, a fixed `message` (section 19.9) |
| `google__drive_move` | write | `itemId` (an item of `writableItems`), `fromFolderId` and `toFolderId` (`root` or a folder of `folders`) | `references` (the item with its new `parentId`), `moved`, `alreadyDone`, a fixed `message` (section 19.10) |

`list_folder` is a read with the Calendar-read grants: Allow once or "Allow
listing folders in your Google Drive in this chat" (at most 5 granted calls per
message). It taints and flags the chat like every Drive read (no empty-list
exemption). `create_folder` and `create_file` are writes: rule 11 asks every
time with Allow once only, Enter on its card never approves (both are in
`GOOGLE_WRITE_TOOL_NAMES`), and they return no Google content
(`returnsGoogleContent: false`). Like every tool of the own client they can be
set to Always allow (section 17.7; the rule is derived from the catalog entry,
`client: 'byo'`, so no tool name is listed). Both are in `GOOGLE_TOOL_CATALOG` (service
`drive`, client `byo`, `neededCapability: 'drive-write'`, flag `google.byo`),
so the permissions panel shows them under Read and Write with Blocked and
Needs approval, a "Needs Change files access." hint while the capability is
not granted, and the per-chat Drive switch blocks them with the other Drive
tools. A list lists at most 50 items (two requests for a folder: its own
metadata and its children; one for a name search). A folder in a shared drive
or in the trash is not listed.

### 19.3 Known ids

`GoogleReferenceIndex` (`server/utils/google/chat-references.ts`) gained:

| Map | Filled from | Used for |
|---|---|---|
| `folders` | `list_folder`, `create_folder`, `rename` and `move` results (kinds `drive-folder` and `drive-root`; only `list_folder` can name the root), plus My Drive under the alias `root`, always | the parent of `create_folder`, the source and target of `move`, and the folders `list_folder` opens |
| `writableItems` | `drive_search` hits, `list_folder` items, `create_folder`, `create_file`, `rename` and `move` results (never a `drive-root`) | the item of `rename` and `move`; its title is also what the execute-time name check compares with. A file created by `create_file` joins `writableItems` only (never `folders`, never `foundFiles`), so a rename or move can follow in the same chat |

The stored parts are read in the order they were stored (`ORDER BY` the message
id) and every part is applied to every source in turn, so a later result
replaces an earlier one whichever tool it came from: after Besidka renames an
item, the next message of the chat knows the new name (a stale search title
would otherwise make the next rename or move say "renamed since it was found"),
and a later search wins over an earlier rename. `loadChatSearchParts` also loads
messages that mention `drive_rename` and `drive_move`.

A file a folder listing returns is never a `foundFile`: only a
`google__drive_search` result makes a file readable by
`google__drive_read_found_file`. A `drive-root` reference takes its title
from our code whatever the stored value says; the root alias `root` is never
sent as an id in a stored reference (it does not have the shape), so a
listing of `root` stores the real root id Drive answers with in its
references (never seen by the model), and the model itself gets the alias
(`folder_id` and the header `item_id` are `root`). The real root id can still
reach the model through a search hit's `parent_folder_id`; as a
`parentFolderId` of a create it is refused without asking, with a fixed
sentence that says to leave the parent out or use `root`, so the card ("My
Drive (top level)") and the request (no `parents`) always agree. `list_folder`
also accepts the `parentId` of any known item (so a search hit's folder can be
opened), but a raw `parentId` is never a valid destination. An unknown id is
refused without asking the user (`failsWithoutRunning` plus a refusal latch,
the thread-id pattern, so a sibling search of the same step cannot let it
through) with a fixed sentence that tells the model to list first.

The `drive_search` output gained `parent_folder_id` and its references
`parentId` (section 14.1) without a change to its description or schema, so
no grant hash changes. `GoogleToolReference` gained an optional `parentId`
(same character class as an id, at most 128 characters), kept by the
references-only sanitizer and by `withoutReferenceNames` (an id, not a name).
`loadChatSearchParts` also loads messages that mention the two new tools.
The index is built once in `buildByoCandidates`
(`buildGoogleReferenceIndex`) and shared by `buildGoogleByoTools` and
`buildGoogleDriveWriteTools`, so a search or listing earlier in the same send
reaches the write; the stored parts are read from D1 only when a tool that
needs them is in scope for the stored grant.

### 19.4 Creating a folder: checks and retry protection

`server/utils/google/drive-write-api.ts` holds the requests; only
`drive-write-tools.ts` imports it (the boundary spec checks this). It has GET
reads, two POSTs (the folder create, and, since PR3, the multipart file create
of section 19.12) and, since PR2, one PATCH (section 19.9). In
order, `execute` of a folder create:

1. validates the input (`validateCreateFolderInput`, the same function the zod
   `superRefine` and the card use);
2. reads the run identity with `readExecutionId`: `options.approvalId` (set by
   `wrapApprovedExecutions`), or the `executionId` the server passes for a tool
   the user set to Always allow (section 17.7), and refuses without a token or
   a request when neither is present: "Nothing was created in Google Drive.";
3. checks that a non-root parent is in `folders`;
4. takes a fresh token (`getGoogleAccessToken`, which runs the own-client gate and
   the scope check again);
5. derives the digest (base64url SHA-256 of `drive-create`, the user id and the
   approval id) and reads or creates the KV record `google-drive-create:<digest>`
   (24 hours): when absent, one `GET /drive/v3/files/generateIds` and a put; a
   failed put refuses before the create, so nothing is created without a stored
   id;
6. for a parent other than My Drive, reads it live (`files.get`) and refuses
   unless it is a folder, not in a shared drive (`driveId`), not in the trash,
   owned by the user (`ownedByMe`), not shared (`shared === false`) and the user
   can add children (`capabilities.canAddChildren`), then walks the parent's
   ancestry up to the live root (at most 20 minimal reads, section 19.10 step
   5a): an ancestor that is shared, in a shared drive, not owned or in the
   trash refuses, and a depth limit, a failed read or a parentless folder that
   is not the root is "not confirmed", so a folder cannot be created into a
   tree whose visibility it would inherit. The checks run at execute,
   not from the index, because a folder may have been shared after it was
   listed; a missing field fails closed. This is owner question Q1 and Q2:
   shared folders, shared drives and items of other owners are refused in v1,
   and a cross-drive move is always refused (section 19.10). A parent that
   looks like My Drive (an owned folder with no parent outside a shared drive)
   is My Drive only when its id equals the id `files.get('root')` answers with
   (section 19.11);
7. `POST /drive/v3/files?supportsAllDrives=true` with the metadata of
   `buildDriveCreateMetadata`: `id`, `name`, `mimeType`, at most one `parents`
   entry and `appProperties.besidkaApproval = <digest>`, copied field by field
   (nothing else can be in the body);
8. a 409 is a success only after `files.get(id)` shows this digest in
   `appProperties` and the approved name, the folder type and exactly one
   parent (the approved one, or, for My Drive, the id `files.get('root')`
   answers with: one more read, only on this path); Drive's wording of a 409
   is not trusted. Anything else
   (no answer, a timeout, a 5xx, a 409 that is not ours) answers "Google Drive
   did not confirm the folder, so it may or may not have been created. Ask the
   user to check their Google Drive before trying again.".

The id is never model-provided. The D1 claim of the approval (2-minute lease;
an interrupted claim never re-runs) already blocks double runs; this is
defense in depth. Failures use fixed sentences (`DRIVE_WRITE_FAILURE_TEXT`):
401 reconnect, `accessNotConfigured` or `SERVICE_DISABLED` "the Google Drive
API is not turned on in your Google Cloud project", 403 "no permission",
`storageQuotaExceeded` "Drive is full", 404, 429, 400; Google's message text is
never forwarded. Requests per call: at most four for a create (the parent
check, `generateIds`, the create, the read-back) plus one token refresh, two
for a list of a folder, one for a name search. Logs hold the mode, counts,
`alreadyExisted`, `unconfirmed` and the code of a refused destination
(`notFolder`, `sharedDrive`, `trashed`, `notOwned`, `shared`, `cannotAdd`); no
name, id or link.

### 19.5 The approval card

`readApprovalDriveNames` (`shared/utils/tool-approval-parts.ts`) validates the
optional `driveNames` field of the `data-tool-approval` part (`item`, `from`,
`to`, `folder`, each `{ name <= 200, id }`; any other shape is null) on the
server before it is stored and in the browser before it is shown, exactly like
`readApprovalLink`. The names come from `SendToolEntry.describeNames`, which
reads only the chat's own index (no Google call is made to word a card). The
field travels in the approval part only, not in the KV pending record: the
continuation never reads it (the part is private and shares and branches drop
it).

`Chat/Reasoning/DriveChange.vue` is built by `readDriveWriteApprovalView`, from
the same validated request `execute` runs, and mounts in `ApprovalStep.vue` and
`ApprovalDetails.vue` (the details panel receives `driveNames` through
`openDetails` and has no allow path). It shows "New folder" and "Inside": the
top level of My Drive as "My Drive (top level)", or the folder's name quoted
(a folder named "My Drive" reads as a name, not as the root) with the exact id
under it, or "A folder from this chat" with the id when no name was written for
that id. Text only, never markup. The footer says "Besidka cannot delete files
or change who can see them." Persisted summaries: `Create the folder "<n>" in
My Drive`, `Create the folder "<n>" inside "<folder>" in your Google Drive`
(names cut to 120). Reloaded steps: "Created a folder in Google Drive" and
"Listed folders in Google Drive", with "Open in Google Drive" on a reference
that has a link. Since PR2 the view has more variants (rename and move in
sections 19.9 and 19.10, the file in 19.12), `DriveName` has an optional `kind`
(`file` or `folder`, any other value makes the whole field null) so a card can
say "Type" and "Everything inside moves with it", and the heading of the
details panel follows the view kind (`getDriveChangeHeading`: Folder, File,
Rename, Move).

Scroll spacer: `DriveChange` mounts inside the existing approval bubble (a
sibling after the last message) and in `ApprovalStep`, exactly where
`GmailDraft` and `CalendarEvent` mount, at pause time and with its final height
(the names come from the part; nothing loads later). It leaves when the tool
settles, covered by `revealApprovalBubble()` and `keepContinuationPinned()`. The
folder, rename and move variants have no scrolling region or `details`; the
file variant has one content region of fixed maximum height (`max-h-60`,
`overflow-auto`), filled at pause time, never opened by the user (section
19.12). `docs/chat-scroll-spacer.md` has the row; `getAffectedTests` maps every
changed file to the four spacer suites.

### 19.6 Not verified, and not built

Settled by the owner-run live checks of 2026-11-24 on a real Drive (create
folder, rename and move all worked): `capabilities.canRename` and
`canMoveItemWithinDrive` come back with the `drive` scope; `PATCH` with
`addParents` and `removeParents` moves an item and answers the new `parents`;
a generated id from `files.generateIds` is accepted by a create; the alias
`root` works in a `files.get` path, in a list and in a create; the creating
client can read an item back. Everything else of the older list is not
settled, and a missing field still refuses.

Settled by the live check of 2026-11-25 (preview, real Drive): a plain text
file created with a `generateIds` id works, but Drive answers `403
generatedIdNotSupported` when a multipart upload converts to a Google
Workspace type (`application/vnd.google-apps.*`) and carries a client `id`.
So a Doc or a Sheet is created with no `id` (section 19.12), and the
statement above that a generated id is accepted holds for folders and plain
files only.

Settled by the live check of 2026-11-28 (BES-475, PR preview, the owner's own
client with the `drive` scope): a child folder inside a parent shared as
"Anyone with the link: Viewer" was refused for a create with "That folder is
shared with other people, and adding to it would change who can see the new
item, so Besidka does not do it. Nothing was changed." So the rule "no writes
into shared folders" holds for inherited sharing, and no code change was
needed. The same check showed that Drive search did not find folders created a
minute earlier (search lag); browsing from `root` worked, so a model that
cannot find a new folder by search should list from `root`.

Not verified against a real Google account (owner checklist, section 19.7):
that a folder moved into its own descendant answers 400 or 403 (both map to
the cycle sentence); the shape of
the 409 for a duplicate id (the code never reads its reason); that
`appProperties` can be read back by the creating client after a retry; that an
orphaned folder really answers an empty `parents`; that the echoed name keeps
its Unicode form (NFC is compared on both sides); the reasons Drive gives for a
refused PATCH (every 403 maps to the permission sentence); that `corpora=user`
lists a folder as expected; the real root id that `files.get('root')` answers
with; and, for PR3, that a Markdown upload converts to a Google Doc (section
19.12).

No migration, no change to `config/mcp-surface.json` (the MCP server imports
neither module). A Workspace domain with default link sharing may make a new
file or folder visible in the organization: that is the organization's
policy, not a Besidka path, and the card does not claim otherwise. The legal
rows (pre-check, DPIA, Art. 30) for creating and organizing files in the
user's own Drive are drafted in section 19.8 (plan question Q3).

### 19.7 Owner checklist, with a real Google project

1. Tick both Drive boxes, connect, and confirm Google's consent shows the full
   Drive permission once.
2. In a chat, ask the model to list the top level, then create a folder in My
   Drive: the card shows "My Drive (top level)"; approve it and open the link.
3. Create a folder inside a listed folder you own and have not shared; then
   share a test folder and confirm the create is refused with the "shared with
   other people" sentence and nothing is created (done 2026-11-28 for a child
   of a folder shared "Anyone with the link: Viewer", section 19.6).
4. Repeat the same approval after a forced failure (for example by editing
   the KV record) and confirm a single folder exists afterwards.
5. Record what Google answers for the points in section 19.6 and update this
   section. Real-account items still open: the answer to moving a folder
   into its own descendant (400 or 403, now mapped to the cycle sentence);
   whether the echoed name keeps its Unicode
   form (NFC compared on both sides); the shape of the 409 for a duplicate id;
   whether `appProperties` can be read back by the creating client after a
   409 retry; what an orphaned folder answers for `parents`.
6. Markdown import (PR3, NOT VERIFIED): ask the model for a document with a
   heading, a list, a table, a link and a code block. Approve the card and
   open the result in Drive: it must be a Google Doc (not a `.md` file or
   plain text) with the heading, the list, the table and the link converted.
   If it is not, the one-line switch is `GOOGLE_DRIVE_MARKDOWN_UPLOAD_MIME_TYPE`
   in `shared/utils/google-drive-write.ts` (`text/plain`), changed before PR3
   merges; there is no runtime fallback. The tool tells the model when Drive
   stores another type than approved (`note`, logged as `typeMismatch`).
7. Sheet import (PR3): ask for a spreadsheet of a few rows, one of them with
   a plain negative number and a cell with an `=` inside its text. Open the
   Sheet: columns split, numbers are numbers, and no cell evaluates. Then ask
   for a cell that starts with `=IMPORTXML(...)`, `@` or `+SUM(...)`: the call
   must be refused before an approval card appears. This confirms the formula
   refusal is not stricter than needed and not looser than Sheets' import.
8. Text file (PR3): create one with non-Latin text and an emoji and confirm
   it opens unchanged. Rename the file in the same chat (the created file joins
   `writableItems`).
9. Converted create without an id (the 2026-11-25 fix, not yet verified live):
   create a Doc and a Sheet (no `generatedIdNotSupported`), then force a second
   run of the same approval (for example by editing the claim) and confirm that
   the lookup finds the first file and no second one is made, and note whether
   `appProperties has` finds a file seconds after its creation.

The live checks of 2026-11-24 (an owner-run test on a real Drive: create
folder, rename and move) settled: `canRename` and `canMoveItemWithinDrive`
under the `drive` scope, the `addParents` and `removeParents` semantics of a
move, that a generated id is accepted on create, that the alias `root` works,
and that the creating client reads the item back. They did not settle: a
folder moved into its own descendant (400 or 403), the 409 shape, `appProperties` read-back, orphan
folders, the Unicode echo and Markdown import.

### 19.8 Legal and privacy

Engineer-drafted, not lawyer-reviewed (plan question Q3):

- `docs/legal/prechecks/google.md`: rows 16 (scope sensitivity and Google's
  rules for an own client), 17 (what a stolen `drive` token can do compared
  with `drive.readonly`) and 18 (data flows of a write), plus the Drive-write
  measures added to rows 13 (untrusted frames, ids only from the chat, no
  delete or share, the boundary spec) and 14 (per-call approval).
- `docs/legal/dpia.md`: risk 101 (over-broad scope, mistaken or injected
  creation, data left in the user's Drive) with its residual risk.
- `docs/legal/art30-record.md`: row 33 and a review-log entry.

Google's own review of a hypothetical public client with the `drive` scope is
not in scope of any of them. The Privacy Policy and Terms do not describe the
Google features yet (G-10), so this change edited no public legal text and no
revision hash moved. Whether a notice is needed is the owner's decision.

The legal rows record what is built (PR1: the permission, `list_folder`,
`create_folder`, the boundary spec, the live check of the create-folder
parent, the approval card; PR2: rename and move of items the user owns,
cross-drive moves and items of other owners refused; PR3: create file, with
model-composed file content). The go verdict of pre-check row 18 depends on the
real account checklist in section 19.7, which is still partly open. The copy
was reworded in PR3 (`GOOGLE_DRIVE_WRITE_ACCESS_NOTE`,
`GOOGLE_DRIVE_WRITE_INFO_TEXT` in the Drive info text,
`GOOGLE_DRIVE_WRITE_TOOLS_HINT`, the Drive entry description and the Always
allow warning of the Drive write group now name creating files; the sentence
that said creating files was still to come is gone).

The one change in what the legal rows say about data: with create file the
model composes file content, not only names. That content stays in the chat as
the approved input (the approval part and the KV pending record, like the
names), reaches Drive when the user approves, and may contain text from other
sources (an email, a document or a web page the model read earlier in the
chat). It is user-approved content, composed by the model, and the user sees
all of it on the card before it runs, unless the tool is set to Always allow.

### 19.9 Renaming an item (PR2)

`google__drive_rename` takes `{ itemId, newName }`. The id must be in
`writableItems` (a search hit, a listed item or an earlier result of this chat;
never a picked or saved Besidka-client file), else the call is refused without
asking (`failsWithoutRunning` plus the refusal latch). The name goes through
`validateDriveItemName`, like a folder name. In order, `execute`:

1. validates the input (`validateRenameInput`, the function the zod
   `superRefine` and the card also use) and the latch;
2. takes a fresh token and reads the item live: `GET /drive/v3/files/<id>` with
   `fields=id,name,mimeType,parents,ownedByMe,shared,driveId,trashed,appProperties,capabilities(canAddChildren,canRename,canMoveItemWithinDrive)`
   and `supportsAllDrives=true`;
3. refuses an item in a shared drive (`driveId`), in the trash, not owned by
   the user (`ownedByMe !== true`, so a missing field fails closed), shared
   with other people (`shared !== false`, so a missing or non-boolean field
   fails closed), or My Drive itself (the live root check of section 19.11);
4. succeeds without a request when the live name already equals the new name:
   `alreadyDone: true`. That is how a retry of the same approval ends;
5. otherwise refuses when the cleaned live name is not the cleaned title the
   chat found ("renamed since it was found in this chat; search again") and when
   `capabilities.canRename` is not true;
5a. walks the ancestry of the item itself, as the move and the create parent
   do (BES-467, follow-up of the re-verification): the item has exactly one
   parent in v1, read from the same live `files.get`, and the walk goes from
   that parent up to the live root, one `files.get` per level with the mask
   `id,parents,shared,driveId,ownedByMe,trashed`, at most 20 levels. A file
   that sits inside a shared tree is refused even when Drive reports
   `shared: false` for it, because it only inherits the sharing (verified
   2026-11-28 for a create: the refusal holds for inherited sharing, section
   19.6). An ancestor that is
   shared, in a shared drive, not owned or in the trash is refused with the
   ancestry sentences of section 19.10 ("A folder above that folder is ...",
   then "Nothing was renamed."; log code `ancestry-shared` and the like). An
   item with no parent or with more than one, the depth limit and an ancestor
   read that fails are "not confirmed": nothing is sent. The walk runs only
   when a PATCH would follow, so an item that already has the new name costs
   no ancestor read; the card is unchanged;
6. `PATCH /drive/v3/files/<id>?supportsAllDrives=true&fields=id,name,mimeType,parents`
   with the body exactly `{ "name": <newName> }` (`buildDriveRenameRequest`
   copies nothing else, whatever object it gets), and treats an answer for
   another id or another name as "did not confirm". Names are compared after
   NFC normalization on both sides, here and in the "already has that name"
   check.

`patchDriveItem` accepts only a request that is exactly a rename (a body of
only a string `name`; the query keys `fields` and `supportsAllDrives`) or
exactly a move (an empty body; the query keys `addParents`, `removeParents`,
`fields` and `supportsAllDrives`), whatever object a caller builds by hand, and
refuses anything else with `bad_request` before any request. It also checks
the rename `name` with `validateDriveItemName`, refuses a move whose
`addParents` equals `removeParents`, reads each value once into locals and
builds the URL and body from that copy, so an object with getters cannot pass
one value and send another. The boundary spec
hands it hostile requests (a `trashed`, `permissions` or `writersCanShare` body
key, an extra query key), checks that the tools call it only with the output of
`buildDriveRenameRequest` or `buildDriveMoveRequest`, and scans the server, the
app and the shared code for any other PATCH to a Google host. `execute` of
rename and move refuses before any token or request unless the call has an
approval id or an `executionId` (one option, `readExecutionId`; today the
approval id), so a later change can pass an id for a run allowed without
asking. `create_folder` is unchanged.

The PATCH is on the metadata endpoint only; `/upload/drive/v3/files/<id>` would
edit content and the boundary spec fails if it appears. Failures use fixed
sentences per operation (`DRIVE_CHANGE_FAILURE_TEXT`) for the PATCH only: 403
(no permission to rename it, or the Change files access is missing), 404, 400,
429, and for a timeout or a 5xx "did not confirm the rename, so it may or may
not have happened; check the name in your Google Drive". A failed live check
before the PATCH (the item, the root or a folder read) uses the general
sentence of section 19.4, which says nothing was changed, because nothing was
sent. An item the user owns but has shared is refused (BES-467, the final
audit of the Google phase; the PR2 text said it stayed renamable and movable):
the live check requires `ownedByMe`, no `driveId`, not trashed and
`shared === false`, so an unknown `shared` also refuses. Under Always allow a
rename is a silent write channel: the new name, which the model may have taken
from text another person wrote, is visible to everyone the item is shared
with, and a move changes the place they find it. The fixed sentence is "That
item is shared with other people, so Besidka will not rename or move it.
Nothing was changed.", the log code is `refusal: shared`, and no PATCH is sent.
`shared` was already in the live `files.get` field mask. Folders keep their
stricter rule for a move (source and target folders unshared). Nothing here
can trash, copy or share. The model gets a fixed message and `renamed` and `alreadyDone` flags and
no name; the stored reference holds the id, kind, new title, link and parent
id.

Card: "Old name" (quoted, with "as found in this chat" and the exact id; the
name is written by `describeNames` from the index and shown only when its id
equals `itemId`), "New name" and "Type" (File, Folder, or File or folder when
the chat did not record the kind). Summary: `Rename "<old>" to "<new>" in your
Google Drive` (names cut to 120; `Rename an item to "<new>" ...` when the old
name is unknown). The reloaded step reads "Renamed an item in Google Drive".

### 19.10 Moving an item (PR2)

`google__drive_move` takes `{ itemId, fromFolderId, toFolderId }`: the item is
in `writableItems`, each folder is `root` or a folder of `folders` (the real
root id is refused: use the alias, so the card and the request agree). The item
cannot be either folder. An unknown id is refused without asking (every unknown
id gets a latch mark, so a sibling listing cannot let the call through). In
order, `execute`:

1. validates (`validateMoveInput`) and the latch; takes a fresh token;
2. reads the item live and applies the checks of 19.9 step 3;
3. resolves `root` to the live id of My Drive (`files.get('root')`, once per
   call) and succeeds without a PATCH when the item's `parents` is already
   exactly the target (`alreadyDone: true`);
4. otherwise refuses when the item was renamed since it was found, when
   `parents` is not exactly `[fromFolderId]` ("no longer in that folder;
   nothing was moved", which also covers an item with two parents), and when
   `capabilities.canMoveItemWithinDrive` is not true;
5. reads the source and the target live (My Drive needs no read beyond the
   root) and refuses a folder that is not a folder, is in a shared drive, in
   the trash, not owned by the user, shared (`shared !== false`) or that takes
   no children (`canAddChildren`). A target in a shared drive is therefore
   refused, which makes every cross-drive move impossible;
5a. walks the ancestry of the source and of the target folder (not for My
   Drive): their `parents` up to the real root, one `files.get` per level with
   the mask `id,parents,shared,driveId,ownedByMe,trashed` (`readDriveAncestor`),
   at most 20 levels. The item's own id above a folder is a cycle ("a folder
   cannot be moved into itself or into one of its own subfolders"); any
   ancestor that is shared (`shared !== false`), in a shared drive, not owned
   by the user or in the trash is refused ("a folder above that folder is
   ..."). The depth limit, an ancestor read that fails, and a folder with more
   than one parent are "not confirmed" (nothing sent, "try again in a
   moment"). The walk ends only at the live root: a folder without `parents`
   that is not the id `files.get('root')` answers with is "not confirmed" too,
   because Drive also omits `parents` for a folder inside a folder the user
   cannot see (so an orphaned folder is refused as a move source or target).
   This catches sharing that a folder only inherits, whichever way Drive
   reports `shared` for it. The same walk (without the cycle check) runs on
   the parent of `create_folder` (section 19.4, step 6), with "Nothing was
   created." in its sentences, and on the item of a rename (section 19.9,
   step 5a), with "Nothing was renamed.". The moved item's own parent needs no
   walk of its own: step 4 requires `parents` to be exactly `[fromFolderId]`
   before the walk, so the walk of the source folder is the walk of the item's
   own parent chain;
6. `PATCH /drive/v3/files/<id>?addParents=<to>&removeParents=<from>&supportsAllDrives=true&fields=id,name,mimeType,parents`
   with an empty body `{}` (`buildDriveMoveRequest`: only those four query
   keys), and treats an answer whose `parents` is not exactly the target as
   "did not confirm". The cycle is already caught by the walk; should Drive
   still answer 400 (NOT VERIFIED: 400 or 403) for a folder, it is mapped to
   the cycle sentence, and for a plain file to "Google Drive refused the move.
   Nothing was moved.".

Requests per call: the item, the root (once), the source and the target, up to
20 ancestor reads for each, and the PATCH, plus a token refresh; a typical
move to a folder directly under My Drive is the item, the source, the root,
the target and the PATCH. Logs: `attributes.googleByoTools.driveRename`
and `driveMove` hold the kind (`file` or `folder`), `alreadyDone`, whether the
target was `root`, and the code of a refusal; never a name, id or link. A rename
and a move taint nothing and flag no chat (`returnsGoogleContent: false`).

Card: "Name" (quoted, with its exact id), "From" and "To" (quoted names with the
exact id under each; My Drive (top level) for the alias; a folder named "My
Drive" stays a quoted name; two same-named folders differ by their ids) and,
for a folder, "Everything inside moves with it." Summary: `Move "<n>" from
"<a>" to "<b>" in your Google Drive` (My Drive unquoted for the alias; "an
item" and "a folder" when a name is unknown). The reloaded step reads "Moved an
item in Google Drive".

### 19.11 A folder that has no parent is not necessarily My Drive

An owned folder with no `parents` outside a shared drive looks like the top
level of My Drive, but an orphaned folder (for example one whose parent another
owner removed) has the same shape. PR1 took that shape for My Drive. Now, when
an answer looks like a root (`isDriveRootMeta`), its id is compared with the id
`files.get('root')` answers with before it is treated as My Drive: in
`list_folder` (the header, and what its references say), in the create-folder
parent check, in the 409 read-back of a top-level create (the created folder's
parent must be that id) and in the item and folder checks of rename and move.
The extra read happens once per call and only for an answer of that shape; the
alias `root` itself needs none (its answer is the root). An orphan folder is
listed under its own name and shown on a card by its name and id, never as "My
Drive (top level)". Because Drive also omits `parents` for a folder inside a
folder the user cannot see, an orphan is not used as a create parent or as a
move source or target: the ancestry walk ends only at the live root and
otherwise answers "not confirmed" (section 19.10, step 5a).

### 19.12 Creating a file (PR3)

`google__drive_create_file` takes `{ name, kind, content, folderId? }` (strict:
any other key, a media type included, fails the schema and the validator).
The model never sends a media type; the kind picks both, from one map
(`GOOGLE_DRIVE_FILE_KIND_SPECS` in `shared/utils/google-drive-write.ts`):

| `kind` | content | uploaded as | stored as |
|---|---|---|---|
| `document` | Markdown | `text/markdown` (`GOOGLE_DRIVE_MARKDOWN_UPLOAD_MIME_TYPE`) | a Google Doc, `application/vnd.google-apps.document` |
| `spreadsheet` | CSV | `text/csv` | a Google Sheet, `application/vnd.google-apps.spreadsheet` |
| `text` | plain text | `text/plain` | a plain text file, no conversion |

The Markdown upload type is one constant. Markdown import is NOT VERIFIED
against a real Drive (checklist item 6 in section 19.7): if it does not
convert, the one-line switch is that constant (`text/plain`), and a test pins
its value. There is no runtime fallback. If Drive answers a create with a
different type than the approved one, the tool still reports the file as
created (it exists), adds a fixed `note` for the model and logs
`typeMismatch`.

**One validator, three users.** `validateCreateFileInput` is the zod
`superRefine`, `execute` and `readDriveWriteApprovalView` (the card). It
refuses and never repairs, with a fixed sentence that does not echo the
content:

- the name: `validateDriveItemName` (1 to 200 UTF-16 units, one line, no
  leading or trailing space, no `/` or `\`, not `.` or `..`, no control,
  invisible or bidi character);
- the content, every kind: not empty, at most 12,000 UTF-16 units, and the body
  rules of a Gmail draft (`hasUnsafeBodyCharacter`: no control character except
  tab, LF and CRLF, no lone CR, no bidi or invisible format character except
  emoji joiners, no lone surrogate);
- `document`: no `![` anywhere (images fetch URLs), no `<` followed by a
  letter, `/`, `!` or `?` (HTML, comments, autolinks), and every link target
  (`](target)` and a reference definition `[x]: target`; footnote definitions
  are not links) must start with `http:`, `https:` or `mailto:` (so a
  relative, `//host`, `#anchor`, `javascript:`, `data:` or entity-encoded
  target is refused);
- `spreadsheet`: strict RFC 4180 (`parseStrictCsv`: LF or CRLF records, a
  quote only around a whole cell and doubled inside it, an equal number of
  cells in every row, no empty line, one final line break allowed), at most
  500 rows, 26 columns and 2,000 UTF-16 units a cell, and no cell that Google
  Sheets would run as a formula on import: the first non-space character of a
  cell (judged at the start of the cell only, so a later line of a quoted cell
  is text) may not be `=` or `@`, may be `+` or `-` only when the whole cell is
  a plain number (`-12.5`, `+3`, `1e5`), and a leading tab or carriage return
  is refused. `IMPORTXML`, `IMAGE` and `IMPORTDATA` make Sheets fetch URLs, so
  this is the same fetch-from-the-document concern as the Markdown image rule;
- `text`: nothing beyond the content rules above;
- the whole input as JSON is at most 48 KiB (`GOOGLE_DRIVE_FILE_INPUT_MAX_BYTES`).
  The pending approval record holds the input under
  `TOOL_APPROVAL_PAYLOAD_MAX_BYTES` (64 KiB, a 413 above it, the input is never
  cut). The worst valid input (200 three-byte name characters, 12,000
  three-byte content characters, a 128-character folder id) is about 37 KB of
  JSON, and a spec writes that input through `putToolApproval` to prove it
  fits.

**The request.** `createDriveFileWithContent` in `drive-write-api.ts` is the
second POST of that module and the only call to the upload endpoint,
`POST /upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,parents`
(the boundary spec pins the URL to that one occurrence and fails on a
`resumable` or `media` upload type, on a PATCH to it and on any other file that
mentions it except the older Besidka save, `drive-upload.ts`). Every field is
read once into a local and checked: the id and the parent have the shape of a
Drive id (or, for a Doc or a Sheet, there is no id at all and an id is
refused, `isDriveConvertedKind`), the digest is a base64url SHA-256, and the
name, kind and content pass `validateCreateFileInput` again, so a hand-built
object cannot send anything else; the metadata JSON is
`buildDriveCreateMetadata` (`id` for a text file only, `name`,
the target media type, at most one `parents` entry, `appProperties`), the
second part is the content with the upload type and `charset=UTF-8`. The
boundary is random per request and drawn again (three tries, then refused)
if the content or the metadata contains it.

**Order in `execute`.** The same as a folder create (section 19.4): validate;
`readExecutionId` (an approval id or the Always allow execution id, refused
with no token and no request when neither exists); a folder other than My Drive
must be in `folders` (the real root id is refused, use `root` or leave the
folder out); a fresh token; the digest and, for a text file only, the KV id
(`generateIds`, the same `google-drive-create:` record, 24 hours; a failed put
refuses before the create; a Doc or a Sheet takes the lookup described below
instead); for a folder other than My Drive the live checks (a folder, not in a
shared drive, not trashed, owned, not shared, `canAddChildren`) and the
ancestry walk of section 19.10 step 5a with "Nothing was created."; the
upload; the confirmation. For a text file a 409 is a success only after
`files.get(id)` shows this digest, the approved name, the target media type of the kind and exactly
one parent (the approved folder, or the live root id for My Drive); a missing
answer, a timeout, a 5xx, an oversized answer and a 409 that is not ours say
"Google Drive did not confirm the file, so it may or may not have been
created. Ask the user to check their Google Drive before trying again." A
refusal before the upload says nothing was created. Under Always allow the run
gate claims the execution id and the tool behaves the same.

**A Doc or a Sheet has no client id, so the retry protection is a lookup.**
Drive refuses a client `id` on a converted upload (`generatedIdNotSupported`,
settled 2026-11-25), so for `document` and `spreadsheet` the tool does not call
`generateIds`, writes no `google-drive-create:` key and sends no `id`; the
metadata still carries `appProperties.besidkaApproval = <digest>`. After the
folder checks and before the create it looks the marker up with
`GET /drive/v3/files?q=appProperties has { key='besidkaApproval' and value='<digest>' } and trashed=false&spaces=drive&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,parents,appProperties)&pageSize=2`
(`findDriveItemsByApprovalDigest`; the digest must match `[A-Za-z0-9_-]{16,64}`
or the call is refused before a request, so the query holds only the marker):

| Lookup answer | Result |
|---|---|
| no hit | create without an id |
| one hit that reads back as ours (the marker, the approved name, the converted type, exactly the approved parent or the live root id) | success with `alreadyExisted`, no create ("no second file was made") |
| one hit that does not read back as ours, or two hits | "not confirmed", nothing is created |
| the lookup could not run (403, 429, 5xx, no answer, an answer without a list or with an item without a Drive id) | "not confirmed", nothing is created: it fails closed |

An ambiguous create answer (no answer, a timeout, a 5xx, an oversized answer)
is "not confirmed" with the same wording and is never answered by a blind
create in the same call. The limit of the design: Drive's `appProperties has`
search can lag for a file made a moment ago, so a lookup may miss a file an
earlier run just created; the D1 claim of the approval or of the Always allow
execution id (2-minute lease, an interrupted claim never re-runs) is the
primary guard and the lookup is the second. A text file keeps the
`generateIds` and KV flow above, which the live check confirmed.

**What the model gets and what is stored.** A fixed message, `file_id` and the
approved `name` (taken from the validated input, never from Drive's answer),
and never a Drive name. The reference stored in D1 holds the id, kind
(`drive-file`), name, link and parent id; the approved input stays in the
message as an approved tool input (the decision of section 5.2), and the
created file joins `writableItems` (not `folders`), so a rename or move can
follow in the same chat. Logs: `attributes.googleByoTools.driveCreateFile`
holds the kind, the byte count, the row and column counts of a spreadsheet,
`parent` (`root` or `folder`), `alreadyExisted`, `typeMismatch`,
`unconfirmed` and the code of a refusal; never a name, content, id or link.

**The card.** `DriveChange.vue` shows "Name", "Type" ("Google Doc, converted
from Markdown", "Google Sheet, converted from CSV", "Plain text file"),
"Folder" ("My Drive (top level)", or the quoted folder name with the exact id,
as in 19.5), "Size" ("8.2 KB, 140 lines", or "120 rows, 6 columns"), and the
whole content under "Content · N lines" (or rows): a `tabindex="0"`
`role="region"` with `aria-label="File content"`, `max-h-60` and
`overflow-auto`. A document and a text file show as preformatted text, with
every run of more than two blank lines collapsed to "[N blank lines]"
(`collapseBlankLinesForCard`); a spreadsheet shows as a scrolling table of
text cells (the same collapse in each cell). Text only, never markup. The
footer is the same as for the other variants. Summary: `Create the Google Doc
"<n>" (8 KB) in "<folder>" in your Google Drive` (or "Google Sheet", "text
file"; "in My Drive" for the top level). The reloaded step reads "Created a
file in Google Drive".

Scroll spacer proof: the content region has a maximum height, is filled with
the part at pause time (nothing loads later) and is never a user-opened
`details`. `tests/unit/composables/chat-scroll-spacer.spec.ts` has a case with
an approval bubble taller than the viewport (the reveal scrolls to the bubble
top, no further), `DriveChange.spec.ts` checks the bounded region, and
`getAffectedTests` maps `DriveChange.vue` and the Drive write modules to the
four spacer suites. A preview check at 390x844 and 1280x800 is still the
owner's.

### 19.13 What Google answered, in the failure sentence (BES-460)

A real-account failure showed only the fixed sentence of its code: creating a
Google Doc or Sheet answered "did not allow" while a text file worked, and
the preview logs were not readable, so the real status and reason could not be
seen. Every failure sentence of the Drive write tools (create file, create
folder, rename, move, and the folder list that shares the path) now ends with
a fixed-format tail, ` (Google answered 403, reason forbidden.)`, or
` (Google answered 400.)` when there is no usable reason. It is built by one
helper, `driveFailureSuffix`, next to `DRIVE_WRITE_FAILURE_TEXT`. The status
is the HTTP status of the answer. The reason is the first
`error.errors[].reason` (else the first `error.details[].reason`) and is kept
only when it matches `^[A-Za-z][A-Za-z0-9_]{0,40}$` after trimming
(`sanitizeDriveReason`); anything else (spaces, markup, other scripts, more
than 41 characters, a sentence that tries to instruct the model) becomes no
reason. Google's message text is still never forwarded. The sentence of a
create that Drive did not confirm is unchanged, because there the answer is
unknown by design.

The same two values go to the wide event under
`attributes.googleByoTools.driveFailure` (`code`, `googleStatus`,
`googleReason`) and, for an unconfirmed create, next to `unconfirmed` in
`driveCreateFile` or `driveCreateFolder`. They sit inside the existing
`attributes` map, so the Axiom schema field limit is not affected (see
`docs/axiom-map-fields.md`). The approval card, the stored summaries and the
reloaded step do not change. `tests/unit/server/utils/google/drive-write-api.spec.ts`
covers the helper with hostile reasons, and the two Drive write integration
specs assert the exact sentence per tool for 403 with `forbidden`, 400 with
`invalid`, an answer without a reason and a hostile reason.

### 19.14 Output cards for created files (BES-468)

A Google Doc, Sheet or text file that `google__drive_create_file` created used
to show only a collapsed step ("Created a file in Google Drive") while the
model printed a bare file id. It is now an output card like Besidka's own
generated documents: a card in the message, a click that opens a preview in the
side panel with an "Open in Google Docs", "Open in Google Sheets" or "Open in
Google Drive" button, and a row under Outputs in the chat context panel.

**What is persisted, and where the card reads it.** Nothing new is persisted,
and the card and the preview call no server route (only the Download menu
does, see "Download as a real file" below). After a reload the message already holds the tool
part `tool-google__drive_create_file` with the full `input` (`name`, `kind`,
`content`, `folderId`), because `redactGoogleToolPartsForPersistence` only
redacts the output, and with the `output` `{ references: [{ id, kind: 'file',
title, link, parentId? }], bodyRemoved, note }`. That holds on the approved
path and on the Always allow path alike. `readGoogleCreatedFile`
(`shared/utils/google-created-file.ts`, shared because the context section on
the server needs the same reading) turns a part into `{ toolCallId, kind,
title, content, id, openLink }`. It returns `null` for any other part, for any
state but `output-available` (waiting for approval, failed, denied), for a
missing reference (an unconfirmed create), for an id that fails the Drive id
shape, for a kind outside `document | spreadsheet | text` and for a title or
content that is not a string. Nothing is read from Google Drive to render the
card: it shows the input the user approved and the id Drive returned. Do not
add a `data-*` part for this: it would be public unless denied.

**What the model is told.** Because the user already sees the card, the
descriptions of the four Drive write tools end with one sentence each:
`google__drive_create_file` says to refer to the file by its name and kind and
never to print its id or a link; the create-folder, rename and move tools say
to name the item in words and never print an id. Only the description text
changed (so the tool definition hash changed and chat "Allow" grants for these
tools ask again once); the output, the stored part and the caps did not. The
output the model reads still carries `file_id` (only `references` are removed
from it), so this is an instruction, not a guarantee. `tests/unit/utils/google-tool-catalog.spec.ts`
pins the sentences; whether models obey is NOT VERIFIED and needs a live chat.

**The deep link is derived, never copied.** `buildGoogleFileOpenLink(kind, id)`
builds `https://docs.google.com/document/d/<id>/edit`,
`https://docs.google.com/spreadsheets/d/<id>/edit` or, for a text file, the
existing `https://drive.google.com/open?id=<id>` from the validated id and the
validated kind, and returns `null` for anything else. The stored `link` string
is not used as a source. Every link opens with `target="_blank"` and
`rel="noopener noreferrer"`.

**The preview shows the file as created.** `Chat/GoogleFilePreview.vue` renders
the approved input: a document as Markdown through `MDCCached` with the user
parser options of `useChatFormat()` (HTML is escaped to text, MDC directives
are off), a spreadsheet as an accessible table built from `parseStrictCsv`
(the first row is the header; a CSV that cannot be read falls back to plain
text), a text file as a wrapped `<pre>`. A note under the title says "As
created by Besidka. Later edits in Google are not shown here." The limit of
this rule: if the user edits the file in Google afterward, the preview and the
card still show the text Besidka sent, and only the "Open in" button reaches
the current file. Re-reading the file would be a Drive read the user did not
ask for, so it is not done. The content region is focusable with
`role="region"` and the name "File content". The panel header has a Download
menu next to "Open in" (next section).

**Download as a real file (BES-468, task 4).** The preview header offers
"Download", a `<details>` menu (`Chat/GoogleFileDownload.vue`, icon only below
`sm` so the header fits at 360 px) with the formats of the kind
(`GOOGLE_FILE_DOWNLOADS`, `shared/utils/google-file-download.ts`, the one
allowlist):

| Kind | Menu entry | Drive call | Content-Type |
|---|---|---|---|
| Google Doc | "Download as Word (.docx)" | `files.export` to the OOXML Word type | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| Google Doc | "Download as text (.txt)" | `files.export` to `text/plain` | `text/plain; charset=utf-8` |
| Google Sheet | "Download as Excel (.xlsx)" | `files.export` to the OOXML Excel type | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` |
| Google Sheet | "Download first sheet as CSV" | `files.export` to `text/csv`, Google's CSV is the first sheet only and the label says so | `text/csv; charset=utf-8` |
| Text file | "Download as text" | `files.get?alt=media`, the raw file, no export | `text/plain; charset=utf-8` |

Each entry is a plain `<a href download>` to
`GET /api/v1/google/drive/created-files/download?chatSlug=&fileId=&format=`
(`server/api/v1/google/drive/created-files/download.get.ts`), handled by
`useFileDownload().onDownloadClick` like the other download buttons (the iOS
home-screen app gets the share sheet). The browser handles the attachment, so
an error does not navigate the tab but shows as a failed download in the
browser's own list: the server answers with a plain message, but with an
anchor no toast can show it. A fetch with a toast would show it and would
hold the file in browser memory; the anchor was chosen (the design allowed
either). The item is disabled for 1.5 seconds after a click, because a
second request within a second would meet KV's one write a second on the
rate-limit key and fail closed.

Below `md` (768 px) the panel is a full-screen bottom sheet and the trigger sits
in the sheet header next to "Open in" (a 38 px icon button below `sm`, labeled
from `sm`, and the header still fits both at 640 px), so the menu is anchored
to the viewport (`max-md:fixed max-md:inset-x-3 max-md:w-auto`, directly under
the trigger) instead of to the trigger, and each item is at least 44 px tall
(`max-md:min-h-11`). The
sheet's header is also its swipe-to-close area, so `UiSidePanel.onSwipeStart`
must skip a `summary` like it skips a `button` or `a`: otherwise the pointer
capture it takes on pointer down retargets the click and the menu never opens
(it worked docked at 1280 px, where there is no swipe area). A tap outside
closes the menu through `onClickOutside`, because iOS Safari does not move
focus on a tap and so never fires `focusout`.

Order on the server: `requireGoogleByoAccess` (same-origin read guard,
session, verified email plus `google.byo`, whose parent flag `google.drive` is
implied; a 404 for anyone else), the hourly rate limit (30 downloads an
hour for a user, KV bucket `google-file-download-rate-limit`, fail closed with
`Retry-After`; it counts every request that passes the gate, so a refused
request uses budget too), the strict query (`chatSlug` a ULID, `fileId` a
Drive id, `format` an enum; any other key is a 400), `requireLegalConsent`, the
chat (the signed-in user's, by slug), and the file: `fileId` counts only if
that chat's stored tool parts, read with `readGoogleCreatedFile` from
assistant messages only, name it. The kind and the name come from the stored
part and never from the query. The newest 1,000 messages of the chat are read
(`loadChatContextRows`, the same bound as the context panel), so a file in an
older message answers 404. A format that the kind does not allow is a 400.
Then `requireGoogleAccessToken` for the `byo` mode with `drive.readonly`
(404 without an active own connection, 409 to reconnect), the narrow
`files.get` (`readDriveItemMeta`) that refuses a file in the trash (404), in
a shared drive (409) or of another type than the one created (409), and the
export or the raw read through `googleFetchBytes` (the one-hop redirect rule
and host allowlist of section 12.4, 10 MiB cap while the body streams,
`redirect: 'manual'`). Drive's own refusals map to fixed sentences worded for
the own client (`GOOGLE_FILE_DOWNLOAD_FAILURES`): 413 above 10 MB
(`exportSizeLimitExceeded` or the cap), 403, 404, 429, 409 and 502.

The answer is buffered up to 10 MiB and then sent in one piece (`new
Response(bytes)`), not piped. A pass-through would have committed a 200 and
then handed the user a truncated, corrupt file when the cap tripped or Drive
broke off; buffering lets every refusal be a status before the first byte and
lets the log carry the byte count. Headers: `Content-Disposition: attachment`
with an ASCII `filename` and the exact `filename*` (the name is
`buildGoogleFileDownloadName`: control, invisible and direction characters,
path separators and `<>:"|?*` become spaces, leading dots and trailing dots
and spaces go, at most 120 characters by code point, the format's extension
added unless the title already ends with it; a text file keeps an extension
only from `txt`, `md`, `csv`, `json`, `log`, `yaml`, `yml`, `xml` and `tsv`,
case-insensitive, so `fix.command` or `x.html` becomes `fix.command.txt` and
`x.html.txt`). The ASCII fallback `filename` is cleaned again after Unicode
normalization (`/ \ < > : | ? * % ; "` become `_`, leading dots and trailing
dots and spaces go, `download` when nothing is left), because fullwidth
characters fold into those separators there; `filename*` carries the exact
name. `Content-Type` comes from the allowlist, with `Content-Length`,
`X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.

The hourly limiter is best-effort: it is a read-then-write on KV, not an
atomic counter, and it counts before the chat and Drive lookups, so a
refused request uses budget too; when KV cannot count, the request is refused
(fail closed). An XLSX export keeps whatever cells the create-file validator
allowed at creation; a formula was refused then (section 19.12), so the
export carries none that Besidka wrote.

Nothing is stored: no R2, D1 or KV copy of the file, no model, no cache. The
bytes go from Drive through the Worker to the browser, and the token never
leaves the server. Logs hold the user id (from the gate), kind, format, byte
count and outcome (and the status of a refusal, or the error name and code of
an unexpected one) under `attributes.googleCreatedFileDownload`; never a name,
content, token or message text, and never an id: the route is in
`QUERY_FREE_PATH_PREFIXES` of `evlog-request-observability.ts`, so the
logged path drops the query (chat slug and Drive file id). The chat's Google
switch (section 18) and the tool permission modes only remove model tools; the
Download is a user action on a file the user already approved, so they do not
gate it. Not verified against a real Drive: that `files.export` answers
Word, Excel and CSV for a file the app created with the `drive.readonly`
token, and whether an export redirects (section 12.4 has the same gap).

**Where it appears.** `Chat/GoogleFile.vue` renders after the answer text,
like the document and artifact cards: `isOutputCardPart` includes a part only
while `readGoogleCreatedFile` accepts it, so a waiting or failed call stays a
step and never moves. Unlike an artifact or a document, the part is a card by
state, not by type: when the call settles its rendered key changes from
`part-<n>` to `card-<n>`, which re-keys only the parts after it. Text before
the call keeps its key; text after it in the same message would re-mount once,
and in the usual flow that text arrives after the call settles. The card registers its file on mount in a client-only
registry (`useGoogleFilePreview`), so the context panel can open the same
preview by tool call id without holding the message parts, and nothing of the
file text enters the page payload. The Outputs section `google-files`
(`group: 'outputs'`, `visibility: 'private'`) lists the same parts with
`id: google-file:<toolCallId>`, `meta.fileKind`, the editor link as `href` and
no content. In the panel a click pushes the preview, so Back returns to
Context; a file whose card is not mounted falls back to scrolling to the
message. Shared chats and visitor branches drop every tool part
(`filterPublicParts`), so neither the card nor the Outputs row reaches them;
`tests/unit/server/utils/chats/share-public-parts.spec.ts` and the card spec
prove it.

**Logos and branding status.** The logo sits next to a text label with the
product name in full ("Google Docs", "Google Sheets", "Google Drive") and is
never alone: in the card (next to the title and a badge that names the product in full,
"Google Docs" or "Google Sheets", or "Text file" for a text file, with the
"Open in" link naming the product too), in the preview header and in the Outputs row. The
icons are `google-brand:docs` and `google-brand:sheets`, and the text file uses
the Drive logo, `google-brand:drive`: Google's own 2026 product icons, bundled
unmodified in the local `google-brand` collection (`docs/nuxt-icon-collections.md`
has the source URLs, the SHA-256 list and the one viewBox attribute added to two
files). They replaced the third-party redraws of the pre-2026 logos
(`@iconify-json/thesvg-color`, removed). They are only resized, with no tint,
opacity or filter, and each is behind one constant in
`shared/utils/google-brand-icons.ts` (`GOOGLE_DOCS_ICON`, `GOOGLE_SHEETS_ICON`,
`GOOGLE_SLIDES_ICON`, `GOOGLE_DRIVE_ICON`); a spec asserts that the components
use the constants and no literal icon name. `GOOGLE_SLIDES_ICON` exists only for
completeness: there is no Slides create kind. The same constant
`GOOGLE_DRIVE_ICON` feeds the Drive marks everywhere (the "+" menu row, the
Labs and Connectors entries, the API Keys Google tab, the file manager tab and
picker, the Drive import chips, Save to Google Drive, the context panel and the
reasoning step icons), so they all show the new Drive logo; it is the same brand
and Google's Drive branding page covers it. The license status of Docs, Sheets
and Slides in an app has no developer page behind it: the Workspace download page offers the
elements for an organization's internal communications, Google publishes no
developer branding page for those three (only the Drive page), and its Partner
Marketing Hub guidance says a product icon needs an approval request
(`docs/legal/prechecks/google.md`, row 9). DECIDED (owner, 2026-11-28, BES-479):
the Hub request is knowingly not made, because the icons only show which Google
service a tool action uses (section 12.9).

**Not built.** Cards for created folders, renames and moves; creating Slides;
a download of a file whose message is older than the newest 1,000 of its chat.
`tests/unit/components/Chat/GoogleFile.spec.ts`, `GoogleFilePreview.spec.ts`,
`GoogleFileHeaderAction.spec.ts`, `GoogleFileDownload.spec.ts`,
`tests/unit/utils/google-created-file.spec.ts`,
`tests/unit/utils/google-file-download.spec.ts`,
`tests/unit/server/utils/google/created-file-download.spec.ts` and
`tests/integration/api/google-created-file-download.spec.ts`,
and the Google files cases of `build-chat-context.spec.ts` and
`ContextPanel.spec.ts` cover it. Nothing here was seen in a browser; the card,
the panel header with the Download menu at 360 px and the Outputs row are NOT
VERIFIED visually, and the
`google-brand` icons were compared with Google's ZIP and its May 2026
announcement only by rendering them with sharp, not in a browser. The Sheets PNG in
Google's ZIP is rotated 180 degrees against the SVG that ships.

## 20. The setup guide on the own-client card (BES-458)

A text guide, "How to set up your own Google client", sits inside the
"Your own Google OAuth client" card (section 10.7). It is a `<details>`
element, closed by default, with the same classes, icon and chevron as the
"How to get a key" guide on the provider cards
(`app/components/Profile/Keys/Guide.vue`). It is a component of its own,
`app/components/Profile/Google/OwnClientGuide.vue`, and not a use of `Guide.vue`:
that one renders the steps of a Nuxt Content document ("What you need" block,
key button, open and analytics logic). The two share only the video:
`app/components/Profile/Keys/GuideVideoBox.vue` shows the poster until the
guide is open and near the viewport, then the player.

- **Where it shows.** At the bottom of the card, below the Delete and Save
  buttons (and below the connection controls when a client is saved), like the
  key guides on the provider cards; the buttons, input fields and badge use the
  provider key card's markup. It shows in the full card and in the reduced card
  shown with the `connectors` flag. A user who cannot manage an own client
  sees none of it. Step 7 and the 7-day note name the card's Connect button in
  the full card and the Connectors page in the reduced one.
- **What it says.** Seven steps: a project, the Gmail, Google Calendar,
  Google Drive, Google Docs and Google Sheets APIs, the consent screen (External, then an explicit choice
  between publishing the app and staying in Testing), the
  scopes, a "Web application" client with the redirect address the card shows
  (only the path `/api/v1/google/byo/callback` is written in the guide, never a
  host), saving the client id and secret (Google shows a secret once), and
  connecting. Steps 1 and 2 each tell the user to check that the console's
  project picker shows the project they created, because the console opens the
  last project used and enabling an API in the wrong project produces the "API
  is not turned on" error. Then the "Google hasn't verified this app" warning,
  the 7-day expiry for a user who stayed in Testing and what to do (connect
  again), how to continue past the warning (check that the developer email is
  the one set on the consent screen, tap Advanced, then "Go to your app name
  (unsafe)", tick the access Besidka asks for on Google's next screen and press
  Continue; Back to Safety cancels and connects nothing; test id
  `google-byo-guide-unverified-steps`), and six failures. The line under the
  video links to the public page `/guides/google-oauth-client`
  (`GOOGLE_BYO_GUIDE_PAGE_PATH`, BES-477). The other links go only to Google.
- **Personal mode first (2026-11-29).** Step 1 recommends a Personal mode
  project (links to the Personal mode console page and Google's help page);
  step 3 lists "Recommended: Personal mode" before the two External
  alternatives (`google-byo-guide-personal`, `-publish`, `-testing`), and the
  Branding list carries an Authorized domains line
  (`google-byo-guide-authorized-domain`). Section 10.3 has the finding and its
  sources.
- **Testing or Publish app (External path, agrees with section 6 step 2).** The guide does
  not leave Testing as the silent default. Step 3 gives the user two options.
  Recommended: press Publish app on the Audience page, so the status is "In
  production" and the 7-day expiry of refresh tokens ends; the app stays
  unverified, so Google still shows the "Google hasn't verified this app"
  warning, which is expected for your own client. Alternative: stay in
  Testing, add your own Google account as a test user, and connect again every
  7 days. Step 3 tells the user to name the app so the consent screen shows
  that it is theirs and for Besidka ("Your name's client for Besidka"), and,
  for an external app in production, to enter Besidka's application home page,
  privacy policy link and terms of service link
  (`data-testid="google-byo-guide-branding-links"`). Since BES-478 (pre-check
  row 1 condition 1) the guide gives these addresses from the runtime base
  URL (`useRuntimeConfig().public.baseUrl`, else the request origin, like
  `app/app.vue`), so production shows `https://besidka.com`,
  `https://besidka.com/privacy-policy` and `https://besidka.com/terms-of-use`
  and a preview shows its own host; the Terms of Use grant the license. Step 3
  also names the developer contact email that the Branding page asks for next
  to the support email. Section 6 step 2 and the guide agree: publish is the
  recommendation, the 7-day expiry is the cost of Testing.
- **How the scope list stays in sync.** The guide holds no scope strings. The
  always-asked scopes (`openid` and the email scope) are
  `GOOGLE_BYO_GUIDE_SIGN_IN_SCOPES` in `shared/utils/google-byo-guide.ts`; the
  rest comes from `getGoogleByoScopes([capability])` for each entry of
  `GOOGLE_BYO_CAPABILITIES`, the same map the start route uses.
  `tests/unit/utils/google-byo-guide.spec.ts` compares the always-asked scopes
  with `GOOGLE_CONNECTION_SCOPES.byo` (the server constant, so a change there
  fails the test) and checks that `drive.file` and `userinfo.profile` are
  absent. `tests/unit/components/Profile/Google/OwnClient.spec.ts` reads the
  scopes from the rendered guide text and compares them with the sign-in
  scopes plus `getGoogleByoScopes` of all capabilities.
- **Failures, and what was left out.** Six entries. Four are tied to text in
  the repo: the card's "Google could not be connected" (check client id, secret
  and redirect address, pointing at the next entries), the callback's
  access-denied result ("You canceled on the Google page"; the test-list check
  now applies only in Testing), the chat sentences "The Gmail API is not turned
  on" (and the Google Calendar and Google Drive forms), and `invalid_client`
  after a secret replacement (section 9.4). Two come from Google's public
  documentation (OAuth 2.0 for web server applications, and the Google Auth
  Platform Audience and Branding help). First, `redirect_uri_mismatch` is its
  own entry: a wrong redirect address fails on Google's own page, so the user
  never sees Besidka's toast. It says the redirect address sent in the
  authorization request does not match an authorized redirect URI for the OAuth
  client ID; that it must match exactly (scheme, host, path, no trailing slash)
  the address shown on the card, with one entry for each host; and that a change
  to the client can take from about 5 minutes to a few hours to apply. Second,
  "Your account is not on the test list": while the app is in Testing only
  listed test users can connect; add the account under Audience, Test users.
- **Not verified.** The console page links and the page names (Branding,
  Audience, Data access, Clients) were written from section 6 and Google's
  console layout and were not opened in a browser for this change. Nothing was
  run against a real Google project (section 10.9).
- **Video.** The guide opens with the video of the public page. The keys page
  passes the `google-oauth-client` document of the `keyGuides` collection to
  the card, so the two places cannot show different videos. Without the
  document the guide shows only the text.
- **The public guide page (BES-458).** The same seven steps, the two
  warnings and the six failures (as a FAQ) are published at
  `/guides/google-oauth-client` from
  `content/key-guides/google-oauth-client.md`. The owner lifted the route cap
  for key guides on 2026-11-28. It is a guide-only subject
  (`docs/key-guides.md`, "Guide-only subjects"): `provider` is
  `google-oauth-client`, which is not in `providerMeta`, and the closing
  button opens `/profile/keys?tab=google`. The text holds no scope string and
  names the redirect address by its path only, `/api/v1/google/byo/callback`;
  it sends the reader to the card for the access list, so the page cannot
  drift from `shared/utils/google-byo-guide.ts`. `checkedAt` is `2026-11-29`
  and the page says that the console pages are written from Google's
  documentation, because nothing was opened in a console (see "Not verified"
  above). Its sources are the two Google help pages this document already
  cites. When the card guide changes, change the page in the same PR.
- **Scroll spacer.** The guide is in a profile page, not in a chat message or
  the composer, so `docs/chat-scroll-spacer.md` does not apply to it.
- **Wrap rule.** The card is a one-column grid, so a grid item with the
  default `min-width: auto` grows to its longest unbroken string (a scope URL
  in `<code>`) and widens the whole card past a 390 px screen. The card, the
  guide, its content wrapper, the redirect address box and the capability
  fieldset carry `min-w-0`, and the guide content and every `<code>` or list
  item that can hold a scope URL or path carry `[overflow-wrap:anywhere]`
  (unlike `break-words`, it also lowers the min-content width). Keep both on
  any new string of that kind. The 390 px result was not measured in a browser
  for this change; check it on the preview.

## 21. Quotas and cost, and the audit items left as they are (BES-467)

### 21.1 Quotas and cost

Besidka pays nothing to Google for any of the Google features, and the
quotas below are counted against the Google Cloud project that owns the
OAuth client, never against a Besidka account.

- **Sheets API.** Free within its quota: 300 read requests a minute per
  project and 60 a minute per user, and Google answers 429 above them
  (section 13 maps it to `sheets_quota`; the 429 behavior itself is NOT
  VERIFIED against a real project). Besidka adds its own per-user and
  app-wide limits below Google's (`sheets-rate-limit.ts`).
- **Drive, Gmail and Calendar APIs.** Each has quotas per Google Cloud
  project (and per user inside it). The project that owns the OAuth client is
  the one limited, and billed if Google ever bills it; Google publishes no
  prices for these three APIs, so there is no cost to record and Besidka has
  no cost line for them (unlike the provider-native web search of
  `docs/web-search-cost-accounting.md`).
- **Whose project that is.** With Besidka's client (`drive.file`, the Picker)
  the quota is Besidka's own Cloud project. With the own client
  (section 10) the project is the user's, so the limits and any future
  charge sit with that user. Since BES-478 every user who has the flags can
  bring their own client.
- **When a quota is hit.** The user sees the fixed "slow down, try again in a
  minute" sentences of each service; nothing is retried in the background.

### 21.2 Audit items left as they are

The final audit of the Google phase (BES-467) left these on purpose. Each
is a known limit, not an unknown:

- **No Calendar visibility.** Besidka reads and creates events on the
  primary calendar only and cannot see what other calendars, guests or
  permissions the user has; free and busy answers for the primary calendar.
- **The hourly write cap is not exact across Workers.** The cap of 30
  writes an hour is a KV counter per clock hour, and KV has no atomic
  increment, so two Workers racing at the limit can let one extra write
  through. The claim row of a write still stops a replay.
- **A D1 restore brings back older values of `google_data_at`,
  `paid_tier_confirmed_at` and the Always allow rows.** A chat flagged in the
  restore window reads as clean again, a cleared paid-tier confirmation
  returns, and a deleted `allow` row returns. The runbook in
  `docs/d1-restore-reconciliation.md` names a step for each (the paid-tier
  confirmations are wiped, the flag is set again from the Axiom ledger, and
  step 2b resets Always allow to ask). Nothing resets them automatically.
- **The app CSP has no `connect-src`.** That predates the Google phase and
  adding one would restrict every request of the app, so none was added
  (section 12, the CSP paragraph before "Who gets it").
- **Not reviewed in depth.** The `?authuser=` link form of a Gmail thread
  (section 14) and the limits of the Sheets reader (section 13) were read
  during the audit but not tested against real accounts.
- **The Picker frame fallback** stays on the key alone when the render left
  no feature state (section 12, "Who gets it").
- **Always allow needs an active own-client connection.** `PUT
  /api/v1/google/tool-permissions` answers 409 ("Google is not connected")
  for a mode of `allow` unless the user has a `google_connections` row of the
  own client with status `active`, so a second tab cannot store a grant
  between the clear that a first connect runs and the connection it saves.
  A reconnect that replaces a different account still has the old connection
  active during that short window; the clear runs before the save and fails
  closed (`clearGoogleAlwaysAllowOrThrow`). Blocked and Needs approval need no
  connection.
- **Startup time is guarded, not proven small.** The Preview Build checks
  the Worker startup budget, and a lazy `import()` defers nothing while the
  module sits in the single Nitro chunk, so a Google module must do no heavy
  top-level work (`docs/worker-startup.md`).
- **The source-scan specs have blind spots.** The startup-imports spec checks
  a fixed list of heavy modules, does not see Nitro auto-imports and does not
  scan recursively, and the log-boundary spec is a regex scan of a fixed set
  of files, so a reviewer must still read the import graph and the log calls
  of a changed Google file.

## 22. One log entry per Google tool call, and the stored error class (BES-487)

Built 2026-11-29 after a production Calendar call failed and its cause was
lost.

### 22.1 What happened

On 2026-11-28 the first `google__calendar_list_events` call of a production
reply ended `output-error`, and the next two calls of the same reply
succeeded. Neither D1 nor Axiom said why. `messages.parts` kept only the
fixed sentence "The Google tool did not return a result.", and the wide
event kept only `attributes.googleByoTools.calendarListEvents` of the last
call, because `logger.set` deep-merges objects and so overwrote the first
call with the third.

The stored arguments gave the cause. The first call asked for
`<date>T00:00:00+01:00` to the same date one month later at
`T23:59:59+01:00`: 31 days and about 24 hours, over the 31 days and 1 hour
that `validateCalendarWindow` allows (section 15.1). The AI SDK rejected it
at input validation (the `superRefine` on the input schema), so
nothing was sent to Google, and the model retried with a window one day
shorter. It was not the fresh token, the scope, a refresh race, the time
zone or the 64 KiB cap. A model asked for "the last month" asks for that
window naturally, so the limit stays and the message now says how to fix
the call ("Start it later or end it earlier, for example start the day
after the same date last month."). No tool description or schema text
changed, so `hashGoogleTool` gives the same hashes and no stored Always
allow grant is lost.

### 22.2 The per-call log

`server/utils/google/tool-call-log.ts` builds one `GoogleToolCallLog` per
send (`planGoogleSendTools` creates it and returns it on the plan as
`callLog`). `buildGoogleSendToolCandidates` wraps the `execute` of every
Google tool of the send with it, so Drive, Gmail, Calendar and the Drive
writes are all covered. Each call appends one entry:

```ts
logger.set({ attributes: { googleToolCalls: [record] } })
```

evlog concatenates arrays in `logger.set` (`mergeInto`), so a send with three
calls has three entries. The field is under the `attributes` map field
(`docs/axiom-map-fields.md`), so it adds no schema field.

| Field | Meaning |
|---|---|
| `tool` | The tool name, such as `google__calendar_list_events` |
| `outcome` | `ok`, `invalid_input`, `call_cap`, `not_connected`, `needs_reauth`, `missing_scope`, `token_unavailable`, `http_error`, `too_large`, `timeout`, `unreachable` or `error` |
| `code` | Besidka's own failure code, for example a `CalendarFailureCode` such as `no_access` |
| `httpStatus` | Google's HTTP status, when Google answered |
| `reason` | Google's error reason, only from a fixed allowlist (`forbidden`, `insufficientPermissions`, `accessNotConfigured`, `SERVICE_DISABLED`, the rate-limit reasons and a few more); any other value is logged as `other` |
| `durationMs` | Time inside `execute` |
| `items` | The number of references a successful call returned |

No entry holds a title, an id, an address, the call's arguments, the window
or any text from Google. A call that the AI SDK rejects before `execute`
(invalid input) is recorded from the chat route's `messageMetadata` hook,
which sees every `tool-error` part, with `isInvalidToolInputError` from
`server/utils/chats/errors.ts` (the stream hands that hook the error as the
string `AI_InvalidToolInputError: ...`, not the error object).

The failure detail travels on the thrown error under a private `Symbol`
(`markGoogleToolFailure`, `readGoogleToolFailure`). Calendar marks every
failure: the token result of `getGoogleAccessToken`, Google's status and
reason from `calendar-api.ts` (`httpStatus`, `reason`, and `transport` for a
timeout or an unreachable host) and the window check. The send guard marks
the call cap. Drive and Gmail tools are not marked yet and log `error` with
their duration; marking them is a small follow-up when one of them needs a
diagnosis.

Find the calls of one chat in Axiom:

```apl
['besidka-prod']
| where ['path'] == "/api/v1/chats/<chat public id>" and method == "POST"
| project _time, calls = ['attributes']['googleToolCalls']
```

The old per-tool objects (`attributes.googleByoTools.calendarListEvents` and
the others) stay as they were.

### 22.3 The stored error class

`redactGoogleToolPartsForPersistence` still never stores the error text: it
can echo Google's words or the request. It now stores one sentence of a
closed family, chosen from the outcome the call log recorded for that
`toolCallId` (the route passes `callLog.outcomeOf` to
`persistAssistantMessageFromStream`). Examples: "The Google tool did not
return a result: the model's request was not valid, so nothing was sent to
Google.", "... Google answered 403." (only for the statuses 400, 401, 403,
404, 409, 410, 412, 413, 429, 500, 502, 503 and 504; any other status gives
"Google answered with an error."), "... Google did not answer in time.". A
write tool (`kind: 'write'` in `GOOGLE_TOOL_CATALOG`) that timed out, could
not reach Google, failed without a code or got a 5xx stores "... Google did
not confirm the change, so it may or may not have been made. Check before
trying again." instead, so a later turn does not read it as "nothing
happened" and create a duplicate. A call with no record keeps the old
generic sentence. Any `errorText` that is not `undefined`, a non-string
value included, is replaced, and an invalid-input record is kept only for a
tool name the call log wrapped, so a made-up tool name never reaches the
log. `isGooglePersistedErrorText`
knows the whole family, so the redaction stays idempotent and
`collectGoogleToolResultBodies` does not treat a stored sentence as a body to
stash.

The same change fixed a redaction bug: a key that existed with the value
`undefined` was filled in, so successful parts were stored with the error
sentence and failed parts with an empty references output. Now `errorText`
is rewritten only when it is a string and `output` only when it is defined.

The Google step in the chat shows only "failed" for a failed call and does
not show the sentence; the sentence is for diagnosis in D1 and for the model
when a paused reply resumes.

## 23. Editing a picked Google Doc in place (BES-538, BES-554)

Three tools change the original of a Google Doc the user picked. Two of them,
for a Doc the user owns and has not shared, are described first; section 23.1
describes the third, for a Doc other people can open. They run on
Besidka's client and its `drive.file` grant, so no new scope and no new
verification, or on the user's own client when that runs the picked-file
tools with Change files access (BES-651, section 24). All use the flag
`google.docs-edit`, a child of `google.drive`, open to everyone since
2026-12-25 (BES-739). Its Labs switch is on by default and works only while the
one of Google Drive is on. Each tool can also be set to Blocked on the connector
page.

- `google__docs_edit` adds changes as **suggestions**
  (`writeControl.writeMode: SUGGEST`). The model sends intents only:
  `replace` (`find`, `replaceWith`, `all`), `insert_after` (`anchor`,
  `text`) and `delete` (`find`), at most 20 per call, each quoted text
  inside one paragraph. The server reads the live document
  (`documents.get` with `includeTabsContent=true` and
  `suggestionsViewMode=SUGGESTIONS_INLINE`, at most 2 MiB), finds each
  quoted text and computes the UTF-16 ranges itself
  (`server/utils/google/docs-edit-plan.ts`). Pending suggestions, smart
  chips, images and other non-text elements are opaque: a quote never
  matches or spans them. Curly quotes, no-break spaces and dashes match
  their plain forms. A quote that is missing, appears more than once
  without `all`, or overlaps another change is refused, and the refusal
  names the change. Requests go from the end of the document to its start,
  so none moves another. The batch carries `requiredRevisionId` from the
  read; when the revision moved, the document is read and planned once
  more, and a second move refuses with `changed`. The batch is atomic.
- `google__docs_replace` is the fallback: it uploads Markdown over the Doc
  with Drive `files.update` (`uploadType=media`, `text/markdown`), and
  Drive converts it into the same Doc. Comments lose their anchors,
  suggestions and smart chips are lost, and the old content stays in the
  version history. The tool description tells the model to use it only
  when the change cannot be written as quoted edits and to say what it
  loses first; the card lists the losses and the full new content. The
  content follows the rule of a created Doc (`findMarkdownDocumentRefusal`):
  no image, no HTML and only http, https and mailto links. The input schema,
  the card and the run share it.

Before every write of these two, a live `files.get` check refuses anything that is not
a Google Doc, not `ownedByMe: true`, not `shared: false`, on a shared drive,
trashed or without `capabilities.canEdit`. Only an explicit value passes.
The Drive id comes from the user's picked `files` row (`external_source =
'google'`), never from the model. The model should pass the Besidka file
id, but a Google Drive id is accepted too when one of the user's picked
Google rows holds it; a read or a refresh adds another copy of the same
Drive file, so the newest row is used (BES-586: models copy the id from the
link).

Failures (BES-586). Every failure carries Besidka's code and the step that
stopped it (`target`, `token`, `drive_check`, `docs_read`, `plan`,
`write`), plus Google's HTTP status and reason when Google answered. Only a
5xx or unknown failure on the `write` step is stored as "may or may not have
been made" (`http_error`); every other failure is outcome `refused`, and the
stored sentence is the fixed text for its code
(`server/utils/google/docs-edit-messages.ts`), so the user and the model see
why nothing changed. A 403 whose reason is `SERVICE_DISABLED` or
`accessNotConfigured` is `api_disabled`: the Google Docs API is not enabled
in the Cloud project. Any other 403 from Google is `google_refused`, and
`no_edit_access` now means only that Drive reported `capabilities.canEdit`
false. The Docs API reports its reason in `error.details[]`
(`google.rpc.ErrorInfo`), Drive in `error.errors[0].reason`
(`readGoogleErrorReason`). The wide event gets
`attributes.googleDocsEdit.{outcome, step, httpStatus, reason}`.
A timeout or network failure before the write (`drive_check`, `docs_read`)
is the refusal `unavailable`, since nothing was written. Drive's
`dailyLimitExceeded` and `quotaExceeded` count as `rate_limited`.
A refused change keeps its number in the stored sentence ("Change 2: ...").

Models see an attached Doc as Markdown and quote `# Section A` where the Doc
text is `Section A`. When a quote is not found as written, the planner tries
it once more without a leading Markdown heading or list marker (`#` to
`######`, `-`, `*`, `+`, `1.`), matching only at the start of a paragraph;
a marked `replaceWith` loses the same kind of marker. For
`google__docs_replace`, `separateMarkdownBlocks` puts a blank line around
headings and tables and after a list before a paragraph (outside fenced
code), because Drive's converter otherwise merges a following paragraph or
table into the last list item (lazy continuation).

Both are writes (`isGoogleWriteToolName`). On Besidka's client they ask
every time (pre-check row 14). Since BES-651 they have `ownClientScopes`, so
on the user's own client the user can set them to Always allow (section
24). Neither returns document text
(`returnsGoogleContent: false`). The approval card
(`app/components/Chat/Reasoning/DocsChange.vue`) shows each change as old
and new text, or the full new content with the loss list.

`docs.googleapis.com` is in `GOOGLE_FETCH_HOSTS`. The Drive write boundary
test lists `server/utils/google/docs-edit.ts` as the one other module that
sends `PATCH` to Google and uploads to `/upload/drive`.

What is stored: the approved input of either tool stays in
`messages.parts` like any tool input, as for `gmail_create_draft`. For
`docs_edit` that is the quoted text of each change (verbatim from the
document) and the new text; for `docs_replace` the full new content. The
result holds only references (Drive id, cleaned name, link) and a count.

Checked on a real account on previews: Docs on 2026-12-11, Sheets on
2026-12-23.

### 23.1 Suggestions in a shared Doc (BES-554)

`google__docs_suggest_shared` adds suggestions to a picked Google Doc that is
shared, belongs to someone else or is on a shared drive. It takes the same
input as `google__docs_edit` and runs the same code (`editGoogleDoc` with
`access: 'shared'`), with the same flag, catalog scopes and failure texts.

**Why a tool of its own.** Other people see a suggestion as soon as the call
runs. One tool for both would silently extend an Always allow the user gave
for their own Docs. So the shared tool has `asksOnEveryClient` in the catalog:
it asks every time with Allow once only, on Besidka's client and on the user's
own, and a stored "allow" reads as asking. `google__docs_edit` still refuses a
shared Doc and names the other tool.

**What it accepts** (`checkSuggestTarget` in `edit-target.ts`): a Google Doc,
not in the trash, with `capabilities.canEdit` or `capabilities.canComment`
true. Only an explicit true passes; view-only access is `no_suggest_access`.
An own Doc that is not shared passes too. There is no replace and no direct
change for a shared Doc, and Google Sheets has no suggestions, so a shared
Sheet stays refused.

**The card** says that other people will see the suggestions, with the user's
name, and that Google may email the owner. New text (for all Docs tools) with
an invisible or direction-changing character is refused by the input schema,
so no card appears and the model gets the reason. The check is
`findHiddenCharacters`, the one of the skills: every format and default
ignorable character (Unicode tags, variation selectors, fillers) and the blank
braille pattern, but not the parts of a normal emoji. A quoted old text may
hold some of them, because it comes from the document and is not written.

**Revision guard.** `documents.get` gives a `revisionId` only to a user with
edit access. For a commenter the batch has no `requiredRevisionId`: it goes
right after the read, and an edit someone makes in that moment can move a
suggestion. The owner sees it as a suggestion and can reject it. A missing
revision id for an editor is `unreadable`.

**Suggestions not saved.** Google can answer 200 with `commentUpdateState:
ALL_FAILED_UNKNOWN_REASON`. All Docs suggestions treat that as a write that
could not be confirmed, never as done.

**Checked in Google's documents on 2026-12-26.**

- Commenters and editors can suggest edits, and "the owner of the file will
  get an email about your suggestions"
  (https://support.google.com/docs/answer/6033474).
- The API reference of `writeMode: SUGGEST` names neither the role it needs
  nor notifications. So the comment-only path rests on the help page and on
  `canComment`. If Google refuses it, the batch is atomic, nothing is written
  and the user sees `google_refused`.
- Checked on a preview the same day, on the user's own client: in a Doc shared
  by link the call added both suggestions under the account's name, left the
  text as it was, and `google__docs_edit` refused the same Doc.
- **Not checked live:** a call with comment-only access, and whether an API
  suggestion sends that email. Both need a second Google account. The card and
  the Privacy Policy say "may email".

## 24. Editing a picked Google Sheet in place (BES-651)

`google__sheets_edit` changes cells and number formats in the original of a
Google Sheet the user picked. It uses the flag `google.docs-edit` ("Edit
Google Docs and Sheets in place"), the live Drive check and the token code of
section 23 (`server/utils/google/edit-target.ts`, shared by both), and the
Google Sheets API.

**Why.** On 2026-12-23 a user asked for a fix in a spreadsheet, and the only
tools were "make a file" and "save a new copy", so the chat ended with five
copies and no fix (BES-650).

**What the model sends.** At most 100 changes, 48 KiB in all:

- `set_cell`: `tab`, `cell` (A1), `before` and `after`. `before` is what the
  cell holds now. It is shown on the card, and the server compares it with
  the live cell.
- `set_format`: `tab`, `range` (`D2:D70`, `D2:D`, `D:D`) and `format`, a
  number format pattern, or `General` to remove the format.

It cannot add rows, columns or tabs, and cannot change other styles.

**How a call runs** (`server/utils/google/sheets-edit.ts`): the Drive check,
the tab names and sizes, the live value of each cell to change
(`spreadsheets.getByDataFilter`, so a tab name never goes into a range
string), the comparison, then one `batchUpdate`, which Google applies as a
whole or not at all. One change that does not fit stops the call, and the
refusal names its number.

- A typed value matches as it was typed, as it is shown, or in the form
  `google__drive_read_file` gives (`2026-12-23`, `09:00:00`, `30:15:00`),
  compared as a number. A formula matches only its own text, so a card that
  replaces a formula always shows it. A cell that another formula fills is
  refused. A cell that the answer left out is unknown, never empty. An empty
  `before` matches only an empty cell: a value that does not show (`;;;`,
  invisible characters) is `hidden_value`.
- `after` becomes a number only when the code can read it exactly for the
  number format of the cell, or for the format the same call sets there: a
  number with a dot, `50%`, an ISO date, a time or a duration. Text that was
  probably meant as one (`5,50`, `$1,300.00`, `10.12.2025`, a bare `50` in a
  percent cell) is refused with `unclear_value`, because a sheet stores it as
  text and every sum then skips the cell. The same refusal covers a number the
  user would read differently on the card: in a cell that shows 1200 as
  `1.200` a new `1.300` would be written as 1.3, so the shown text is compared
  with the number of the cell to find its decimal mark (`shownDecimalMark`),
  and where the cell does not tell (`5`, an empty cell) the locale of the
  spreadsheet decides (`groupsWithDots`). `1.3` and `1.3000` are always clear.
  Text without digits (`n/a`) is
  text, and the format `@` in the same call keeps anything as text.
- A request the call would refuse (the same value twice, a formula that is not
  allowed) fails the input schema, so it goes back to the model and no
  approval card appears.
- Drive shows the new `modifiedTime` of an edited file only minutes later (2
  to 4 on the preview, 2026-12-23), and a copy is reused while that time is
  the same. So each write of the three edit tools clears
  `external_modified_at` on the user's copies of that file (`runEditWrite` in
  `edit-target.ts`), also when the answer is unknown, and the next read
  exports the file again.
- `google__drive_read_file` takes the Drive id of a picked file for a first
  page, like the edit tools, because models copy it from a link. It is looked
  up in the user's own `files` rows. Later pages need the Besidka id the first
  answer gave, so all pages come from one copy.
- The Sheets API has no revision guard like the one of Docs. A change someone
  makes between the read and the write is not detected; the window is well
  under a second, the Sheet is not shared, and the version history keeps both.

**Formulas.** A sheet runs a formula on its own, so a written `IMPORTXML`,
`IMPORTDATA` or `IMAGE` could send cell values to any address. `after` may
call only the functions of an allowlist (`isAllowedSheetsFormula` in
`shared/utils/google-sheets-edit.ts`). Quoted texts and tab names are removed
in one pass from the left, so a quote inside the other kind of quote cannot
hide a call. A comment, an invisible character or a bracket after anything
but a function name or an operator is refused. `HYPERLINK`, `INDIRECT`, `LAMBDA`, named functions and scripts
are refused. Only a text that starts with `=` becomes a formula: values are
sent as typed values, never as `USER_ENTERED` text.

**Always allow (decided by the owner on 2026-12-23).** Three edit tools
(`google__docs_edit`, `google__docs_replace`, `google__sheets_edit`) take
Always allow only while the user's own client runs them, which needs Change
files access there. The fourth, `google__docs_suggest_shared`, never takes it
(section 23.1). On Besidka's client, which goes through Google's app
review, they ask every time. The limits of section 17 hold (10 writes a
message, 30 an hour, the mark in the chat, cleared when the connection ends).
An always-allowed call still runs every check above.

**API off.** `SERVICE_DISABLED` is `api_disabled` on Besidka's client and
`api_disabled_own` on the user's own one, and only the second tells the user
to turn the API on, with the link. The setup guide lists both APIs.

**What is stored.** The approved input stays in `messages.parts`, as in
section 23. The result holds the Drive id, the cleaned name, the link and two
counts. The wide event gets
`attributes.googleSheetsEdit.{changes, outcome, step, httpStatus, reason}`.
