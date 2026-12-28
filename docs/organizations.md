# Organizations

An organization adds its keys once, and its members chat without their own.
The plan and the order of the tickets are in
[`stable-version-plan.md`](./stable-version-plan.md), section 1. This document
says what is built.

**Today (BES-759 to BES-766):** the tables, the roles, the endpoints, the
pages, the invitation emails, the spaces, the keys, the switches for features
and models, the site admin page, and the usage with monthly limits. A new
member without a key can chat, dictate, listen,
search, run skill scripts and run research in the organization, and a run stays on the keys it
started on (BES-793).

## Who sees it

| Flag | Decides |
|---|---|
| `organizations` | Who can use organizations at all, including joining one by invitation or by work email |
| `organizations.create` | Who can create an organization. A child of `organizations` |

Both are internal, so only site admins have them. The site admin lets other
people in with grants in `/admin`, and picks who can create an organization on
`/admin/organizations` ("Site admin" below). Without the flag every endpoint answers 404.

The home page shows how many organizations exist once `organizations` is on for
everyone (`isOpenToNewPeople`, a full rollout). Before that `/api/v1/stats`
leaves the number out (`toPublicLandingStats`).

**A member who loses the flag keeps the ways out.** `list`, `list-members`,
`update-member-role`, `leave` and `delete` still answer them, with the same
role, two-factor and fresh code checks (`isWayOut` in the guard). Otherwise an
only owner could neither hand the organization over nor delete it, and so never
delete their account. The pages show these steps to such a member too
("Pages" below).

The number of seats is `organizations.seats`. Null means
`DEFAULT_ORGANIZATION_SEATS` (`shared/utils/organizations.ts`). Only the site
admin sets it. An open invitation takes a seat, so nobody gets an
invitation that they cannot accept. Two people who accept at the same moment,
after the site admin lowered the number, can pass the limit by one. The next
one is refused.

## Tables

`server/db/schemas/organizations.ts`, no foreign keys and no cascade unless the
table says so:

| Table | Holds |
|---|---|
| `organizations` | Name, slug, seats, and the file name of the logo. `metadata` belongs to the plugin and stays empty |
| `organization_members` | One row per person and organization, with one role |
| `organization_invitations` | Address, role, status, end date and who sent it |
| `organization_domains` | Email domains, the token of the DNS record, who may join at once, and when the record was last seen (`server/db/schemas/organization-domains.ts`) |
| `organization_join_requests` | One row per person and organization: an open or canceled request, a refusal or a removal |
| `sso_providers` | The identity provider of the company, with its settings and secret encrypted (`server/db/schemas/organization-sso.ts`). `domain` and `domain_verified` are a copy for the plugin, written before every use. The links of people are rows in `accounts` with the provider `org-<id>` |
| `organization_keys` | One encrypted key per provider (`server/db/schemas/organization-keys.ts`) |
| `organization_key_events` | Who changed which key and when, without the key |
| `skill_organization_copies` | The copies of members' skills at Anthropic (`server/db/schemas/skill-organization-copies.ts`) |
| `organization_policy_events` | Who turned which feature on or off, or changed the list of models, a monthly limit or the colors (`server/db/schemas/organization-policy.ts`) |
| `organization_telemetry` | The address of the organization's own monitoring service and the encrypted headers with its key, one row per organization (`server/db/schemas/organization-telemetry.ts`) |
| `organization_telemetry_events` | What waits to be sent there, for a day at most |
| `organization_connectors` | The connectors on the list, one row per address, with the encrypted address (`server/db/schemas/organization-connectors.ts`) |
| `organization_connector_tools` | The rule for each reviewed tool and the hash of the definition that was reviewed |
| `organization_connector_people` | Who can use a connector that is for chosen people |
| `organization_connector_accounts` | The one key that everybody uses for a connector, encrypted, with the consent of the admin who saved it |
| `organization_connector_apps` | The client ID and encrypted secret of an app that the organization registered at the service, one per connector |
| `organization_connector_gateways` | One or two encrypted headers for a gateway in front of a connector, with their names and the one origin that gets them |
| `organization_connector_opt_outs` | Who had turned a connector off when their connection to it ended |
| `organization_blocked_hosts` | Blocked hosts |
| `organization_google_clients` | The Google client of an organization with its encrypted secret, the services that are on and the rules for tools (`server/db/schemas/organization-google.ts`) |
| `organization_connector_events` | Who changed which connector rule and when |
| `organization_connector_requests` | One row per person and address: what a member asks for, why, and the answer. The address is encrypted |
| `google_connections` with an `organization_id` | The Google account that one member connected for the organization (`server/db/schemas/google-connections.ts`) |
| `space_shares` | One row per shared chat: who shares it, with whom, and which copy is shown (`server/db/schemas/space-shares.ts`). `space_share_people` holds the chosen people, `space_share_messages` and `space_share_files` the copy. They go with the chat, and with the project when it is shared with the people of one: foreign keys with a cascade. A row of an artifact or a document has no copy: it names one version |
| `project_items` | The artifacts and documents that belong to a shared project. The content is a file that the project holds |
| `connectors` with an `organization_id` | The sign-in of one member to one connector on the list (`server/db/schemas/connectors.ts`) |
| `key_usage_daily` | What requests on the organization's keys have cost, per person, day, feature and model (`server/db/schemas/key-usage.ts`) |

`organizations.allows_member_keys` is the switch for the members' own keys.
Null and 0 mean off. `organizations.allows_site_keys` is the same for the keys of
the site ("The site as the last payer" in
[`site-keys-and-default-models.md`](./site-keys-and-default-models.md)).
`organizations.feature_rules` and
`organizations.allowed_models` hold the switches for features and the list of
models as JSON ("Features and models" below). Null means no rule and every
model. `organizations.provider_rules` and `organizations.highest_model_price`
hide providers and expensive models. Null means nothing is hidden. `organizations.site_feature_rules` and `organizations.suspended_at` are
what the site admin set ("Site admin" below). Null means nothing is blocked and
the organization works. `organizations.storage_limit_bytes` is the limit for the
files of shared projects. Null means 1 GB.
`organizations.member_monthly_limit` and
`organization_members.has_own_monthly_limit` with `monthly_limit` are the monthly
limits ("Usage and limits" below). `organizations.connector_rule` is the rule for
connectors ("Connectors" below). Null means only connectors from the list.
`organizations.connector_requests_off` closes requests for connectors, null
means open, and `connector_requests_emailed_at` is when the last email about
them went out. `organizations.color_theme` and `organizations.member_colors_off`
are the colors, `organizations.color_mode` the only mode, light or dark
([`color-themes.md`](./color-themes.md), sections 5.5 and 5.6).

`sessions.active_organization_id` is the organization that the person chose
last in this session. **It proves nothing.** It can name an organization that
the person has left or that is gone. Read `organization_members` on every
request.

The column is text on purpose. Better Auth handles ids as strings and compares
this one with `===`, and it converts only columns that it knows as references.

**The database keeps the last owner.** Two triggers on `organization_members`
refuse the update or the delete that would leave an existing organization
without an owner (`organization_last_owner`). The plugin counts the owners
first and writes later, and D1 has no transaction around the two, so two owners
who leave at the same moment both pass its count.
`server/utils/organizations/last-owner.ts` turns the refusal into a 400.

- Delete the row in `organizations` before its members, also by hand.
  `beforeDeleteOrganization` does it for the endpoint.
- Drizzle does not know triggers. They are only in the migration
  `organization_last_owner`, and a rebuild of the table would drop them.

## Roles

| | Owner | Admin | Member |
|---|---|---|---|
| Rename the organization | Yes | Yes | No |
| Add, replace and delete keys, allow members' own keys and free access | Yes | Yes | No |
| Turn features on or off, choose the models | Yes | Yes | No |
| Choose the colors, allow members' own colors, only light or only dark | Yes | Yes | No |
| Choose the connectors, who can use them and what their tools can do | Yes | Yes | No |
| Ask for a connector and take the request back | No, they add it | No, they add it | Yes, only their own |
| See and answer requests for connectors, turn requests off | Yes | Yes | No |
| See the usage of everybody | Yes | Yes | No, only their own |
| Set the monthly limits | Yes | Yes, but not the own limit of an owner | No |
| Invite and remove, change a role | Yes | Yes, but never an owner | No |
| See the members and invitations | Yes | Yes, without owner invitations | No |
| Approve and decline people who ask to join | Yes | Yes | No |
| Add, check and delete email domains, choose who joins at once | Yes | No, only sees them | No |
| Make someone an owner | Yes | No | No |
| Delete the organization | Yes | No | No |
| Leave | Yes, unless they are the only owner | Yes | Yes |

A person has exactly one role in an organization. To hand an organization over,
make the other person an owner and then change your own role.

