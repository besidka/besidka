# Organizations

An organization adds its keys once, and its members chat without their own.
The plan and the order of the tickets are in
[`stable-version-plan.md`](./stable-version-plan.md), section 1. This document
says what is built.

**Today (BES-759):** the tables, the roles and the endpoints. There is no page,
no invitation email, no organization key and no organization space yet.

## Who sees it

| Flag | Decides |
|---|---|
| `organizations` | Who can use organizations at all, including joining one by invitation |
| `organizations.create` | Who can create an organization. A child of `organizations` |

Both are internal, so only site admins have them. The site admin lets other
people in with grants in `/admin`. Without the flag every endpoint answers 404.

**A member who loses the flag keeps the ways out.** `list`, `list-members`,
`update-member-role`, `leave` and `delete` still answer them, with the same
role, two-factor and fresh code checks (`isWayOut` in the guard). Otherwise an
only owner could neither hand the organization over nor delete it, and so never
delete their account. A page for organizations must show these steps to such a
member too (BES-760).

The number of seats is `organizations.seats`. Null means
`DEFAULT_ORGANIZATION_SEATS` (`shared/utils/organizations.ts`). No endpoint
sets it before BES-764. An open invitation takes a seat, so nobody gets an
invitation that they cannot accept. Two people who accept at the same moment,
after the site admin lowered the number, can pass the limit by one. The next
one is refused.

## Tables

`server/db/schemas/organizations.ts`, no foreign keys and no cascade:

| Table | Holds |
|---|---|
| `organizations` | Name, slug, seats. `logo` and `metadata` belong to the plugin and stay empty |
| `organization_members` | One row per person and organization, with one role |
| `organization_invitations` | Address, role, status, end date and who sent it |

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
| Invite and remove, change a role | Yes | Yes, but never an owner | No |
| See the members and invitations | Yes | Yes, without owner invitations | No |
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

## Deleting an account

- The only owner of an organization that has other members cannot delete their
  account (409, `organization_sole_owner`). They make someone else an owner or
  delete the organization first, which works without the flag too.
- `purgeUserOrganizations` (`server/utils/organizations/cleanup.ts`) removes
  the memberships, the organizations that have no other member, and every
  invitation that the person sent or received. It runs first in
  `purgeUserData`: if the other owner left after the check, the triggers refuse
  the membership, and the deletion stops with the same 409 before anything else
  is gone.

## Open

- Pages, invitation emails and the end of old invitation rows, which hold the
  addresses of people who never joined: BES-760. An accepted invitation to an
  address that the person changed later also stays until then.
- Spaces, organization keys, switches, the site admin page and usage: BES-761
  to BES-765.
- Legal texts, before anyone except the site admin gets the flag: BES-769.

## Tests

`tests/integration/api/organizations.spec.ts` runs the real Better Auth
instance on a real SQLite database with the committed migrations: the whole
path, each role that must be refused, two organizations against each other,
invitations, input, the last owner, a member without the flag, and account
deletion. That database never overlaps two requests, so check a race on a
preview.
