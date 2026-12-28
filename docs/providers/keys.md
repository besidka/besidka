# Which saved key a request uses

Every feature that needs a key of the user asks one module,
`server/utils/keys/resolver.ts` (BES-758). Before it, about 30 places read the
`keys` table on their own. The keys of organizations (BES-762) are in the table
`organization_keys`, and the same module reads them.

The keys of the site (BES-799) are in the table `site_keys`. **No request uses
them yet**: `resolveKey()` does not know the table. See
[`site-keys-and-default-models.md`](../site-keys-and-default-models.md).

## The scope

`KeyScope` says for whom the key is: the user and the space of the request.
There are two spaces:

- `personal`: the keys on the user's own profile. `personalKeyScope(userId)` is
  only for things that belong to the person, such as a check of a skill.
- `organization`: `spaceKeyScope(userId, chat.organizationId)`. Take the number
  from the chat, the project or `resolveRequestSpace`, never from the body of a
  request. The user must be a member at that moment. The organization's key
  counts first, then the member's own key if the organization allows it.
  Without a key for any model, `assertSpaceHasKeys` stops a send with 409
  `organization-has-no-keys`. The third argument says what the requests are for,
  such as `'research'`. The usage of the organization shows it.
- `organizationKeyScope(userId, organizationId)` is only for the Keys page of
  an organization: its own keys, whatever members may use.

Work that goes on after its request, such as a research run, must not move to
the key of somebody else when the keys change. It saves the owner of each key
when it starts and reads them with `pinKeyScope(scope, ownerByProvider)`
(BES-793). A provider that is not in the list then has no key.
`researchKeyScope(job)` does this for research. A voice call has one key, so
`voice_calls.key_owner_type` is enough: the hang-up passes it to
`readApiKeyToEndWork()` as `ownerType` (BES-816).

A member can have a monthly limit in an organization (BES-765). `resolveKey()`
throws 429 `organization-limit-reached` once it is reached. `withoutKeyLimit(scope)`
is only for what costs nothing or has already started. Every request on a key of
an organization must also be counted, see "Usage and limits" in
[`organizations.md`](../organizations.md).

The resolver throws for a space that it does not know, so a request never falls
back to the keys of another space. See "Spaces" in
[`organizations.md`](../organizations.md).

## The functions

| Function | Use it when |
|---|---|
| `resolveKey()` | A key may be missing, or is needed later in the request |
| `readApiKey()` | The plain key is needed at once |
| `listKeyProviders()` | Only the question "is there a key" matters |
| `listAvailableKeys()` | A list also needs the owner of each key |
| `readApiKeyToEndWork()` | A provider must stop work of a person who lost access. Only the two callers in `boundary.spec.ts` |
| `readOrganizationKeyToEndWork()` | The same for the key of an organization, to delete the copies of skills it made at Anthropic. Only `server/utils/skills/organization-copies.ts` |
| `readSiteKeyForAdmin()` | The admin page for the keys of the site checks a saved key, or shows the Account ID of Cloudflare. Only its two routes in `boundary.spec.ts` |
| `isGeminiKeyPaidTier()` | The Google data guard asks about the Gemini key |
| `resolveGoogleOAuthClient()` | Only `server/utils/google/byo-client.ts` |

`resolveKey()` returns the provider, the kind, the owner and `decrypt()`. The
plain value is not in the object, so a log or a cache that takes the whole
object cannot leak it. Do not log the result of `decrypt()` or keep it after
the request.

## Messages about a key

`server/utils/keys/owner-copy.ts` writes them. "Add a key in your profile" is
wrong in an organization, so a feature calls `createMissingKeyError()` and
`createKeyError()` with its scope and its text for a person's own key. An error
of the provider about a key of an organization goes through
`toOrganizationKeyCopy()`, which also removes parts of a key.

## Rules

- The answer is for exactly the provider that was asked for. A missing model
  key is never replaced with a gateway key, and a gateway key never opens a
  direct provider. The route is chosen before the key is read
  ([`gateways.md`](./gateways.md)).
- The Google OAuth client of a user is in the same table. `resolveKey()`
  refuses it at run time too, because some callers build the provider id from
  a setting.
- Only the resolver decrypts a row of the table.
  `tests/unit/server/utils/keys/boundary.spec.ts` fails when a file that is not
  on its list touches the table. Only the resolver and
  `server/utils/keys/organization-store.ts` touch the tables of an
  organization, and only the resolver and `server/utils/keys/site-store.ts` the
  table of the site. The list for `keys` has the resolver, the profile routes
  in `server/api/v1/profiles/keys/` (they save, delete and list the user's own
  keys), the Google OAuth client, the admin user panel and the hourly count of
  keys. The last two read no key value.

## Add a provider

Add its id to the enum in `server/db/schemas/keys.ts`, to
`ORGANIZATION_KEY_PROVIDERS` in `shared/utils/organization-keys.ts` and to
`KEY_KINDS` in the resolver. The type check fails while the last one is
missing. Add it to `SITE_KEY_PROVIDERS` in `shared/utils/site-keys.ts` only when
the site may pay for it.
