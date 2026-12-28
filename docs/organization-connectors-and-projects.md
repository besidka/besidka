# Organization connectors and shared projects: plan

Status: a plan. Built so far: 1.1 (BES-817), the sign-in of each member in 1.2
(BES-820), one account for everyone (BES-822), the organization's own app in 1.3
(BES-827), requests in 1.5 (BES-821) and a gateway in front of a server in 1.6
(BES-829), described as they work in "Connectors"
in `docs/organizations.md`, and shared projects with people, roles and
instructions (BES-818) and files (BES-823), see "Shared projects" there. The owner asked for it on 2026-12-27:
admins decide which connectors an organization uses, set them up once for
everybody and answer requests, and projects inside an organization share their
instructions, files, memory and context, while chats, documents and artifacts
stay private until their author shares them. "Close to how Claude does it."

It belongs to stage 1 of `docs/stable-version-plan.md`. Read
`docs/organizations.md` first for spaces, roles and keys, `docs/connectors.md`
for the MCP client and `docs/google.md` for Google.

Today a connector, a Google connection and a project each belong to one person.
In an organization a connector works only when its rules allow the address, and a
listed one only through the member's sign-in for that organization.

## 1. Connectors of an organization

### 1.1 Who decides what

- Owners and admins get a Connectors page in the organization area. They add a
  connector from the directory or by address, turn it off, remove it or block an
  address. A change needs a fresh authenticator code and goes into the history,
  as for keys.
- One rule for the space, picked by an admin:
  - **Only connectors from the list** (default). Personal connectors do not work
    in the space.
  - **Everything except blocked ones.** Members can also use their own.
- A connector of an organization never works in the personal space.
- A connector is for everyone or for chosen people.
- Each tool is allowed, always asks, or is off. A member can only make a rule
  stricter. A tool that the server adds or changes stays off until an admin
  reviews it.
- The server checks the rule on every call, in a chat, a voice call and a
  background task. Hiding a connector in the menu is not the check.

### 1.2 What "everybody has access automatically" means

The admin sets a connector up once, and it appears ready for every member. What
happens next depends on the service.

| Way | What a member does | What a member sees | Used for |
|---|---|---|---|
| **Own account** (default) | Signs in with one click, once | Only what their own account may see | Gmail, Calendar, Drive and Slack always. Every other service that has a sign-in |
| **One shared account** | Nothing | Everything the shared account sees | Services with a service account or an API key |
| **Through single sign-on** (after 1.0) | Nothing | Only what their own account may see | Services that accept it, BES-831 |

- **Why not one account for mail and chat.** Everybody would read the same
  mailbox or the same private channels, and nobody could tell who wrote what.
- **Why Google is not fully automatic.** A Workspace admin can let one service
  account act as any employee (domain-wide delegation). One stolen key would
  then open every mailbox of the company. Besidka does not offer it.
- With a shared account the admin reads one sentence before saving: everybody
  with access sees everything that this account sees, and the service shows its
  name as the author. Tools that change something start at "always ask".
- A shared key is write-only, like an organization's provider key.
- A sign-in belongs to one person in one organization. The same service in the
  personal space is another connection.

### 1.3 Services

How each one connects, from the documentation of the services. Only a service
that passed a live check is listed in the product (BES-832, built). Which ones
did: "Services for work" in `docs/organizations.md`.

| Service | What the admin prepares | Members | Shared account |
|---|---|---|---|
| Gmail, Google Calendar, Google Drive | A Google client of the company (1.4) | Own work account | Never |
| Slack | An internal Slack app: client ID and secret (built) | Own account | Never |
| GitHub.com | A GitHub app of the company (built). Without it each person pastes a token | Own account | Possible, with a token of a machine account |
| Jira and Confluence Cloud | Their Atlassian admin allows the besidka.com domain | Own account | Possible, when their admin turns on API tokens |
| GitLab, on GitLab.com or self-managed | Nothing. The MCP server is built in and lets apps register | Own account | Possible, only with a fine-grained personal access token, not checked |
| Jira and Confluence Data Center | A community MCP server (1.6). Atlassian has none for it | Own token | Possible |
| GitHub Enterprise Server | GitHub's open-source MCP server in HTTP mode (1.6) | Own token, or a sign-in through a proxy | Possible |
| Notion, Linear and others in the directory | Nothing, they register Besidka automatically | Own account | If the service has a key |
| Any other MCP server | An address | Own account, own token or none | If it takes a key |
| Microsoft 365 | An app in their Microsoft Entra and usage-based billing. Other assistants are allowed, the company pays Microsoft for each call. Not listed yet | Own account | Never |

**The organization's own app (BES-827, built).** Besidka registers itself with a
service automatically. Slack and GitHub do not accept that. Slack accepts only
apps from its Marketplace and apps that a company made for itself. So the admin
creates the app in their own Slack or GitHub and saves its client ID and secret
once. This changed decision 3 of `docs/connectors.md` for organizations only. How
it works: "The organization's own app" in `docs/organizations.md`.

