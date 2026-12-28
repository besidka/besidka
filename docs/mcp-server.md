# MCP server

`/mcp` is one MCP server (Streamable HTTP, stateless on Workers, built with
`@nuxtjs/mcp-toolkit`) with two kinds of tools on the same route:

- **Public tools** (product facts: models, providers, key guides, public
  pages). They work without a token, read only public content and never
  touch user data.
- **Private tools** (the signed-in user's chats, projects, files, memory and
  settings, artifacts: 60 tools that cover what the web UI does except
  chatting, plus the three admin-only feature access tools, see
  [What MCP does not do (and why)](#what-mcp-does-not-do-and-why)). They
  need an OAuth access token issued by Besidka's own authorization server
  (Better Auth `@better-auth/mcp`, see `server/utils/auth.ts`).

How agents find the server (MCP Server Card, API catalog, `llms.txt`) is in
`docs/agent-readiness.md`. The planned documentation app will have its own
MCP server at `/docs/mcp`; this one does not serve documentation content.

## Mixed (lazy) authentication

The server follows the lazy-authentication pattern Claude documents for
connectors: a client connects anonymously and authenticates only when it
first calls a tool that needs it.

- `initialize`, `tools/list`, `ping` and every public tool work without a
  token. `tools/list` lists **every** tool, private ones included, so a client
  can show them before the user signs in. Do not use the toolkit's per-tool
  `enabled` guard on private tools: it hides them from anonymous listings.
- A `tools/call` of a private tool without a token gets **HTTP 401** before
  the MCP SDK runs, with
  `WWW-Authenticate: Bearer scope="<every scope in MCP_OAUTH_SCOPES>", resource_metadata="<site>/.well-known/oauth-protected-resource/mcp"`.
  The scope list is the same whichever tool was called (see "Why both
  challenges name every permission" below). The client reads the
  protected-resource metadata, runs OAuth (dynamic client registration, PKCE,
  `/oauth/consent`) and retries with the token.
  The root `/.well-known/oauth-protected-resource` describes the origin, the
  `/mcp` one describes the MCP resource, and the 401 `resource_metadata`
  points at the `/mcp` one.
- A valid token that lacks the tool's scope gets **HTTP 403** with
  `WWW-Authenticate: Bearer error="insufficient_scope", scope="<granted + every scope in MCP_RESOURCE_SCOPES>", resource_metadata="...", error_description="..."`
  (RFC 6750 section 3.1), so one approval can add every permission the user
  wants (see "Why both challenges name every permission"
  below).
  `error_description` and the JSON-RPC message name only the missing scope(s).
- An `Authorization: Bearer` header with an invalid or expired token, or a
  malformed one (`Bearer` with no token), gets **HTTP 401** with
  `error="invalid_token"` (and the full scope list) on any request, public
  tools included, so the client refreshes instead of silently falling back to anonymous. An
  `Authorization` header with **any other scheme** (`Basic`, `DPoP`) is
  ignored and the request is treated as anonymous: a gateway or proxy that
  adds its own credentials must not break the public tools. The scheme
  match is `hasBearerScheme` in `server/utils/mcp/auth.ts`.
- If the key set or the user lookup fails (D1 down), the answer is **503**,
  not 401, so a database outage does not send every client through OAuth
  again.

Why one route and not a second `/mcp/private` server: clients add one
connector URL, the public tools keep working for anonymous agents and
crawlers, and the resource identifier the tokens are bound to
(`${siteUrl}/mcp`, the `resource` option of `mcp()` in `auth.ts`) stays the
one the Server Card advertises.

All of this happens in `server/middleware/01.mcp-request-guard.ts`, which
already parsed the JSON-RPC body. The guard puts the verified identity on
`event.context.mcpAuth` (`{ userId, clientId, scopes }`, typed in
`server/types/h3-context.d.ts`). Each private tool checks it again through
`withMcpPrivateTool` (`server/utils/mcp/private-tool.ts`), so a request that
somehow reached the SDK without the guard's check still gets a tool error,
never data.

### Scopes

`shared/utils/mcp-oauth-scopes.ts` defines the scopes; the tool map is
`MCP_PRIVATE_TOOL_SCOPES` in `server/utils/mcp/tool-scopes.ts`.

| Scope | Tools |
| --- | --- |
| `chats:read` | `list_chats`, `get_chat`, `list_shared_chats`, `get_debug_info`, `get_chat_cost`, `get_usage_stats`, `list_research_jobs`, `get_research_job` |
| `chats:write` | `update_chat`, `move_chats_to_project`, `revoke_chat_shares`, `branch_chat`, `cancel_research_job` |
| `projects:read` | `list_projects`, `get_project`, `read_project_knowledge_item` |
| `projects:write` | `create_project`, `update_project_instructions`, `add_project_note`, `add_project_text`, `update_project`, `update_project_knowledge_item` |
| `memory:read` | `list_memory` |
| `memory:write` | `add_memory`, `update_memory` |
| `files:read` | `list_files`, `read_file` |
| `files:write` | `create_file`, `create_document`, `rename_file` |
| `settings:read` | `get_settings`, `list_my_features` |
| `settings:write` | `update_settings`, `set_profile_photo` (5.9.0) |
| `artifacts:read` | `list_artifacts`, `get_artifact`, `list_artifact_shares` |
| `artifacts:write` | `create_artifact`, `update_artifact`, `revoke_artifact_shares` |
| `artifacts:share` | `share_artifact` (publishes, see exclusion 2) |
| `connectors:read` | `list_connectors`, `get_connector`, `list_google_connections` (5.5.0) |
| `connectors:write` | `add_connector` (created switched off), `update_connector_tools` (only reduces), `delete_connectors` (destructive; the one delete that is not under `data:delete`), `disconnect_google` (5.5.0, destructive) |
| `skills:read` | `list_skills`, `get_skill` |
| `skills:write` | `create_skill`, `update_skill`, `rename_skill` (a new skill, a rename and a new command leave the skill off with status `needs-review`; changed files wait as a pending version and the skill keeps its state; none can enable a skill), `delete_skills` (destructive; the second delete that is not under `data:delete`), `set_project_skills` (5.1.0, replaces the skills pinned to a project; destructive because omitted pins are removed; never changes a skill) |
| `data:delete` | `delete_chats`, `delete_chat_message`, `delete_project`, `delete_project_knowledge_items`, `delete_files`, `delete_connector_images` (5.2.0), `delete_memory`, `reset_memory`, `delete_artifacts`, `delete_profile_photo` (5.9.0) |
| `feedback:write` | `send_feedback` (6.0.0, text and stars only, see [Feedback](#feedback-600)) |
| `admin:features` | `list_feature_flags`, `list_feature_access`, `set_feature_access` (admins only, see below) |

The first per-user surface had 32 tools (the artifact tools and
`create_document` came later, see below): the original thirteen plus 19 added for
UI parity (six new scopes: `files:read`, `settings:read`, `chats:write`,
`files:write`, `settings:write` and `data:delete`, and more tools behind
`projects:write` and `memory:write`). Write scopes are off by
default on the consent page and each is ticked separately. A new scope has to be added in three places that stay in
step: `shared/utils/mcp-oauth-scopes.ts`, the map above, and the consent
labels in `app/components/OAuth/ScopeLabel.vue`.

#### Planned scopes (Agentic capabilities)

`admin:features` shipped in 2.0.0 and the artifacts scopes in 3.0.0 (see
[The artifacts scopes](#the-artifacts-scopes)); their rows below are kept for
the design record, the connectors rows shipped in 4.0.0 (see
[The connectors scopes](#the-connectors-scopes)) and the skills rows in 5.0.0
(see [The skills scopes](#the-skills-scopes)).
Each is a new scope, so each ships with a major version bump
(consent is stored by scope name). The rule from `docs/mcp-marketplaces.md`,
"When to publish again": a new SCOPE is a major bump; a new tool under an
existing scope is a minor bump, and it reaches existing grants without a new
consent screen, which is why the scope's label in
`app/components/OAuth/ScopeLabel.vue` and its phrase in
`server/utils/account/security-emails.ts` must be updated in the same change
(`disconnect_google` under `connectors:write`, 5.5.0, is the precedent). The
design is in `docs/agentic-capabilities-roadmap.md`.

| Scope | Class | Planned tools | Ticket |
| --- | --- | --- | --- |
| `admin:features` | write, admins only (hidden on the consent page and stripped on the server for non-admins) | `list_feature_flags`, `list_feature_access`, `set_feature_access` (one user at a time, never the rule) | P0-8 |
| `artifacts:read` | read, built in 3.0.0 | `list_artifacts`, `get_artifact`, `list_artifact_shares` | A-8 |
| `artifacts:write` | write, built in 3.0.0 | `create_artifact`, `update_artifact`, `revoke_artifact_shares` | A-8 |
| `artifacts:share` | write, publishes, built in 3.0.0 | `share_artifact` (see exclusion 2) | A-8 |
| `connectors:read` | read, built in 4.0.0 | `list_connectors`, `get_connector` | C-9 |
| `connectors:write` | write, built in 4.0.0 | `add_connector` (created disabled), `update_connector_tools`, `delete_connectors` (destructive) | C-9 |
| `skills:read` | read, built in 5.0.0 | `list_skills`, `get_skill` | S-6 |
| `skills:write` | write, built in 5.0.0 | `create_skill`, `rename_skill` (both leave the skill disabled), `update_skill` (a pending version the user accepts, in Besidka or in a question the app shows), `delete_skills` (destructive), `set_project_skills` (5.1.0) | S-6, S-15 |
| `feedback:write` | write, built in 6.0.0 | `send_feedback` | BES-603 |

`list_my_features` (P0-8) goes under the existing `settings:read`, because
it only reads the caller's own state. Deletes of the new artifact and skill
resources go under the existing `data:delete`; `delete_connectors` is the
exception and sits under `connectors:write` with `destructiveHint`. New
scopes are used instead of reusing
`chats:read` or `files:write`, so that an existing grant never silently
extends to artifacts, connectors or skills.

`openid`, `profile`, `email` and `offline_access` are identity scopes of the
authorization server; no tool needs them. Every tool needs exactly one
resource scope. A unit test (`tool-scopes.spec.ts`) fails when a tool file
and the map disagree, or when the annotations do not match: reads set
`readOnlyHint: true`, writes `readOnlyHint: false`, and `destructiveHint:
true` is set exactly on the tools that overwrite or remove data with no
history (the `DESTRUCTIVE_TOOLS` list in the spec): `delete_memory`,
`update_memory`, `update_project_instructions`, `update_chat`,
`delete_chats`, `delete_chat_message`, `revoke_chat_shares`,
`update_project`, `delete_project`, `update_project_knowledge_item`,
`delete_project_knowledge_items`, `rename_file`, `delete_files`,
`reset_memory`, `update_settings`, `set_feature_access`,
`revoke_artifact_shares`, `delete_artifacts`, `delete_connectors`,
`disconnect_google`, `update_skill` and `delete_skills`.
`update_artifact` is not on the list because every earlier version is kept.
`update_connector_tools` is not either: it only reduces what a connector may
do and removes no user content. `update_skill` is on the list because it
stages a replacement of the skill's files; `rename_skill`
is not, because it writes a new version and keeps the old ones.

Since 6.10.0 the descriptions of `get_project` and `update_project` say that the memory of a shared project is the user's own notes there; the memory that the project shares has no tool (BES-824). MCP clients work in the personal space only, so they do not reach a shared project: what this list says about shared projects is for the Besidka tools in a chat of an organization, which use the same code. No tool or scope was added. Since 6.9.0 the project knowledge tools also work in a shared project: everybody in it reads the files and notes, people who can edit change them, and `update_project` takes the knowledge mode from them too (BES-823); no tool or scope was added. Since 6.8.0 the project tools also work with projects that a colleague shared in the organization: `list_projects` lists them, `get_project` returns `role` and `instructionsVersion`, and `update_project_instructions` takes an optional `instructionsVersion`, which a shared project requires (BES-818); no tool or scope was added. Since 6.7.0 `delete_artifacts` takes an optional `version` that deletes one version of one artifact (BES-581); no tool or scope was added. Since 6.6.0 `create_document` accepts 2 to 4 images side by side, as an `imageRow` block or as `images` on an image slide (BES-578); no tool or scope was added. Since 6.4.0 the surface has 70 private tools: `list_research_jobs` and `get_research_job` (under `chats:read`) and `cancel_research_job` (under `chats:write`, destructive, `confirm: true`) show and cancel deep research jobs, see [Research jobs](#research-jobs-640) (BES-279). All reuse existing scopes. Since 6.3.1 `delete_skills` always deletes the skill in Besidka and lists in `providerCopyFailed` the deleted skills whose copy may still be in the user's Anthropic workspace (BES-445), and `list_google_connections` calls the `byo` mode "your own Google client" (BES-516); no tool, input or scope changed. Since 6.3.0 `get_skill` and `update_skill` take the exact name of a skill in `id` too, and the `kind` input of `list_skills` says what it leaves out (BES-661); no tool or scope was added. Since 6.2.0 the server also answers MCP specification 2026-07-28 (see [Transport](#transport)), and `update_skill` asks the user in the app itself whether to use the new version, when the app can show a question (see [Questions to the user](#questions-to-the-user)) (BES-659); no tool, input or scope changed. Since 6.1.0 `update_skill` and `import_skill` with `asUpdateOf` leave the skill on or off as it was while the update waits for the user, `update_skill` returns `accepted`, and `reviewUrl` opens the update itself (`&review=1`) (BES-656); no tool, input or scope changed. Since 6.0.1 the `update_settings` description says `voiceInput.model: null` clears the voice model choice instead of meaning Automatic, which was removed (BES-629); no tool, input or scope changed. Since 6.0.0 the surface has 67 private tools: `send_feedback` under the new `feedback:write` scope sends feedback and an optional 1 to 5 star rating to the owner, see [Feedback](#feedback-600) (BES-603). A new scope, so a major bump. Since 5.10.0 `get_settings` returns a `voiceInput` block (the voice input model, language and hold-Space switch, plus the available voice models) and `update_settings` takes an optional `voiceInput` patch with the same three fields; `get_chat_cost` reports the voice input cost per transcription model. No tool transcribes, because MCP never spends the user's keys, and the voice notice acknowledgements cannot be set (BES-23, `docs/chats/voice-input.md`); no tool or scope was added. Since 5.9.0 the surface had 66 private tools: `set_profile_photo` (under `settings:write`, an owned image by `fileId` or base64 bytes, no crop) and `delete_profile_photo` (under `data:delete`, `confirm: true`) set and delete the profile photo, with the same size, type, storage and rate checks as the profile dialog; see `docs/profile-photo.md` (BES-590). Both reuse existing scopes. Since 5.8.0 the surface had 64 private tools: `import_skill` (under `skills:write`) imports a skill from a GitHub link or a base64 `.zip`/`.skill` archive, and `create_skill` and `update_skill` take an optional `command` (`update_skill` accepts a command alone, `baseVersion` is needed only with `changes`); see `docs/skills.md`, section 11, "Commands, imports and chats" (BES-520). The skill tools except `set_project_skills` are also offered in chats as Besidka tools. Since 5.7.0 `update_settings` takes three optional inputs, `imageUploadFormat` (`webp`, `png`, `jpeg` or `original`), `imageUploadMaxWidth` (800, 1600 or 2400) and `imageUploadQuality` (10 to 100), and `get_settings` returns them (null when unset) plus a read-only `plan` block in `storage` (BES-525); no tool or scope was added. Since 5.5.1 the `create_document` description and its image error say WebP files are accepted and converted at render time (BES-525); no tool, input or scope changed. Since 5.5.0 the surface has 63 private tools: `list_google_connections` (under `connectors:read`) and `disconnect_google` (under `connectors:write`, destructive) are the additions, see [Google connections](#google-connections-550). Both reuse existing scopes, so an app already approved for `connectors:read` or `connectors:write` gets them without a new consent screen. Since 5.4.1 the descriptions of `get_chat`, `list_chats`, `list_files`, `read_file`, `list_artifacts` and `get_artifact` say which Google content they leave out (`docs/google.md`, section 5.3); no tool, input or scope changed. Since 5.4.0 the surface has 61 private tools: `get_chat_cost` and `get_usage_stats` (the cost of one chat by model, and the user's usage stats for 7 days, 30 days or all time; see `docs/besidka-tools.md`, "Chat cost and usage stats") are the additions, under the existing `chats:read` scope; the counts of projects, artifacts, skills and connectors in `get_usage_stats` need the matching read scope too. Since 5.3.0 the surface had 59 private tools: `get_debug_info` (support and developer debug info, see `docs/besidka-tools.md`, "Debug info") is the only addition, under the existing `chats:read` scope. Since 5.2.0 the surface had 58 private tools: `delete_connector_images` (C-15) deletes every image connectors returned in chats, under the existing `data:delete` scope with `confirm: true`; those images are in no file list, so `list_files` does not show them. Since 5.1.0 the surface had 57 private tools (`set_project_skills`, S-15, is the only addition, with no new scope). Since 5.0.0 it had 56 private tools: six skill tools under the new
`skills:read` and `skills:write` scopes were added to the
50 of 4.0.0 (see [The skills scopes](#the-skills-scopes)).

Since 4.0.0 the surface had 50 private tools: five connector tools under the
new `connectors:read` and `connectors:write` scopes were added to the 45 of
3.x (see [The connectors scopes](#the-connectors-scopes)).

Since 3.0.0 the surface has 44 private tools (eight artifact tools under
`artifacts:read`, `artifacts:write`, `artifacts:share` and `data:delete`).

Since 3.0.0 the surface has 44 private tools (2.0.0 had 36; 3.0.0 adds
the eight artifact tools). 2.0.0 added `list_my_features` under
`settings:read`, and three admin tools under the new `admin:features` scope.
The two admin list tools are reads under a write-class scope:
`isMcpWriteTool` excludes them (`READ_TOOLS_UNDER_WRITE_SCOPES` in
`tool-scopes.ts`), so they carry `readOnlyHint: true` and count against the
read limit, while the scope itself stays unticked by default.

#### The skills scopes

`skills:read` and `skills:write` shipped in 5.0.0 (ticket S-6, BES-292, design
in `docs/skills.md`, section 11). 4.0.0 went to connectors (C-9), so skills is
the next major. They are new scopes because consent is stored by scope name:
a skill tool under `files:write` or `projects:write` would have reached every
client already approved for it. `skills:write` is a write scope, so it is
unticked by default and shown with the warning style. The name `skills:share`
stays reserved in the docs only: no tool uses it, so S-6 does not register it
(a consent line that grants nothing confuses users).

- **Where they are registered:** `shared/utils/mcp-oauth-scopes.ts`,
  `MCP_PRIVATE_TOOL_SCOPES`, `app/components/OAuth/ScopeLabel.vue` (labels
  "See your skills and their full text" and "Add, change and delete skills.
  New skills are saved switched off, and changes wait for your
  confirmation"), the write warning in
  `ScopePicker.vue`, the scope phrases of the security emails, and `MCP_SERVER_VERSION` 5.0.0 (5.1.0 with `set_project_skills`) in the four version
  files. The Privacy Policy lists both permissions and names the skills exception
  to "Delete your data"; its revision hash was updated without a change of
  classification or notice.
- **Nothing here enables a skill.** `create_skill` saves the skill disabled
  with status `needs-review` (`created_via` `mcp`, `source_kind` `mcp`, the
  OAuth client id on the skill and its version, license class from the
  classifier and never `authored`). `update_skill` writes a persisted pending
  version (origin `mcp`); the skill keeps its state and its current version
  until the user accepts the update in the app (BES-656). When it, or
  `import_skill` with `asUpdateOf`, takes the place of an update that still
  waited, the message says so and `replacedPendingVersion` has its number
  (BES-665). `rename_skill` writes a
  `rename` version with the disable in the same guarded batch
  (`writeSkillVersion` takes a `skillSetExtra`), so a renamed skill is never
  briefly enabled. There is no tool that sets `enabled`, the mode or
  `allowScripts`, and none imports from a URL.
- **The same checks as the app.** Files are text only (`validateSkillEditPath`,
  case-insensitive duplicates, NUL and other control characters refused), the
  create path runs `analyzeSkillFiles` (frontmatter, the license classifier
  with `restricted` refused, the content scanner), and the update path reuses
  `applySkillChanges`, `prepareSkillVersion` and `computeFindingCounts` of the
  in-app save. `LICENSE` and `NOTICE` at the root are protected whatever the
  license class, `SKILL.md` cannot be deleted or renamed, and `update_skill`
  refuses a changed `name` with "Use rename_skill". Storage goes through the
  shared allowance (413 `Storage is full`) and the 50-skill cap.
- **Caps:** at most 50 files per request, 200,000 characters per file, 400 KiB
  of content in all (the authenticated body cap is 512 KiB), 50 changes per
  update, 20 ids per `delete_skills`, 30 skill writes (create, update and
  rename together) an hour per user, in `enforceMcpSkillWriteLimit` (a KV
  counter that fails closed with 429). The budget is taken only when a call
  has passed its checks and is about to write, so an invalid, stale or
  refused call costs nothing. `delete_skills` has an hourly cap of 20 of its
  own (`MCP_PRIVATE_DELETE_SKILLS_RATE_LIMIT`, like connectors), on top of
  the write limit, and `list_skills` and `get_skill` share a loose cap of
  600 reads an hour (`enforceMcpSkillReadLimit`) on top of the per-minute
  limit of every tool.
- **The feature gate is in the handler.** `assertMcpSkillsAvailable` checks
  the `skills` flag and answers a generic 404 ("Skills are not available for
  this account.") before any id is read, like connectors.
- **Findings carry no text.** Outputs list `type`, `rule`, `severity`, `path`
  and `line` of each finding (at most 100, with `findingsTotal`), never a
  snippet. A write tool returns `reviewUrl` (`/chats/skills?skill=<id>`, with
  `&review=1` for a pending update, which opens the diff with one Accept
  button), and its description says what the user has to do there.
- **Review in the app.** A skill the user switches on while it is
  `needs-review` and has no pending update becomes `ready`
  (`updateSkillSettings`). When its license class is `none` or `custom` the
  user must tick the license box first (`licenseAcknowledged` on
  `PATCH /api/v1/skills/[id]`, enforced on the server, with the warning in
  the confirmation dialog), the same as an import. `update_skill` is refused
  for a skill that is `needs-review` with no pending update, because the user
  has not reviewed it yet. Accepting a pending update makes it `ready` and
  leaves it on or off as it was; rejecting changes neither. After an accepted MCP update `source_kind` is `mcp`, so the memory write
  lock applies to the text like any other third-party skill.
- **Deviations from the section 11 table.** The command and the mode are
  settings the user makes in the app (K10, K16), so `create_skill` has no
  `slashCommand` and no `modelInvocable` input: a skill it saves has no
  command and is not model-invocable, whatever its frontmatter says (only the
  argument hint can come from frontmatter or the `argumentHint` input).
  `rename_skill` leaves the command alone; its output warns that `/<old
  name>` no longer works as the skill's name and, when a command is set, that
  the command is unchanged. `list_skills` returns `command` next to
  `slashCommand`. `delete_skills` sits under `skills:write` and not
  `data:delete`, like `delete_connectors` (destructive, `confirm: true`, its
  own hourly cap), and does not delete provider copies, because S-5 is not
  built. `rename_skill` is refused while an update waits for review.
- **Text from outside is cleaned.** A skill description loses control, bidi,
  format and tag characters when `SKILL.md` is parsed
  (`stripUnsafeSkillCharacters`), and `list_skills` and `get_skill` return
  descriptions and hints through `sanitizeConnectorText` as well.
- **No tool is in the chat.** All six registry entries are `chat: { excluded }`:
  a skill is a persistent instruction source, so a chat must not read or write
  the skills that steer it.
- **Another user's skill is a 404.** Every read and write checks the owner in
  D1 first (`loadOwnedSkill`), the same message for an unknown id and for
  another user's, and `delete_skills` reports both as `notFound`.
- **Existing connections do not gain the scopes.** An app approved before
  5.0.0 gets them only when the user approves again and ticks them.

#### The connectors scopes

`connectors:read` and `connectors:write` shipped in 4.0.0 (ticket C-9, design
in `docs/connectors.md`, section 11). They are new scopes because consent is
stored by scope name: a connector tool under `settings:write` would have
reached every client already approved for it. `connectors:write` is a write
scope, so it is unticked by default and shown with the warning style.

- **Where they are registered:** `shared/utils/mcp-oauth-scopes.ts`,
  `MCP_PRIVATE_TOOL_SCOPES`, `app/components/OAuth/ScopeLabel.vue` (labels
  "See your connectors: names and addresses, never their keys" and "Add,
  change and delete connectors, and disconnect Google. New ones start
  switched off; you switch them on in Besidka" (the Google part since
  5.5.0)), the write warning in `ScopePicker.vue`, the
  scope phrases of the security emails, and `MCP_SERVER_VERSION` 4.0.0 in the
  four version files. The Privacy Policy lists the permissions ("What a
  connected app can reach"), so it gained two bullets and one sentence and its
  revision hash was updated, without a change of classification or notice (the
  wording about connectors as recipients is C-10's, and notices are the
  owner's decision).
- **`delete_connectors` is on `connectors:write`, not `data:delete`**
  (pre-check C-12 question 11, `docs/connectors.md` decision 11, and the
  coordinator decision on BES-256). Deleting a connector removes credentials
  and settings, not user content, and it reduces exposure like
  `revoke_chat_shares`. It carries `destructiveHint: true`, is in
  `DESTRUCTIVE_TOOLS`, needs `confirm: true` and up to 20 ids, and counts
  against the write limit (30 a minute) and a delete cap of its own, 20 an
  hour (`MCP_PRIVATE_DELETE_CONNECTORS_RATE_LIMIT`), separate from the 20 an
  hour bucket of the `data:delete` scope. Its registry `access` is `write`,
  because the parity spec ties `delete` to the `data:delete` scope.
- **The feature gate is in the handler.** `assertMcpConnectorsAvailable`
  checks the `connectors` flag and the user's Labs toggle and answers a
  generic 404 ("Connectors are not available for this account.") before any
  id is read. The toolkit per-tool `enabled` guard is not used, because it
  hides the tools from anonymous `tools/list`.
- **No tool is in the chat.** All five registry entries are
  `chat: { excluded }`. A chat that could list, add or restrict its own
  connectors would give an injected prompt a path to a new data channel.
- **Text from outside is cleaned.** Connector titles (from the app and from
  remote servers' names) and remote tool names go through
  `sanitizeConnectorText` (`shared/utils/connectors-text.ts`): control, bidi,
  format and tag characters are removed, whitespace collapses and the text is
  cut by code points. `list_connectors` and `get_connector` return the cleaned
  tool name (at most 128 characters), and `update_connector_tools` accepts it.
  `createdVia` is in both outputs so the app can mark "added by a connected
  app".
- **Output is built from an explicit field list**, never from a connector
  row: no URL beyond the host, no credentials, no consent fields, no
  `lastError`, no client registration, no call arguments. The private spec
  checks that no secret string appears in any output.
- **Existing connections do not gain the scopes.** An app approved before
  4.0.0 gets them only when the user approves again and ticks them.

#### The `admin:features` scope

An admin's agent can read the feature registry and grant or revoke a
feature for one person; nothing else (`docs/feature-flags.md`, section 8).

- **Who can get it.** It is in `MCP_WRITE_SCOPES` (unticked by default) and
  `MCP_ADMIN_SCOPES` (`isMcpAdminScope`, `withoutMcpAdminScopes`). The
  consent picker (`ScopePicker.vue`) hides it unless `useIsAdmin()` is true.
  The server strips it twice for anyone who is not an admin right now
  (`keepMcpAdminScopesForAdmins` in `server/utils/mcp/admin-scopes.ts`,
  the same `isAdminUser` check as `/admin`: verified email, and 2FA outside
  dev and CI): in the native form route
  (`profiles/connected-apps/consent.post.ts`) and in a Better Auth `before`
  hook on `/oauth2/consent` (`stripMcpAdminScopesFromConsent` in
  `server/utils/auth.ts`). The hook is the boundary: the hydrated consent
  page calls Better Auth directly, and a consent body without `scope` would
  otherwise grant every requested scope, so the hook writes the narrowed
  list back as an explicit `scope` and refuses a consent left empty.
- **Approving it needs a fresh code.** An agent cannot type an authenticator
  code, so `set_feature_access` has no step-up of its own. Instead the session
  that hands the permission out needs one (BES-615): the `before` hooks on
  `/oauth2/consent` and `/oauth2/authorize` in
  `server/utils/mcp/admin-step-up.ts`. See `docs/auth-security.md`, "Fresh code
  before admin changes". A token that already has the permission keeps it until
  the app is disconnected or its refresh token expires.
- **The 401 and 403 challenges still name it** (it is in `MCP_OAUTH_SCOPES`,
  and `refreshStaleClientScopes` adds it to old clients), as for every other
  scope. A non-admin who calls an admin tool gets the usual
  `403 insufficient_scope`; approving again cannot add the scope, so the call
  keeps failing. Accepted: a client must limit its own step-up retries.
- **A token that outlives the role** (role removed, 2FA turned off) still
  carries the scope, and `/oauth2/authorize` reuses a stored consent that
  holds it. So `withMcpPrivateTool` re-checks the user for every
  `admin:features` tool (`isMcpAdminTool`, `assertMcpFeatureAdmin`), and
  the logic functions check again; a non-admin gets a generic
  `404 Not found` with no side effect. A new admin tool therefore cannot
  forget the check.
- **Rate limits.** The two list tools count as reads. `set_feature_access`
  takes the write limit (30 per minute) plus its own bucket of 60 per hour
  (`MCP_PRIVATE_ADMIN_WRITE_RATE_LIMIT`), so a prompt-injected admin agent
  cannot sweep the user base.
- **No other users' personal data** (pre-check C9): `list_feature_access`
  returns numeric user ids, never an email, a name or the grant reason, and
  `set_feature_access` accepts `userId` or an exact `email` but echoes only
  the id. The admin's AI client therefore receives pseudonymous ids only.
- **Writes go through the shared writer** (`setFeatureGrant` and
  `revokeFeatureGrant` in `server/utils/features/admin.ts`) with
  `actor: { kind: 'mcp', clientId }`, so each change is one grant upsert or
  delete plus one `feature_audit_log` row with `actor_kind = 'mcp'` and the
  client id, and the `attributes.featureAccess` ledger line (C8). Reads log
  `featureAccess.action = 'admin.read'` with `mcp.flags` or `mcp.grants`.

#### The `data:delete` scope

Better Auth stores a user's consent as scope names only, so an app approved
for `projects:write` or `memory:write` earlier would silently gain deletion
if the delete tools stayed behind those scopes. Every deletion therefore sits
behind its own scope, `data:delete` ("Delete your data" on the consent page):
`delete_chats`, `delete_chat_message`, `delete_project`,
`delete_project_knowledge_items`, `delete_files`,
`delete_connector_images`, `delete_memory`, `reset_memory` and
`delete_artifacts`. `revoke_chat_shares` and
`revoke_artifact_shares` stay on `chats:write` and `artifacts:write` because
the chats and artifacts survive them. `data:delete` is a write scope (`MCP_WRITE_SCOPES`,
`isMcpWriteScope`), so it is unticked by default, shows the warning style, and
`readOnlyHint` is `false` on its tools; `isMcpDeleteScope` and
`isMcpDeleteTool` pick the delete tools out for the stricter limiter below.
Each of those tool descriptions ends with `Requires signing in
(data:delete).`, and the tool-scopes spec checks that only they say so.

`delete_memory` moved from `memory:write` to `data:delete`. Existing
connections keep every other tool but lose `delete_memory` (and the other six)
until the user reconnects, answers the `403 insufficient_scope` step-up and
ticks "Delete your data". No consent row is rewritten.

#### The artifacts scopes

Artifacts (`docs/artifacts/`) are text the caller supplies; no tool runs a
model, so none of them spends the user's keys. Consent is stored by scope
name, so reading, writing and publishing each have their own scope instead
of riding on `chats:read` or `files:write`: `artifacts:read` is ticked by
default like the other read scopes, while `artifacts:write` and
`artifacts:share` are write-class (`MCP_WRITE_SCOPES`) and unticked.
Deleting sits on the existing `data:delete`.

- **Flags, checked in every handler without a request event**
  (`assertMcpArtifactsAvailable` in `server/utils/mcp/private/artifacts.ts`,
  the same evaluator as `list_my_features`): `artifacts` and `artifacts.mcp`
  always, plus `artifacts.share` for `share_artifact` and `artifacts.react`
  for the `react` kind (on create, and on update of a react artifact). Every
  tool is still listed to everyone; a caller without the flags gets the same
  404 "Artifacts are not available for your account" from every tool, raised
  before an id is looked at, so no tool reveals whether an id exists. List,
  get, list shares, create, update and share also need the user's Labs toggle
  for artifacts to be on (`active`); `revoke_artifact_shares` and
  `delete_artifacts` only need the flags, like the HTTP routes, so a user who
  switched artifacts off can still take links down and delete.
- **Writes** call the artifact store (`createArtifact`,
  `appendArtifactVersion`) with `createdVia: 'mcp'` and version
  `createdBy: 'mcp'`. Content is at most 200,000 characters and the store's
  512 KiB version limit and the shared storage allowance (`docs/storage.md`) still apply. `update_artifact` takes exactly one
  of `edits` (1 to 20 find-and-replace pairs, `applyArtifactEdits`, the same
  function and error wording as the in-chat `update_artifact` model tool:
  "Edit N failed: old_string does not occur..." and nothing is written) or
  `content`. The edit is computed from the version it read and refused (409)
  if a newer one appeared. The store's `why` and `fix` are folded into the
  error message, because an MCP client only shows `message`. The MCP tools
  named `create_artifact` and `update_artifact` share their names with the
  in-chat model tools of `server/utils/ai/artifact-tools.ts`, but those are
  keys of an AI SDK `ToolSet` and these are `defineMcpTool` files, so the two
  registries never meet.
- **`share_artifact`** takes `id`, a required `expiresInDays` (whole number,
  1 to 30) and an optional `pinnedVersion`. Every
  link is view only (BES-506: no saved progress and no AI features, so
  `storageAllowed` and `bridgeAllowed` are gone from the list output too).
  It sets `createdVia: 'mcp'` and the OAuth client id, so the owner's link list says the link was
  created by that connected app (`clientName`). It runs the deterministic
  `detectSharePii` over the shared version and returns the kinds as
  `warnings`; the model-based check is skipped because it would spend the
  key. Creation counts toward the same account caps as links made in the app
  (BES-506): **10 new links in 24 hours** (429 `artifact_share_daily_limit`),
  25 active links per account (409 `artifact_share_user_limit`) and 10 active
  links per artifact, all checked atomically in the D1 insert of
  `createArtifactShare` (`shared/utils/artifact-share-policy.ts`). The KV
  counter that used to cap MCP alone (`MCP_ARTIFACT_SHARE_DAILY_LIMIT`) was
  removed: the D1 cap fires first, and the counter cost a KV write per call.
  The tool description still says "at most 10 links a day", which holds. The
  order is flags, then `assertArtifactShareable` (404 for an unknown id,
  451 for a taken-down artifact, 400 "Version N does not exist" for a pinned
  version above the latest, the same wording as the UI route, then the three
  caps), then reading the shared version for the personal-data check, then
  the insert, so a call refused for any of those reasons writes nothing. MCP
  shares are always `noindex`: the `/artifacts` route rule applies to every
  artifact link and there is no switch. The link and its token are never
  logged (`share_id` only); the token is the last path segment of the link
  (`/artifacts/<token>`), and the log redaction rewrites it to `[token]`. A version pinned at creation is the one that was checked; a link
  that follows the latest version shows later versions that were not.
- **`list_artifact_shares`** returns the active links with `shareId`,
  `status` (`active`, `expired`, `revoked` or `taken-down`), `createdVia`,
  `createdByApp`, `pinnedVersion` and `expiresAt`. A link is a bearer capability, so `url` is filled only
  when the token also carries `artifacts:share` (the effective scopes of the
  private tool context) and is `null` for a read-only client.
  `revoke_artifact_shares` takes exactly one of `shareIds` or `artifactIds`
  (1 to 50) and is a soft revoke (`revokedAt`), so the rows that viewer
  saved-progress retention and takedown depend on stay.
- **`delete_artifacts`** takes 1 to 20 ids and `confirm: true`, counts
  against the delete limiter, and calls `deleteArtifacts`: versions, links
  and viewer storage go with the R2 objects, **`artifact_reports` rows never
  do** (a retention sweep deletes them 12 months after closing, 24 for a
  copyright removal), and an artifact under a legal hold is not deleted and
  comes back in `held`. The result is `{ deleted, held, notFound }`, each a
  list of ids. Since 6.7.0 an optional `version` with exactly one id deletes
  only that version and the public links pinned to it (`deleteArtifactVersion`,
  BES-581). The three lists are then empty and `deletedVersion` holds `{ id,
  version, currentVersion, revokedLinks }`; the only version left answers 409.
  A test deletes an artifact that has a report and checks the
  row is still there.
- **Never exposed over MCP:** viewer storage (what visitors saved), the LLM
  bridge, reports and takedowns (admin UI only), and anything that would
  switch either on for a link.
- **Version.** New scopes are a major bump: `MCP_SERVER_VERSION` 3.0.0,
  mirrored in `server.json` and both plugin manifests. Existing clients get
  the new scopes through the scope upgrade below and see them unticked for
  write and share on the consent page.

#### Why both challenges name every permission

A client takes the scopes it requests from the challenge, so the challenge
decides which permissions the consent page can offer. It never decides what is
granted: on a first connection the consent page
(`app/components/OAuth/ScopePicker.vue`) ticks only the read scopes, and the
user ticks each write scope. "A repeat approval starts from the last choice"
below says what a later one ticks.

- **The `401`.** claude.ai connects anonymously, calls a private tool, and runs
  OAuth with exactly the `scope` of the `401` challenge (seen in Axiom:
  `scope=projects:read offline_access`). When the challenge named only the
  called tool's scope, every connection ended up with one permission.
- **The `403`.** claude.ai keeps the scopes of the last challenge and requests
  them on the next connection, even after Disconnect and with a newly
  registered client. Until BES-653 the `403` named the granted scopes plus the
  missing one. A connection from before the skills scopes was refused
  `list_skills`, and the reconnect then requested its 12 old scopes plus
  `skills:read` and nothing else (production, 2026-12-23). The consent page
  could not offer `skills:write`, so each new permission cost one more
  reconnect.

The [Claude connector docs](https://claude.com/docs/connectors/building/lazy-authentication#ask-for-more-scope-with-403)
say that a re-authorization requests the scopes of the `403` challenge plus the
scopes of the first discovery, and ask the server to list every scope the user
still needs. The first discovery can be older than a scope, so only the `403`
can add it. The MCP specification lets the server choose the scope list of a
challenge.

The `403` names every permission (`MCP_RESOURCE_SCOPES`) but only the identity
scopes the connection already has (`mergeMcpScopes(auth.scopes,
MCP_RESOURCE_SCOPES)`). The consent page always includes the requested identity
scopes and has no checkbox for them, so a challenge that names `email` or
`profile` would share them with an app that never asked. The `401` still names
all of `MCP_OAUTH_SCOPES`.

A connection learns the full list from its next refused call. A user who
reconnects before any call was refused can still get the old list.

#### Scope upgrades for existing clients

Dynamic client registration copies `clientRegistrationDefaultScopes` into
the client's `oauth_clients.scopes` row once, at registration. The provider
then validates every `/oauth2/authorize` request against that stored list
(`client.scopes ?? opts.scopes`), and the token and refresh endpoints call
`validateClientScopes` against it too. A client registered before a scope
existed would therefore get `invalid_scope` for the new scopes forever, also
when it steps up or reconnects with the same client row. (claude.ai registers
a new client on each reconnect, so this is about step-ups and other apps.)

The fix is the `hooks.before` branch for `/oauth2/authorize` in
`server/utils/auth.ts`, which calls `refreshStaleClientScopes`
(`server/utils/oauth/client-scope-upgrade.ts`). It runs one lookup by
`client_id` through the Better Auth adapter (the provider's own
`oauthClient` model, so the JSON column keeps its format). When the stored
list is a strict subset of the current `MCP_OAUTH_SCOPES` it rewrites it to
the full list. A list that holds any scope outside `MCP_OAUTH_SCOPES`, a
null or unreadable list, an empty list and an already-current list are left
alone. The column is never nulled: the authorization-request route falls
back to `client.scopes` for display. A failure is swallowed and recorded on
the request log (`attributes.oauth_client_scope_upgrade_error`), and a
rewrite sets `attributes.oauth_client_scope_upgrade`, so authorize is never
blocked. It is a Better Auth hook, not a Nitro middleware, because the
provider has no option to transform a loaded client and the hook already
runs inside the auth handler with the adapter, on the GET authorize request
only (never the token POST and its body pre-buffer trap).

The upgrade only widens what a client may *ask for*. Users are not granted
anything: consent is per user and per scope, and `/oauth2/authorize` sends
the user to the consent page whenever the requested scopes are not all in
their `oauth_consents` row, so an existing connection that never asked for
the new scopes keeps working untouched. To use a tool behind a new write
scope, the user still reconnects once (the tool answers `403
insufficient_scope`, the client re-runs authorize with every permission the
challenge names, and the consent page asks) and ticks it.

Consent is stored as scope names only, so the reverse also holds: a tool
added behind a scope the user already granted reaches existing approvals with
no new prompt. That is why every deletion has its own scope (`data:delete`).
A "Change" scope is not free of side effects: `update_chat` with
`memoryExcluded: true` (`chats:write`) removes the extraction-only memory
entries learned only from that chat, `revoke_chat_shares` removes share links,
`cancel_research_job` ends a run for good and deletes its working notes in R2,
`update_project` with `memoryEnabled: false` resets the project memory state,
and edits replace old text (`update_project_knowledge_item`,
`update_project_instructions` with `null`, `update_memory`, `rename_file`,
`update_settings` favorites). Extending an existing scope must therefore
delete no record and spend nothing, though overwrites and the end of
something that runs are possible. Under this
rule `projects:write` gained `update_project` and
`update_project_knowledge_item`, and `chats:read` gained `list_shared_chats`
and the share status (the share URL is returned only when the token also has
`chats:write`). The Privacy Policy says so ("When a permission grows"). A
tool that deletes, spends the user's keys or publishes something must get a
new scope.

#### Consent is the effective scope

A token's scopes are fixed when it is issued, and a refresh token keeps its
original scopes for its whole life, so the token alone cannot reflect a user
who later takes a permission away. The consent row is the ceiling instead.
`verifyMcpAccessToken` already reads that row on every `/mcp` call (the
principal check, `resolveMcpPrincipal` in `server/utils/mcp/auth.ts`), and
the effective scopes are the token's scopes **intersected** with the
consent's (`resolveEffectiveMcpScopes`). Everything downstream sees only the
effective set: the `403 insufficient_scope` check in the request guard, the
granted scopes in the challenge, `assertMcpToolAuthorized`, and `context.scopes` of the private tools (for
example `get_chat` returns a share URL only when `chats:write` is effective).
The intersection happens in the verifier, not in the guard, so there is one
place that decides it and `event.context.mcpAuth.scopes` is already narrowed
for every later reader.

Why an intersection and never the consent alone: a stolen narrow token must
not gain scopes because the consent is wider, and widening has to stay in
the OAuth flow, where the approval screen shows the user the new options.
The connected-apps editor (`PATCH /api/v1/profiles/connected-apps/[clientId]/scopes`)
can therefore only remove: it keeps every non-resource scope of the consent,
keeps the resource scopes the request names and the consent already holds,
and answers 400 ("To give this app more permissions, reconnect it from the
app; its approval screen will show the new options.") for a scope the
consent does not hold. Tokens are not touched, because the intersection
makes the narrowing immediate. The row is written back as a real JSON array;
Better Auth reads it back as an array too (its adapter parses only strings),
and `authorize` still compares `consent.scopes.includes(...)`, so a later
authorization that asks for a removed scope shows the approval screen again.

Legacy rows: Better Auth writes the list pre-stringified into a Drizzle
`json` column, so a read can return an array, a JSON text or a double-encoded
text. `parseStoredOAuthScopes` (`server/utils/oauth/stored-scopes.ts`) reads
every shape and is the only reader of `oauth_consents.scopes`,
`oauth_refresh_tokens.scopes`, `oauth_access_tokens.scopes` and
`oauth_clients.scopes`. A consent whose list parses to nothing (a legacy or
corrupt row) fails closed: the effective scopes are empty, so the app keeps
only the tools that need no scope until the user approves it again, and the
request logs `mcp.scope_source: consent_unreadable`; a narrowing that removed
something logs `consent`. The editor never writes an empty list (it answers
400 and points to Disconnect), so only a damaged row lands there. An
unreadable list on an opaque access token row, which the verifier used to
reject, is now read like the others.

#### A repeat approval starts from the last choice

An approval replaces the stored consent. Until BES-654 the page always opened
with the defaults, so a reconnect lost every write permission the user did not
tick again, and gave back every read permission they had removed.
`GET .../authorization-request` now returns `previous`
(`findPreviousConsent`, `server/utils/oauth/previous-consent.ts`), and
`initialSelectedMcpScopes` ticks:

| Who holds the last consent | Ticked | Marked |
| --- | --- | --- |
| The same `client_id` | exactly the stored scopes, writes too | the rest: "Not allowed last time" |
| An earlier client with the same name and the identical redirect URIs (`findSupersededClientIds`) | only the stored read scopes | stored writes: "Allowed last time", the rest: "Not allowed last time" |
| Nobody | the read scopes | nothing |

Why it does not widen access without the user:

- The same client already holds the stored scopes: its tokens work with them
  until the approval replaces the consent. Showing them ticked gives nothing.
- A name and redirect URIs are chosen by whoever registers a client, and
  registration is open. A native app's `http://localhost` callback is not a
  secret either. A match is therefore never a reason to tick a write scope.
  The button "Turn on what I allowed last time" does it in one step, and the
  user sees the ticks before Approve.
- For a match the page can only narrow the defaults, because a first
  connection ticks every read scope anyway.
- The server does not read `previous`. It grants what the form sends, and
  `admin:features` still needs the admin role.
- Disconnect deletes the consent, so the page then starts from the defaults.

#### Duplicate connections and dead consents

claude.ai registers a new OAuth client (dynamic client registration) every
time the user reconnects and never calls `/oauth2/revoke`, so the old client
keeps a live consent and refresh token and the page used to show several
"Claude" rows. `GET /api/v1/profiles/connected-apps` lists an app only when
it is **live**: the user has an unrevoked, unexpired refresh token or opaque
access token for it, or its consent was touched within the last 30 days
(`OAUTH_REFRESH_TOKEN_TTL_SECONDS`). The last rule matters because JWT access
tokens (issued when the client sends RFC 8707 `resource`) are never stored in
`oauth_access_tokens`: an app that did not ask for `offline_access` leaves no
token rows at all. `oauth_consents.updated_at` therefore doubles as the
last-used signal: `resolveMcpPrincipal` (`server/utils/mcp/auth.ts`) runs on
every verified `/mcp` call and bumps it with an awaited conditional update
(`WHERE id = ? AND updated_at < now - 15 minutes`, so at most one write per
15 minutes per approval; a failure is swallowed and logged as
`mcp.consent_touch_error`, never failing the call). "Last active" in the list
is the later of the newest refresh token and that update. A consent that is
older than 30 days and holds no live token is dead weight: nothing lists it
and a later authorization would skip the approval screen while the consent
still covers the requested scopes. The page groups live apps by name (case
insensitive); a group of two or more shows a note and **Disconnect older**,
which keeps the most recently used connection (`lastUsedAt`, falling back to
`createdAt`) and calls `POST /api/v1/profiles/connected-apps/revoke/bulk`
(`clientIds`, 1 to 20, revoked one by one, each in its own D1 batch; the page
sends 20 at a time). The hourly `oauth-grant-sweep` cron deletes dead
consents too (no live refresh or opaque access token for that user and
client, and `updated_at` older than 30 days), before it sweeps owner-less
clients because a consent keeps its client alive. Counts go under
`attributes.oauthSweep.deletedConsents`. Narrowing writes
(`PATCH .../scopes`) are conditional on the `updated_at` they read and answer
409 when the approval changed in the meantime.

**Automatic revoke of the older connection.** When the user approves a
consent (`POST /oauth2/consent`, `decision.action === 'oauth_granted'`), the
`hooks.after` branch in `server/utils/auth.ts` calls `revokeSupersededClients`
(`server/utils/oauth/revoke-superseded-clients.ts`) after the connected-app
email. It runs only when the approval returned an authorization code
(`isAuthorizationCodeRedirect`: a `{ redirect: true, url }` whose URL has a
non-empty `code` and no `error`), so a consent that was re-routed or ended in
an error redirect revokes nothing. It loads the clients this user holds a consent, refresh token or access
token for, and revokes every one that `findSupersededClientIds` matches
against the newly approved client: the same name (trimmed, case insensitive,
never empty), the **identical** set of redirect URIs (order insensitive, never
empty, read through `parseStoredRedirectUris` because Better Auth sometimes
stores the list pre-stringified), and a `created_at` **strictly earlier** than
the new client's. The date guard exists so that a scope step-up on an older
connection (which also runs the consent screen) can never revoke a newer
connection. `oauth_clients.created_at` has second resolution, so two clients
registered in the same second are never treated as superseding each other.
Every claude.ai registration uses `https://claude.ai/api/mcp/auth_callback`,
which is what makes the redirect URIs a usable identity. Matches are revoked
one at a time through `revokeConnectedApp` (one D1 batch each). The whole step
is wrapped so it can never fail the consent: an error is swallowed and logged
as `attributes.oauthAutoRevoke.error`, and a success logs
`attributes.oauthAutoRevoke.revokedClientIds` plus one ledger event per
revoked client, `action: 'oauth_revoked'` with
`legalConsent.reason: 'superseded'` and `legalConsent.supersededBy` set to the
new client id. The **Disconnect older** button stays for connections made
before this existed or from a different place. Accepted trade-offs:

- If consent is granted but the token exchange then fails, the older
  connection is already gone and the user reconnects.
- Two different Claude accounts connected to the same Besidka account share
  the redirect URI, so connecting the second revokes the first.
- A client that names itself "Claude" and registers claude.ai's redirect URI
  could revoke the real connection, but only if the user approves its consent
  screen, and it gains nothing: the authorization code still goes to
  claude.ai.

#### The consent page works before it hydrates

`/oauth/consent` (`app/pages/oauth/consent.vue`) is server-rendered, and
Approve and Deny sit in a real `<form method="post">` that posts to
`POST /api/v1/profiles/connected-apps/consent`. When the page has hydrated,
`@submit.prevent` takes over and the Better Auth client calls
`/oauth2/consent` with a fetch, as before. When it has not, the browser posts
the form itself and the button still works.

Why: on 2026-11-04 the owner opened the consent page from claude.ai after
switching to the reviewer account (client `KFyE...`, 15:55:26 UTC), clicked
Approve and nothing happened; a reload fixed it. Axiom (`besidka-prod`) shows
that the first open made **no client-side requests at all** for the 34
seconds before the reload: no `/_i18n/.../messages.json`, no client icons, no
`get-session?disableCookieCache=true` (the first call Approve makes). The
reload fetched `messages.json` and the `ClientOnly` icons within half a
second, and the next click reached `/oauth2/consent`. So on that first open
the Nuxt client never finished starting, and a `type="button"` with a Vue
`@click` handler was the only way to decide. Server logs cannot show why the
client did not start (the `/_nuxt` assets bypass the Worker, so a failed or
stalled chunk is invisible; no client error reached the evlog ingest). The
fix does not depend on finding that out, because the decision no longer needs
client JavaScript. To investigate a repeat, query `besidka-prod` for the
user's requests after the `/oauth/consent` document: a hydrated page fetches
`/_i18n/<hash>/en/messages.json` within about a second.

A second, reproducible way to get a dead Approve button was a hydration
mismatch. The page started with `selectedScopes = []` and let
`OAuthScopePicker` fill in the defaults from a watcher. On the server the
picker ran before the parent rendered the button, so the server sent an
enabled `<button>`. In the browser the parent rendered first with no scopes,
so when the client requested no identity scope (`openid`, `profile`,
`email`, `offline_access`), it computed `canApprove = false` and expected
the disabled `UiButton`, which is a `<span>` without the click handler.
Vue replaced the server `<button>` with that span and only swapped it back
after the next render. The page now starts from `defaultSelectedMcpScopes`
(`shared/utils/mcp-oauth-scopes.ts`), the same helper the picker uses, so
both renders agree.

The form route:

- Rejects `Sec-Fetch-Site: cross-site` (`assertNotCrossSiteRequest`) and
  any `Origin` other than the request's own origin, a missing one included:
  browsers always send `Origin` on a form `POST`, and synthesizing one from
  the `Referer` or the request URL would hand Better Auth an origin it never
  checked. A same-site subdomain is refused too. The `Origin` is then
  forwarded to Better Auth, whose own origin check also applies. The session
  cookie is `SameSite=Lax`, so a cross-site form post carries no session
  anyway.
- Refuses a body above 16 KiB (`413`) before parsing it.
- Reads `oauth_query` (the signed query the page picked, printable ASCII
  only), `decision` (`approve`, `deny` or `none`), `user_id` (the account
  the page showed) and the ticked `scope` checkboxes. It verifies the
  signature and expiry first, so an unverified query is never reflected
  into a redirect; an invalid or expired one goes to
  `/oauth/consent?consent_error=expired`, which the page shows instead of
  "the link is missing the details" (the auth middleware strips an expired
  signed query). Without a session it then sends the user to
  `/signin?<oauth_query>`.
- Builds the granted scope with `buildApprovedMcpScope`: the requested
  identity scopes plus the ticked resource scopes the app asked for, the same
  helper the page uses. A ticked scope the app never asked for is dropped.
- Forwards the decision to Better Auth's own `/oauth2/consent` through
  `useServerAuth().handler(...)`, not `auth.api`: the authorize step inside
  consent needs a `Request`, and going through the handler keeps the
  `/oauth2/consent` rate limit, the after-hooks (ledger event, new-app email,
  `revokeSupersededOAuthConnections`) and their logging identical for both
  paths. It answers `303` to the URL Better Auth returns and copies any
  `Set-Cookie`.
- Sends every failure back to the consent page with
  `consent_error=<code>` (`expired`, `account_changed`, `nothing_selected`,
  `rate_limited`, `failed`; messages in
  `shared/utils/oauth-consent-errors.ts`). The page renders the message
  server-side, so it shows without JavaScript too. The field
  `attributes.oauthConsentForm` logs the decision and the error code.

On the hydrated path every failure ends in a toast, including a `200` from
`/oauth2/consent` without a redirect URL, which used to re-enable the button
silently. `@submit` cancels the native post only once it has read a known
decision from `event.submitter`; any other submit falls through to the form
route, so a click is never dropped.

Pressing Enter on a scope checkbox triggers the browser's implicit
submission, which clicks the form's first submit button. That used to be
Deny, so Enter sent the user back to the app with `access_denied`. The first
submit button is now a hidden `decision=none` button: with JavaScript the
handler ignores it, without it the route sends the user back to the same
consent page. A *disabled* hidden button does not work: Chromium skips
disabled buttons and clicks the next one (Deny).

Known limits of the no-JavaScript path: when nothing is pre-ticked (a
request for write scopes only, with no identity scope), Approve renders as
the disabled `UiButton` `<span>` and cannot be submitted until JavaScript
runs; claude.ai and ChatGPT always request read scopes, so this does not
affect them. A double click posts twice, so Better Auth issues two codes
and the new-app email can go out twice.

Tests: `tests/e2e/profile/oauth-consent.spec.ts` approves and denies with
JavaScript disabled, checks that a first open with resource-only scopes
hydrates without a mismatch and approves, and runs the "Use a different
account" round trip. `tests/integration/api/profiles-connected-apps-consent.spec.ts`
covers the form route.

### Token verification

The provider issues a **JWT** access token (audience `${siteUrl}/mcp`) only
when the client sends RFC 8707 `resource` on authorize and token, which the
MCP spec requires and Claude does. A client that omits it gets an **opaque**
token, stored hashed in `oauth_access_tokens`. `server/utils/mcp/auth.ts`
handles both: a token with three dot-separated parts takes the JWT path, any
other token the opaque path.

**JWT path** (the fast path, no HTTP call to our own `/jwks`):

- Keys come from the `jwks` table, shaped exactly like Better Auth's `/jwks`
  endpoint (`kid` is the row id as a string, `alg` defaults to `EdDSA`, keys
  stay valid 1 day past `expiresAt`, `MCP_JWKS_GRACE_PERIOD_MS`: long
  enough to cover the 15-minute access token lifetime of a token signed just
  before rotation, short enough that a retired key stops verifying quickly).
- Verification is `verifyJwsAccessToken` from `better-auth/oauth2`, the same
  verifier `requireMcpAuth` uses, given a function key source. It caches the
  key set in memory for 5 minutes per isolate and refetches (30 s cooldown)
  when a token names an unknown `kid`, which covers key rotation.
- Checked claims match `requireMcpAuth`: `iss` equals the site URL (the
  `jwt.issuer` value in `auth.ts`: `runtimeConfig.public.baseUrl` or
  `https://besidka.com`), `aud` contains `${siteUrl}/mcp`, `exp`, and a
  required `azp`. Algorithms are limited to asymmetric ones.
- The `typ` header must be `at+jwt` (RFC 9068), the value
  `createJwtAccessToken` in `@better-auth/oauth-provider` sets
  (`MCP_ACCESS_TOKEN_TYPE`). `jose` compares it case-insensitively and
  accepts the `application/at+jwt` form. An ID token or a logout token signed
  by the same key (`typ` `JWT`, `id_token+jwt`, `logout+jwt` or none) is
  refused even with a matching audience.
- `sub` must differ from `azp`: a token whose subject is its own client is a
  client-credentials style token, never a user grant.
- `sub` must be a positive integer (a user id; client-credentials tokens,
  whose `sub` is the client id, are refused). `scope` is the space-separated
  claim. Tokens with a `cnf` claim (DPoP-bound) are refused: the server only
  supports Bearer.
- One D1 batch (`resolveMcpPrincipal`, three indexed selects) then checks
  that the user still exists, the OAuth client exists and is not disabled,
  and **a live `oauth_consents` row exists for the user and the client**. A
  deleted account, a disabled client, or a disconnected app (Disconnect on
  `/profile/connected-apps` and account recovery delete the consent rows) gets
  `401 invalid_token` on the next request, not when the access token expires
  (its lifetime is `accessTokenExpiresIn` in `auth.ts`, 15 minutes). The
  "up to 15 minutes" wording about a disconnected app no longer applies. The
  same batch reads the consent's scopes, which narrow the token's (see
  "Consent is the effective scope").

**Key compromise runbook.** The `jwks` table is the only trust root for the
JWT path. If a signing key is suspected leaked: delete its row from `jwks`
(or all rows, to force the plugin to mint a new key on the next token
issue), then wait at most 5 minutes, the in-memory key-set cache per isolate.
Tokens signed with the deleted key stop verifying at once after that;
signed-in clients refresh through OAuth. Do not rely on `expiresAt` for a
compromise: a rotated key stays accepted for 1 day past it, and a deleted row
is the only immediate revocation. Also revoke by consent: deleting
`oauth_consents` rows invalidates every token of those users and clients
without touching the keys.

**Opaque path**: the token is hashed the way the provider stores it with
the default `storeTokens: 'hashed'` (base64url SHA-256, no padding, no
prefix) and looked up in `oauth_access_tokens`, joined to `sessions`. The
same checks as the provider's own introspection apply: not revoked, not
expired, no `confirmation` (DPoP), a linked session that still exists and has
not expired, and a numeric `user_id`. `resources` must include
`${siteUrl}/mcp` **or be empty**. The empty case is accepted on purpose: a
client that sent no `resource` gets an unbound token, Besidka is the only
resource server its scopes mean anything to, and every tool still needs its
resource scope. A token bound to some other resource is refused. If
`auth.ts` ever sets `storeTokens` or `prefix.opaqueAccessToken`,
`hashMcpOpaqueAccessToken` must change with it.

Both paths end with the user and client check above. A lookup failure on
either path is a 503, not a 401.

The site URL must match `auth.ts` byte for byte. If `NUXT_PUBLIC_BASE_URL`
differs between the token issuer and this server (for example a preview
host), every token fails the `iss` and `aud` checks.

### Legal consent, rate limits and logging

Every private tool, reads included, runs these checks in order before its
handler:

1. **Per-user call limits** (`MCP_PRIVATE_TOOL_RATE_LIMIT`,
   `MCP_PRIVATE_WRITE_RATE_LIMIT` and `MCP_PRIVATE_DELETE_RATE_LIMIT` in
   `config/mcp-server.ts`): 120 private tool calls per minute, 30 of them per
   minute for write tools, and 20 per hour for the `data:delete` tools, on the
   same KV limiter as the auth routes (`createAuthRateLimitStorage`, a fixed
   window that starts at the first call and resets when it ends, so a call
   spaced out over time never accumulates toward the limit; keys
   `mcp:rate-limit:all:<userId>`, `mcp:rate-limit:write:<userId>` and
   `mcp:rate-limit:delete:<userId>`). A delete call is counted in all three
   buckets. The KV entry lives for the longer of the rule window and the auth
   default (`expirationTtl`), so the hourly bucket is not forgotten after 15
   minutes and always outlives its fixed window. The
   memory and knowledge write limiters of the HTTP routes apply on top.
   A limit is a JSON-RPC tool error (`isError: true`), not an HTTP 429 or
   401, so the client does not start OAuth again.
2. **Legal consent**: the same gate as the app
   (`getLegalConsentStatus === 'current'`). Without it a connected client can
   neither read nor change anything, and the tool error tells the user to
   open the site and confirm the consent dialog. The error text carries the
   whole instruction, because MCP clients only show an error's `message`.
3. The handler. Its result is compact JSON in a single text part.

The request wide event gets `user_id`, `client_id` (the token's `azp`),
`tool_kind` and per-tool ids and counts (`project_id`, `item_id`,
`memory_entry_id`, `result_count`, `text_bytes`). They are set on the
toolkit's top-level `mcp` key, which `evlog-request-observability.ts` moves
under `attributes.mcp`. Setting `attributes.mcp` directly would be
overwritten by that move. Values must stay scalars: the move drops nested
objects. Content (message text, notes, memory bodies, search terms) is never
logged.

A failed tool call never logs the thrown error's message, bound parameters or
stack: a `DrizzleQueryError` carries the user's text in them. The request
logger gets only `attributes.mcpToolFailure` with `toolName`, `errorName`,
`errorCode`, and `causeName` and `causeCode` when the error has a cause
(`exceptionSummary` in `server/utils/evlog-attributes.ts`), plus a fresh
sanitized `Error` for the severity. `withSafeToolErrors(handler, toolName)`
takes the tool name for this. The message-search leg behind `list_chats`
(`findChatsMatchingMessageContent`) logs the same summary under
`attributes.messageSearchContent` instead of the error message.

Every `tools/call` row also says how it ended, under `attributes.mcp`:
`outcome` is `success`, `error`, `auth_required` or `insufficient_scope`,
`duration_ms` is the handler time, and `error_status` is the HTTP-style status
of a thrown error (the 4xx of a deliberate client error, otherwise 500). The
toolkit turns a thrown error into an `isError` result and still answers HTTP
200, so `server/plugins/mcp-tool-outcome.ts` reads `outcome` and `duration_ms`
from its `mcp:tool:called` hook. `outcome` is written for tools that run only
(`success` or `error`). The guard writes `method`, `tool` and `outcome` for the
401 and 403 answers, which never reach the toolkit. Rows from before this
change carry only the HTTP status; the dashboard
[Besidka · MCP tool calls](https://app.axiom.co/besidka-tnqd/dashboards/uid/besidka-mcp-tool-calls)
(Axiom uid `besidka-mcp-tool-calls`) shows them as `http_200` rather than as
successes, and keeps protocol rows (`initialize`, `tools/list`, 406 and 415
answers) out of the tool-call totals.

## Connecting a client

- Endpoint: `https://besidka.com/mcp`. Streamable HTTP. Public tools need no
  sign-in; the first call of a private tool starts OAuth in the client.
- **Claude Code**: the repo's `.mcp.json` already lists it as `besidka`
  (project scope; Claude Code asks once to approve project servers). In other
  projects run:

  ```bash
  claude mcp add --transport http besidka https://besidka.com/mcp
  ```

  Add `--scope user` to make it available in all projects.
- **Claude Desktop, claude.ai and the mobile apps**: Settings, Connectors,
  Add custom connector. Name it `Besidka`, use the URL
  `https://besidka.com/mcp` and leave the OAuth client id empty: the client
  registers itself (dynamic client registration). A connector added on
  claude.ai syncs to Desktop and mobile. These requests come from
  Anthropic's servers, not from the user's machine.
- **Cursor, VS Code and other clients**: any client that supports remote
  Streamable HTTP servers takes the same URL. A stdio-only client needs a
  bridge such as `mcp-remote`.

A quick manual check:

```bash
curl -s -X POST https://besidka.com/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Two request rules affect clients. A cross-site browser `Origin` gets 403;
server-side and CLI clients send none. A `POST` without `Content-Length`, or
above 32 KiB (512 KiB with a valid token), gets 413 (see
[Request limits](#request-limits)).

**Claude Code caveat (unverified).** Claude Code connects to a project
server at startup. If it does not handle a 401 on a `tools/call` in the
middle of a session, the user has to authenticate from `/mcp` in Claude
Code and retry. This has not been tested against a deployed build; check it
once the OAuth `.well-known` paths are allowed through the production WAF.

## Tools

Definitions live in `server/mcp/tools/*.ts` and stay thin. The logic is
unit-tested in `server/utils/mcp/*.ts` (public tools) and
`server/utils/mcp/private/*.ts` (private tools). Keep tool files flat in
`server/mcp/tools/`: a subdirectory sets a toolkit group, and a `.ts` file
directly in `server/mcp/` is loaded as a named handler.

### The Besidka tools registry (BES-394 L7)

The 70 private tools are not defined in `server/mcp/tools/`. Each has one
transport-neutral entry in `server/utils/besidka-tools/tools/<name>.ts`
(`defineBesidkaTool`), and the file in `server/mcp/tools/` is a three-line
shim:

```ts
export default defineMcpTool(
  toMcpToolDefinition(deleteChatsBesidkaTool),
)
```

`toMcpToolDefinition` (`server/utils/besidka-tools/mcp-adapter.ts`) passes the
name, title, description, schema and annotations through untouched and wraps
the handler in `withMcpPrivateTool`, so tokens, scopes, limits, consent,
logging and error handling are unchanged and `config/mcp-surface.json` stays
byte-identical (no `MCP_SERVER_VERSION` bump). The four public tools are not
in the registry: they hold no user data.
`server/utils/besidka-tools/registry.ts` aggregates the entries, keyed by
`McpPrivateToolName` (a missing entry is a type error). It is the one place
the chat send (BES-394 L9) will build its tools from, so the MCP server and
the chat cannot drift.

An entry carries, besides the MCP fields:

| Field | Meaning |
| --- | --- |
| `mcpScope` | Filled from `MCP_PRIVATE_TOOL_SCOPES`, the only scope map |
| `access` | The shared `ToolAccess` of `shared/utils/tool-approval-policy.ts`: `read`, `write`, `delete` (the `data:delete` scope) or `instructions` (text a model reads later: project instructions, notes and knowledge text) |
| `chat` | `{ expose: true, tier }` or `{ excluded: reason }`, never neither |
| `chatDescription` | At most 300 characters, written for a model, no scope or MCP wording; required when exposed |
| `summarize(input)` | One server-written sentence for an approval prompt; every exposed `write` and `ask-every-time` tool has one |
| `handler(input, context)` | The shared implementation; `context` has `userId`, `clientId`, `scopes`, `db`, `logger` and `log` |

`access` follows the annotations and the scope: `read` if and only if
`readOnlyHint` is true, `delete` if and only if the scope is `data:delete`
(which implies `destructiveHint: true`). The chat `tier` is stored on its own,
because the plan's tiers do not follow the hints: `update_chat`,
`update_project`, `update_project_knowledge_item` and `rename_file` are
`write` tier although they carry `destructiveHint: true`, while `share_artifact`,
`add_project_note` and `add_project_text` are `ask-every-time` with
`destructiveHint: false`. A policy that also keys on `destructiveHint` must
decide which wins.

| Chat exposure | Count | Tools |
| --- | --- | --- |
| `read` | 14 | `list_shared_chats`, `list_projects`, `get_project`, `read_project_knowledge_item`, `list_files`, `read_file`, `get_settings`, `list_my_features`, `get_debug_info`, `get_chat_cost`, `get_usage_stats`, `list_artifacts`, `get_artifact`, `list_artifact_shares` |
| `write` | 8 | `update_chat`, `move_chats_to_project`, `branch_chat`, `create_project`, `update_project`, `update_project_knowledge_item`, `create_file`, `rename_file` |
| `ask-every-time` | 16 | `delete_chats`, `delete_chat_message`, `delete_project`, `delete_project_knowledge_items`, `delete_files`, `delete_artifacts`, `revoke_chat_shares`, `revoke_artifact_shares`, `share_artifact`, `update_project_instructions`, `add_project_note`, `add_project_text`, `update_settings`, `set_profile_photo`, `delete_profile_photo`, `send_feedback` |
| excluded, admin | 3 | `list_feature_flags`, `list_feature_access`, `set_feature_access` |
| excluded, connector management | 5 | `list_connectors`, `get_connector`, `add_connector`, `update_connector_tools`, `delete_connectors` |
| excluded, skill management | 7 | `list_skills`, `get_skill`, `create_skill`, `update_skill`, `rename_skill`, `delete_skills`, `set_project_skills` |
| excluded, research card | 3 | `list_research_jobs`, `get_research_job`, `cancel_research_job` |
| excluded, native twin | 10 | `create_artifact`, `update_artifact`, `create_document`, `list_memory`, `add_memory`, `update_memory`, `delete_memory`, `reset_memory`, `list_chats`, `get_chat` |

`summarize` is synchronous and sees only the parsed input, so it names things
only when the input already holds a name (`confirmName`, `name`, `title`) and
otherwise gives counts and ids. `summarizeBesidkaToolCall` first parses the
input with the tool's own schema, so a summarizer sees only declared,
validated fields (an invented key or an out-of-schema value never reaches
it). Free text and ids then go through
`server/utils/besidka-tools/summary.ts`: control, format and separator
characters collapse to one space, the length is capped and free text is
quoted. Bodies and instructions are never echoed, only their length. A tool
without a summarizer, one whose input does not parse, or one that throws
falls back to its title. Looking up a chat title from its slug is
not done yet; it needs an asynchronous, server-side lookup.

`tests/unit/server/utils/besidka-tools/parity.spec.ts` keeps the registry and
the MCP server in step and writes `config/besidka-tools-surface.json` (run
`pnpm run besidka-tools:surface` after a change): every private tool has an
entry and a shim, each entry is exposed or excluded with a reason, `access`
agrees with the annotations, and every chat description fits. The registry
exports are named `<tool>BesidkaTool`, never default exports: Nitro
auto-imports `server/utils/**`, and a default export would take the file name
(`createDocument`, `deleteArtifacts`) and shadow real helpers.

### Public tools

| Tool | Source |
| --- | --- |
| `list_models` | `providers/index.ts` (curated + models.dev merge), projected by `server/utils/mcp/catalog.ts`; deprecated models hidden by default |
| `list_providers` | `providerMeta` plus the `keyGuides` collection (guide slug and URL per provider) |
| `get_key_guide` | `keyGuides` collection by provider id or slug |
| `get_page` | `guides` and `legal` collections (`byok`, `memory`, `privacy-policy`, `terms-of-use`, `cookie-policy`) |

Every public tool sets `readOnlyHint`, `idempotentHint` and
`openWorldHint: false`. Results are compact JSON text.

No tool uses the toolkit's `cache` option. With no `inputSchema` the toolkit
hands Nitro's cache the whole SDK `extra` argument (request id and every
request header, `cf-ray` included) to hash, so every call would miss, query
`CONTENT_DB` and write a new KV entry, and a caller could mint unlimited keys.
Caching is in `server/utils/mcp/cached-content.ts` instead, with keys that are
constants or a bounded enum, never request input:

| Cache | Key | Used by |
| --- | --- | --- |
| `mcp-key-guide-index` | the constant `all` | `list_providers`, `get_key_guide` (the guide index select) |
| `mcp-public-page` | the page slug (five values) | `get_page` |

Both use `swr: false` and `maxAge: 3600`: one KV entry per key with a one-hour
TTL (Nitro writes `swr` entries with no TTL). A provider, guide or page edited
in a deploy can take up to an hour to appear. The caches are bypassed in dev.
A page that is not published is not cached. `get_key_guide` still runs one
`CONTENT_DB` query for the guide body, by a path that comes from the index and
never from the caller. `cached-content.spec.ts` asserts the keys stay constant.

Nuxt Content stores a page body as a minimark tree, not markdown. Adding a
`rawbody` column to a collection would change the `CONTENT_DB` schema (see
`content.config.ts`), so `server/utils/content/minimark.ts` renders the tree
back to markdown instead. The landing markdown twin shares it.
`:privacy-email-link{}` is resolved from `runtimeConfig.public.privacyEmail`,
the same source as the page component.

### Private tools

All private tools are wrapped by `withMcpPrivateTool` (token and scope check,
call limits, consent, id-only logging, `withSafeToolErrors`). Results are
text only and capped.

| Tool | Scope | Destructive | What it does | Reuses and limits |
| --- | --- | --- | --- | --- |
| `list_chats` | `chats:read` | no | Chats by recent activity with `pinned`, `shared` and `memoryExcluded` flags; `search` (2+ characters) with `searchIn` `all`, `title` or `content`; `projectId` for one project, `pinnedOnly` | `chats/history/cursor`, `search-cursor`, `findChatsMatchingMessageContent` (FTS5 `message_search`), `containsLikeEscaped`. `limit` up to 50; search results up to 200 |
| `get_chat` | `chats:read` | no | Title, project id and name, pinned and memory-excluded state, share settings (the link only with `chats:write`), models used, a `context` summary (counts of outputs, inputs, web sources, generated images, research reports and memory actions, plus up to 20 attached files as `{ id, name }`; since 2.1.0), messages oldest to newest, text parts only | `messages.parts`, `usage.model`. The `context` summary comes from the chat context panel's builder (`server/utils/chats/context/`, `docs/chats/context-panel.md`) over all messages, not only the returned window, and never contains memory bodies. `maxMessages` up to 200, 8,000 characters per message, 100,000 in total (the oldest are dropped first) |
| `get_debug_info` | `chats:read` | no | What support or a developer needs to follow one chat, ids and metadata only (since 5.3.0): `report` (one plain-text block to copy) plus `generatedAt`, `app` (`buildId`, `mcpServerVersion`), `chat` (`slug`, `url`, `projectId`, `branchedFromShare` as a boolean, `memoryExcluded`, `createdAt`, `activityAt`, `pendingApprovals`, `generationLeases` (ids of the messages that hold the generation guard, null if unreadable) and the newest `messages`: `id`, `role`, `createdAt`, `status` of `sent`, `complete`, `empty`, `awaiting-approval` or `failed`, `model`, `provider`, `totalTokens`, `reasoning`, `toolCalls`, `toolErrors`, `toolsDenied`, `pendingApprovals`, and `failure` with `message` and `ref` only for the fixed failure notices Besidka itself stores), `connectors` (`id`, `title`, `host`, `mode`, `enabled`, `status`, `chatState`, `lastErrorCode`; only with `connectors:read` while the `connectors` feature is active, and never in a Besidka chat, where `connectorsNote` says so), `features` (as `list_my_features`; only with `settings:read`) and `contact` | `messages.parts`, `usage`, `listConnectors`, `listChatConnectorStates`, `listMyFeatures`. Never message text, tool input or output, tool error text, file names, keys, tokens, connector addresses beyond the host, or the share slug a branch came from. `slug` is optional: without it only the account-level blocks are returned. An unknown or foreign slug is "Chat not found. Call list_chats to find one.". `maxMessages` 1 to 20, default 10 |
| `get_chat_cost` | `chats:read` | no | The estimated cost of one chat on the user's keys (since 5.4.0): `report` (one plain-text block, rows of at most 40 characters) plus `slug`, `messages`, `truncated`, `firstMessageAt`, `lastMessageAt`, `models` (`model`, `provider`, `replies`, `uncachedInputTokens`, `outputTokens`, `reasoningTokens`, `cacheReadTokens`, `cacheWriteTokens`, `unsplitTokens`, `cost`, `isBlended` for a gateway's blended total, `isEstimated`), `searches` (`provider`, `units`, `billingUnit`, `cost`) and `total` (`amount`, `isEstimated`), the same total as the chat panel | `messages.usage` of the newest 1,000 messages, `getPerMessageCost`, `getChatTotalCost`. `slug` is required over MCP (inside a chat it defaults to the current chat); an unknown or foreign slug is "Chat not found. Call list_chats to find one." |
| `get_usage_stats` | `chats:read` | no | The user's usage for `period` `7d`, `30d` (default) or `all` (since 5.4.0): `report` plus `replies`, `messages`, `chats`, `tokens` by kind, the estimated `cost`, `unpricedReplies`, `models` by replies (the first is the favorite), `activeDays` of `periodDays`, `mostActiveDay`, `currentStreak` and `longestStreak` (UTC days), `generatedAt` and `counts` of projects, artifacts, skills and connectors, each `null` unless the token also has that kind's read scope | One grouped statement over the user's messages and one row of counts; branch copies (messages older than their chat) are left out; KV cache 15 minutes (an hour for `all`); 20 uncached runs per 10 minutes per user, then 429. Chat replies only: background spend is not counted |
| `list_shared_chats` | `chats:read` | no | Chats with a live public share link: expiry, what the link shows, and the link itself (`shareUrl`) only when the token also has `chats:write` | `listMcpSharedChats`, the active-share filter of `chats/share-management`. `limit` up to 50. The link is a capability, so `McpPrivateToolContext.scopes` decides whether `includeShareUrl` is set (`get_chat` does the same for `share.url`) |
| `update_chat` | `chats:write` | yes | Set `title`, `pinned`, `memoryExcluded` and `projectId` (at least one; each field sets the value, never toggles) | `renameChat`, `setChatPinnedAt`, `setChatMemoryExclusion`, `moveChatsToProject` in `chats/lifecycle`. Title up to 200 characters |
| `move_chats_to_project` | `chats:write` | no | Move chats into a project, or out with a null `projectId`; reports moved, already there and not found | `moveChatsToProject`. Up to 100 slugs |
| `delete_chats` | `data:delete` | yes | Hard delete chats with their messages, the memory learned only from them and the files only they produced; chats that are generating a reply are skipped and reported (best effort, see Generation guard below); a chat whose delete throws is skipped with the reason `error` and the rest go on | `deleteChat` (same cleanup as the app), `isChatGenerating`, one chat at a time. Up to 25 slugs (`MCP_DELETE_CHATS_MAX`) |
| `delete_chat_message` | `data:delete` | yes | Delete one message and the files only it produced; the only message of a chat and a chat that is generating are refused | `deleteChatMessage`, `isChatGenerating` |
| `revoke_chat_shares` | `chats:write` | yes | Revoke the public share links of chats; the chats stay | `revokeChatShares`. Up to 90 slugs (a D1 bound-parameter limit) |
| `branch_chat` | `chats:write` | no | Copy a chat, or its start up to a message, into a new chat in the same project; a generating chat is refused | `branchChat` (`chats/branch`). The original is unchanged |
| `list_research_jobs` | `chats:read` | no | Deep research jobs, newest first (since 6.4.0): `jobId`, `chatSlug`, `chatTitle`, `engine`, `preset` or `level`, `modelId`, `gatewayId`, `status`, `startedAt`, `completedAt`, `sources`, `costUsd` (the known part, `null` when nothing is known) and `hasUnknownCost`; filters `status` and `chatSlug` | `listMcpResearchJobs`. `limit` up to 50, `cursor` is the last job id. Needs `research.mcp` |
| `get_research_job` | `chats:read` | no | One job with its limits (`caps`, `costCapUsd`), `progress` (phase and counters, live while it runs), `error` and `resultMessageId` | `readCustomResearchLiveView`. An unknown or foreign id is "Research job not found." |
| `cancel_research_job` | `chats:write` | yes | Cancel a pending or running job, custom or hosted; returns `job` and `cancelled` (false when it had already ended) | `cancelResearchJob`, the same function as the button in the chat. `confirm: true` |
| `list_projects` | `projects:read` | no | Projects by recent activity, optional `search` and `archived`; pinned, archived and memory state | `projects/cursor`. `limit` up to 50 |
| `get_project` | `projects:read` | no | Name, instructions, pinned and archived state, knowledge mode, project memory state (enabled, status, `useAccountMemory`, entry count, and `autoUpdate` `inherit`/`on`/`off`, `effectiveAutoUpdate` and `autoUpdateSource` `project`/`account`), knowledge totals against the limits, knowledge items (id, kind, title, path, media type, sizes, status, `flagged`, `pinned`) | `listKnowledgeItems`. At most 500 items (`KNOWLEDGE_LIMITS.maxItemsPerProject`) |
| `read_project_knowledge_item` | `projects:read` | no | Extracted text of one item, paged with `offset` and `nextOffset` | `getKnowledgeItemText`. 50,000 characters by default, 100,000 at most |
| `create_project` | `projects:write` | no | Create a project (`name`, 1 to 100 characters) and return the same row shape as `list_projects`, with the public id | the insert of `PUT /projects` (`createMcpProject`). No per-user project cap exists, so none is added |
| `update_project_instructions` | `projects:write` | yes | Replace or clear (`null`) the instructions | same rule as `PATCH /projects/[id]/instructions`. 10,000 characters |
| `add_project_note` | `projects:write` | no | Add a note | `createKnowledgeNote` (duplicate check, caps, quota, injection screening, commit). `KNOWLEDGE_LIMITS.maxNoteChars` |
| `add_project_text` | `projects:write` | no | Add text or markdown as a `file` item (`extractor: text`, `.md` names get `text/markdown`). Either `name` and `text`, or `items: [{ name, text }]` (exactly one form) | `knowledgeItemsBatchCreateSchema`, `hashKnowledgeText`, `ingestKnowledgeItems` with `commit: true`. Single: 200,000 characters; batch: 10 items and 200,000 characters in total; the 512 KiB body cap holds for Cyrillic (see Request limits) |
| `update_project` | `projects:write` | yes | Set `name`, `pinned`, `archived`, `knowledgeMode`, `memoryEnabled`, `useAccountMemory` and `memoryAutoUpdate` (at least one). `memoryAutoUpdate` is `inherit` (follow the account switch) or `off` only: `on` makes the background sweep spend the user's key for that project, so it is rejected by the schema and settable only in the app. `inherit` is also refused (400) over a project that is currently `off`, because returning from `off` restamps the cut-over and resumes background spend the user stopped in the app; `inherit` over `on` and `off` over anything are allowed. `memoryEnabled: true` is refused (400) while the project is disabled and its `memoryAutoUpdate` is `on` (unless the same call sends `memoryAutoUpdate: off`), because the restamp would resume the sweep and its background spend; the user turns memory back on in the app. Turning project memory on otherwise restores its state only: it never starts a refresh or calls a model, and it is forward-only (`applyProjectMemoryEnabled` with `forwardOnly`): the project's chats are stamped as already summarized, so the sweep reads only messages written from now on. Earlier chats need Refresh in the app. Fields are applied in order and a later failure leaves the earlier ones written | `renameProject`, `setProjectPinned`, `setProjectArchived`, `applyProjectMemoryEnabled`, `applyProjectUseAccountMemory`, `applyProjectMemoryAutoUpdate` |
| `delete_project` | `data:delete` | yes | Delete a project with its instructions, knowledge items and project memory; its chats are kept and detached. Needs `confirmName`, the exact current project name | `deleteProject` (`projects/lifecycle`). `confirmName` up to 100 characters |
| `update_project_knowledge_item` | `projects:write` | yes | Notes: `title`, `body` and `description`. Any item: `description`, `pinned`, and for PDFs `sendAsNativePdf`. The old text of a note is not kept | the knowledge note update path (caps, injection screening when a TypeSafe AI key is set). Title and note limits of `KNOWLEDGE_LIMITS` |
| `delete_project_knowledge_items` | `data:delete` | yes | Delete knowledge items of one project; unknown ids are skipped and reported | Up to 100 ids (`MCP_KNOWLEDGE_DELETE_MAX_ITEMS`) |
| `list_files` | `files:read` | no | Library files, newest first, with `search` and a `source` filter (`all`, `upload`, `assistant`, `project`), plus the user's storage usage | `getFilesSourceCondition`, `containsLikeEscaped`. `limit` up to 50 |
| `read_file` | `files:read` | no | Text of one file, paged with `offset` and `nextOffset`. Text types only (plain text, markdown, CSV); PDFs and images are refused | 50,000 characters by default, 100,000 at most; files above 2 MiB are refused (`MCP_FILE_READ_MAX_BYTES`) |
| `create_file` | `files:write` | no | Save text as a new file in the library (stored as `text/plain`, keeps its name) and return its id | `persistFile`, `assertUploadContentLength`, quota checks like an upload. Name up to 255 characters, text up to 200,000 |
| `create_document` | `files:write` | no | Render a PDF, Word, PowerPoint or Excel file from a spec the client supplies and save it as a private library file (`source: assistant`). Input: `format`, `title`, `spec` (a JSON object, not a string; `format` and `title` are filled from the arguments, `specVersion` defaults to 1), optional `fileName` and `aiGenerated`. Returns `documentId`, `file` (`id`, `name`, `size`, `type`, `expiresAt`), `format` and `stats`. Since 3.1.0 | `createMcpDocument` (`server/utils/mcp/private/documents.ts`): `checkDocumentSpecInput`, `renderDocument` through `DOC_RENDERER`, `createDocument`, `claimDocumentRender`, `finalizeRenderedDocument`. Serialized spec up to 200,000 characters; 10 renders a minute and 100 a day per user (`MCP_DOCUMENT_RENDER_MINUTE_LIMIT`, `MCP_DOCUMENT_RENDER_DAILY_LIMIT`) on top of the write limit |
| `rename_file` | `files:write` | yes | Change a file's name; the old name is not kept | `assertFileNameCharacters`. 255 characters |
| `delete_files` | `data:delete` | yes | Hard delete files; the extracted text of files that are project knowledge is removed with them. Skipped ids are reported with a reason (`not_found`, `storage_error`, `error`) | `deleteOwnedFiles` (per file, not a batched R2 delete: each file is removed and caught on its own, so a failure keeps what was already deleted), `isFileLinkedToKnowledgeSql`. Up to 100 ids |
| `delete_connector_images` | `data:delete` | yes | Delete every image connectors returned in chats (`files.source = 'connector'`, hidden from every file list). Needs `confirm: true`; up to 3 batches of 90 (270 images) per call so one call stays far under the Workers subrequest limit, `hasMore` asks for another call | `deleteAllConnectorImages` (per batch of 90: the rows, then one R2 batch delete, then the storage cache). Not offered to chat models |
| `list_memory` | `memory:read` | no | Account memory, one project's with `projectId`, or both with `scope: all` | `listMemoryEntries`. The entry caps (30 account, 15 per project, 4 KiB body) |
| `add_memory` | `memory:write` | no | Create an entry (`category`, `title`, `description`, `body`, optional `projectId`) | `createMemoryEntry`. `MEMORY_LIMITS` |
| `update_memory` | `memory:write` | yes | Change category, title, description or body | `updateMemoryEntry`. `MEMORY_LIMITS` |
| `delete_memory` | `data:delete` | yes | Delete one entry | `deleteMemoryEntry` |
| `reset_memory` | `data:delete` | yes | Delete many entries: `scope` `account`, `project` (needs `projectId`) or `all`; `onlyGenerated` (with `all`) keeps what the user or an app wrote. Needs `confirm: true` | `resetMemoryEntries`, `deleteExtractedMemoryEntries`, `clearBackfillWindow`, the memory write limiter |
| `list_connectors` | `connectors:read` | no | Connectors with id, title, host, status, `enabled`, `toolCount`, `enabledToolCount`, `drifted` (tools changed since review), `createdVia` and `updatedAt`, most recent first | `listConnectors`, `countConnectorToolSettings`. Never the address beyond the host, keys, tokens or the last error. `limit` up to 50 (`CONNECTOR_MCP_LIST_LIMIT`) |
| `get_connector` | `connectors:read` | no | One connector: the list fields plus its tools (`name`, `enabled`, `approval`, `serverReadOnly`) and `usage.callsLast30d`; no tool descriptions, they are not stored in D1 | `listConnectorToolSettings`, `countConnectorToolCallsSince`. The same 404 for an unknown id and another user's |
| `add_connector` | `connectors:write` | no | Add a connector by `url` or `presetId`, with an optional `title`. Created switched off, `needs-auth`, `createdVia: 'mcp'`, with the OAuth client id; returns `manageUrl` | `addConnector` (`server/utils/connectors/add.ts`, shared with `POST /api/v1/connectors`): `parseSafeOutboundUrl`, no network call, no credentials input. At most 5 MCP-added connectors may wait switched off (`CONNECTORS_MCP_DISABLED_MAX`), checked in the insert batch; 20 per user |
| `update_connector_tools` | `connectors:write` | no | Turn tools off (`enabled: false`) or end their "Always allow" (`approval: 'ask'`; chat grants are not touched); returns the tool list | `reduceConnectorToolSettings`: an update of existing rows only, all names checked first, nothing changes when one is unknown. Up to 100 tools (`CONNECTOR_MCP_TOOLS_BATCH`) |
| `delete_connectors` | `connectors:write` | yes | Delete connectors with their credentials, tool settings and per-chat settings; revokes the tokens best effort first. Needs `confirm: true`; reports `deleted` and `notFound` | `deleteConnectorsWithRevocation` (`server/utils/connectors/delete.ts`, shared with `POST /api/v1/connectors/delete/bulk`): 10 s revoke deadline, four at a time, the consent-withdrawn log, audit rows kept. Up to 20 ids (`CONNECTOR_MCP_DELETE_BATCH`), the 30 per minute write limit |
| `list_google_connections` | `connectors:read` | no | Since 5.5.0. `{ connections }`: one entry per Google client mode, `clientMode` (`besidka` always, `byo` only for a user who passes the own-client gate), `connected`, `status` (`active`, `needs_reauth` or `null`), `capabilities` (names from `shared/utils/google-scopes.ts`, empty unless `active`) and `connectedAt`. No email, subject, connection id, token, client id, secret or Google content. No feature flag | `listMcpGoogleConnections`: `readGoogleConnection`, `isGoogleByoAllowed` (fails closed) |
| `disconnect_google` | `connectors:write` | yes | Since 5.5.0. `clientMode` (`besidka` or `byo`, required, no default) and `confirm: true`; revokes the grant at Google, clears the tokens and deletes the copies of Google files; reports `disconnected`, `revoked`, `filesDeleted` and `filesPending`. 404 when that mode is not connected. No flag and no gate, as in the app | `disconnectMcpGoogle` over `disconnectGoogleConnection`, the function the app route calls. Its own hourly cap of 10 (`MCP_PRIVATE_DISCONNECT_GOOGLE_RATE_LIMIT`), on top of the write limit |
| `list_skills` | `skills:read` | no | The caller's skills and commands, most recently changed first: `id`, `name`, `description`, `enabled`, `status`, `licenseClass`, `sourceKind`, `sourceUrl`, `sourceRef`, `version`, `pendingVersion`, `filesCount`, `bytes`, `createdVia`, `modelInvocable`, `slashCommand`, `command`, `argumentHint`, `updatedAt`; `kind` `skill` or `command` filters on the command; `nextCursor` | `listMcpSkills`. No text. `limit` up to 50 |
| `get_skill` | `skills:read` | no | One skill: the list fields plus the file list of a version (`version`, default current); with `path`, that file's text up to 200,000 characters and `truncated` | `getMcpSkill`, `loadOwnedSkill`, `readBlobText`. The same 404 for an unknown id and another user's |
| `create_skill` | `skills:write` | no | 1 to 50 text files, 400 KiB in all, with a `SKILL.md`; optional `argumentHint` and, since 5.8.0, `command` (no mode). Saved disabled with `needs-review`; returns `id`, `name`, `licenseClass`, `findings`, `reviewUrl` | `createSkillForMcpClient` (`server/utils/skills/versions/mcp.ts`): `validateSkillEditPath`, `analyzeSkillFiles` (license gate, scanner), `insertSkillWithinLimits`, `buildVersionStatements` |
| `update_skill` | `skills:write` | yes | `id`, `baseVersion` and up to 50 `put`, `delete` or `rename` changes, and/or `command` (since 5.8.0; a command alone needs no `baseVersion`). A pending version; the skill keeps its state and its current version until the user accepts (a new command switches it off with `needs-review`); returns `accepted` (`true` over MCP only when the user said yes to the question, see [Questions to the user](#questions-to-the-user)), `enabled`, `status`, `version`, `pendingVersion`, `sha256`, `findings`, `diffSummary`, `reviewUrl`. A stale `baseVersion` is a 409; a changed `name` is refused | `stageSkillUpdateForMcpClient`: `applySkillChanges` with the license files locked, `prepareSkillVersion`, `computeFindingCounts` |
| `import_skill` | `skills:write` | no | `url` (github.com, with `path` from a pick list) or `archiveBase64` (`.zip` or `.skill`, at most 1 MiB, `fileName` optional); `asUpdateOf` or `name`; `command`. A new skill is saved disabled with `needs-review`; an update waits as a pending version and leaves the skill on or off as it was; returns `kind`, `id`, `findings`, `reviewUrl`, or `{ imported: false, pick }` | `importMcpSkill`: `previewGithubImport` or `readSkillArchive` + `createSkillImportPreview`, then `commitSkillImport` with `connectedApp` (license tick moved to the user's review) |
| `rename_skill` | `skills:write` | no | `id` and `name` (lowercase letters, digits and single hyphens, up to 64, unique, not a reserved name). Rewrites the `name:` line of `SKILL.md` as a `rename` version; disables the skill and sets `needs-review`; returns `warnings` | `renameSkillForMcpClient` over `saveSkillChanges` with `skillSetExtra`. The command is not touched |
| `set_project_skills` | `skills:write` | yes | `projectId` and `skills`, the whole ordered list of `{ skillId, level }` (`always` or `prefer`, at most 20 and 3 `always`). Replaces the pins; an empty list clears them; returns the pins with `state` (`active`, `off`, `needs-review`, `broken`), `alwaysTokens` and `limits`. Only the user's own skills (a foreign id is 404), no broken skill, `always` skills must fit 12,000 tokens; never changes a skill, so an Off skill is pinned but does not load. Counts against the hourly skill-change cap | `setProjectSkills`, the function the app route `PUT /api/v1/projects/[id]/skills` calls. `get_project` adds a `skills` list when the token also holds `skills:read` and the skills flag is on |
| `delete_skills` | `skills:write` | yes | `ids` (1 to 20) and `confirm: true`; `{ deleted, notFound }` | `deleteUserSkill`, one skill at a time (rows, then the R2 prefix). Its own hourly cap of 20 |
| `get_settings` | `settings:read` | no | Reasoning display and default level, favorite models, sidebar pinning, memory and chat search switches. The extraction switch and memory models are shown for reference only. Since 3.2.0 also a `storage` block: `usedBytes`, `totalBytes` and `categories` (`id`, `bytes`, `count` for `aiImages`, `uploads`, `generatedFiles`, `artifacts`, `knowledge`, `skills`), the same numbers as the Storage page. Since 5.7.0 also the image upload settings (`imageUploadFormat`, `imageUploadMaxWidth`, `imageUploadQuality`, null when unset) and `storage.plan` (tier, per-message limits, retention, lifetime transforms, `sharedTransformsLeftThisMonth`) | `getMcpSettings`, `getMcpStorage` (`getUserStorageBreakdown`) |
| `list_my_features` | `settings:read` | no | The caller's client-visible experimental features that they have access to, as on the Labs page (a feature without access is never listed): `key`, `title`, `stage`, `enabled`, `active`, `optedIn`, `variant`. Opting in is not possible over MCP | `loadFeatureRules`, `loadUserFeatureState`, `evaluateFeature`, `isFeatureActive` |
| `list_feature_flags` | `admin:features` | no | Admins only. Every registry flag with stage, roles, rule (enabled, rollout percentage, variants), kill switch and grant counts. Read-only | `listAdminFeatures` (the `/admin` query) |
| `list_feature_access` | `admin:features` | no | Admins only. Grants newest first, filtered by `flag`, `userId` or exact `email` (an unknown user is a 404 either way); with a user filter also that user's roles. User ids only, never email, name or reason | At most 100 rows (`MCP_FEATURE_ACCESS_LIMIT`), `truncated: true` when there are more |
| `set_feature_access` | `admin:features` | yes | Admins only. `access` `allow`, `deny` or `clear` for one user (`userId` or `email`) and one registry flag, optional `expiresInDays` (1 to 365) and `reason` (200 characters, kept in the audit log only). Echoes the user id only (`expiresAt` as an ISO string, while `list_feature_access` uses unix seconds, as the admin API does). Cannot touch rules, rollouts, the kill switch or opt-ins | `setFeatureGrant`, `revokeFeatureGrant` with an MCP actor; 30 per minute and 60 per hour |
| `update_settings` | `settings:write` | yes | Set `reasoningExpanded`, `reasoningAutoHide`, `defaultReasoningLevel` (`null` clears it), `favoriteModels`, `favoriteGatewayModels`, `sidebarPinned`, `memoryEnabled`, `chatSearchEnabled`, and since 5.7.0 `imageUploadFormat`, `imageUploadMaxWidth` and `imageUploadQuality` (each `null` clears it; they apply only while the user's plan has image transforms). Keys that are not listed are dropped by the tool input schema before the handler runs, not refused (the strict schema in `updateMcpSettings` is a second guard for direct callers). `favoriteModels` and `favoriteGatewayModels` are replaced as a whole, so a client reads `get_settings` first and sends the full list or map. `memoryEnabled: true` is refused while it is off and automatic extraction is on, or any of the user's projects has automatic updates set to `on`, because turning it on would resume that background extraction | `applyUserSettingsUpdate`, the same schemas as `PATCH /profiles/settings` (`shared/utils/user-settings-schemas.ts`) |
| `set_profile_photo` | `settings:write` | yes | `fileId` (an image the user owns) or `imageBase64` (about 360 KB at most under the body cap), exactly one. Saved as it is, no crop; the previous photo is deleted. 5 a minute and 20 an hour; returns `{ updated, size }` | `setProfilePhotoFromTool` (`server/utils/profile-avatar/tool-input.ts`), `storeProfileAvatarBytes` |
| `delete_profile_photo` | `data:delete` | yes | `confirm: true`; `{ deleted }` | `deleteProfileAvatar` (`server/utils/profile-avatar/store.ts`) |
| `send_feedback` | `feedback:write` | no | `message` (1 to 4000) and/or `rating` (1 to 5); 1 or 2 stars need a message. Text only, always linked to the account and named with the account name. Refused while the `feedback` flag is closed for the user (404 `feature_unavailable`). One a minute and ten a day, shared with the web form; returns `{ sent, reference, receiptEmailed }` | `sendFeedbackFromTool` (`server/utils/feedback/tool.ts`) over `submitFeedback`, see `docs/feedback.md` |
| `list_artifacts` | `artifacts:read` | no | Artifacts by recent change with `id`, `title`, `kind`, `version`, `updatedAt`, `originChatSlug` (null when the chat is gone), `activeShares` and `takenDown`; optional `query` (title), `kind`, `limit` and an opaque `cursor` | `listArtifacts` (the library query). `limit` up to 50; the cursor is a base64 offset, so a page can shift when artifacts change between calls |
| `get_artifact` | `artifacts:read` | no | One version's full content (latest by default), `title`, `kind`, the list of version numbers and `deletedVersions` | `readArtifactVersion`, `getArtifactDetail`. Content up to 512 KB; a taken-down artifact is refused (451) |
| `list_artifact_shares` | `artifacts:read` | no | Active public links of one artifact: URL, `createdVia`, `createdByApp`, `pinnedVersion`, `expiresAt` | `listArtifactShares` (active only) |
| `create_artifact` | `artifacts:write` | no | Create an artifact from a `kind`, a `title` (120 characters) and `content`; returns `id`, `version: 1` and `url_in_app` (`/chats/artifacts?artifact=<id>`) | `createArtifact` with `createdVia: 'mcp'`. Content up to 200,000 characters, then the store's 512 KiB version limit and the shared storage allowance (413 `Storage is full`, folded into the message). `react` needs `artifacts.react` |
| `update_artifact` | `artifacts:write` | no | New version from exactly one of `edits` (1 to 20 pairs) or `content`; optional `title`. Older versions are kept | `applyArtifactEdits`, `appendArtifactVersion` with `expectedVersion`. At most 50 versions |
| `revoke_artifact_shares` | `artifacts:write` | yes | Revoke links by `shareIds` or by `artifactIds` (exactly one, 1 to 50); `{ revoked, notFound }` | `revokeArtifactShares` (soft revoke; the artifacts stay) |
| `share_artifact` | `artifacts:share` | no | Public link for one artifact: `expiresInDays` 1 to 30 (required), optional `pinnedVersion`; returns `shareId`, `url`, `expiresAt`, `warnings`. Storage and bridge forced off, never indexed | `createArtifactShare` with `createdVia: 'mcp'`, `detectSharePii`, the account share caps (10 new links in 24 hours, 25 active, `shared/utils/artifact-share-policy.ts`), `artifacts.share` flag |
| `delete_artifacts` | `data:delete` | yes | Delete 1 to 20 artifacts with versions, links and viewer storage, or one version of one artifact with `version` (6.7.0); `confirm: true` required; `{ deleted, held, notFound }`, plus `deletedVersion` for one version. Report rows survive, legal-hold artifacts are `held` | `deleteArtifacts` (`MCP_ARTIFACT_DELETE_MAX_IDS`), the delete limiter |

Notes:

- The project routes resolve the project from route params
  (`resolveKnowledgeProject`), so `server/utils/mcp/private/projects.ts` has
  its own lookup with the same rules: `decodeKnowledgeEntityId` for the
  internal id, then a `(id, user_id)` match. A foreign or malformed id is a
  404.
- `list_chats` reimplements a reduced version of the history route (no
  separate pinned list; `pinned` is a flag on each chat) from the same
  helpers, because the route keeps its logic inline. Changes to history
  search should be mirrored there.
- Writes go only through the functions the HTTP routes use, so the knowledge
  caps, quota and injection screening, and the memory compliance gate
  (never-store list, sensitive topics, see `docs/memory-architecture.md` 3.5)
  and the optional TypeSafe AI memory check run unchanged. The memory and
  knowledge write rate limits of those routes apply too.
- Memory entries written through MCP are stored with `origin: 'user'` (the
  user authorized the client to write for them) and
  `complianceOrigin: 'mcp'`; the client id is in the wide event. A separate
  `'mcp'` origin would need `app/utils/memory-entry-labels.ts` and the
  extraction code to learn it.
- The chat memory-write lock (`presetUntrustedContent`) guards Besidka's own
  chat model after a web search. It does not apply here: the external agent
  writes with the user's explicit `memory:write` grant, and the compliance
  gate still runs on every write.
- Model and tool selection are out of scope for now. Sending messages and
  the other exclusions are deliberate, see
  [What MCP does not do (and why)](#what-mcp-does-not-do-and-why). Documents
  arrive as text, see [Files and documents](#files-and-documents-text-route).
  The UI creates documents in a chat (the `create_document` chat tool, the
  browser or the renderer Worker renders the file); MCP has no chat, so
  `create_document` over MCP takes the client's spec and renders it on the
  Worker, see [Rendered documents](#rendered-documents-create_document).
- Every write goes through the same lifecycle functions as its HTTP route
  (`server/utils/chats/lifecycle.ts`, `projects/lifecycle.ts`,
  `files/delete-files.ts`, `settings/apply-user-settings.ts`), which the
  routes were changed to share. The tools do not reimplement the SQL.
- **Deletes are permanent, like in the app.** There is no trash and no undo.
  D1 Time Travel is a disaster-recovery tool for the whole database
  (`docs/d1-restore-reconciliation.md`), not a per-user undo. The guard rails
  are in the contract: every destructive tool sets `destructiveHint: true`
  so a client asks the user first; `delete_project` needs the exact project
  name as `confirmName`; `reset_memory` needs `confirm: true`; the batch tools
  have caps; a chat that is generating a reply is skipped or refused for
  delete, branch and message delete (`isChatGenerating`, a best-effort check
  of the generation lease, not a lock: a reply that starts between the check
  and the write is not stopped); `delete_chats` takes at most 25 slugs; all
  writes share the 30 per minute write limit; and the deletion tools need the
  separate `data:delete` scope and share a 20 per hour fixed-window limit. A client that does not ask the user before a destructive call still
  cannot get past these caps, but it can delete what the user connected it to
  delete, which is why the write scopes are off by default.
- `update_chat` and `update_project` set values, never toggle. Fields are
  applied one after another, so a failure part way leaves the earlier fields
  written (the tool descriptions say so and name the order); retrying the
  call finishes the rest. `update_project` never starts a project memory refresh and
  never calls a model: turning project memory on only restores its state, as
  the toggle in the app does before a refresh is requested. Re-enabling is
  forward-only: the chats of the project are stamped as already summarized
  (`projectMemorySummaryUpdatedAt`), so the background sweep does not read
  messages written while memory was off and cannot spend the user's key on
  them. The web toggle is unchanged. `update_chat` with `memoryExcluded:
  false` does the same for that chat (`memoryExtractedAt` and
  `projectMemorySummaryUpdatedAt`).
- `delete_project` keeps the project's chats and detaches them
  (`project_id` becomes null), as the app does. It deletes the project's
  instructions, knowledge items and project memory.
- `list_files`, `read_file` and `create_file` act on the file library
  (`list_files` filters by `search` and by `source`: `all`, `upload`,
  `assistant` or `project`). `read_file` reads text
  types only and caps the object at 2 MiB before reading it. `create_file`
  stores the text as `text/plain`, counts it against the storage quota and
  gives it the normal upload expiry; unlike project notes the text is not
  screened for prompt injection (the tool description says so); to make text project knowledge use
  `add_project_text`. `delete_files` also removes the knowledge text of a
  linked file, so a file cannot be deleted while its text stays searchable.
- `create_document` is the one tool that renders a file (see
  [Rendered documents](#rendered-documents-create_document)). It takes the
  spec as a JSON object, because a spec passed as a string would be escaped
  twice and could pass 512 KiB. The `inputSchema` is a flat object
  (`z.looseObject` for `spec`, so `tools/list` stays small and the root is
  `type: "object"`: Anthropic, OpenAI strict and Gemini clients reject a
  root `oneOf` or `anyOf`); the per-format shapes live in the tool
  description and `parseDocumentSpec` is the only validator.
- `get_settings` returns `memoryExtractionEnabled`, the memory models and
  nothing about keys, so a client can explain why extraction is off, but
  `update_settings` cannot change them (see the exclusions below). Since
  3.2.0 it also returns the `storage` block (used bytes, the allowance and the
  breakdown by category). It is read-only and sits behind `settings:read`
  because it holds counts and sizes, no names or content; space is freed with
  `delete_files`, `delete_artifacts` and `delete_project_knowledge_items`.
- `create_project` needs no extra gate: `withMcpPrivateTool` already applies
  the consent check and both MCP call limits (`MCP_PRIVATE_TOOL_RATE_LIMIT`,
  `MCP_PRIVATE_WRITE_RATE_LIMIT`). `PUT /projects` has no consent check of its
  own, no extra limiter and no project cap, so the tool has none either. The
  agent should call `list_projects` first; the tool does not look for a
  same-name project, and two projects with one name are allowed in the app.
- `add_project_text` with `items` runs one `ingestKnowledgeItems` call, so
  the batch is one commit and one knowledge write limit hit. Duplicates inside
  the batch or of existing items come back under `skipped` (`index`, `name`,
  `reason`); the call fails with `409` only when nothing was added, like the
  single form.
- `read_project_knowledge_item` does not return the text of a flagged item
  (suspected prompt injection) unless the caller passes `includeFlagged:
  true`. The default answer is the metadata (`id`, `title`, `status`,
  `flagged: true`), `textWithheld: true` and a `note` that explains why; the
  text is not even read from R2. The tool description tells the agent to set
  the flag only when the user asked to read that item and to treat the text as
  data.
- `list_chats` and `list_projects` validate `cursor` before querying: it must
  parse, and its row id must decode with the canonical public-id decoder
  (`decodeKnowledgeEntityId`); a search cursor must be a valid offset. A bad
  cursor is a `400` tool error asking the caller to omit it, never a `500`
  or a silent restart from the first page.

### Google connections (5.5.0)

`list_google_connections` and `disconnect_google` (child 11 of the Phase 3b
stack, `docs/google.md`, section 11) make the user's Google connection
visible and removable, and never expose Google data
(`docs/legal/prechecks/google.md`, row 5: a user-authorized MCP app is a
third party).

- **A dedicated read tool, not an extension of `list_connectors`.**
  `list_connectors` answers a generic 404 when the `connectors` flag is off
  (`assertMcpConnectorsAvailable`), but Google status needs only a session in
  the app, so a user with Google connected and Connectors off must still see
  it. It is also a paginated list of remote MCP servers by id and host with a
  fixed output contract; Google has no connector id, and one block per page
  would repeat. The scope is the same, `connectors:read`.
- **Status is built field by field.** The result never spreads the stored
  connection, so the Google account's email and subject, the connection id,
  the granted scope URLs, tokens and the client id and secret cannot reach
  it (`tests/unit/server/utils/mcp/private/google.spec.ts` asserts on the
  serialized output). A `revoked` row (a disconnect whose cleanup still
  runs) reads as not connected. `needs_reauth` is `connected: true` with no
  capabilities: the user must connect again in the app.
- **The own client stays hidden from users without it.** The `byo` entry
  exists only for a caller who passes `isGoogleByoAllowed`, the gate the app
  uses (a verified email and `google.byo`, open to any user who has the flags
  since BES-478; the owner decision of 2026-11-28 and 2026-11-29). A gate that
  cannot be checked hides it, and so does `NUXT_FEATURES_DISABLED=google.byo`
  for every user, admins included. This is narrower than the app, which
  still shows a user who lost the flag a leftover connection with a reduced
  card: over MCP that user sees no `byo` entry.
- **Disconnect needs no flag and no gate.** It calls
  `disconnectGoogleConnection`, the function behind
  `POST /api/v1/google/connections/disconnect`, so the revoke at Google, the
  deletion of the copies and the logging are identical, and a user who lost
  the flag can still end their own client's connection with `clientMode: 'byo'`.
  `clientMode` is required with no default, so the destructive direction is
  never guessed. A mode with nothing to disconnect, for a caller who never
  had it as well, answers the same 404. Guard rails: `confirm: true`,
  `destructiveHint`, the write limit and an hourly cap of 10.
- **Chat exposure.** `list_google_connections` is offered to chat models in
  the read tier (it returns no Google data, so it is a Besidka read that sets
  no Google taint and is not in `GOOGLE_SPREADING_BESIDKA_TOOLS`).
  `disconnect_google` is excluded from chats, the strictest option the
  registry has: in a chat that holds Google data it would delete the copies
  the chat is using (`docs/besidka-tools.md`).
- **What there is no tool for.** MCP cannot connect Google (the OAuth
  redirect needs the user's browser and a consent screen) and cannot store,
  replace or remove the owner's client id and secret (no tool takes a
  credential). Both stay in the app, API Keys, Google tab.
  **Revisit when** a connect link the user opens in the app can complete the
  flow without the agent seeing a code or a secret.

### Files and documents (text route)

There is no binary upload through MCP: no ZIP, PDF, image, XLSX or PPTX. An
agent adds a document as the text it extracted, with `add_project_text`:
a spreadsheet as CSV or a markdown table, one item per sheet or per file,
named after the source (`timesheet-2026-09.csv`); slides as markdown with one
heading per slide; a PDF or Word document as markdown. The `items` form puts
up to 10 of them into a project in one call. A project is created first with
`create_project` when it does not exist (check `list_projects`).

Why text and not bytes:

- MCP clients such as claude.ai read Google Drive files and chat attachments
  as text through their own connectors. The model never holds the bytes, so
  it cannot pass a file on. A base64 argument would also cost output tokens
  for every byte and would exceed the 512 KiB request body limit for any file
  of a realistic size.
- Besidka's own extraction (PDF, DOCX, XLSX and the text formats) runs in the
  browser, see `docs/project-knowledge-design.md` 7.1. Extraction inside the
  Worker is K4, not built. PPTX is not supported even in the web UI (K4,
  `officeparser`), so slides can only come as markdown text.
- The text then takes the normal knowledge path: caps, quota, duplicate check
  and injection screening of `ingestKnowledgeItems`.

Body budget: `MCP_MAX_AUTHENTICATED_REQUEST_BODY_BYTES` is 524,288 bytes.
`JSON.stringify` leaves Cyrillic raw (2 bytes per character in UTF-8) and
turns `\n`, `"` and `\` into 2 bytes, so the worst case is 2 bytes per
character: 200,000 characters are at most 400,000 bytes, which leaves about
124 KB for the JSON-RPC envelope, the project id and the names (10 names of
200 Cyrillic characters are 4 KB). The batch total is therefore the same
200,000 characters as the single limit. `project-text-body-size.spec.ts`
builds the real `tools/call` body and fails if the limits stop fitting. Not
covered: scripts with 3 bytes per character (CJK) or a client that escapes
non-ASCII as `\uXXXX`; such a body can pass 512 KiB and the guard answers
`413` before the tool runs.

If it is ever needed: an upload-session tool that returns a one-time `PUT`
URL, never a base64 argument. It needs extraction inside the Worker, within
the CPU time and 128 MB memory limits and with the existing ZIP-bomb caps. A
new upload route must read the body with h3 `readRawBody`: Workers pre-buffers
request bodies, and a custom stream reader hangs (see Request limits).

### Rendered documents (`create_document`)

`create_document` (`files:write`, since 3.1.0) lets an external agent write a
spec and get a real PDF, DOCX, PPTX or XLSX saved into the user's library.
It renders on Besidka's own `DOC_RENDERER` Worker, so it spends no provider
key and needs no consent beyond `files:write`: creating a file was already
allowed by that scope, and a document format does not widen what the client
can read.

- **Gate.** Inside the handler (never the toolkit `enabled` guard, so the
  tool stays in `tools/list`): `documents`, `documents.mcp` and the flag of
  the requested format (`documents.pdf|docx|pptx|xlsx`) must be on for the
  user, evaluated without a request (`evaluateFeature` with the user's
  state), and the user's own Labs toggle must not be off. Any failure is the
  same 404, "Document creation is not available for this account".
- **Input checks, in order.** Flags, then `JSON.stringify(spec).length` up to
  200,000 characters (before parsing), then `checkDocumentSpecInput` (the
  chat tool's validator) with the top-level `format` and `title` overriding
  the spec's own. A bad spec returns up to 10 `path: message` lines, never
  the document text. Then image ids: only PNG, JPEG or WebP files of the caller
  (`resolveOwnedImageFiles`; WebP and oversized images are converted at
  render time); another user's file, a non-image and an unknown
  id all give the same "Unknown image fileId" answer. Only then the render
  budget is consumed.
- **Body ceiling.** The 512 KiB authenticated request cap holds for 200,000
  Cyrillic characters (2 bytes each, about 400 KB), asserted in
  `create-document.spec.ts`. CJK text (3 bytes) above about 170,000
  characters gets the guard's `413` before the tool runs; the tool
  description says so.
- **Render.** A `documents` row is created (`createdVia: 'mcp'`, no chat, no
  provider, no model), its spec is written to R2 and the row is claimed
  (`rendering` with a 120 s lease). Images are read from R2 one object at a
  time. The renderer gets `provenance: { model: null, createdVia: 'mcp',
  aiGenerated }`: the file metadata says it was rendered by Besidka from
  caller-supplied content and asserts AI origin only when the client passes
  `aiGenerated: true` (the tool description tells clients to do so for
  AI-written content). The same flag is stored as `documents.ai_generated`
  (nullable, no SQL default; `true` for chat documents). Display reads it
  through `isDocumentAiGenerated`: a stored value wins, and `NULL` (rows from
  before the column) means AI for chat and not AI for `mcp`. The Documents
  library shows the "Connected app" source badge for every MCP document and
  the AI badge only when the helper says so; the file manager hides its AI
  badge on a non-AI MCP document and shows a neutral "App" marker instead (the
  "Generated by AI" tab still lists those files, because the tab filters on
  `files.source`). `finalizeRenderedDocument` stores the file
  (`source: assistant`, quota and retention like an upload) and marks the
  row `ready`. A caller's `fileName` renames the stored file afterwards and
  gets the format's extension when it lacks it.
- **Failures.** The row becomes `failed` with an `errorCode`
  (`spec_invalid`, `bounds_exceeded`, `asset_invalid`,
  `spec_version_unsupported`, `render_failed`, `output_invalid`,
  `quota_exceeded`, `renderer_unavailable`), the spec object is deleted and
  `spec_r2_key` is cleared; no row stays `rendering`. A caller can fix its
  own mistakes, so spec, bounds, image, version and render failures are 422
  with a readable message, a full library is 413 with the current usage (no
  orphan file or object), and the budget is 429. A renderer outage (503)
  stays the generic tool error because `withSafeToolErrors` masks every 5xx.
- **Limiter.** `consumeDocumentAllowance`: 10 renders a minute and 100 a day
  per user, in KV under `mcp:rate-limit:document-minute` and
  `mcp:rate-limit:document-day` (`createAuthRateLimitStorage`, like the
  artifact share limit). A refused KV write counts as "too close together"
  (429), not as a pass. The chat route's own bucket (10 a minute,
  `documents-render-rate-limit`) is separate.
- **Not here.** `update_document` and `list_documents` (documents are files:
  `list_files` and `read_file` cover them), binary upload, and any spec
  written with the user's key.
- **Abuse watch.** The renderer is free compute for a signed-in user:
  watch `attributes.mcp` in the Axiom dashboard `besidka-mcp-tool-calls` and
  the per-user caps.
- **Open decision (BES-296).** A published JSON Schema of the spec (for
  example `z.toJSONSchema` at a public URL) instead of the shapes in the
  description is not built: decide after trying the tool with Claude and
  ChatGPT clients.

### Sending messages (not built)

There is no `send_message` tool, by decision (owner, 2026-10-30). Every tool
above reads the user's data or changes their own records; none starts work
that spends the user's provider keys. That boundary is kept on purpose:

- **No guaranteed human approval per call.** claude.ai asks before a tool
  call, but Claude Code in auto mode, CLI harnesses and MCP servers that call
  other MCP servers may not. An agent that reads a prompt-injected page could
  then spend the user's keys, and the server cannot tell an approved call from
  an injected one. This breaks the rule that spending on a user's key needs
  their explicit consent.
- **Little distinctive value.** The caller is already a model with its own
  provider access. Relaying a prompt to another model through Besidka adds a
  hop; the only thing Besidka adds is the answer landing in chat history. A
  full mobile client is the PWA's job, not the MCP server's.
- **Legal cost.** A send through MCP is a new processing route. It would have
  to pass the per-provider Art. 49(1)(a) transfer consent that the chat UI
  shows before a send (`docs/legal-memory-sensitive-data.md`), and it needs
  updates to `docs/legal/dpia.md` and `docs/legal/art30-record.md`.
- **Engineering cost.** The generation lease and heartbeat
  (`docs/chats/stuck-generation-guard.md`), a returned result instead of a
  stream, and cost and web-search accounting would all need an MCP path.

The wider list of things MCP deliberately does not do is in
[What MCP does not do (and why)](#what-mcp-does-not-do-and-why).

**Revisit when** the [MCP tool calls dashboard](https://app.axiom.co/besidka-tnqd/dashboards/uid/besidka-mcp-tool-calls)
shows the private tools used by people other than the owner, or a user names
a concrete workflow that needs it.

**If it is ever built, start with a draft, not a send.** A tool such as
`create_chat_draft` would create a chat with an unsent message and return its
URL. The user presses send in the app, so consent, spend, the lease and
streaming all run on the normal path and the MCP call costs nothing. No tool
creates chats today, so this is a new tool, not a change to an existing one.

## What MCP does not do (and why)

The per-user tools cover what a person can do in the web UI except chatting.
Some things are left out on purpose, and some are impossible, not omitted.
Each exclusion has a reason and a point at which to look at it again. Do not
add one of these tools without reading its entry first.

Connectors (built in 4.0.0, see item 9) and skills (built in 5.0.0, see
item 10) follow the same boundary: MCP may add a connector or a skill switched
off, list it, reduce what it may do and delete it, but never enable it,
connect it, give consent, approve a call, set "Always allow", grant script
permission or import from a URL. The tool rows are in the tool table below,
and the design is in `docs/connectors.md` and `docs/skills.md` (section 11).

#### Feedback (6.0.0)

`send_feedback` is the one tool that sends something to a person outside the
user's data: the owner. It spends no key and publishes nothing, and it moves
nothing out of the list below. The receipt email (the user sees the exact
text an app sent in their name), the stored channel and app name, and the
hard limits (one a minute, ten a day, shared with the web form) stand in for
a per-call approval. No files: a remote client cannot pass real bytes in a
useful size, and a `fileId` input would let a model move the user's files,
connector images or Google copies to the owner. In chats it asks every time,
shows the exact text under "Text to send", and is never offered in a send
that holds Google data. While the `feedback` flag is off for the user, chats
do not offer it at all; MCP keeps it in `tools/list` (like
`create_document`) and the handler answers 404 `feature_unavailable`.
Details in `docs/feedback.md`.

#### Research jobs (6.4.0)

`list_research_jobs`, `get_research_job` and `cancel_research_job`
(`server/utils/mcp/private/research.ts`) cover custom research and the
research agents of a provider. Canceling only ends spending, so it needs no
scope of its own; it is marked destructive, because the user paid for a run
that then has no report. The tools return counters, limits and states, never
the topic, the search queries or the addresses of the sources: the report and
its sources are read with `get_chat`, under its rules. A chat does not get the
tools, because the research card shows and cancels the run there. While the
`research.mcp` flag is off for the user, the tools stay in `tools/list` and
the handler answers 404 `feature_unavailable`.

### Left out on purpose

1. **Anything that spends the user's provider keys.** No `send_message`
   (the decision and its reasons are in
   [Sending messages](#sending-messages-not-built)), and the same boundary
   covers memory import, "Update memory now" (extract now), the instruct
   preview, memory backfill, project memory refresh, chat title generation,
   the share personal-data check and deep research. A research run can be
   listed, read and canceled, but neither started nor stopped with a report:
   the report is written with the user's key, so "Write report now" stays in
   the app. `create_document` is not
   an exception: Besidka never writes the spec with the user's key over MCP,
   the client supplies it and the Worker only renders it. Why: a tool call cannot
   prove that a human approved it, an injected prompt could drain the user's
   key, and spending on a key needs the user's explicit consent in Besidka.
   For the same reason `update_project` and `update_settings` only restore
   state and never trigger a refresh or an LLM call, and why
   `update_project`'s `memoryAutoUpdate` takes only `inherit` and `off`, and
   `inherit` only over a project that is not `off`: those can only reduce what
   the background sweep reads, while `on` and leaving `off` (the explicit
   per-project opt-in to background spend) are set in the app. **Revisit when** the
   `create_chat_draft` idea in the section above is built, or the dashboard
   shows other users on these tools and a concrete workflow needs one.
2. **Creating or updating a public chat share.** `list_shared_chats` and
   `revoke_chat_shares` exist (they only reduce exposure); publishing does not.
   Why: a public link is outward-facing and cannot be recalled from caches
   and copies, a prompt-injected call could publish a private chat, and the
   in-app flow shows the personal-data check and the share options first.
   **Revisit when** there is a way to make the user confirm the publication
   outside the agent's reach, for example a draft share the user activates in
   the app.

   **Exception, artifacts only (owner decision 2026-11-07, built in 3.0.0,
   ticket A-8).** A new scope `artifacts:share` lets an app create a public
   link to an artifact with `share_artifact`. Chat shares stay excluded. The
   exception is bounded so that a prompt-injected call does as little harm as
   possible:
   - `artifacts:share` is its own scope, unticked by default on the consent
     page, so no existing grant reaches it (consent is stored by scope name,
     see [Scope upgrades for existing clients](#scope-upgrades-for-existing-clients));
   - a share created over MCP always expires within 30 days (`expiresInDays`
     is required, 1 to 30), is always `noindex` (the `/artifacts` route
     rule, no switch), returns the link as `https://<host>/artifacts/<token>`, and has the viewer storage and the LLM bridge switched off
     (neither is an input);
   - the account share caps apply (10 new links in 24 hours across the app
     and MCP together, 25 active, and 10 active per artifact);
   - the deterministic personal-data detectors run on the shared version and
     their kinds are returned as `warnings` (the model-based check would spend
     the key, so it is skipped), and the tool description says that anyone
     with the link can open the artifact and report it;
   - the artifact runtime is a separate, sandboxed origin
     (`besidka-artifacts.chernenko.workers.dev`), so a shared artifact cannot
     reach the user's session;
   - `revoke_artifact_shares` (`artifacts:write`) withdraws it, the in-app
     share list shows the link as created by the connected app (its OAuth
     client name), and every public artifact page has a Report button;
   - the viewer storage and the model bridge are never exposed over MCP.

   Why artifacts and not chats: an artifact is a self-contained output the
   user asked an agent to build and usually means to show, while a chat holds
   the whole conversation, including whatever personal data was in it.
   **Revisit when** the draft-share idea above exists; then MCP shares of
   artifacts move to the same confirm-in-app flow.
3. **"Allow anyway" on a knowledge item flagged as a possible prompt
   injection.** Why: it is the override of the injection screen. An agent
   that reads the flagged text could un-flag itself, which defeats the screen
   (`read_project_knowledge_item` already withholds flagged text unless the
   user asked for it). `update_project_knowledge_item` cannot touch the
   flag. **Revisit when** the screen has a signal that a human, not the
   reading agent, decided.
4. **Settings that authorize spend or change the data recipient:**
   `memoryExtractionEnabled`, the memory models and gateways, the TypeSafe AI
   roles (and the about-me text and consents). Why: each lets background work
   run on the user's key or sends the user's text to another provider, which
   needs the consent flows of the app. `update_settings` also refuses
   `memoryEnabled: true` while memory is off and automatic extraction is on
   or any project has automatic updates set to `on`, because the switch would
   resume background extraction. `update_project` likewise refuses
   `memoryEnabled: true` over a disabled project whose automatic updates are
   `on`. (Turning memory back on in the app moves the
   cut-over of every `on` project to that moment, so the period memory was off
   is never read.) **Revisit when** an unattended
   change is made harmless, for example a spend cap the server enforces.

   **Connectors** (4.0.0) are a data recipient too, which is why they are
   bounded: `add_connector` creates the connector switched off and makes no
   request to the address, so nothing is sent anywhere until the user
   connects and enables it in the app, behind the per-connector consent
   screen (see item 9).
5. **Keys, sessions, connected apps, consents, push, email, password, 2FA,
   passkeys and account deletion.** Why: they are security and legal acts that
   must stay human. An app that could add a key or end a session could widen
   its own reach or lock the user out. **Revisit when:** not planned.
6. **Feature rules, rollout percentages, variants, the kill switch, Labs
   opt-ins, the experiments objection and role management.** MCP can read the
   caller's own features (`list_my_features`) and, for admins, change one
   user's grant (`set_feature_access`, scope `admin:features`: allow, deny or
   clear one feature for **one** user); nothing else. Why: a rule or rollout
   change (rollout percentage, A/B variants, allowed roles or the on/off
   switch for everyone) affects every account at once, so a prompt-injected
   admin agent could switch a feature on or off for everyone with one call,
   and no per-call approval reaches the human. Those settings stay in the
   `/admin` UI, behind a confirmation. An opt-in (Labs) authorizes spending
   the user's keys (item 1); the objection is a GDPR Art. 21 act of the user;
   roles widen who is an admin or tester. No tool imports `setFeatureRule` or
   writes `feature_flag_rules` (the tool-scopes spec checks the sources).
   **Revisit when:** the server enforces a cap on rule changes (for example at
   most a small rollout step per day, with automatic rollback), or a rule
   change made over MCP stays pending until the admin confirms it in the app;
   not planned for opt-ins; for roles, when the owner asks for tester
   management from an agent.
7. **Legal notice emails, consent versions and legal notice email
   opt-outs** (BES-396). No tool reads or writes `legal_notice_approvals`,
   `legal_consent_version_approvals` or `legal_notice_email_optouts`, and the
   writers in `server/utils/legal/admin.ts` refuse any actor that is not the
   admin UI (`actor.kind` other than `ui` answers 403), so an admin token with
   `admin:features` cannot reach them either. Why: approving a notice emails
   every user and approving a consent version asks every user to agree again;
   on 2026-11-15 notices scheduled by agents mailed every user three times in
   one morning. Only the owner decides this, in `/admin/legal`, behind a
   confirmation that states the number of recipients (see `docs/legal.md`,
   "Owner approval in the admin area"). **Revisit when:** not planned.

8. **The Besidka tool permissions and the `besidka-tools` opt-in**
   (BES-394 L8). No tool reads or writes `besidka_tool_permissions`, and no
   tool changes the opt-in. Why: a permission decides which of the user's
   tools a model may run in a chat and whether it must ask. "Always allow" and
   "Blocked" are the user's answer to "may a model do this without me
   looking", and an agent that could set them could widen its own reach
   (the same reason as items 1 and 6, and as the connector "Always allow" in
   `docs/connectors.md`, section 11). They are set in Labs, in the Tool
   permissions panel (`docs/besidka-tools.md`). The same holds for the
   Google tool permissions (BES-454: `google__` rows in the same table,
   Blocked, Needs approval or, since BES-465, Always allow for the own-client
   tools only, set from the Google panel on Connectors): no
   tool reads or writes them, and `config/mcp-surface.json` is unchanged.
   The per-chat Google switches (BES-454, child 3:
   `besidka_chat_settings.google_services_off`, the `GET` and `PUT
   /api/v1/chats/[slug]/google-tools` routes, one switch per service per chat)
   are neither readable nor writable over MCP either, and `get_chat` does not
   show them.
   **Revisit when:** a tool can only lower access (set Blocked or Needs
   approval, never Always allow) and a user names a workflow that needs it.

   The same holds for the memory write permissions (BES-470, BES-472): the
   Blocked, Needs approval and Always allow mode of `memory_write` (and the
   Blocked and Needs approval mode of `memory_forget`, which has no Always
   allow), stored as two rows in `besidka_tool_permissions` and set
   on `/profile/memory`. They are not exposed either: not in `get_settings` or
   `update_settings`, not in the Besidka tools registry and not as a tool, and
   `config/mcp-surface.json` is unchanged (a spec asserts that no
   memory-permission text appears in it). An agent that could set Always allow
   could lift the approval that stops web or file content from steering what
   is saved to memory. See `docs/memory-architecture.md`, section 3.21.

9. **Enabling a connector, starting its sign-in, entering secrets and
   "Always allow" on tools** (C-9, 4.0.0). The connector tools can list,
   add (switched off), turn tools off or back to ask, and delete. They
   cannot:
   - **switch a connector on.** Enabling opens a new data channel to a new
     recipient and needs the per-connector consent screen
     (`CONNECTOR_CONSENT_REQUIRED`); `add_connector` has no `enabled` input
     and `update_connector_tools` has no connector-level field;
   - **start OAuth or connect.** The Connect flow (discovery, consent, PKCE
     sign-in) runs from the app only, and `add_connector` makes no request to
     the address, so an injected agent cannot make the Worker probe a host
     or begin a sign-in;
   - **accept keys, headers or tokens.** `add_connector` takes a URL, a
     title and a preset id; there is no credential field on any tool, and no
     output carries one;
   - **turn a tool on or grant "Always allow".** `update_connector_tools`
     accepts only `enabled: false` and `approval: 'ask'` (validated by the
     schema and again in the handler), so it can only reduce. Setting a tool
     back to ask ends its "Always allow" grant; an "Allow in this chat"
     grant of a chat is not touched;
   - **call a connector's tools.** Besidka's MCP server is never a proxy
     for another server: it would spend the user's access without a human
     approval, and an external agent can already reach that server itself.

   Why: an injected external agent must not be able to open a data channel
   or widen what a chat may run without asking. Consent is per connector and
   per origin, and the grants are bound to the tool definition hash, which an
   agent cannot see approved. A connector added over MCP is recorded with the OAuth client that added it
   (the connectors page of C-7 shows "Added by <client>, not by you in the
   app"), and at most five can wait switched off. **Revisit when:** a connector can be enabled only through a
   confirmation the agent cannot reach (for example a link the user opens in
   the app), or an owner workflow needs unattended tool changes that only
   reduce.

10. **Enabling a skill, toggles on an existing skill, sharing, script
   permission, URL or GitHub import, and activating or running a skill**
   (S-6, 5.0.0). The skill tools can list, read, add, update, rename and
   delete skills. They cannot:
   - **enable a skill or set its mode.** `create_skill` saves the skill
     disabled with `needs-review`, `rename_skill` switches it off,
     `update_skill` only stages a version the user accepts, and no tool has an
     `enabled` or mode input;
   - **set the mode or `modelInvocable`, on a new skill or an existing
     one.** No tool takes them: the user sets them in Besidka (K10, K16).
     Since 5.8.0 (BES-520) `create_skill`, `update_skill` and `import_skill`
     can set the command; a new command switches the skill off;
   - **share a skill.** `skills:share` is a reserved name only (S-13 is
     optional and not built), and no tool publishes a skill;
   - **grant script permission.** There is no `allowScripts` input (S-5 is not
     built);
   - **import from a URL other than a github.com link.** Since 5.8.0
     `import_skill` imports from a GitHub link (the app's fetcher, behind
     `skills.import-url`) or a base64 archive of at most 1 MiB;
   - **activate or run a skill.** No tool loads a skill into a chat or
     calls a model.

   Why: a skill is a persistent instruction source for the user's own model
   calls. An injected external agent must not be able to switch one on, make
   it run by itself or hand the user text that arrives already trusted. The
   user reads the findings and the text in Besidka and enables it there.
   **Revisit when** a confirm-in-app pending state exists that an agent cannot
   complete.

### Not possible, not omitted

11. **Chat archive and restore.** Besidka has no chat archive (only
   project archive, which `update_project` has). **Knowledge folders** are a
   client-only idea: a `folderId` plus browser-local names, with no server
   entity to call. **Binary, PDF and image upload, and project file
   extraction:** the authenticated body cap is 512 KiB, extraction runs in the
   browser, and claude.ai cannot `PUT` bytes, so text arrives through
   `add_project_text` and `create_file`, see
   [Files and documents](#files-and-documents-text-route). **Revisit when** a
   server entity for folders exists, or extraction runs in the Worker.

## Transport

On a Cloudflare preset the toolkit picks `providers/cloudflare`, which imports
`agents/mcp`: the Agent and McpAgent classes, a `DurableObject` import, the
MCP v2 client and server, and `mimetext`. That alone cost about 395 KiB gzip
and pushed `nuxt build` past the default 4 GB heap.

`nuxt.config.ts` registers `composeMcpTransport` right after the toolkit
module. It overwrites the `#nuxt-mcp-toolkit/transport.mjs` Nitro virtual
module with `createMcpTransport` (`server/utils/mcp/transport.ts`), which picks
one of two paths for each request:

| Request | Served by |
| --- | --- |
| Every MCP version before 2026-07-28, and anything that is not a single JSON-RPC message | the toolkit's `providers/node.js` (SDK 1.x), untouched |
| A `POST` that names specification 2026-07-28 in its `_meta` | `server/utils/mcp/modern-handler.ts` (`@modelcontextprotocol/server` 2.x) |

`isLegacyRequest` of the 2.x SDK decides, from the message itself, so a client
that knows only an older version gets the same code and the same answers as
before. Both paths run after the request guard (token, scopes, body size), use
the same origin check, the same tools from the toolkit's resolved config
(`server/plugins/mcp-resolved-config.ts`, after the `x-mcp-tools` filter), the
same result and error shaping, and the same `mcp:tool:called` hook. The 2.x
path logs `mcp.protocol: '2026-07-28'`.

The toolkit's node provider is built on the SDK's
`WebStandardStreamableHTTPServerTransport` (fetch `Request` and `Response`),
runs on Workers, and with `sessions` off is stateless: each `POST` builds a
server and answers with JSON, and any `GET` returns 405. The 2.x path is
stateless too: it answers `server/discover` and every call with JSON, says
`tools.listChanged: false` and refuses `subscriptions/listen`. Nothing else in
the toolkit imports `agents`; the code mode executor already has a Workers
stub.

The override is a `nitro.virtual` assignment, not a hook, so module order does
not matter: the toolkit only registers a lazy template function. If a toolkit
upgrade renames the virtual module or one of the files the override imports
(`providers/node.js`, `providers/security.js`, `compat.js`,
`definitions/results.js`, `definitions/tools.js`), the build fails or `agents`
comes back silently, so re-check the bundle (see below) after bumping it. The
2.x path registers tools only. When the server gets its first resource or
prompt, add them to `modern-handler.ts` too.

## Questions to the user

Since 6.2.0 (BES-659) a tool can ask the user a yes or no question inside the
connected app, with MCP elicitation in form mode. Only `update_skill` does.
`server/utils/mcp/question.ts` holds the mechanism, and
`server/utils/mcp/private/skill-question.ts` the skill part.

1. The app calls the tool on specification 2026-07-28 and lists `elicitation`
   among its capabilities, which come with every request. An empty object means
   forms; an app that lists only `url` cannot show one.
2. The tool saves the update as a pending version and answers
   `input_required`: one form with one choice, and a `requestState`.
3. The app shows the form and repeats the same call with `inputResponses` and
   the `requestState`. The tool then accepts that exact version, or leaves it
   waiting. It never saves files on this second call.

**Who answers.** The model writes the arguments of a call. The answer travels
beside them, in a field only the app fills, so no argument can accept an
update. The server cannot check that a person gave the answer: it relies on
the app, and the Privacy Policy says so.

**The state is signed.** `requestState` goes through the client, so it is an
HMAC-signed, readable token (key derived from `NUXT_ENCRYPTION_KEY`), valid for
ten minutes. It is bound to the tool, the user and the OAuth client, and holds
a SHA-256 of the arguments, the pending version and its content hash. An answer
with a missing, changed, expired or foreign state changes nothing, and neither
does an answer about an update that another one replaced. It also names the
current version the question compared with, so a yes given after the user edited
the skill in Besidka leaves that edit in place and the update waiting.

**When it does not ask.** The result carries the `reviewUrl` as before when the
app cannot show a form, the call also sets a command, the skill waits for a
review, a license needs a tick, or the change has hidden text, a high finding, a
new or changed script or files that were not compared in full. A short question
cannot show those, so the user reads them in Besidka.

**Limits of claude.ai:** a message of at most 4,000 characters in one
paragraph, without links, and a few minutes to answer.

## Worker size

Measured with `wrangler deploy --dry-run` (the figure CI prints):

| | Total upload | gzip |
| --- | --- | --- |
| `main` before | 16807 KiB | 3347 KiB |
| `agents` transport | 18698 KiB | 3742 KiB |
| node transport | 17313 KiB | 3461 KiB |
| `main` on 2026-12-23 | 19537 KiB | 4267 KiB |
| with the 2.x server for 2026-07-28 (current) | 19898 KiB | 4346 KiB |

The deployed Worker was already above the Free plan 3 MB limit, so this is a
Workers Paid deployment. With the node transport `nuxt build` fits the default
heap again. To confirm `agents` is not bundled, search `.output/server` for
`mimetext`, `McpAgent` and `createLegacyMcpHandler`; there should be no match.

## Dependencies

`@nuxtjs/mcp-toolkit` serves MCP versions before 2026-07-28 with SDK 1.x.
`@modelcontextprotocol/server` 2.x serves 2026-07-28 and comes from the same
project; both speak to the same tools. The toolkit's optional peer `agents` is
never bundled. pnpm does not install it now; if it ever does again,
`core-js-pure` (reached through `agents` > `mimetext`) stays `false` in
`allowBuilds`.

## Request limits

The toolkit calls `readBody` on every `POST` before the SDK's 4 MiB cap
applies, and JSON-RPC allowed arrays of messages, so one request could carry
many tool calls. `server/middleware/01.mcp-request-guard.ts` runs first, for
`POST /mcp` and `POST /mcp/` only:

- A `Content-Length` that is missing (a chunked upload) gets `413`. Clients
  that stream a body without a length must send one.
- Anonymous requests may send at most 32 KiB
  (`MCP_MAX_REQUEST_BODY_BYTES` in `config/mcp-server.ts`); a `tools/call` is
  a few hundred bytes. Requests with a **verified** token may send up to
  512 KiB (`MCP_MAX_AUTHENTICATED_REQUEST_BODY_BYTES`), so `add_project_text`
  with 200,000 Cyrillic characters (about 400 KB), also as a batch of up to
  10 items with 200,000 characters in total, and `add_project_note` fit.
  A declared length above 512 KiB gets `413` before the token is even
  verified; between 32 and 512 KiB the token is verified first.
- On Workers, Nitro pre-buffers the request body (`request.arrayBuffer()` in
  the module handler) before any middleware runs, so the effective cap there
  is the `Content-Length` check above: a missing or oversized
  `Content-Length` is rejected with `413`, and Cloudflare's HTTP layer
  enforces the declared length, so the Worker cannot be made to buffer more
  than it declared. The streaming cap applies on the Node/dev path, where
  the body is still unread at that point: after authentication it is read
  with `readBoundedRawBody` (`server/utils/mcp/bounded-body.ts`), which
  counts the bytes actually received and answers `413` as soon as they pass
  the effective cap of the caller (32 KiB or 512 KiB), so a lying
  `Content-Length` cannot make the process buffer more. The bytes are then
  stored under the symbol h3's `readRawBody` caches them under
  (`Symbol.for('h3RawBody')`), so the toolkit's own `readBody` and the SDK's
  request stream still see the same body. An empty body is left uncached,
  exactly as `readRawBody` leaves it. `bounded-body.spec.ts` runs h3's real
  `readRawBody` and `readBody` after the bounded read; re-check it whenever
  h3 or Nitro is upgraded, because the symbol is an h3 internal.
- The bounded reader must treat every source h3's `readRawBody` reads as a
  prepared body: `event._requestBody`, `event.web.request.body`, the symbol,
  `req.rawBody` and `req.body`. On Workers Nitro's `localFetch` runs a
  `node-mock-http` `IncomingMessage` whose bytes sit on `req.body` and which
  never emits `data` or `end`; a reader that waits on the stream there never
  settles, and the runtime cancels the request with "your Worker's code had
  hung". That is the bug commit 504326de shipped (it checked only the first
  three sources) and `f9921c12` inherited. The unit tests run h3 on Node, so
  the Workers case has its own mock-request tests; verify any change here
  with `wrangler dev` and a `POST /mcp` `tools/list`, not only with vitest.
- A body that is a JSON array gets `400`, signed in or not. MCP 2025-06-18
  dropped batching, so the server never needs it.
- A non-empty body that is not a JSON object gets `400` with a JSON-RPC parse
  error (`-32700`). The guard decides on authentication from the parsed body,
  so it must never pass on a body the SDK might read differently. A leading
  byte order mark is stripped first, as `Request.json()` does.

These answer a JSON-RPC error with `id: null`.

## Unused toolkit routes

The toolkit registers `/mcp/deeplink` (an IDE install link) and
`/mcp/badge.svg`. Neither is needed, and `?ide=__proto__` made the badge
answer 500. Both are 404s through `routeRules` in `nuxt.config.ts`
(`MCP_DISABLED_TOOLKIT_ROUTES`), in dev and production.

## Tool errors

Every tool handler is wrapped by `withSafeToolErrors`
(`server/utils/mcp/safe-tool.ts`). The toolkit returns the message of any
thrown error to the caller, which would expose a raw `queryCollection` or D1
error. The wrapper keeps the message of a deliberate 4xx evlog `createError`
(for example the 404 "No key guide for ...") and turns anything else into a
fixed message, after logging the original on the request wide event. Tools
throw evlog's `createError`, not h3's, so the toolkit shows the message
without a `[404]` prefix.

## Operational notes

- `server/middleware/evlog-auth.ts` excludes `/mcp` and `/.well-known/**`, so
  an MCP request does no cookie session lookup; a private tool call costs one
  D1 batch for the user and client check plus the consent read.
- The toolkit tags every wide event with a top-level `mcp` object, which
  `mcp.logging: false` does not stop. `server/plugins/evlog-request-observability.ts`
  moves it under `attributes.mcp` so the `besidka-prod` Axiom schema does not
  grow (see `docs/axiom-map-fields.md`). The move drops `session_id`, cuts
  strings to 120 characters and arrays to 10 items, because the method, tool
  and id values come from the caller.
- `/mcp` is in the robots disallow list. A browser `GET` redirects to `/`.
- The toolkit registers 404 JSON stubs for
  `/.well-known/oauth-protected-resource`,
  `/.well-known/oauth-authorization-server` and
  `/.well-known/openid-configuration`. The `removeMcpToolkitOAuthStubs`
  module in `nuxt.config.ts` removes them, and the root routes in
  `server/routes/.well-known/` forward those paths to Better Auth, which
  serves the real authorization-server and protected-resource metadata
  (`/.well-known/oauth-protected-resource/mcp` included). Until the
  production WAF allows these paths, OAuth discovery cannot work in
  production (see `docs/agent-readiness.md`).
- Requests with a cross-site `Origin` get 403; requests without `Origin`
  (CLI clients) pass.
- `GET /mcp` (including `Accept: text/event-stream`) returns 405 with a
  JSON-RPC error, so no stream is held open. `DELETE /mcp` returns an empty
  200.