**Owners and admins need two-factor authentication**, under the same rule as
site admins (`docs/feature-flags.md`, section 6). A role without it stays, but
opens nothing. Every change also needs an authenticator code typed in the same
session in the last 10 minutes (`docs/auth-security.md`, "Fresh code before
admin changes"). Neither applies in dev and CI.

## Endpoints

The [organization plugin](https://www.better-auth.com/docs/plugins/organization)
of Better Auth serves them under `/api/auth/organization/`.

- `server/utils/organizations/plugin.ts` holds the options of the plugin.
- `server/utils/organizations/guard.ts` runs before every endpoint. Its list
  `ORGANIZATION_REQUEST_RULES` names each endpoint that answers and the exact
  input it takes. Everything else is a 404 or a 400.

Why there is a guard and not only the plugin:

- An endpoint that a Better Auth update adds stays closed until somebody adds
  it to the list. `get-full-organization`, `check-slug`, `has-permission` and
  `get-active-member` are closed, because Besidka does not need them.
- The plugin shows the list of members, with names and addresses, to every
  member. Besidka shows it to owners and admins only.
- The plugin takes ids with `Number()`, so `"05"` and `"5"` are the same row
  but not the same string in its own checks. The guard takes one spelling.
- The plugin takes several roles in one value (`"admin,owner"`), a logo address
  and any metadata. The guard refuses them.
- Changes name their organization and never use the active one, so a second tab
  cannot send a change to the wrong organization.

## Pages

| Page | For |
|---|---|
| `/profile/organizations` | Invitations to me, the organization that my work email opens, my organizations, "Create organization" |
| `/profile/organizations/new` | People with `organizations.create` |
| `/organizations/<slug>` | Members, for owners and admins. A member sees what the organization can see about them, their own usage, and Leave |
| `/organizations/<slug>/invitations` | Requests to join, invitations, work email domains and company sign-in. Owners and admins with the feature |
| `/organizations/<slug>/keys` | The keys, the switch for members' own keys and the history. Owners and admins with the feature |
| `/organizations/<slug>/features` | The switches for features, the list of models and the history. Owners and admins with the feature |
| `/organizations/<slug>/connectors` | The rule, the requests of members, the list of connectors with people and tools, the Google client with its services and tools, blocked addresses and the history. Owners and admins with the feature |
| `/organizations/<slug>/usage` | What the keys cost, the monthly limits, the organization's own monitoring service, and the history of both. Owners and admins with the feature |
| `/organizations/<slug>/settings` | Name, address, logo, colors, hand over, leave, delete |
| `/organizations/invitations/<id>` | The invited person, before they accept |
| `/organizations/join` | A person whose work email opens an organization, before they join or ask |
| `/signin/company` | A guest with a company account. It exists once an organization has a provider or organizations are open to everybody. `/signin` and `/signup` show the button when organizations are open to everybody, or after a company sign-in in this browser |
| `/profile/security` | The row "Company account", for a person whose address is on a domain of such an organization |

- The area has its own layout (`app/layouts/organization.vue`) and never shows
  anything of the site admin pages. Everybody uses the same sign-in.
- The Organizations tab in the profile and the row in the search popup depend
  on `hasOrganizations` of `GET /api/v1/features`: the feature is on, or the
  person is a member of some organization. Eight tabs do not fit with their
  labels, so then only the open tab shows its label.
- A member who lost the feature sees members, roles, hand over, leave and
  delete, and no invitations, name, logo or Remove.
- An owner or admin without two-factor authentication sees a link to Security
  and Leave.
- A signed-out person who opens a page of the area, or the link of an
  invitation, comes back to it after the sign-in or the sign-up
  (`resolveSafeNextPath`).
- `/organizations/**` cannot be framed, is `noindex`, and is not in the sitemap
  or open to crawlers.

The pages read Besidka's own routes under `/api/v1/organizations/`
(`server/utils/organizations/request.ts` holds their checks, the same as in the
guard) and change things through the endpoints of the plugin. Somebody who is
not a member gets the same 404 as for an organization that does not exist.

**The address of an organization (slug).** `organizationSlugSchema` refuses
`new`, `invitations` and `join`, which are pages, and every slug with `debug`, `login`,
`uploads`, `php` or `aws`: the firewall in front of production answers 403 for a
path with these words (`docs/agent-readiness.md`).

## Logo

- The file is `organization-logos/<organization id>/<uuid>.<png|jpg|webp>` in
  R2, and `organizations.logo` holds only the file name. It belongs to the
  organization: it is not in the files of the person who uploaded it, does not
  count toward their storage, and stays when they leave.
- The dialog is the one of the profile photo (`UiImageUploadModal`). The browser
  cuts a square of at most 512 px. The server takes PNG, JPEG or WebP up to
  2 MB and 2048 px a side, checks the bytes and strips metadata like for a
  profile photo (`docs/profile-photo.md`), and allows 20 changes an hour.
- Members see it, and people with an invitation that works.
- A new logo replaces the old one only if nobody changed it in between (409).
  Deleting the organization deletes its folder.

## Invitations

An invitation ends after 7 days, works once, and only for a verified account
with that address. Ids are serial and easy to guess, so the address is the
check, never the id.

An invitation is only as good as the person who sent it.
`beforeAcceptInvitation` refuses it when that person is no longer an owner or
admin. Without this check a removed admin could come back through an invitation
to a second address. Removing a person also cancels the open invitations to
their address.

Only an owner cancels the invitation of an owner, and only an open invitation
can be canceled.

**The email.** `server/utils/organizations/invitation-email.ts` sends an
`ActionEmail` with the name of the organization, the name and address of the
sender, the role and the end date. It says nothing about whether the address has
an account.

- Limits: 5 emails a day to one address and 50 a day from one sender, because
  these people never asked for an email. `organization_invitation_emails` holds
  one row for each email, and one statement checks both limits and adds the row,
  so requests that arrive together cannot pass a limit. A counter in KV could
  not do this (BES-760 review: 31 emails instead of 5). The row has a hash of
  the address and goes after a day.
- A failed or limited email does not lose the invitation. The answer has
  `isEmailSent: false`, and the page tells the sender to use "Copy link".
- Whoever sends an invitation again becomes its sender, so an invitation from a
  removed admin works again after another admin sends it.
- Links use the host of the request if it is one of ours, so a preview links to
  itself. In dev the link is only printed in the server log.

**A name is never a link.** Mail apps turn text such as "evil.com" into a link
on their own, so a stranger could send a link of their choice from Besidka.
`sanitizeEmailName` puts a space into every web address in a name ("evil. com"),
in the subject, the HTML and the text (BES-814). A name with a dot stays
allowed, and the pages show it as it is. Pass every name that a person chose
through this function before it goes into an email.

**Old rows.** `server/plugins/organization-invitation-sweep.ts` runs on the
hourly cron and deletes every invitation, of any status, 30 days after its end
date (`ORGANIZATION_INVITATION_RETENTION_DAYS`). The rows hold addresses of
people who never joined. It also deletes the email counts that are older than a
day.

## Joining by work email

An owner adds the domain of the company. People with a verified address on it
find the organization on `/profile/organizations` and join without an
invitation (BES-766).

**Proof of the domain.** The owner adds a TXT record `_besidka.<domain>` with
the value `besidka-domain-verification=<token>`. Every claim has its own token,
so the record of one organization proves nothing for another.
`server/utils/organizations/domain-proof.ts` asks Cloudflare DNS over HTTPS
(`cloudflare-dns.com`), because a Worker has no DNS client. Only the name of
the domain leaves Besidka.

- The record must be on the asked name itself. An answer through a CNAME does
  not count: with a wildcard CNAME, whoever controls its target could prove the
  domain.
- Only the exact domain counts. `mail.example.com` is a domain of its own.
- Public mail services are refused
  (`server/utils/organizations/public-mail-domains.ts`). The list cannot be
  complete. The DNS record is the real check: nobody can add one to a mail
  service that they do not own.
- A claim without proof blocks nobody and opens nothing. A unique index lets
  one organization have a domain verified. The other one learns "taken" only
  after it proved the domain too, so nobody can ask Besidka which company uses
  it.
- An organization has at most 10 domains.

**The record is checked again.** `server/plugins/organization-domain-sweep.ts`
runs on the hourly cron and reads records that were last seen a day ago, at
most 25 in one run. A domain opens the organization only for 3 days after its
record was last seen (`isDomainActive`). The condition is part of every query,
so a domain stops working also when the cron does not run, and when DNS does
not answer. After that another organization can prove it. People who joined
before stay members.

**Who gets in.** Each domain has one of two modes:

| Mode | What happens |
|---|---|
| `approval` (default) | The person asks, and an owner or admin approves or declines |
| `join` | The person is a member at once |

- Everybody comes in as a member, never as an admin.
- Every write checks in its own statement that the address is verified, is on
  an active domain of this organization, that the organization is not
  suspended and that a seat is free (`server/utils/organizations/join.ts`).
  The approval checks the same again, and that the person still has the
  `organizations` flag, so somebody who changed their address after the request
  does not get in.
- **Besidka knows that an address was confirmed once, not that the person
  still has it.** Somebody who left the company, but keeps their Besidka
  account, can still ask or join. That is why `approval` is the default, and
  the page says so next to "Join at once".
- Somebody who was declined or removed comes back only by an invitation. The
  row with `declined` or `removed` keeps that and stays until they accept one,
  or until the account or the organization is gone. A person who deletes their
  account and makes a new one can ask again. Leaving by yourself closes
  nothing.
- An invitation goes first: while a person has an open invitation of the same
  organization, the page shows only that. Joining closes it, so it does not
  hold a second seat.
- Pending and canceled requests are deleted after 30 days.

**Endpoints.** They are Besidka's own, not of the plugin:
`/api/v1/organizations/join` (GET, POST, DELETE) for the person,
`/api/v1/organizations/<slug>/domains` and `.../join-requests` for the
organization. Changes of owners and admins need two-factor authentication and
a fresh code, like in the guard. The site admin does not see the domains.

**Emails** (`server/utils/organizations/join-emails.ts`): a request goes to at
most 5 owners and admins, at most one email an hour for an organization. The
person gets an email when they are approved, and none when they are declined.

## Company sign-in

An owner connects the identity provider of the company, and people sign in to
Besidka with the account that the company gave them (BES-767). It speaks OpenID
Connect: Google Workspace, Microsoft Entra, Okta, or any other provider with a
discovery document. SAML and SCIM are BES-768.

**What of the plugin is open.** `@better-auth/sso` can do much more than
Besidka needs, and any signed-in person could register a provider through it.
`server/utils/organizations/sso-plugin.ts` takes two of its endpoints and
nothing else: `POST /api/auth/sign-in/sso` and
`GET /api/auth/sso/callback/org-<id>`. A new endpoint of a later version stays
closed, and a test holds the list. The options `resolveUser` and
`guardProviderMutation` need interactive transactions, which D1 does not have.
`trustEmailVerified` is deprecated because it lets a provider take over
accounts. Never use these three. The file declares the two routes and the fields
itself and loads the package when somebody uses a route, because its SAML and
XML libraries would run at every start of the Worker (`docs/worker-startup.md`,
section 7). A test compares the routes with the package.

**The provider.** One organization has at most one, in `sso_providers`. Its id
is `org-<organization id>`, so the redirect address is known before anything is
saved. `PUT /api/v1/organizations/<slug>/sso` reads the discovery document once
(`sso-discovery.ts`) and saves every address of it, with the secret, encrypted
in one column. The secret is never sent back and must be entered with every
change: with a saved one, somebody could send it to another address. Only an
owner with a fresh two-factor code changes it, an admin sees it.

- The issuer must call itself by the address that the owner entered.
- Providers where anybody can open an account are refused (GitLab.com, Apple,
  Slack and others). Microsoft needs the address of one tenant, not `common`.
- For Google and Microsoft only the signed ID token counts, not the userinfo
  answer.

**Who gets in.** Better Auth proves that the provider said something.
`findCompanySignInProblem` (`sso-gate.ts`, called from
`user.validateUserInfo`) decides what the provider may say. It runs before
anybody is created, linked or signed in, and reads everything again:

- The address must be on a domain that this organization has verified and that
  is active now, exactly, not on a subdomain. This is what keeps one
  organization's provider away from the people of another.
- `email_verified: false` is refused. A provider that does not send it is
  accepted, because the company itself gives out the addresses (Entra). Google
  serves every company from one issuer, so its token must also name an active
  domain of this organization (`hd`) and say that the address is verified.
- The organization must not be suspended.

| The person | What happens |
|---|---|
| Has no account | Gets one and is a member at once, if a seat is free and the `organizations` flag is open to everybody |
| Has an open invitation | Lands on the invitation and accepts it there |
| Has an account with this address | Is refused, and told to sign in as usual and connect the company account in Profile, Security |
| Is signed in and connects | The link is saved if the address is the same and confirmed, and the person joins |
| Was connected before | Is signed in while they are a member or have an open invitation |
| Was removed or declined | Comes back only by an invitation |

An account is never linked by itself, also when the address is the same. If it
were, whoever runs the identity provider of a company could open the personal
space of everybody with an address there, without asking them.

**The end.** Removing a member, leaving, deleting the provider, another issuer
and deleting the organization delete the links. Members stay members when only
the provider goes. A person whose only way in was the company account sets a
password with "Forgot password".

**What Besidka keeps.** The id of the person at the provider. No access, refresh
or ID token is saved, and `offline_access` is never asked for.

**Limits, all of them told on the pages:**

- Whoever manages the company accounts can sign in as a person who uses this,
  and so reach their personal space.
- It is one more way to sign in, not the only one: nobody is forced to use it.
- Like Google and GitHub, it does not ask for Besidka's own two-factor code.
  What needs a fresh code still does.
- Turning off an account at the provider does not end the Besidka session.
  Remove the person here too.
- Entering an address on `/signin/company` tells whether its domain uses
  company sign-in.
- Entra sends an address only with the optional claim `email`. Where a provider
  gives each client other ids for people (Entra), a new client ID means that
  everybody connects again.

## Spaces

Every person has a personal space, and one more in each organization where they
are a member. Chats, projects, files, artifacts and documents belong to one
space. In an organization they still belong to one person: a colleague never
sees them. The one exception is a project that its owner shares, see "Shared
projects" below.

`organization_id` on `chats`, `projects`, `files`, `artifacts`, `documents`,
`voice_calls` and `research_jobs` holds the space. Null means personal, so the
rows from before BES-761 did not change. There is no foreign key.

**Which space a request works in**

| The request | The space |
|---|---|
| Works on a chat, a project or a file that exists | The space of that row |
| Lists things, or makes a new chat, project or file | The header `x-besidka-space`. No header means personal |
| Has a cookie of a session | Never decides it. `sessions.active_organization_id` only picks the space of the next page load |

The client adds the header to every request (`app/plugins/11.space.ts`), so two
tabs can work in two spaces. `resolveRequestSpace`
(`server/utils/spaces/request.ts`) checks the membership and the feature every
time, and answers 404 `space-unavailable`. The page then goes back to the
personal space.

**The rules**

- Every query that finds a row by an id has `isInReachableSpace` next to the
  check of the user: the row is personal, or the person is still a member.
  Every list, and every id that must belong to the chat, has `isInSpace`. Both
  are in `server/utils/spaces/filters.ts`.
  `tests/unit/server/utils/spaces/boundary.spec.ts` fails when a new statement
  has neither.
- A chat never changes its space. It moves only to a project of its own space
  (409 `space-mismatch`), and takes files and artifacts only from there.
- A branch of an own chat stays in the space of the chat. A branch of a public
  link goes to the current space of the person who makes it.
- Keys of an organization never work outside it. A personal key works in an
  organization only where the organization has no key for that provider and
  allows it ("Keys" below).
- The feature flag decides who can choose the space of an organization. Reading
  a row needs only the membership, so a member who lost the flag can still open
  a chat by its address.
- Public links of an organization chat or artifact stop working when their
  owner is no longer a member, and work again when they join again.

**What belongs to the person and not to a space:** settings, personal connectors,
personal Google connections, skills, usage limits and the storage plan. Files in an organization
count toward the storage of the person who added them while they are a member.

The usage page of a person counts the personal space only. The Storage page
counts every space, and its "Manage" opens the current one.

**Memory.** A person has a separate memory in each space (BES-792): the personal
one, and one in each organization. `memory_entries.organization_id` says which
one an entry is in, and it is null for the personal space.

- A chat reads and writes only the memory of its own space. This holds for the
  index in the prompt, the memory tools, the automatic updates, "Update memory
  now", the import, the backfill, the export and the commands in the box on the
  Memory page. `MemoryPlace` and `isInMemoryPlace` in
  `server/utils/spaces/memory.ts` are the one filter.
- Nobody else can read it, not even the owners and admins. They see only that a
  former member left entries, and how many.
- The settings (memory on or off, automatic updates, the models) belong to the
  person and are the same in every space. The Memory page shows the entries of
  the current space and says which one it is.
- The organization can turn memory off ("Features and models" below). Chats
  there then do not use it and nothing new is saved. The person can still open,
  export and delete what is there.
- The limits are the same as for the personal memory, for each space.
- The work runs on the keys of the space ("Keys" below).
- One backfill runs at a time for each person, over all spaces.
- The export is a plain link and sends no header, so it names the space as
  `?space=<id>`.
- An entry of a project has no `organization_id`. The project says whose space
  it is in ("Memory of a shared project" below).

**MCP clients** such as Claude or ChatGPT see the personal space only
(`server/utils/mcp/`). They have no way to say which space they mean. The tools
of a chat work in the space of the chat, also the memory tools. A tool must pass its `spaceId` on: a
helper called without it works in every space of the person.

**What owners and admins see.** The number of chats, projects and files and the
size of the files (`GET /api/v1/organizations/<slug>/space`), never a title, a
name of a file or a text. An artifact counts as a file.

**When somebody leaves**

- Their chats, projects, files, artifacts and memory in the organization close
  at once, because each query asks for the membership. The rows stay, and come back if
  they join again.
- An owner sees who left something and how much, and can delete it for good
  (`DELETE /api/v1/organizations/<slug>/space/former-members/<userId>`). They
  can never open it. One request deletes one part and answers `hasMore`.
- A deleted organization closes everything in it at once.
  `server/plugins/organization-data-sweep.ts` then deletes the rows and the
  files on the hourly cron.
- An artifact under a legal hold stays until the hold ends.
- Deleting an account deletes the person's data in every space.

## Keys

**Whose key a request uses.** The key of the space that the chat, the project,
the call or the research belongs to, never of the space that is on the screen.
`server/utils/keys/resolver.ts` decides ([`providers/keys.md`](./providers/keys.md)):

| Space | Organization has the key | Members' own keys | Result |
|---|---|---|---|
| Personal | Does not matter | Does not matter | The person's own key |
| Organization | Yes | Does not matter | The organization's key |
| Organization | No | Off (default) | No key |
| Organization | No | On | The member's own key, and the member pays |

- The membership is part of the query that reads the key, so a removed member
  loses it at once, also in work that already runs.
- A gateway key never stands in for a missing direct key.
- Things that belong to a person and not to a space use the person's own keys:
  the checks of a skill.
- **Skill scripts run on the key of the organization** (BES-794). Anthropic
  keeps a copy of the skill in the workspace of the key, so
  `skill_organization_copies` holds one row for each skill and organization,
  apart from the copy that the person's own key made. A send uses only copies
  of the member's own skills, and no page or answer names the skills of another
  member. Whoever manages the workspace at Anthropic can open the files, and
  the member reads that before the first copy. The copies go when the skill is
  deleted or its scripts are switched off, when the member leaves, when the
  organization is deleted, and when its key is deleted or replaced. The
  Anthropic key of a deleted organization stays, encrypted and out of use, only
  while Anthropic has not deleted a copy yet, a week at most. Details:
  section 7 of [`skills.md`](./skills.md).
- **A research run stays on the keys it started on** (BES-793).
  `research_jobs.key_owners` holds the owner for each provider: the model, the
  search and the TypeSafe AI checks. Every step, poll and cancel uses a key of
  the same owner, so a run never moves from the organization's key to the
  member's own one, or back. When the key of the model is gone, or the key of the
  search while there is still something to search, the run stops, delivers the
  notes it has and says whose key is missing. Without
  the TypeSafe AI key it goes on without the checks, like a chat. The column is
  null on a run from before, which follows the table above at each step.
- **A voice call ends on the key it started on** (BES-816).
  `voice_calls.key_owner_type` holds the owner of the key that opened the
  session. The hang-up uses a key of the same owner, because a provider does not
  know the session of another account, and the cost counts for that owner. When
  that key is gone, or an admin replaced it with a key of another provider
  account, the server cannot hang up and the browser ends the call. The column is
  null on a call from before, which tries the organization's key first, and on a
  call without a live voice model: each of its requests picks its key from the
  table above.

**What a member sees.** `GET /api/v1/spaces/keys` says for each provider if
there is a key and who pays (`organization` or `you`). It never returns a key
or a part of one. The picker, the tools menu, the voice settings and the notices
read it through `useUserKeys()`, and `useKeyAccess()` picks the words and the
link: an owner or admin gets the Keys page, a member the advice to ask them.
`usePersonalKeys()` is for the pages of the person's own keys.
The details of a model name who pays (`getPayer()`), a model on the person's own
key has the badge "Your key" in the list, and a person who never picked a model
starts on one that the organization pays for (`pickStarterModelId`).

**Changes.** Owners and admins, under `/api/v1/organizations/<slug>/keys`, with
the same paths as `/api/v1/profiles/keys`. Each change needs a fresh
authenticator code and writes one row to `organization_key_events` in the same
batch. The page is made of the cards of `/profile/keys`;
`provideOrganizationKeyPlace()` points them at the organization. Nobody can read
a key back, not even the person who saved it. The Account ID and the Gateway ID
of Cloudflare are not secret, so owners and admins see them.

**An error of the provider** about a key of the organization tells a member to
ask an owner or admin, and hides the parts of a key that some providers repeat
in their messages (`server/utils/keys/owner-copy.ts`). An image error is also
saved as text in the chat, so it has its own words for a key of the organization
(`ORGANIZATION_IMAGE_FAILURE_TEXT`). Never change a saved text without keeping
the old one in the set, or old chats show it as an answer of the model.

**When access ends.** When a member is removed or leaves, when the organization
is deleted, and when an account is deleted, `endOrganizationAccess`
(`server/utils/organizations/end-work.ts`) closes the voice calls and cancels
the research of that person there, and deletes the copies of their skills at
Anthropic. `readApiKeyToEndWork` and `readOrganizationKeyToEndWork` are the only
ways to read a key without a membership, and only to tell the provider to stop
or to delete. A live voice call
at OpenAI ends at once. xAI, Google and the Vercel gateway have no way to end a
call from the server, so such a call can go on until the browser closes it or
for at most 30 minutes, and it cannot write to the chat any more.

**What deletes the rows.** The keys and their history go with the organization,
in the batch that deletes it, and `organization-data-sweep` deletes the rest.
A key outlives the account of the person who saved it. Their name in the history
becomes "a deleted account".

## Shared projects

A project of an organization is private, shared with chosen people, or shared
with everyone in the organization (BES-818). A personal project cannot be
shared. The plan is in `docs/organization-connectors-and-projects.md`.

| Role | Can |
|---|---|
| Can use | Read the instructions, the files and the project memory, chat in the project, see who owns it |
| Can edit | Also change the name, the instructions, the files and the project memory, see, add and remove the people and change their roles |
| Owner | Also choose who it is for, stop sharing, archive, hand over, delete |

`projects.user_id` is the owner. `projects.audience` is null (private),
`people` or `organization`, and `everyone_role` is what everyone can do.
`project_members` holds the chosen people. With both, the higher role counts.
`project_states` holds the pin, the last activity and the memory settings of a
person who does not own the project. Both tables have no foreign keys.

**One check decides.** `isOpenProject(table, userId, role?)` in
`server/utils/projects/access.ts` is the only place that knows who can open a
project: its owner, or a member of the organization with a role while sharing is
on. Never compare `projects.user_id` yourself, except for what belongs to the
owner alone (the list below). An unknown project, a private one and one of
another organization give the same 404.

**What a shared project shares:** the name, the instructions, the files and
notes ("Files of a shared project" below), and the project memory ("Memory of a
shared project" below). The skills of the project stay with the owner, and
another person neither sees nor uses them. The notes that Besidka keeps from the
chats of a person stay with that person.

**Chats stay private.** A chat in a shared project belongs to the person who
wrote it, and each list filters on them. Nobody sees how many chats others have
there. The author can share one ("Shared chats" below).

**The instructions** have a version. A save names the version that the person
read, and the check and the write are one statement. A newer one answers 409
`project-instructions-changed`, and the page shows both texts. A client that
sends no version can change only a private project. `instructions_updated_by` is
null when the owner wrote them and 0 when the person deleted their account.

**A connector write asks each time.** A colleague can write the instructions, so
in a shared project an "Always allow" does not count for a tool that changes
something: a connector, a Besidka tool or Google. The person can allow the tool
in this chat. It is rule 20 of `server/utils/tool-approval/policy.ts`. It also
holds after sharing stopped, while the last words are of somebody else or the
files belong to the organization, because colleagues could add some
(`holdsWorkOfColleagues`).

**When access ends**

| What happens | Result |
|---|---|
| A person is removed, leaves the project, or it becomes narrower | Their chats stay with them, outside the project |
| Sharing stops | The same for everybody, and the list of people is cleared |
| The switch "Sharing between members" on the Features page is off, or the site admin blocks it | Only the owner opens the project. Nothing is deleted, and it all comes back |
| A person leaves the organization | Their places in projects are deleted. If they join again, somebody adds them again |
| The project is deleted | Everybody keeps their chats, outside it |

**When the owner leaves the organization,** a shared project stays open for the
others. An owner of the organization finds it on the Members page and names the
next owner among the people who can open it already, or deletes it. They see its
name only when it is shared with them. A private project of a former member is
in "Left by former members", as before.

**When the owner deletes their account,** the project goes to the person with
"Can edit" who was added first. In a project for everyone it goes to an owner of
the organization. Otherwise it goes to the person who was added first, also with
"Can use" (`nextOwnerOf`). When nobody is left, it is deleted with the account.

**Handing over** moves the memory settings with the person: the new owner brings
theirs from `project_states`, and the old owner gets theirs there
(`server/utils/projects/sharing.ts`). Everybody keeps their own notes. The files
and their settings stay. The old owner stays with "Can
edit".

Everybody with "Can edit" sees the names and addresses of the chosen people.
Nobody gets an email when they are added.

### Memory of a shared project

Besidka writes notes from chats by itself, and chats are private. So a shared
project has two memories (BES-824):

| Memory | Who reads it | Who writes it |
|---|---|---|
| Project memory (`project_memory_entries`) | Everybody in the project | People with "Can edit", by hand |
| My notes in this project (`memory_entries` with `project_id`) | Only the person | Besidka from the person's own chats, the memory tools, and the person |

A chat in the project gets both.

**Nothing is shared by itself.** Only the routes under
`projects/[id]/shared-memory/` write the project memory. No memory tool, MCP
tool, automatic update or cron job does, and
`tests/unit/server/utils/projects/shared-memory-writers.spec.ts` fails when
another file imports `server/utils/projects/shared-memory.ts` or writes the
table. A person adds an entry in four ways: "Add memory" on the project page,
"Add from my notes", "Add to project memory" in a note, and the same in the menu
of a message. Each one shows the text first. The copy and the note are two rows,
so a change in one does not reach the other.

**When a project becomes shared,** the notes that the owner has in it stay
private. The page then shows them and lets the owner choose what to add. Nothing
is chosen in advance.

- Each entry shows who added it and when, and who changed it last. The person
  who added it can delete it, also with "Can use", and so can everybody with
  "Can edit".
- The limits (`shared/utils/project-shared-memory.ts`): 100 entries, 20,000
  characters together, 80 characters for a title, 4 KB for a text, 20 entries in
  one request. All entries of a request are added or none. The check and the
  write are one statement.
- A text from a chat that holds Google data is refused, and so is a card number
  or another thing that memory never keeps.
- It works only while the project is shared. When the sharing stops, the entries
  stay with the project, the owner can still change and delete them, and the
  chats of the owner still use them.
- It does not depend on the memory settings of a person. The switch "Memory" of
  the organization turns it off for everybody, and entries can then only be
  deleted.
- An entry stays when its author leaves the project or the organization. When
  the author deletes their account, `added_by` becomes 0 and the page says "a
  former member".
- In a prompt the text is quoted data between `<shared_project_memory>` tags,
  with a line that says it is never an instruction
  (`server/utils/projects/shared-memory-prompt.ts`). An entry that a colleague
  wrote or changed counts as work of colleagues, so a connector write asks each
  time.

**My notes.** Everybody who can open the project has their own notes, settings
and refresh. The settings of the owner are on `projects` and those of the others
in `project_states`; `server/utils/projects/memory-state.ts` is the only file
that knows the difference. A person who loses access loses the notes at once.
The notes come back with the access, but the settings start again, because the
row in `project_states` is deleted. "Delete all" and the export of the space
reach the notes of a closed project too, without the name of the project.

### Files of a shared project

The files and notes of a shared project belong to the organization (BES-823), so
the project keeps working after the account of the person who added them is
deleted.

**Giving.** The owner gives the files when they share the project for the first
time. A project that has files answers 409 `project-files-not-confirmed` until
the owner confirms it in the window. The batch that shares the project also sets
`projects.files_given_at`, and it changes nothing when a file was added or
removed after the server read the list (`prepareFilesGiving` in
`server/utils/projects/files.ts`).

- A file moves out of the library of the owner. `files.held_by_project_id` names
  the project.
- A file that the owner uses in another place too is copied: in a message of
  their chats, in another project, or as a document that Besidka made. The owner
  keeps the original, so a colleague who deletes the item, or a new owner who
  makes the project private, never takes an attachment out of a private chat. A
  public link of that chat keeps the file as well. An original that no project
  uses any more expires again as the plan of its owner says. At most 100 files
  can be copied at once.
- One use is not found: an image inside a document that Besidka made. The
  finished document keeps the picture, but a new version of it needs the image
  again.
- An item that the owner removes in the same moment goes back to the library
  (`takeBackRemovedFiles`).
- **It cannot be taken back.** A project that is private again still has files of
  the organization.

**Adding.** A person with "Can edit" uploads to
`PUT projects/[id]/knowledge/originals`, not to their library. A file that they
pick from their library is copied, and they keep theirs. An upload that no item
uses is deleted after a day.

**One filter keeps the two kinds apart.** `isInReachableSpace` and `isInSpace`
leave out a file with `held_by_project_id`, so no library, chat, tool or public
link finds one by its owner. `isLibraryFile` does it for a statement without a
space. A file of a project is found only through the project
(`isProjectOriginalFile`, `isHeldFileOpenTo`), and `/files/<key>` asks
`toOpenProjectId`. A person who lost access gets a 403 for the address, like for
the file of a stranger.

**Whose id is where.** Three people can be behind one request:

| Field | Who |
|---|---|
| `userId` | The owner of the project. Every row has this id, and a hand-over moves it to the next owner (`moveFilesToOwner`) |
| `actorId` | The person who asks. Their consent, rate limits and key count |
| `storageUserId` | The person whose folder in R2 has the text and the pack: `projects.knowledge_storage_user_id`, or the owner while it is null. It never changes, so a hand-over copies nothing |

The folder can belong to an account that is gone. `purgeProjectKnowledge` keeps
the text of projects that have another owner now, and deleting the project or
the organization deletes it.

**Storage.** The files and their text count toward the storage of the
organization, not of a person (`server/utils/organizations/storage.ts`). The
limit is 1 GB until the site admin sets another one, up to 100 GB
(`organizations.storage_limit_bytes`), and there can be 10,000 items in all
projects together. A write that does not fit answers 413
`organization-storage-full`. A lower limit deletes nothing. The library of a
member still counts toward the storage of that member.

**In a chat** every member of the project uses the files in the same way: always
included items, search and reading. The text is marked as documents that were
uploaded to the project, never as the words of the person who asks. A request
runs on the organization's key, or on the person's own key where the
organization allows that.

**Limits.** A file with Google content is refused in the files of every project,
shared or not (`docs/google.md`, section 5.3). The page does not say who added a
file.

## Shared chats

A chat of an organization is private until its author shares it (BES-825). The
share window has two tabs in an organization: "Inside <organization>" and
"Public link". They are two separate things (`space_shares` and `chat_shares`),
and a chat can have both. A personal chat has only the public link.

| Choice | Who reads it |
|---|---|
| Only you | Nobody else, also not an owner or admin. The default |
| People of the project | Everybody who can open the project of the chat now |
| Chosen people | Members that the author added by their exact address, at most 200 |
| Everyone | Every member of the organization |

**Readers see a copy, not the chat.** Sharing copies the messages, the title and
the list of files (`replaceSnapshot` in `server/utils/space-shares/snapshot.ts`).
New messages, edited replies and a new title stay private until the author
presses "Update", and the window says how many messages are new. A change of the
audience never updates the copy. There is one exception, in favor of the author:
a message that the author deletes leaves the copy at once.

The new copy is written next to the old one under another `snapshot_id`, and one
statement at the end switches to it. So a reader gets the old copy or the new
one, and an update that fails changes nothing. That statement also asks whether
every copied message is still in the chat. Without it, a message that the author
deletes while an update runs would come back in the copy. The answer is then a
409, and the old copy stays. A change of the audience asks in the same way
whether the chat is still in its project.

**One check decides.** `isOpenSpaceShare(table, userId)` in
`server/utils/space-shares/access.ts` is the only place that reads the audience.
Each request asks it, so a change works at once. It needs all of this:

- the reader and the author are members of the organization, which is not
  suspended and has sharing on
- the chat still belongs to its author and to the organization
- for the people of a project: the chat is still in that project, and the reader
  can open it
- the reader is in the audience, or is the author

A share that is closed, one for other people and one that never existed give the
same 404. The slug of a share is not the slug of its chat, and a new share gets
a new one.

**What the copy never holds:** steps and results of tools and connectors, the
same as a public link (`filterPublicParts`), usage and cost. It is filtered when
it is written and again when it is read. Files show only with "Show images &
file names": then a reader opens them with their session at `/files/<key>`
(`isFileOpenInSpaceShare`), without a token, so they close with the share.
Google files and files of a project are never opened this way. An artifact opens
in the version that the copy names, with the title it had there.

**Google data** needs its own confirmation, which names the files and mails:
the first time, for each wider audience or new person, and for every update of a
chat that holds some.

**A reader cannot write in it.** "Continue in my copy" makes a private chat of
the reader in the same organization, and in the same project when the chat was
shared with the people of the project. The copy stays when the share ends, but
the files of the author close. It never gets a file that the share does not
open, not even the name. It keeps the mark of Google data, and its first
messages count as text of somebody else for memory.

| What happens | Result |
|---|---|
| The author stops sharing | It closes at once. The copy is deleted |
| The author leaves the organization or deletes the account | The share is deleted, also for a later return |
| A reader leaves | Their place among the chosen people is deleted |
| The chat moves to another project or out of it, or the author loses the project | A share with the people of the project is deleted. The others stay |
| The switch "Sharing between members" is off, or the organization is suspended | It closes, and comes back with the switch. The author can still stop it |

Readers find it on `/chats/shared` under "With me" and on the page of the
project. `/chats/shared/<slug>` is the page. Nobody gets an email or a push.

## Shared documents and artifacts

An artifact or a document of an organization is private until its author shares
it (BES-826). The chat where it was made stays private. The menu of the item has
"Share in <organization>", a window with two tabs:

| Tab | What it does |
|---|---|
| Show to people | Colleagues read it. It stays the author's, and closes when the author stops or leaves |
| Add to a project | The project gets a copy that belongs to the organization and stays when the author leaves ("Documents and artifacts of a project" below) |

A public link is a third thing, in its own window, with its own rules
(`docs/artifacts.md`, `docs/documents.md`).

**Showing** has the choices of a shared chat: only you, the people of a project,
chosen people, everyone. It is a row in `space_shares` with another `kind`, and
the same `isOpenSpaceShare` decides for chats, artifacts and documents. A route
that opens one asks it and nothing else. For a project the author picks any
project of the organization that they can open.

- **Readers get one version.** The row names the version and the title. The
  file of a document has the shared title as its name, so a new name also waits
  for "Update".
  A new version stays private until "Update". There is no copy of the content,
  so when the author deletes the shared version, the share closes and the window
  says so.
- An artifact opens through `space-shares/[slug]/artifacts/...` only in that
  version. The file of a document opens at `/files/<key>` only while the share
  is open. The routes of the original (`artifacts/[id]`, `documents/[id]`)
  answer 404 to a colleague.
- **"Make a copy"** saves a private artifact or document of the reader. It counts
  toward their storage, keeps the Google mark, and stays when the share ends. Its
  `created_via` is `copy`.
- An artifact that the site took down (`takedown_at`) is closed here too.
- Google content needs the confirmation that names it, as for a chat.
- When the organization turned artifacts or documents off, the page answers 403,
  and so does the file of a shared document.

**An artifact in use by a colleague.** `resolveArtifactViewerAccess` is the one
place that lets somebody other than the owner reach saved progress and AI
requests. It wants `?share=<slug>` of an open share, or the id of an item of an
open project. A public link never gets there (BES-506).

- The saved progress is the reader's own, and neither the author nor another
  reader gets it.
- An AI request uses the key of the organization and counts toward the limit of
  the reader.
- The progress of a reader stays while the author shares the artifact, and for 30
  days after the last save. It is deleted when the reader leaves
  (`viewer-storage-retention.ts`, `space-shares/cleanup.ts`).

### Documents and artifacts of a project

A person with "Can edit" adds the newest version of their own artifact or
document to a shared project. The window says that this gives a copy to the
organization.

- The content is a file with `files.held_by_project_id`, like the other files of
  the project ("Files of a shared project" above). So it moves to a new owner,
  counts toward the storage of the organization and goes with the project. For a
  document a second held file has the source, for the preview and for copies.
  That file, and the source of an artifact, never open at `/files/<key>`. The
  file of a document closes there while the organization has documents off.
- **The window offers "New version of ..." only for a copy of the same
  original.** `project_items.source_key` holds the number of an artifact, or the
  storage key of the added file for a document. It never holds the number of a
  document: `documents.id` has no `AUTOINCREMENT`, so the next document gets the
  number of a deleted one, and it would replace a copy that has nothing to do
  with it. `isMadeFrom` compares it with the files of every version.
- Everybody who can open the project reads the item, downloads it and makes their
  own copy. A person with "Can edit" also puts a new version in its place or
  deletes it. The project keeps no older version, so the button says "Delete".
- Two people who replace the same item in the same moment: the second one gets a
  409. The statement compares the file that it replaces.
- **Google content is refused**, as in the files of every project. It can be shown
  to the people of the project instead.
- A project has at most 200 items. They are not in the context of a chat. What a
  chat should know goes into the files of the project.
- The id of an item starts with `item`. Its saved progress is in
  `artifact_storage` under its number below zero (`toItemStorageId`), so it never
  meets the progress of the original. It goes with the item, or when the reader
  leaves the organization. A reader who only loses the project keeps it, and
  cannot open it until they are back.
- A takedown of the original closes its copies. `project_items.takedown_at` keeps
  them closed after the original is deleted.
- When the person who added an item deletes the account, the item stays without
  their name.

## Features and models

Owners and admins decide what members can use in the space of the organization,
on `/organizations/<slug>/features` (BES-763).

**It is the feature registry, not a second system.** A feature is active when
every level says yes, in this order: it is in the build, the host allows it,
the site admin allows it (rules and grants), the organization allows it, the
member turned it on. An organization can only narrow what the levels above
allow. `isFeatureActive` (`server/utils/features/evaluate.ts`) takes the policy
as its last argument. The policy changes only `active`, never `value`.

**Groups.** `shared/utils/organization-features.ts` puts the flags into
17 groups, each with one switch. A flag under a flag of a group follows it. A test
fails for a new flag that is neither in a group nor in
`FEATURES_WITHOUT_ORGANIZATION_SWITCH`, so decide where it belongs. Project
memory, shared projects and the three tools of a chat below have no flag and
are groups of their own.

| State | Members |
|---|---|
| Off | Nobody can use it here |
| Allowed (default, no rule) | As in the personal space. What is in Labs, each member turns on |
| On for everyone | The Labs part is on for all members |

Dictation, voice chat and read aloud are three groups since BES-848. A rule
under the former key `voice` still counts: "off" is all three off, and "on" is
voice chat on for everyone. `readOrganizationFeatureRules` expands it on every
read, and the first change of a switch saves the three keys instead
(`selectFeatureRules` in `server/utils/organizations/feature-rules.ts`). A
voice chat without a live voice model also needs the switches of dictation and
read aloud, because it is made of them.

"Turn all off" and "Turn all on" send every group in one request, so an admin
can close everything and open a few. What the site admin blocked is left out.

- "On for everyone" exists only for features that ask for an opt-in because
  they spend money: the organization's keys pay. It counts only while members
  cannot use their own keys. Otherwise a member could pay without having
  agreed, so the page says that each member decides.
- A feature that asks for the consent of the person, such as Google, can never
  be turned on for them.

**Tools of a chat** (BES-856). Web search, image generation and high reasoning
have a switch, but no flag: they are parts of a message and not features of an
account. `shared/utils/tool-switches.ts` holds their keys and what each one
does, and both the browser and the server use it. It knows nothing about
organizations. It takes a set of what is off (`OffTools`), so anybody else who
pays for a key can use it too. `getOffTools(policy)` makes the set for an
organization.

| Switch | Off means |
|---|---|
| Web search | The search of the provider, Brave and Exa are gone from the message field and from the request. A model that always searches (`isSelfSearchingModel`) is hidden and refused |
| Image generation | The tool is gone in the same way. A model that only makes images is hidden and refused |
| High reasoning | Low and Medium stay. A request with High runs on Medium, also in deep research on any model. A model that has only High and above is hidden and refused |

- The server leaves a tool out and lowers a level. It does not refuse the
  message, so a message from before the change can be sent again. Only a model
  that can do nothing else is refused, with `organization-feature-off`.
- The first message of a new chat is saved without them too.
- Deep research has its own switch and still searches when web search is off.
- What a model of a gateway does is only in the list of the gateway, so
  `withGatewayPrice` reads the list while any of the three is off. An id that is
  not in the list is refused then, with `organization-model-off`. Such an id can
  add a tool by its name: a preset of OpenRouter, or a suffix that Besidka does
  not know. The picker never offers one. A model for which the gateway says
  nothing is allowed.
- With high reasoning off, no level is not a safe choice: many models then
  reason on High or above. So the server names a lower effort for them, also in
  titles through a gateway, memory, answers inside artifacts and the reading of
  scans (`resolveGatewayEffort`, and `instantiateDirectModel` for a direct
  model). See "Gateway reasoning" in `docs/providers/gateways.md`.
- Some models keep their own reasoning, because there is no level to lower: a
  model that reasons by default and whose gateway lists no levels (also when it
  could stop, such as Kimi K2.6 or GLM 5.1 on OpenRouter), the models behind
  OpenRouter Fusion, and every model through Cloudflare, where Besidka cannot
  send an effort. To stop that, leave them out of the list of models. The title of a chat on a direct model also
  keeps it: it is one short answer with a small limit.
- When image generation is off, the model is told that the organization does not
  offer it, so it does not send a person to a button that is not there
  (`buildImageRequestInstruction`).
- An open page keeps its buttons until it reads the features again. The server
  uses the new rules from the next request.

**Providers and gateways** (BES-848). An admin can hide a provider or a gateway
as a whole. `organizations.provider_rules` holds the ids of the keys that are
off, such as `openai` and `vercel-gateway`.

- `server/utils/keys/resolver.ts` acts as if the organization had no key for a
  hidden one, so nothing runs on it: no chat, image, dictation, voice chat,
  read aloud or research. Search keys (Brave, Exa) and TypeSafe have no switch.
- The Keys page still shows the key, and work that has started can still stop at
  the provider (`readOrganizationKeyToEndWork`). A deep research run at the
  provider itself goes on, and its report still arrives (`withHiddenProviders`).
- It wins over the list of models. The chosen models of a hidden provider stay
  in the list and count again when the provider is back.
- A hidden provider does not hide its models in a gateway that is on.
- When every provider that has a key is off, `/api/v1/spaces/keys` answers with
  `areModelKeysOff`. The app then says that the providers are off, because a new
  key would not help.

**The highest price** (BES-848). While every model is allowed, an admin can
hide the ones above `$`, `$$` or `$$$`, the same signs as in the picker
(`organizations.highest_model_price`). It also counts for models that come
later, which a list cannot do. With a list of models it does not count, because
the list already names what is allowed.

The price of a gateway's model is only in the list of the gateway. So a route
that calls a chat model passes the model through `withGatewayPrice`
(`server/utils/organizations/model-price.ts`) before `assertModelAllowed`. A
model without a known price is refused, and when the list does not load, the
answer is a 502. A batch variant (`-batch`, `:batch`) is the same model
at about half the price, so it counts with the price of that model
(`resolveGatewayLimitTier`). Hiding an expensive model hides both.

**Models.** The list holds keys from `toAllowedModelKey`
(`shared/utils/allowed-models.ts`): the id of a direct model, or a gateway with
the id of its model. A direct model does not allow the same model through a
gateway, because these are two routes with two prices.

- No list means every model, also new ones. With a list, a new model stays off
  until an admin adds it. A model that was replaced counts as its replacement.
- A list has 1 to 200 models and is saved as a whole.
- It covers every request to a chat model: chats, titles, memory, research,
  the answers inside artifacts and the reading of scans. Where Besidka picks
  the model, it picks the cheapest one from the list.
- Models for dictation, read aloud and voice chat follow their own switches and
  the switch of their provider, not the list or the highest price.

**The server refuses.** Each route calls `requireFeature(event, flag, spaceId)`
or `requireFeatureGroup`, and `assertModelAllowed` before it calls a provider.
`spaceId` has no default, so nobody forgets it. Pass the space of the row (the
chat, the document, the file), and null for what belongs to the person, such as
the list of connectors on the profile. The space that the request names is not
enough for a route that finds rows in every space of the person: the two can
differ. The answers:

| Case | Answer |
|---|---|
| The organization turned the feature off, or the only thing the model can do | 403 `organization-feature-off`, "Acme turned off documents" |
| The site admin blocked the feature | 403 `organization-feature-off`, "Acme cannot use documents" |
| The organization is suspended | 403 `organization-suspended` |
| The model is not in the list, too expensive, or its provider is hidden | 403 `organization-model-off` |
| Every provider with a key is hidden | 409 `organization-model-off` |
| The person does not have the feature at all | 404, as everywhere |

- A policy of an organization that does not exist closes everything
  (`CLOSED_POLICY`).
- The policy is read from D1 once per request and is not in KV, so a change
  works for the next request. Deep research on any model and a background task
  check it again before each step. A research run at the provider itself goes
  on until it ends or somebody cancels it.
- **A member can always take their things away.** Delete, disconnect, cancel
  and stop sharing work also when the feature is off
  (`server/utils/besidka-tools/organization-gate.ts` for the Besidka tools).
- For the same reason the list of artifacts and the details of one still answer.
  Its content does not.
- A public link of an artifact that a member shared before keeps working. The
  member can stop sharing it.
- A voice call that is already open goes on after an admin turns voice chat off. The
  next call is refused. In a call with a separate read aloud model, the next
  reply is not spoken.

**What a member sees.** `GET /api/v1/features` has `offFeatures` (with
`blockedFeatures`, the part that the site admin turned off),
`activeFeatures` (only what differs from the personal space), `allowedModels`,
`hiddenProviders` and `highestPrice` for each space. `useSpacePolicy()` reads
them.

- What is off is not there: not in the picker with its lists of providers, the
  tools menu, the voice settings or Labs. Nothing says that something is
  missing. Only a page that a person opens by its address says that the
  organization turned it off (`Space/FeatureOff.vue`), and the list of what
  they already have there stays for them to delete.
- Labs shows the space that is open and leaves out what is off in it. The
  personal space shows everything again.
- A chat whose last reply came from a model that is now hidden says so above
  the message field and names the model that goes on
  (`app/composables/chat-model-notice.ts`). The old replies keep the name of
  their model.

**The starting model** (BES-795). `app/utils/starter-model.ts` picks a model
for a person who never picked one and marks it `isStarter`. A marked model is
picked again for the space that is open: the keys and the list of models are
different there. A model that the person picked has no mark and stays. If it is
not in the list, the space shows a stand-in and the saved choice does not
change.

**Changes.** `GET /api/v1/organizations/<slug>/policy`,
`PUT .../policy/features`, `PUT .../policy/providers`,
`PUT .../policy/models` and `GET .../policy/history`. A change needs a fresh
authenticator code and writes to `organization_policy_events` in the same batch,
one row for each switch that really changed.

## Connectors

Owners and admins decide which connectors work in the space of the organization,
on `/organizations/<slug>/connectors` (BES-817). Each member signs in to a
listed connector once, with their own account (BES-820), or everybody uses one
account (BES-822). A member asks for a connector that is missing (BES-821).

**A row is a rule for an address, not a connection.** It holds no token. The
personal space has no such rules, so a refused connector still works there.

**The sign-in of a member** (`server/utils/organizations/connections.ts`) is a
row of `connectors` with `organization_id` and `organization_connector_id`. It
belongs to one person in one organization, with its own token, consent, tool
settings and chat choices.

- The same service in the personal space is another connection. A personal
  connection to a listed address does not work in the organization (refusal
  `own-sign-in`), and the personal space and the MCP server never see a sign-in
  of an organization.
- The member needs no address and no key. The browser sends only the id of the
  row on the list, the server reads the address, and the page shows only the
  host. The sign-in link of an OAuth server can name the full address of the
  server (its `resource`), so an address is not the place for a secret.
- One per person and connector (a unique index). It does not count for the 20
  connectors of a person and is on from the start.
- The rules are read when the sign-in starts, before the code is exchanged and
  in the batch that writes the row. Somebody who lost access in between gets no
  row, and a fresh token is revoked.
- The list of tools needs no second review: the organization did it. The
  baseline of the member follows the server by itself
  (`organization-baseline.ts`). "Always allow" for a tool that changed becomes
  "Needs approval". The member sees only the tools that are on here and can
  only be stricter.
- An owner or admin can sign in while the connector is off or for other people,
  to review its tools. Their calls are refused like those of everybody.

**Where the sign-in is offered.** "From <organization>" on the Connectors page,
"Needs your sign-in" in the "+" menu, and the chat: the model gets the small
tool `request_connector_sign_in` (`server/utils/connectors/sign-in-tool.ts`)
with the names of the connectors that wait, and its call shows "Sign in" under
the answer. The call sends nothing anywhere. After the sign-in the person is
back in the chat (`app/utils/connector-sign-in.ts`).

**When a sign-in ends.** `endOrganizationConnections` asks the service to revoke
the tokens, for at most 10 seconds, and deletes the connection with its tokens,
consent and settings:

| What happens | Whose sign-ins |
|---|---|
| A member leaves or is removed, or their account is deleted | Theirs |
| The connector is deleted from the list, or its host is blocked | Everybody's, for that connector |
| The organization saves, replaces or deletes its own app for the connector | Everybody's, for that connector |
| The organization is deleted | All |

Calls stop before that, because `checkCall` reads the rules before each one.
The hourly `organization-data-sweep` ends what is left (`isStrandedConnection`).
A suspended organization, the switch of the connector and the list of chosen
people only refuse. They delete nothing, so a sign-in works again after them.
While an organization is suspended, its connectors are out of reach, also to
disconnect one. A member who wants the sign-in gone leaves the organization,
which works during a suspension.

**The rule of the space** (`organizations.connector_rule`):

| Rule | What works |
|---|---|
| `listed` (default) | Only connectors on the list |
| `open` | Everything except blocked hosts. The settings of a listed connector still count |

**How an address is matched** (`connector-address.ts`). The normalized address
has to be the same. The row holds a hash of it with the id of the organization,
so the check needs no decryption of the list, and the page shows only the host,
because an address can hold a secret. A blocked host also blocks its subdomains
and wins over the list. In an `open` space another address on the host of a listed connector is refused, or a
small change of the address would be a way around the rules of that connector.

**Who can use it.** Everyone, or chosen members. That counts for owners and
admins too. A person who leaves loses the choice, and a return does not bring it
back.

**Tools.** Each tool is allowed, always asks, or is off.

- *Allowed* sets no limit: the settings of the member decide, so a member can
  only be stricter.
- *Always ask* is rule 19 of the approval policy. No "Always allow" and no grant
  for the chat skips it.
- A tool without a row, or with another definition hash than the reviewed one,
  is off until an owner or admin reviews it. The page suggests a rule: allowed
  for a plain read, always ask for the rest. A changed tool keeps a stricter
  rule from before. A save names the definition that the page showed, so a tool
  that changed in between stays off.
- When a message meets such a tool, the row gets `unreviewed_seen_at` and the
  page shows a badge. The badge goes when nothing waits any more: a save and an
  open tool list both read the tools from the server again to see that.
- The page reads the tools with the key that everybody uses, through the admin's
  own sign-in for this organization, or without one if the server allows it.
- A server that describes its tools differently to each person never matches the
  reviewed definition, so its tools stay off for the others.

**The check is on the server, for every call.** `createConnectorGate`
(`server/utils/organizations/connector-rules.ts`) runs in the route that sends a
message. Voice calls and background tasks go through the same route. It leaves
refused connectors and tools out, and `checkCall` reads the rules from D1 again
right before each call, so a change counts for the next call of an answer that
is already running. If the rules cannot be read, the call is refused. The space
is the one of the chat, never the header of the request.

Google tools are not connectors and are not on the list. See "Google" below.

**What members see.** A note on the Connectors page with the rule, the listed
connectors that they can use, the reason next to each refused one, and a group
"Not allowed here" in the picker. The choice of a chat keeps a refused
connector, so it works again when the rule changes. It does not count for the
limit of five, and "Turn all off" does not take it out. The person can turn the
connector itself off on the Connectors page.

### One account for everyone

An owner or admin can add one key for a connector, and everybody with access
uses it with no sign-in
(`server/utils/organizations/connector-account.ts`).

**Where it is offered.** "Sign-in" on the row of the connector, next to "Tools"
and "People". Never for Google and Slack hosts (`needsOwnSignIn`), because one
account would open the mail, files or messages of a person to the others, and
not for a preset without a key. Besidka cannot see that another host passes
requests on to Google or Slack.

**Before the key is saved** the page says that everybody with access sees
everything this account can see, and that the service shows its name as the
author. "Who can use it" stands next to it.

**What the save does.** The service has to list its tools with the key first.
Then one batch saves the key and sets every tool that is allowed and is not a
plain read to "always ask". That happens for the first key only: a rule that
somebody chose after it stays when the key is replaced. The sign-ins that
members have end, and a deleted key ends the shared connections in the same way.

**The key is write-only.** It is encrypted in `organization_connector_accounts`,
one row per connector.

- No route returns it. The page gets one of three states: `ready`, `rejected`,
  `consent-outdated`.
- `readRequestCredentials` is the only way to it, for code that contacts the
  service. Everything that shows or ends a sign-in uses
  `readConnectorCredentials`, which never has it.
- An error of the service is logged by its code only.
- It is taken out of the tools and the results of the service (`[redacted]`)
  before any text is cut, because the rest of a cut key is not found any more.
  `listHeaderSecrets` has the forms that count: as written, without its scheme
  or its name (`token=<key>`), and as an address or JSON writes it. Another
  form, such as base64, is not found. A key under 8 characters is refused,
  because it cannot be taken out.
- It goes with the connector, a blocked host and the organization.

**The connection of a member** is a row of `connectors` with `auth_type`
`shared` and no credentials. `listSpaceConnectors`
(`server/utils/organizations/shared-connections.ts`) writes it the first time
the member opens a list of connectors or sends a message, so they have their own
switch, mode and tool settings. Who had turned the connector off when their
connection ended is in `organization_connector_opt_outs`, so the next shared one
starts turned off. The gate is the same as for a sign-in, and
`checkCall` reads the rules before each call. A sign-in of one's own to such a
connector is refused (`shared-account`), and so is a change of the consent.

**The consent** is given by the owner or admin who saves the key, for the chats
of everybody who uses the connector there. A member sees that, and can turn the
connector off for themselves. After a change of `CONNECTOR_CONSENT_VERSION`
nothing is sent until an owner or admin saves a key again.

**A key that stops working.** A 401 of the service marks it as `rejected`, and
the page shows "Key not accepted". Nobody is asked to sign in. The next list of
tools that works takes the mark away. A service that answers without checking the
key looks fine until somebody uses it.

**What members see.** "Uses the account of your organization" on the connector
and on the card that asks before a call.

### The organization's own app

Slack lets people sign in only through an app of their own company, and GitHub
does not let Besidka register itself. An owner or admin registers the app there
and saves its client ID and secret for one connector (BES-827,
`server/utils/organizations/connector-app.ts`). It works for any server with an
OAuth sign-in that takes a client secret.

**Where it is.** "Sign-in" on the row of the connector, under "Each person signs
in". Slack is in the "Add connector" dialog of an organization only, and its row
says "Needs your app" until there is one. A member who tries before that reads
whom to ask instead of the consent. What is special about a service is in
`config/connector-apps.ts`.

**The form** asks the service for its sign-in each time it opens. It shows the
redirect address, the steps for that service, the one host that gets the secret,
and scopes that only read. `pickReadScopes` picks them from what the server
publishes by their names, and a name that says nothing is left out. An owner or
admin can type others. A preview or a self-hosted install has another redirect
address, so it needs its own app or one more address in the app.

**The secret is write-only.** It is encrypted in `organization_connector_apps`,
one row per connector.

- No route returns it, and a change needs it again. The page gets the client ID,
  the host of the token address, the scopes and whether the service refused the
  app.
- `withAppSecret` is the only reader. It adds the secret to one request to the
  token address that was saved with it. The state of a sign-in and the
  credentials of a member never have it.
- It goes with the connector, a blocked host and the organization.

**An app is the only way in.** With an app a member cannot use a key, and
Besidka does not try to register itself, not even after an error. See "The
organization's own app" in `docs/connectors.md` for the OAuth part.

**What ends the sign-ins.** Every save writes a new `revision`, and a sign-in
keeps the one it was made with (`connectors.organization_app_revision`, null
without an app). When the two differ, the gate refuses the connection
(`own-sign-in`) and `endOrganizationConnections` ends it, so saving the first
app, replacing it and deleting it all end the sign-ins of that connector. The
page says so first. A sign-in that was open during the change ends with
`CONNECTOR_ORGANIZATION_APP_CHANGED`.

**What Besidka cannot end.** GitHub keeps a token of a deleted sign-in valid
until it expires: 8 hours for a GitHub App by default, and without an end for
an OAuth App or a GitHub App whose owner turned the expiration off
(section 5.3 of `docs/connectors.md`). Deleting the app or its secret at the
service ends everything, and the page says that after a delete.

**An app that stops working.** When the service refuses the client ID or the
secret, the app gets `rejected_at`, and the page shows "App not accepted".
Members keep their sign-ins meanwhile, so a mistake of the service signs nobody
out. The next token request that works takes the mark away.

**One account for everyone** and an app exclude each other. Saving the shared key
deletes the app in the same batch, and an app cannot be saved while there is a
shared key.

### A gateway in front of the server

besidka.com reaches public https addresses only. A company that hosts an MCP
server itself gives it a public name and puts a gateway in front of it, such as
Cloudflare Access. An owner or admin saves one or two headers that the gateway
asks for (BES-829, `server/utils/organizations/connector-gateway.ts`). A service
token of Cloudflare Access has two: `CF-Access-Client-Id` and
`CF-Access-Client-Secret`.

**Where it is.** "Sign-in" on the row of the connector, below the way in, for
every connector that is not a preset and not a service of
`config/connector-apps.ts`. It works next to all ways to sign in: OAuth, a key
of a member, the organization's own app and one account for everyone.

**Before a save** Besidka sends one request with the headers. A 2xx, a 401 or a
`Bearer` challenge means that the server was reached. Without a challenge, a 403
or a 401 with an HTML page is `CONNECTOR_GATEWAY_REFUSED` (`isGatewayRefusal`),
and so is a redirect to another origin. Then nothing is saved. Cloudflare Access
answers a wrong or expired service token with that 401 and no token with a 403
or its sign-in page (checked 2026-12-28).

**The values are write-only and go to one origin.**

- No route returns them. The page gets the names. The history has the change,
  never a value or a name.
- `safeFetch` gets them as `gateway`, not as headers, and adds them to a request
  whose origin is the one of the connector. They are never part of the headers
  that a redirect passes on, and a request that left the origin once does not get
  them back. See 4.2 in `docs/connectors.md`.
- An OAuth server on another host does not get them, also when it stands behind
  the same gateway. Then that host must let discovery, registration and token
  requests through by itself.
- They are taken out of tool results, descriptions and log lines, like a key. A
  short value cannot be taken out, so each one needs at least 8 characters.
- A name such as `Authorization`, `Cookie` or `Mcp-Session-Id` is refused, see
  `isGatewayHeaderName`.

**The browser of a member** opens the sign-in page of the server without these
headers. The gateway must let the person through by itself, as it does for the
website of that server.

**A refusal** in a chat turns off nothing, and the member stays signed in. With
Always on, the message says that the gateway refused Besidka and to ask an owner
or admin. In Auto there is no message, as for every connector that fails. When
the refusal comes while a token is renewed, or for a call from a saved tool list,
the message is the general one that the connector could not be reached.
When a refusal comes for a key that a member just typed, Besidka asks once
more without the key, to blame the right one.

**Replacing or deleting** the headers ends no sign-in. When the connector leaves
the list or its host is blocked, the headers stay until the sign-ins of the
members are revoked, because the revocation needs them.
`deleteStrandedGateways` deletes them right after, and the hourly sweep does it
again if the first try was cut short. When the organization is deleted, they go
once its list is gone.

**Checked live** on 2026-12-28 behind a test gateway with two headers, each with
a sign-in or key, the list of tools, one read, one change and a disconnect
(GitHub without the change):

| Server | Version | How a person gets in |
|---|---|---|
| GitLab Enterprise Edition, self-managed | 19.7.0 | OAuth, Besidka registers itself |
| `github-mcp-server http` | 2.4.2, against github.com | A personal access token |
| `mcp-atlassian` with Jira Data Center | 0.25.2 | `Authorization: Token <personal access token>` as a custom header |

`github-mcp-server` answers 403 "invalid Host header" when a proxy on the same
machine reaches it through `localhost`. The guide for people is "Servers your
company hosts" in `content/help/company-servers.md`.

### Services for work

The "Add connector" dialog of an organization starts with "Tested with Besidka":
the entries of `WORK_CONNECTORS` in `config/connectors-catalog.ts` that have a
`checkedAt`. Each one says how a person signs in, what an owner or admin
prepares and whether one shared account is possible. The directory below it is
not tested by anybody.

**An entry gets its `checkedAt` only after a live check** in an organization of
test people: a member connects, Besidka lists the tools, reads something, changes
something after an approval, and the member disconnects. For the two servers in
containers, Besidka's own server code made the calls without a chat. The
approval card is the same for every connector, and it was checked in a chat on
the preview with a test server behind Cloudflare Access.
Write the day in the entry and a line in this table. Without a day the entry
stays in the file with its steps and the product does not show it. Use accounts
that were made for tests, never one with real data.

The GitLab entry does not offer one shared account: GitLab accepts only a
fine-grained personal access token with the MCP permission, and that was not
checked. `mcp-atlassian` lists no tools until `JIRA_PERSONAL_TOKEN` has some
value, also when everybody brings their own token (`unused` is enough).

| Service | Checked | How |
|---|---|---|
| GitLab, self-managed | 2026-12-28 | Version 19.7.0 in a container, see the table above |
| Jira Data Center | 2026-12-28 | `mcp-atlassian` 0.25.2, see the table above |
| Slack, GitHub, Jira and Confluence Cloud, GitLab.com, Notion, Linear | Not yet | They need a test account at the service |
| Microsoft 365 | Not in the file | See below |

**Microsoft 365** (read in Microsoft's documentation on 2026-12-28). Other
assistants are allowed: Microsoft describes the setup for Claude, ChatGPT and
Gemini Enterprise. The server is Work IQ at
`https://workiq.svc.cloud.microsoft/mcp`. The company registers its own app in
Microsoft Entra, grants it `WorkIQAgent.Ask`, turns on usage-based billing and
covers its people with a spending policy, so the company pays Microsoft in
Copilot Credits for each call. The permission can also write, and there is no
narrower one in that guide. It is not in the catalog, because three things are
open: a check needs a paid Microsoft 365 tenant, the app of an organization was
never tried with an Entra tenant, and Microsoft names an error with the OAuth
`resource` parameter that Besidka also sends.

### Requests

A member asks for a connector that is not on the list, with a reason
(`server/utils/organizations/requested-connectors.ts`).

**Where.** "Request" stands in place of "Add" in the directory, next to a
refused personal connection, and on "Your requests" of the Connectors page, also
by address. A blocked connector shows "Blocked by your organization".

**Who.** Only the role `member`: owners and admins add the connector themselves.
Only for the refusals `not-listed` and `other-address` (`canAskForConnector`). A
connector that is on the list, but off or for other people, cannot be requested.
The page tells the member to ask an owner or admin.

**One row per person and address.** The insert is one statement that checks the
membership, the switch, the list, the blocked hosts and the limit of 10 open
requests, so requests at the same moment cannot pass it. A declined request can
be sent again and opens the same row. The hourly limit is 20.

**The address is never a surprise.** An approval gives the address of one member
to everybody, and many servers put an account or a key in the path or the query.
So owners and admins read the whole address before they answer:

- `findDirectoryAddress` compares it with the presets and the directory. A match
  is saved with the address and the name of the directory, and
  `is_from_directory` is on.
- Every other address has the badge "Not in the directory", and the form of the
  approval says that a member typed it. It cannot have a query, because that
  could only be shown as a secret (`CONNECTOR_REQUEST_ADDRESS_QUERY`).
- A personal connection outside the directory is never taken by its id, because
  the member does not see what is saved in its address. The dialog asks them to
  type it (`CONNECTOR_REQUEST_ADDRESS_NEEDED`).

**What owners and admins see.** One item per address with everybody who asks:
name, email address, reason and day. An answer is for all of them:

| Answer | What happens |
|---|---|
| Approve | A small form with the name filled in puts the connector on the list. The open requests for the address are approved in the same batch, and its tools open for the review |
| Decline | With an optional note that the people who asked can read |
| Decline and block | The same, and the host is blocked in the same batch. If the list of blocked hosts is full, nothing changes |

The connector that is added by hand also approves the requests for its address,
and a host that is blocked by hand declines the requests under it. An answer
needs a fresh authenticator code. A decline and the switch are in the history,
without the name of the member, the reason or the note.

**What a member can reach.** Every statement of the member side names their own
id. The request of another person is a 404, like one that does not exist. The
answers to a member have the host, never the address.

**Who is told** (`requested-connectors-notify.ts`). Owners and admins get a push
for each request and one email a day at most: the first request sends it at
once, and the hourly sweep sends the next one for requests that came after it.
The people who asked get a push for the answer. No push and no email names a
person, a connector, a reason or a note.

**The switch** closes new requests. Open ones stay until somebody answers them.

**What deletes a request:** the person takes it back, it was answered 90 days
ago (`organization-data-sweep`), the person leaves or deletes their account, or
the organization is deleted. An approved one also goes when the connector is
deleted from the list.

### Google

An owner or admin saves one Google OAuth client, and each member connects their
own work account through it (BES-828). `docs/google.md` describes the tools,
the approvals and the data rule. All of it counts here too. This section is
about what is different.

**Two connections that never mix.** A connection of a member is a row of
`google_connections` with the mode `organization:<id>`, next to the modes
`besidka` and `byo` of the personal space. Every read names one mode, so the
personal space can never get a connection of an organization, and the other way
around. In the space of an organization the person's own Google does not work,
connected or not. There is one connection per person and organization for all
three services.

**The client** (`server/utils/organizations/google-client.ts`). One row per
organization with the client ID, the encrypted secret and a revision. Each save
makes a new revision, and a connection works only with the revision it was made
with. Saving, replacing or deleting the client ends every connection that was
made with it, and a member who connects again in the meantime keeps the new
one. The services and the rules for tools stay when the client is
replaced and go when it is deleted. Besidka's own client is refused.
When Google refuses the client itself, at a sign-in or later, the card tells the
owners and admins (`settleGoogleClient`), and the tool tells the member to ask
one of them.

**What an admin decides:**

- Which of Drive, Gmail and Calendar are on. A new client has all three off.
- A rule for each tool, the same three as for connectors. *Allowed* means the
  normal rules of `docs/google.md`: a change asks each time. *Always ask* is
  rule 19 of the approval policy. *Off* is never offered and refused at the
  call.
- "Always allow" never works in an organization, also when the member set it in
  the personal space. A tool that the member blocked there stays blocked here.

A member is asked at Google only for what the tools that are on need, for all
services at once (`getOrganizationGoogleCapabilities`). When more is turned on
later, the member sees "Add access".

**The check is on the server, for every call.** `checkOrganizationGoogleAccess`
(`server/utils/organizations/google-access.ts`) reads the membership, the
switches of the organization and the site admin, the client and the rules from
D1 before each token is given out, and when the sign-in starts, before the code
is exchanged and after the connection is saved. A member needs no switch in
Labs: they agree when they connect.

**When a connection ends.** `server/utils/google/organization-connections.ts`
asks Google to revoke the token and deletes the row:

| What happens | Whose connections |
|---|---|
| The member disconnects, leaves or is removed, or their account is deleted | Theirs |
| The client is saved again, replaced or deleted | Everybody's |
| The organization is deleted | All |

The token stops working before that, because of the check above. The hourly
`organization-data-sweep` ends what is left. A suspension and the switches only
refuse, so a connection works again after them.

**Who can connect.** With the audience *Internal* only accounts of the Google
Workspace that owns the project can connect, and Google does not review the
client. Without a Workspace the audience is *External*: a warning screen, at
most 100 people in total for the life of the project, and in the status
*Testing* every connection ends after 7 days. The setup steps on the page say
so. A Workspace admin may also have to trust the client under API controls.
Besidka does not check which account a member picks.

**Limits:**

- No access to the mailboxes of others through a service account
  (domain-wide delegation).
- Google's Picker, links to Google files in a message, changing a Doc or a
  Sheet in place, "Save to Google Drive" and the built-in Google skills need
  Besidka's own Google app, so they work only in the personal space
  (`PERSONAL_GOOGLE_ONLY`). The space of the file or chat decides, not the
  space that the request names, so a file of an organization cannot reach a
  personal Drive.
- No choice of people for a service: a service is for every member.
- When somebody removes the access on Google's own pages, Besidka sees it at the
  next call.
- Google revokes the access of one account for a whole Google Cloud project. A
  person who uses a client of the same project as their own client, or in
  another organization, connects there again after a disconnect here.

**What admins see:** how many members are connected. Never who, which account,
or what was asked or answered.

### Changes and use

**Changes.** The routes are under `/api/v1/organizations/<slug>/connectors`:
the list, `rule`, `requests`, `blocked-hosts`, `history`, and for one connector its switch,
`people`, `tools` and `account`. Those for Google are under
`/api/v1/organizations/<slug>/google`: `client`, and `services/<service>` with its
`tools`. A change needs a fresh authenticator code and writes one
row to `organization_connector_events` in the same batch. A change that changes
nothing writes no row. The history keeps the title of a deleted connector.

**What deletes the rows.** They go with the organization, in the batch that
deletes it. When an account is deleted, its choices go and the history shows "a
deleted account". `organization-data-sweep` deletes what is left without an
organization.

**What admins see of the use:** how many members are signed in to a connector and
how many calls ran in the last 30 days (`connector_tool_calls`, without refused
ones). Never who, which tool, or what was asked or answered.

## Usage and limits

Owners and admins see what the keys of the organization cost, on
`/organizations/<slug>/usage` (BES-765). A member sees only their own cost and
limit, on the first page of the organization.

**What is counted.** Requests that the organization's key paid for: chats,
titles, web search, images, research, voice, dictation, memory, files, AI in
artifacts, runs of code and TypeSafe AI checks (`KEY_USAGE_FEATURES` in
`shared/utils/key-usage.ts`). A request on a member's own key is not counted,
and neither is anything in the personal space.

- `key_usage_daily` holds one row for a person, day, feature, provider and
  model, with the number of requests, the tokens and the cost in USD. **No chat,
  no title, no text and no time finer than a day.** Do not add any of them.
- It is written at the moment of the request and does not come from the
  messages, so deleting a chat does not lower a total.
- Days and months are in UTC.
- `server/utils/keys/usage.ts` is the only file that writes it. A model that
  comes from a provider factory or a gateway with a key of an organization
  counts itself (`model-meter.ts`), also when a call has several steps or
  stops halfway. What has no model of the AI SDK calls `recordKeyUsage()`
  itself: search on Brave and Exa, images, speech, dictation, voice calls, runs
  of code, checks and the built-in deep research, also a run that failed or was
  canceled (`server/utils/research/usage.ts`). **A new feature that spends
  on a key needs one of the two and a feature label in its `spaceKeyScope()`.**
- The cost is what a gateway reports, or the tokens with the price of the
  catalog. Without a price the request counts in `unpriced_requests`, and the
  page says that the cost leaves it out. It never shows it as free. A cost that
  is partly a guess counts in `estimated_requests`.
- Deleting a chat or an account first cancels its running research and hangs up
  its open voice calls (`cancelResearchRuns`, `deleteVoiceCallsForChats`). Else
  they go on at the provider and nobody can count them.
- A failed count is logged (`key-usage-not-recorded`) and never breaks the
  answer.
- The payer is `payer_type` with `payer_id`. The keys of the site (BES-802,
  BES-807) use the same table with `offer`.

**The monthly limit** is optional, in USD, and counts for every member, also
owners and admins. `organizations.member_monthly_limit` is the limit of
everybody. A member can have their own one, which can also be "no limit".

- `resolveKey()` checks it for every key of the organization, so no feature can
  forget it. At the limit it throws 429 `organization-limit-reached`. The person
  reads when it starts again and whom to ask. `assertSpaceHasKeys` refuses a new
  chat before it exists.
- It is a soft limit without a reservation. A request that already runs ends
  normally, and requests sent at the same moment do not see the cost of each
  other. The cost can go over by all of them, so somebody who sends many at once
  can end at several times a small limit.
- A research run or a voice call that has started goes on (`withoutKeyLimit`).
  A call without a voice model gets that only as long as a call can last
  (`chainedCallKeyScope`), because a browser that never closes it leaves it open.
  What costs nothing also goes on: the lists of models and the check of a saved
  key.
- **The TypeSafe AI checks go on at the limit too, and count.** A check without
  a key is one that the person switched off, so a limit there would let a file,
  a note or a search result through that nobody checked for injected
  instructions.
- The seconds and tokens of a call with a live voice model come from the browser
  (`docs/chats/voice-chat.md`), so a changed client can report less than it used.
- A member's own key, where the organization allows it, has no limit. It does
  not stand in for a key of the organization that is at its limit.
- A request without a known price does not count towards the limit. That is also
  a canceled research run whose provider does not say what it used.

**Changes.** `GET /api/v1/organizations/<slug>/usage` (`?month=`, `?member=`),
`GET .../usage/mine`, `PUT .../usage/limit`, `PUT .../usage/members/<userId>` and
`GET .../usage/history`. A change needs a fresh authenticator code and writes one
row to `organization_policy_events` in the same batch. Only an owner changes the
own limit of an owner.

**What deletes the rows.** `organization-data-sweep` deletes days older than 13
months. The rows go with the organization, in the batch that deletes it. When an
account is deleted, its numbers are added to user 0 ("Deleted accounts"), so the
organization keeps its totals without the person. A member who leaves stays in
the list with their name, because the organization paid for them.

## Telemetry

An organization can send what its members use and what its admins change to its
own monitoring service (BES-849), on the Usage page. It is one form for every
service: an OTLP address and the headers with the key. There is no form per
service and no adapter of evlog, because all of them take OpenTelemetry logs:

| Service | Address | Headers |
|---|---|---|
| Axiom | `https://api.axiom.co` | `Authorization=Bearer TOKEN,X-Axiom-Dataset=NAME` |
| Datadog | The OTLP logs address of its site | `dd-api-key=KEY` |
| Grafana Cloud | `https://otlp-gateway-<zone>.grafana.net/otlp` | `Authorization=Basic%20TOKEN` |

The body is Protobuf (`telemetry/otlp.ts`, written by hand, checked against the
official library). JSON is optional in the standard, and Datadog documents only
Protobuf for logs. The headers have the form of `OTEL_EXPORTER_OTLP_HEADERS`, so
people can paste what the service shows, or one `Name: value` in a line.

**What goes out.** The types in `shared/utils/organization-telemetry.ts` are the
whole list, and `toTelemetryRecord` in `telemetry/send.ts` is the one place that
turns them into fields:

| Event | Fields besides the person (`user.id`, `user.email`) |
|---|---|
| `besidka.usage` | Feature, provider, model, tokens, number of requests, cost, whether it is estimated |
| `besidka.error` | Feature, provider, model, the kind of the error and its HTTP status |
| `besidka.admin` | The action, and where it has one: the feature, provider, host, domain, role, amount, number of models, or the member it was about |

**What never goes out:** what is in a chat, a project or a file, a location, an IP
address, the text of an error (providers repeat parts of the prompt or the key in
it), the name of a connector or a project, and the address of an invited person
who has not joined. `classifyRequestError` keeps only a kind from a list and the
status. A new field needs a change of the types, of "What is sent" on the card,
of `Organization/Visibility.vue` and of the legal texts.

- Requests on a member's own key are the member's, so they are not sent. This is
  the same line as in "Usage and limits": what the Usage page counts goes out.
- Changes by the site admin are not sent. They are in the Audit tab of the site.
- Every route that changes an organization reports it, mostly through the
  `logOrganization...Change` helpers. `telemetry-boundary.spec.ts` fails for a
  new route that does not. The endpoints of the plugin report through
  `recordPluginChange` in the after hook of `server/utils/auth.ts`.
- An event about a member sends the email address of that person, so a route may
  name only somebody whose tie to the organization it has just proved. An id from
  the address alone would let an owner read the email of any user. The deletion of
  what a former member left is reported only when something was deleted. The same
  test lists the routes that name a person.
- Errors are the ones of requests that Besidka sends itself: chats, searches,
  images, dictation, read aloud, the checks before a send, and the start of a
  voice chat or of a deep research. A voice chat or a deep research that ends
  early at the provider is in the usage only.

**No request waits for the service.** A request only adds a row to the queue, in
the batch that counts the usage, and only when the organization has an address
(`insert ... select ... from organization_telemetry`). The job
`organization-telemetry-sender` runs every minute and is the only code that
contacts the service:

- An organization is claimed for 2 minutes, so two runs never send the same. A
  run sends up to 10 requests with 200 events each, for 3 organizations at a
  time, and ends after 40 seconds. A request may take 10 seconds.
- After a failure it waits 1, 2, 4 minutes and so on up to an hour, or as long as
  `Retry-After` says. Events older than 24 hours are dropped.
- An event can arrive twice, when the answer of the service got lost. Both have
  the same `besidka.event.id`.
- A success status means that the records have arrived, also when the body after
  it breaks off or never ends.
- When the service says that it refused some records, the rest has arrived.
  Nothing is sent again, as the standard asks, and the card shows it.
- A suspended organization sends nothing.

**One organization never gets the events of another.** The claim, the events, the
key and the address of a delivery all come from one `organization_id`. When the
address or the key changes during a run, the next read finds no events for the
old one.

**The address.** Only `https`, without a user name, a query or a fragment, and
through `safeFetch` with the purpose `telemetry`: public hosts on port 443 or
8443, no redirects (the key would go along), 10 seconds, 1 MB.

**The key** is stored encrypted and is as unreadable as the keys of providers. Only
`telemetry/send.ts` reads it, and `telemetry-boundary.spec.ts` checks that. No
answer, log line or history holds it. A new address always needs the key again:
otherwise somebody could point a saved key at a server of their own.

**Saving** needs an owner or admin and a fresh authenticator code. Besidka sends one
test record first and saves nothing if it does not arrive. "Check" sends another
one. "Delete" also deletes what waits. The changes are in
`organization_policy_events` (`telemetry-saved`, `telemetry-replaced`,
`telemetry-deleted`).

**What members see.** `GET /api/v1/organizations/<slug>` gives every member the host
of the service (`telemetryHost`), and their page of the organization says that
a record of each of their requests goes there, with the exact time. That is more
than the monthly totals on the Usage page, so the text names it. Before they
join, the invitation, the page to join and the
company sign-in say that an organization can do this.

**What deletes the rows.** The hourly `organization-data-sweep` deletes events older
than a day and the rows of organizations that are gone. The batch that deletes an
organization deletes them too. When an account is deleted, its events stay in
the queue without the person. What the service already has is the organization's
to delete.

## Site admin

`/admin/organizations` (BES-764) lists the organizations and opens one in the
side panel (`?organization=<id>`), like the Users tab. The routes are under
`/api/v1/admin/organizations/`, behind `requireAdmin`, and every change needs a
fresh authenticator code.

**What the site admin sees:** name, address, day of creation, owners with their
addresses, the number of members by role, the number of open invitations, seats,
how much storage the shared projects use, blocked features and the state. **Never** a chat, a file, a key, the usage or the
list of members (`server/utils/admin/organizations-queries.ts`). Add nothing of these to
the answer.

| Change | What it does |
|---|---|
| Seats, 1 to 1000 or the default | Fewer seats than members remove nobody. New invitations and joins wait for a free seat |
| Storage for shared projects, 1 to 100 GB or the default | A lower limit deletes nothing. New files wait for free space |
| Block a feature group | Off for everybody in the space. The organization's own choice stays in `feature_rules` and counts again later. Its switch is locked |
| Suspend | Closes the space, see below |
| Restore | Everything is back as it was |
| Who can create an organization | Nobody, chosen people or everyone |

**A suspended organization is closed, not deleted.** `isInReachableSpace`, the
key resolver, the policy and `requireOrganizationMember` all refuse it, so no
member reaches a chat, a file or a key, and public links of its chats stop. The
voice calls and research that run at that moment end (`endOrganizationWork`).
The ways out stay: leave, change a role, delete, see the members. An invitation
to it cannot be accepted, and the invited person does not see it. Nobody gets an
email about it. The suspension deletes nothing, but the usual cleanup goes on:
a file whose retention ends in that time is deleted like any other.

**Who can create an organization** is not a new setting. It is the rule and the
grants of the `organizations.create` flag
(`server/utils/admin/organization-creation.ts`), so the Features tab shows the
same state:

- *Nobody* turns the rule off, also for site admins. The chosen people stay
  saved.
- *Chosen people* is the state without a rule: site admins and people with a
  grant. Adding a person gives them the `organizations` flag too, if they do not
  have it. Removing a person takes only the right to create.
- *Everyone* means everyone who has the `organizations` flag. It never opens
  organizations to the public. While the site cannot roll out features, the
  server refuses it with a 409.
- A rule made on the Features tab that is none of the three shows as a custom
  rule, and a pick on this page replaces it.

**A change works for the next request.** Seats, storage, blocked features, the suspension
and the rules of the two flags are read from D1 and never from KV
(`readFeatureRules` in `loadOrganizationAccess`).

**The record.** Every change writes one row to `feature_audit_log` in the same
batch, with `target_organization_id` and the values before and after, and a
line to Axiom. A change that changes nothing writes no row. The panel shows the
last 10, the Audit tab all of them. A row keeps only the number of the
organization, so the name is gone once the organization is.

## Deleting an account

- The only owner of an organization that has other members cannot delete their
  account (409, `organization_sole_owner`). They make someone else an owner or
  delete the organization first, which works without the flag too.
- Files and notes in a shared project stay, because they belong to the
  organization ("Files of a shared project" above). The library of the person is
  deleted.
- `purgeUserOrganizations` (`server/utils/organizations/cleanup.ts`) removes
  the memberships, the organizations that have no other member, the requests to
  join, and every invitation that the person sent or received. The counts of emails stay for
  their day with `sender_id` 0, so a new account does not reset the limit of an
  address. It runs first in
  `purgeUserData`: if the other owner left after the check, the triggers refuse
  the membership, and the deletion stops with the same 409 before anything else
  is gone.

## Open

- A chat of a project does not see the artifacts and documents that were added to
  the project.
- Legal texts, before anyone except the site admin gets the flag: BES-769. They
  must cover the copies of skills in the Anthropic workspace of an organization
  (the privacy policy speaks only of the person's own account), the encrypted
  Anthropic key that can stay for a week after an organization is deleted
  ("Keys" above), the invitation email to people without an account, which is
  not in `shared/utils/account-emails.ts` yet, the 30 days that invitations
  stay, the email domains and the requests to join with their 30 days, the rows
  that remember a refusal or a removal, the two emails about requests, the DNS
  question to Cloudflare, company sign-in (the id of the person at the provider,
  what the company can do with it, that a new person gets an account and joins),
  the logo, what the site admin sees of an organization, its suspension, the
  usage that owners and admins see for each member for 13 months, also after the
  member has left, the rules for connectors: who was chosen for which connector,
  and the history of the changes with names, and shared projects: who reads the
  instructions, that people with "Can edit" see names and addresses, that the
  project goes to somebody else when its owner leaves or deletes the account, and
  that instructions and files stay after the person who added them has left or
  has deleted the account. For the
  sign-ins of members to connectors: the token and the consent that belong to one
  person in one organization, that owners and admins see two numbers and nothing
  else, when a token is revoked and deleted, and the 90 days that the record of a
  call stays. For requests for connectors: owners and admins see the name, the
  email address and the reason, the address of the server is stored encrypted,
  the note of the answer, the 90 days after an answer, the pushes and the daily
  email. For one account for everyone: that an owner or admin agrees for the chats
  of everybody who uses the connector, that a member can only turn it off, and
  that the key is stored encrypted until it is deleted. For the organization's own
  app: its client ID and encrypted secret are stored until it is deleted, the
  company that registered it can see and end the sign-ins of its people at the
  service, and a token can stay valid at the service after Besidka deleted it.
  For a gateway: its headers are stored encrypted until they, the connector or
  the organization are deleted, and go only to the address of that connector.
  For the colors: that the history keeps who changed them. For the telemetry:
  the fields in "Telemetry" above, one record for each request with its exact
  time and not the monthly totals, that the organization decides where they go
  and answers for that service, that they stay there under its rules after a
  person leaves or deletes the account, the day in the queue, and that the key
  is stored encrypted until it is deleted.
  For Google: the client ID and encrypted secret of the organization, the
  Google account and tokens that belong to one person in one organization, that
  owners and admins see only a number, that the company can see and end the
  access of its people in its Google Workspace, that the chats with Google
  content are the organization's like its other chats, and when a token is
  revoked and deleted.
  For shared chats: who reads the copy, that an update is needed for new
  messages, that Google content in replies is shown after a confirmation, that
  private copies of readers stay when the author stops or leaves, and when the
  copy is deleted. For shared documents and artifacts: the same, that a copy in
  a project belongs to the organization and stays after its author has left, and
  that the progress a reader saves in an artifact of a colleague is kept while it
  is shared and for 30 days after the last save.
  The privacy policy lists the fields of a voice chat record: add
  whose key it used, the person's or the organization's
  (`voice_calls.key_owner_type`).

## Tests

`tests/integration/server/admin-organizations.spec.ts` covers the changes of the
site admin, their records and who can create an organization. The effect of a
suspension or a blocked feature is in the specs of the area it closes.

`tests/integration/api/organization-usage.spec.ts` covers the counting, who sees
what, the limits and what deletes the rows.

`tests/integration/api/organization-telemetry.spec.ts` covers the telemetry: who
can save an address, that no answer or log holds the key, the exact fields of
every event, two organizations next to each other, and a service that is dead,
slow or replaced in the middle of a delivery.

`tests/integration/api/organization-connectors.spec.ts` covers who can change the
rules, the connector of another organization, a personal connection to a listed
address, a rule that changes while an answer runs, who can sign in, and what ends
a sign-in. `tests/integration/api/connectors-oauth-flow.spec.ts` signs a member in
through a test server and takes the access away in the middle of it.
`tests/integration/api/organization-connector-accounts.spec.ts` covers one
account for everyone: no sign-in, a refusal for others, and no key in an answer.
`tests/integration/api/organization-connector-apps.spec.ts` signs a member in
through the app of an organization at a test server, looks for the secret in every
request, answer, log line and stored row, and changes the app in the middle of a
sign-in.
`tests/integration/api/organization-connector-gateways.spec.ts` puts a gateway in
front of a test server, signs a member in, calls a tool, revokes, and checks the
headers of every request on the way.
`tests/integration/api/organization-connector-requests.spec.ts` goes the whole
way with two members and one admin and tries to read or answer the request of
somebody else.
`tests/integration/api/organization-google.spec.ts` connects two members through
the client of an organization at a Google stand-in, looks for that client and its
connections in the personal space and the other way around, and takes the access
away in every way of the table in "Google".
`tests/integration/api/chats-connector-send.spec.ts` and
`tests/unit/server/utils/connectors/send-tools.spec.ts` cover the message itself.

`tests/integration/api/organizations-area.spec.ts` covers the routes of the
pages, the logo and the sweep. The pages have unit tests in
`tests/unit/pages/organizations/` and `tests/unit/components/Organization/`.

`tests/integration/api/organization-domains.spec.ts` tries to join through an
address that is not verified, a domain that is not proven, one that lapsed, one
of another organization, and after a refusal or a removal. DNS is mocked there.

`tests/integration/api/organization-sso.spec.ts` signs new and existing people in
through a test identity provider (`tests/setup/helpers/company-idp.ts`) that
checks the client, the redirect address and PKCE and signs real ID tokens. It
tries to get in with the provider of another organization, another domain, a
wrong issuer or audience, and with changes while the person is at the provider.
`organization-sso-settings.spec.ts` next to it covers the routes. Because of
`user.validateUserInfo`, Better Auth creates people only inside a request: a
test inserts them with `insertAuthUser`.

`tests/integration/api/spaces.spec.ts` puts three people and two organizations
on a real SQLite database and tries to reach a row or a key of another space
through the real route handlers. Add a case there for a new route that reads or
writes any of these tables.

`tests/integration/api/shared-projects.spec.ts` puts four people and two
organizations around one project and calls the real routes: who learns that it
exists, what each role reads and changes, that no chat becomes visible, two
people who save the instructions together, and every way to lose access. Add a
case there for a new route that reads a project.
`shared-project-files.spec.ts` next to it does the same for the files: giving,
copies, storage, roles, a deleted account, a hand-over, and the address of a file
after every way to lose access.

`tests/integration/api/space-shares.spec.ts` shares a chat among five people and
tries to open it, its files, its artifacts and the chat itself from outside of
each audience, before "Update", and after every way to end it. Add a case there
for a new route that opens a share. `shared-space-items.spec.ts` next to it does
the same for artifacts and documents, shown to people and added to a project,
with the direct addresses of the original, the file, the saved progress and the
chat where it was made.

`tests/integration/api/organization-keys.spec.ts` does the same for the keys:
who can change them, that no answer holds a key, whose key a member gets, and
that a removed member gets none.

`tests/integration/api/organization-policy.spec.ts` turns features and models
off and calls the real routes of every group. Add a case there for a new route
that does the work of a feature.

`tests/integration/api/organizations.spec.ts` runs the real Better Auth
instance on a real SQLite database with the committed migrations: the whole
path, each role that must be refused, two organizations against each other,
invitations, input, the last owner, a member without the flag, and account
deletion. That database never overlaps two requests, so check a race on a
preview.
