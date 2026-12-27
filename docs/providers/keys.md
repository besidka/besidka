# Which saved key a request uses

Every feature that needs a key of the user asks one module,
`server/utils/keys/resolver.ts` (BES-758). Before it, about 30 places read the
`keys` table on their own. An organization key (BES-762) then needs a change in
one module and a scope from the caller, not a second query in every feature.

## The scope

`KeyScope` says for whom the key is: the user and the space of the request.
There are two spaces:

- `personal`: the keys on the user's own profile. `personalKeyScope(userId)` is
  only for things that belong to the person, such as a check of a skill.
- `organization`: `spaceKeyScope(userId, chat.organizationId)`. Take the number
  from the chat, the project or `resolveRequestSpace`, never from the body of a
  request. An organization has no keys before BES-762, so the resolver finds
  none, and `assertSpaceHasKeys` stops a send with 409
  `organization-has-no-keys`.

The resolver throws for a space that it does not know, so a request never falls
back to the keys of another space. See "Spaces" in
[`organizations.md`](../organizations.md).

## The functions

| Function | Use it when |
|---|---|
| `resolveKey()` | A key may be missing, or is needed later in the request |
| `readApiKey()` | The plain key is needed at once |
| `listKeyProviders()` | Only the question "is there a key" matters |
| `isGeminiKeyPaidTier()` | The Google data guard asks about the Gemini key |
| `resolveGoogleOAuthClient()` | Only `server/utils/google/byo-client.ts` |

`resolveKey()` returns the provider, the kind, the owner and `decrypt()`. The
plain value is not in the object, so a log or a cache that takes the whole
object cannot leak it. Do not log the result of `decrypt()` or keep it after
the request.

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
  on its list touches the table. The list has the resolver, the profile routes
  in `server/api/v1/profiles/keys/` (they save, delete and list the user's own
  keys), the Google OAuth client, the admin user panel and the hourly count of
  keys. The last two read no key value.

## Add a provider

Add its id to the enum in `server/db/schemas/keys.ts` and to `KEY_KINDS` in the
resolver. The type check fails while the second one is missing.