### 1.4 Google

Built in BES-828. How it works: "Google" in `docs/organizations.md`.

- The admin creates one Google client in the Google Cloud of the company and
  saves it in the organization. Members press "Connect Google" and pick their
  work account. The guide for the personal client is reused.
- With the audience **Internal** only accounts of that Workspace can sign in,
  Google asks for no review and there is no limit of 100 people. The Workspace
  admin may still have to allow the Gmail scopes.
- Without Google Workspace the client is external and unreviewed: 100 people in
  total and a warning screen. The card says so.
- The admin turns Gmail, Calendar and Drive on one by one.
- A member's work Google and personal Google are two connections. Neither works
  in the space of the other. The Google data rule of `docs/google.md` stays.
- Besidka keeps its own Google tools. Google also has official MCP servers, but
  they need the same client and would replace approvals that already work.

### 1.5 Requests and the waiting list

1. A member finds a connector that is not allowed, presses "Request" and writes
   why. One that is not in the directory is requested by its address.
2. Owners and admins see "Requests" with a count. Several people who ask for the
   same connector are one row with their reasons.
3. An admin answers:
   - **Approve** opens the setup of that connector, already filled in. The
     request closes when the connector is saved.
   - **Decline**, with an optional note.
   - **Decline and block.** Nobody can ask for it again, and members see
     "Blocked by your organization".
4. Admins get a push and at most one email a day for all new requests. The
   member gets a push and sees the answer in the app.

A member has at most 10 open requests, counted in one D1 statement. A request is
deleted 90 days after its answer and with the member's account. Requests can be
turned off.

### 1.6 Servers that a company hosts itself

besidka.com reaches only public HTTPS addresses (`docs/connectors.md`, section
4). It runs on Workers, has no fixed address to allow in a firewall, and cannot
enter a private network. These rules stay.

- **On besidka.com (BES-829, built):** the company puts the MCP server behind a public
  name and protects it with a gateway. The admin can save up to two extra
  headers for that gateway, for example the service token of Cloudflare Access.
  They go only to that address, next to the member's own sign-in. How it works
  and which servers were tried: "A gateway in front of the server" in
  `docs/organizations.md`.
- **On a self-hosted Besidka (BES-830, stage 3):** the person who runs the
  server lists exact private hosts in an environment variable. An admin of an
  organization cannot. Metadata addresses of cloud hosts stay closed even when
  listed.

`mcp-atlassian` for Data Center is a community project (MIT), not an Atlassian
product. The guide says so.

### 1.7 When access ends

| What happens | Result |
|---|---|
| A member leaves or is removed | Their connections in this organization stop at once, also in work that runs. Tokens are revoked where the service allows it |
| A connector is removed or blocked | It stops for everybody, tokens are deleted |
| The key or the app is replaced | Connections made with the old one end |
| The organization is suspended | Nothing works until it is opened again. Nothing is deleted, as in `docs/organizations.md` |
| The organization is deleted | Connectors, tokens and requests are deleted |

Answers that a member already has in their chats stay there under the rules of
the space.

**What admins see:** how many members are connected and how many calls ran in 30
days. Never what was asked or answered.

## 2. Shared projects

### 2.1 People and roles

- A project is **private** (default), shared with **chosen people**, or with
  **everyone** in the organization.

| Role | Can |
|---|---|
| Can use | Read the instructions, files and shared memory, chat in the project |
| Can edit | Also change them, and manage people |
| Project owner | Also stop sharing, hand over and delete |

- **Chats stay private** to the person who wrote them, also in a project that
  everyone can open. The page of the project says so.
- Two people who edit the instructions at once do not overwrite each other. The
  page shows who changed them last.
- A person who loses access keeps their own chats, outside the project.
- When the project owner leaves, the project stays. An owner of the organization
  names a new project owner without opening the project.
- An organization can turn sharing off.
- Text of a colleague is not an instruction to act. In a shared project every
  connector write asks, unless the person allowed that tool in this chat.

### 2.2 Files

Built (BES-823), see "Files of a shared project" in `docs/organizations.md`. In a
private project a file belongs to the person who added it, counts toward their
storage and is deleted with their account. In a shared project it belongs to the
project:

- it stays when the person who added it leaves;
- it counts toward the storage of the organization, whose limit the site admin
  sets next to the seats;
- sharing a project that already has files says first that the person gives them
  to the organization;
- a file with Google content is refused, as in every project
  (`docs/google.md`, section 5.3). When projects accept such files, a shared one
  asks first, because colleagues will read it.

### 2.3 Memory

Memory of a project is written from chats automatically. Shared as it is, it
would show colleagues what somebody wrote in a private chat. So there are two.

| Memory | Who reads it | Who writes it |
|---|---|---|
| Shared memory of the project | Everybody in the project | People with "Can edit", by hand or with "Add to project memory" |
| My notes in this project | Only the person | Automatically from their own chats, as today |

- Nothing moves to the shared memory without a press of a button and a look at
  the text first.
- When a project becomes shared, its old memory stays private to its owner. The
  window lets them pick what to add.
