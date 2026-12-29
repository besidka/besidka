---
paths:
  - 'server/**'
  - 'shared/**'
  - 'nuxt.config.ts'
  - 'wrangler.jsonc'
  - 'workers/**'
  - 'modules/**'
---

# Server, Nitro and Workers

- **Remove versus Delete (owner rule).** "Remove" is only for what can come back,
  "Delete" only for what is gone for good. It covers function names, routes,
  Besidka tools, MCP tools and messages, such as `deletePhoto` and
  `delete_profile_photo`. Pick the word from what the code really does. See
  `docs/ui/remove-vs-delete.md`.

## Nuxt and Nitro APIs: follow the docs for the next targeted version

The project builds on
Nuxt 4 with Nitro v2 and h3 v1, but `future.compatibilityVersion: 5` in
`nuxt.config.ts` targets Nuxt 5, which runs on Nitro v3 and h3 v2.

- Before you use a server or SSR API, check the official Nuxt docs (the
  `nuxt` MCP server in `.mcp.json`, or nuxt.com/docs) and the Nitro and h3
  docs. Do not write an API from memory: h3 v1 examples are everywhere and
  are often the old form.
- When two APIs work today, use the one the docs give for the next targeted
  version (now Nuxt 5, Nitro v3, h3 v2). An API that h3 v2 marks
  `@deprecated`, or that works only through `nitroLegacy`, is the wrong
  choice for new code.
- Import handlers and helpers from `nuxt/server` (see
  `docs/nuxt-server-imports.md`). A helper that `nuxt/server` does not export
  comes from h3 or `nitropack` and pins the code to that runtime: prefer the
  web-standard property of the event instead.
- Response headers: `event.res.headers.set()`, `.append()`, `.get()` and
  `.delete()` (a standard `Headers` object), or `applyResponseHeaders(event,
  headers)` from `~~/server/utils/http/apply-response-headers` for several.
  Never h3's `setHeader`, `setResponseHeader`, `setResponseHeaders`,
  `appendResponseHeader`, `getResponseHeader` or `event.node.res` in new
  code: h3 v2 deprecates them, and the Nuxt upgrade guide maps each one to
  `event.res.headers`. In pages, components and app plugins use
  `useResponseHeader(name)`, not h3 helpers on `useRequestEvent()`.
- Request headers: `getRequestHeader(event, name)` from `nuxt/server`, or
  `event.req.headers.get(name)`. Status: `setResponseStatus` from
  `nuxt/server`, or `event.res.status`.
- If the docs and the code you are copying disagree, follow the docs and say
  so in the PR. When the docs leave the choice open, ask the owner.