- Outside projects each member has a private memory in each organization
  (BES-792). Personal memory never enters an organization chat, and the other
  way round.

### 2.4 Sharing chats, documents and artifacts

Chats are built (BES-825), see "Shared chats" in `docs/organizations.md`.

Everything is private until its author shares it. The choices are the same for
all three: only me, people of this project, chosen people, everyone in the
organization. It is not the public link: only signed-in members can open it.

| | Chat | Document, artifact |
|---|---|---|
| What others get | The messages up to that moment. New ones stay private until "Update" | One version. A newer one after "Update" |
| What they can do | Read, continue in a private copy | Read, download, make a copy |
| Not shown | Steps and results of connectors. Google data needs a separate confirmation | The chat where it was made |
| When the author leaves | It closes | It closes, unless it was **added to the project**, which gives it to the organization |

Owners and admins open a shared item only when it is shared with them, like
everybody else.

### 2.5 What changes compared with today

| Today | In a shared project |
|---|---|
| A query for a project filters on its owner | One access check decides by role. Dozens of server files filter on the person today |
| Instructions, files and memory have one reader | Several readers and editors |
| `chat_shares` is a public link that follows the chat | A second kind of share, for members, that shows a fixed moment |

Private projects and the personal space keep today's rules and code path.

## 3. How Claude does it

| | Claude Team and Enterprise | This plan |
|---|---|---|
| Turn a connector on | Owner for the organization, then each member signs in | The same |
| One key for all | The owner enters a static key once | The same, with a warning and chosen people |
| No click at all | Through the identity provider, for services that accept it | After 1.0 (BES-831) |
| Requests | Approve, decline, decline and block | The same, and several people are one row |
| Tool rules | Always allow, always ask, blocked. The stricter one wins | The same, and a new tool waits for a review |
| Projects | Private or everyone, can view or can edit | The same, and chosen people |
| Chats in a project | Private until shared, a shared chat is a snapshot | The same |
| Memory of a shared project | No rule found in the documentation | Two memories (2.3) |

## 4. Order and tickets

| Order | Ticket | What |
|---|---|---|
| 1 | BES-817 | Connectors page, allowed and blocked, tool rules |
| 2 | BES-820 | Members sign in with their own account |
| 3 | BES-821 | Requests and the waiting list |
| 4 | BES-822 | One shared service account (built: "One account for everyone" in `docs/organizations.md`) |
| 5 | BES-827 | The organization's own app for Slack and GitHub (built) |
| 6 | BES-828 | Google for an organization |
| 7 | BES-829 | Servers that a company hosts itself (built) |
| 8 | BES-832 | Work catalog, guides, live checks (built, six services wait for a check) |
| 9 | BES-818 | Shared projects: people, roles, instructions |
| 10 | BES-823 | Files that belong to the organization |
| 11 | BES-824, BES-792 | Shared memory, private memory |
| 12 | BES-825 | Share a chat (built) |
| 13 | BES-826 | Share documents and artifacts (built) |
| Stage 3 | BES-830 | Private addresses on a self-hosted install |
| After 1.0 | BES-831 | Sign-in through the company's single sign-on |

Connectors come first because they do not depend on projects, and because shared
projects need the "ask before every write" rule to be ready.

## 5. Legal texts

BES-769 covers this part too, before it opens to anyone except the site admin:
connectors of an organization and shared accounts, requests, who reads a shared
project, files that a person gives to the organization, what stays after a
member leaves. "Admins never see the text of a chat" stays true: an admin reads
a chat only if its author shared it with them.

## 6. Risks

| Risk | Answer |
|---|---|
| A connector or a token works in the wrong space | One check on the server for every call, tests with two organizations, strict review |
| A shared account shows people more than they may see | Never the default, a warning, chosen people, never for Google or Slack |
| A colleague hides an instruction for the model in a project | Project text is untrusted, connector writes ask |
| A private chat leaks through memory or a share | Two memories, a snapshot, no automatic writes to shared memory |
| A self-hosted address opens a private network | Rules of besidka.com unchanged, a list only the person who runs the server can set |
| A query misses the new access check | One access function for projects and shared items, a test for each route |

## 7. Sources

Read on 2026-12-27.

- Claude: [connectors](https://support.claude.com/en/articles/11176164), [projects](https://support.claude.com/en/articles/9519189), [artifacts](https://support.claude.com/en/articles/9547008), [custom connectors](https://support.claude.com/en/articles/11175166), [authentication](https://claude.com/docs/connectors/building/authentication)
- Google: [app audience](https://support.google.com/cloud/answer/15549945)
- [Slack MCP server](https://docs.slack.dev/ai/slack-mcp-server/)
- [GitHub MCP server](https://github.com/github/github-mcp-server)
- [mcp-atlassian](https://github.com/sooperset/mcp-atlassian)
- [GitLab MCP server](https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/), from search results only
- [Enterprise-managed authorization](https://modelcontextprotocol.io/extensions/auth/enterprise-managed-authorization)