Why: on 2026-12-13 a review questioned `event.res.headers.set('Retry-After',
...)` in #1332 against the h3 v1 `setHeader(event, ...)`. The Nuxt docs
("Server Imports", "The Event", and the 4.x upgrade guide, "Differences From
h3 v1") confirm `event.res.headers` is the correct form for Nuxt 5 (BES-591).

For Nuxt questions, read `.agents/skills/nuxt/SKILL.md` first. Do not read the
Nuxt MCP resources (`resource://nuxt-com/*`) directly: one read takes more than
70,000 tokens.

## Imports

**Shared types import**: Always use the `#shared` alias for importing types and utilities from the `shared/` directory. Never use relative imports.
  ```typescript
  // Correct - use #shared alias
  import type { User } from '#shared/types/auth.d'
  import type { Chat } from '#shared/types/chats.d'
  import type { Providers, Provider, Model } from '#shared/types/providers.d'
  import { getModel } from '#shared/utils/model'

  // Wrong - relative imports
  import type { User } from '../../shared/types/auth.d'
  import { getModel } from '../shared/utils/model'
  ```

**Server utilities auto-import**: Functions in `server/utils/` are auto-imported. Key utilities:
- `useDb()` - Get Drizzle D1 database instance
- `useKV()` - Get Cloudflare KV instance
- `useServerAuth()` - Get Better Auth instance
- `useUserSession()` - Get current user session

**Server utility imports**: When a server utility is not auto-imported (e.g., nested helpers), use the `~~/` alias. Never use relative imports in server code.
  ```typescript
  // Correct - use ~~ alias
  import { getReasoningStepsCount } from '~~/server/utils/chats/test/steps-count'

  // Wrong - relative imports
  import { getReasoningStepsCount } from './utils'
  import { getReasoningStepsCount } from '../../utils/chats/test/steps-count'
  ```

## Saved keys

A feature that needs a provider, search or gateway key asks
`server/utils/keys/resolver.ts` and never queries the `keys`,
`organization_keys` or `site_keys` table. Its scope is the space of the chat, project, call or
job, not of the page. Its errors about a key come from
`server/utils/keys/owner-copy.ts`, because "add a key in your profile" is wrong
in an organization. See `docs/providers/keys.md`.

Only `withSiteKeys()` (`server/utils/site/free-access.ts`) opens a key of the site,
for one service and the exact model that the request sends. Give its scope to that
service alone: memory, uploads and Run code never run in the account of the site.
A request on such a key leaves only after `startSiteRequest()` reserved the most
that it can cost, so never call a provider with it past the meter. A service
without a known highest price stays closed. The scope reads the network and the
mailbox of the person as hashes of one day (`readSiteMarks`): never log or save
the address itself.
See "The site as the last payer", "Spending limits" and "Many accounts and
misuse" in `docs/site-keys-and-default-models.md`.

A feature that spends on a key names itself in `spaceKeyScope(..., feature)`
and is counted, or an organization cannot see what it paid for and the monthly
limit of a member does not hold. A model from a provider factory or a gateway
counts itself. Everything else calls `recordKeyUsage()`, and `recordKeyError()`
when the provider fails. See "Usage and limits" in `docs/organizations.md`.

A route that changes an organization reports it after the change, with a
`logOrganization...Change` helper or `reportAdminChange()`. An organization can
send these events to its own service, so never add free text, a chat, a location
or the message of an error to them. See "Telemetry" in `docs/organizations.md`.

## Spaces

`chats`, `projects`, `files`, `artifacts` and `documents` belong to a person
and a space (personal or an organization). A query that finds a row by an id
needs `isInReachableSpace` next to the check of the user, and a list needs
`isInSpace`, both from `server/utils/spaces/filters.ts`. The user check alone
lets a former member read an organization's chat.
`tests/unit/server/utils/spaces/boundary.spec.ts` fails without them. See
"Spaces" in `docs/organizations.md`.

A project can be shared inside an organization, so `projects.user_id` does not
say who can open it. Ask `isOpenProject` or `requireOpenProject` from
`server/utils/projects/access.ts`, with the role that the action needs. Skills
of a project belong to its owner alone. Its files belong to the organization
once `projects.files_given_at` is set: `files.user_id` then does not say who can
read one, `held_by_project_id` does. See "Shared projects" and "Files of a
shared project" in `docs/organizations.md`.

A chat can be shared inside an organization as a copy. Whoever opens a share asks
`isOpenSpaceShare` or `findOpenSpaceShare` from
`server/utils/space-shares/access.ts`, and never reads the chat for a reader.
See "Shared chats" in `docs/organizations.md`.

Memory entries belong to one person in one place: a space or a project. Every
statement on `memory_entries` needs a filter from
`server/utils/spaces/memory.ts`. The memory that a project shares is another
table, `project_memory_entries`, and only the routes under
`projects/[id]/shared-memory/` write it: nothing may pass there from a chat by
itself. See "Memory of a shared project" in `docs/organizations.md`.

An organization can turn features and models off. `requireFeature(event, flag,
spaceId)` takes the space of the row (null for what belongs to the person), and
a route that calls a chat model also calls `assertModelAllowed` from
`server/utils/organizations/policy.ts`, with the model from
`withGatewayPrice`. A route that gives a model web search, image generation or
a reasoning level applies `getOffTools(policy)` with the functions of
`shared/utils/tool-switches.ts`. Hiding a button is not enough. See "Features
and models" in `docs/organizations.md`.

## Configuration

Runtime config lives in `nuxt.config.ts`. Secrets go in `.dev.vars`, which git
ignores, with an example value in `.dev.vars.example`.

## API routes

**API routes**: Located in `server/api/v1/`. Chat endpoints stream AI responses.
Never put `debug`, `login`, `.key`, `uploads`, `php`, `aws` or an unlisted
`.well-known` in a route path: the production zone WAF rule "URL attackers"
answers 403 before the app sees the request (a Cloudflare HTML block page, and
preview hosts do not show it). `tests/unit/server/routes/waf-blocked-paths.spec.ts`
fails on such a path; see `docs/agent-readiness.md`, owner runbook step 1.

**API route file layout (consistency rule)**: When a resource has more than one
route (a base route plus sub-actions), group them all under a directory named
after the resource and use `index.<method>.ts` for the base route — do NOT mix a
flat `resource.<method>.ts` file with a `resource/subaction.<method>.ts`
subdirectory. Pick the directory form as soon as a second route appears.
  ```
  # Correct — everything for the resource lives in one dir
  server/api/v1/chats/[slug]/share/index.get.ts     # GET  /chats/:slug/share
  server/api/v1/chats/[slug]/share/index.post.ts    # POST /chats/:slug/share
  server/api/v1/chats/[slug]/share/revoke.post.ts   # POST /chats/:slug/share/revoke

  # Wrong — flat files alongside a same-named subdirectory
  server/api/v1/chats/[slug]/share.get.ts
  server/api/v1/chats/[slug]/share.post.ts
  server/api/v1/chats/[slug]/share/revoke.post.ts
  ```
  Nitro routes `share/index.get.ts` and `share.get.ts` to the same URL, so
  moving between the two forms never changes the route — prefer the directory
  form for consistency.

## Cloudflare bindings

Configured in `wrangler.jsonc`:
- `DB` - D1 database binding
- `KV` - KV namespace binding
- `DATA_BUCKET` - R2 storage bucket
- `IMAGES` - Cloudflare Images binding
- `DOC_RENDERER` - Service binding (RPC `DocRenderer` entrypoint) to the
  document renderer Worker; missing binding means 503 and the `documents`
  features off (see `docs/chats/documents-renderer-worker.md`)
- `RESEARCH_WORKFLOW` - Workflow of the `besidka-research` Worker, production
  and previews only (see `docs/research-orchestrator.md`)

**Binding access patterns**:
```ts
// @ts-ignore
import { env } from 'cloudflare:workers'
```

- For D1 and KV: use `const { KV } = env`
- For R2: use `const { DATA_BUCKET } = env` 

This is intentional and correct, do NOT change to `event.context.cloudflare.env`

**Simultaneous connection limit**: Workers can only have **6 simultaneous connections** to external services (R2, KV, fetch). Operations beyond 6 are queued. If queued operations wait too long, the Worker hangs with "script will never generate a response" error.

```typescript
// Wrong - spawns many parallel connections, causes hang with 7+ files
await Promise.allSettled(
  keys.map(async (key) => {
    await storage.delete(key)  // Each is a separate connection
  }),
)

// Correct - R2 supports batch delete (single connection)
await storage.delete(keys)

// Correct - sequential operations for KV (no batch delete API)
for (const key of keys) {
  await kv.delete(key)
}
```

**Async context in parallel execution**: When using `Promise.all`/`Promise.allSettled`, always capture binding references before entering parallel loops to avoid async context loss:
```typescript
// Correct - capture before parallel execution
const storage = useFileStorage()

// Wrong - useFileStorage() calls useEvent() inside parallel callback
await Promise.allSettled(
  keys.map(async (key) => {
    await useFileStorage().delete(key)  // May hang in production
  }),
)
```

**Async context default usage**: Inside a normal request lifecycle, prefer
`useEvent()`/auto-imported composables directly and avoid threading `event`
through utility function signatures. Pass or capture explicit references only
in risky async fan-out contexts (parallel callbacks, timers, detached jobs).

**D1/SQLite bound parameter limit**: D1 limits ~100 bound parameters per SQL statement. Multi-row `INSERT ... VALUES` (Drizzle `.values([...])` with array) binds all rows in one statement. Use `db.batch()` to send individual INSERTs in a single HTTP round-trip instead:

```typescript
// Wrong - array insert may exceed ~100 param limit with many rows
// Also breaks Drizzle custom types (publicId) by including id=null
await db.insert(schema.messages).values(
  messages.map(message => ({ chatId, ...message })),
)

// Correct - db.batch() sends separate statements in one call
await db.batch(
  messages.map((message) => {
    return db.insert(schema.messages).values({
      chatId,
      ...message,
    })
  }),
)
```

**D1 compound `SELECT` limit**: D1 allows 5 parts joined with `union all` in one
statement and answers a sixth with "too many terms in compound SELECT". The
SQLite of the tests allows more, so only a preview shows the error.

**DELETE requests with body**: Per RFC 9110, DELETE request bodies have "no generally defined semantics" and Cloudflare's edge network may strip them. Use POST for bulk operations requiring a body:
```typescript
// Wrong - body may be stripped by edge network
$fetch('/api/v1/files/delete/bulk', { method: 'DELETE', body: { ids } })

// Correct - POST preserves body
$fetch('/api/v1/files/delete/bulk', { method: 'POST', body: { ids } })
```

## Async context and connections

### Default Rule

- In normal request flow, use `useEvent()`/auto-imported utilities directly.
- Do not thread `event` through utility signatures unless needed.

### Background Runtime Rule

- In infra utilities that may run outside request handlers (`db`, `kv`,
  `storage`, shared `utils`), do not call `useEvent()`.
- For runtime config in such utilities, use `useRuntimeConfig()` directly.
- Scheduled/queue/background paths must rely on bindings + runtime config, not
  request context.

### Explicit Capture Rule

- Capture bindings or context explicitly only in risky fan-out contexts:
  - `Promise.all` / `Promise.allSettled` loops,
  - delayed callbacks/timers,
  - detached/background async jobs.

### Connection Saturation Rule

- Prefer sequential operations for per-item R2/KV calls.
- Use batch APIs when available (for example, R2 batch delete where applicable).
- Never cache an unsettled promise across requests on Workers: a promise
  that waits on I/O belongs to the request that started it and never settles
  once that request ends. Cache only the settled value, and let each request
  await its own init until one is ready (see `docs/auth-security.md`, "Auth
  instance init on Workers").

## Logging

Never use `console.log()` or `console.error()` in server code. Use evlog for
structured logging and errors.

This project uses [evlog](https://evlog.dev) for structured logging with wide events. See `.agents/skills/evlog/` for detailed patterns and examples.

### Server-Side Logging

**Wide Events** - Use `useLogger(event)` to accumulate request context that auto-emits at request end:

```typescript
// server/api/checkout.post.ts
import { useLogger, createError } from 'evlog'

export default defineEventHandler(async (event) => {
  const logger = useLogger(event)  // Auto-created, auto-emitted

  // Accumulate context throughout request
  logger.set({ user: { id: user.id, plan: user.plan } })
  logger.set({ cart: { items: 3, total: 9999 } })

  // Non-critical errors (swallowed, logged as context)
  try {
    await cache.set(key, value)
  } catch (exception) {
    logger.set({
      cache: {
        operation: 'write',
        error: exception instanceof Error ? exception.message : String(exception),
      },
    })
  }

  // Critical errors (thrown with structured context)
  throw createError({
    message: 'Payment failed',
    status: 402,
    why: 'Card declined by issuer',
    fix: 'Try a different payment method',
  })

  // logger.emit() called automatically at request end
})
```

**Logger naming and helpers**
- Prefer the variable name `logger` instead of `log`.
- When passing a logger into helper functions, place it last in the
  parameter list so primary inputs come first.

**Reference files:**
- Wide events patterns: `.agents/skills/evlog/references/wide-events.md`
- Structured errors: `.agents/skills/evlog/references/structured-errors.md`
