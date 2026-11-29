# Cloudflare Search for Agents

Agents can search Besidka's public pages through Cloudflare's
[Search for Agents](https://developers.cloudflare.com/ai-search/how-to/search-for-agents/)
(beta, announced on 2026-11-25 in
[the Cloudflare blog](https://blog.cloudflare.com/search-for-agents)). This
doc records how it is set up for `besidka.com`, what each endpoint does, how
to verify it, what it costs and what it means for privacy. Linear: BES-491.

Related docs: `docs/agent-readiness.md` (every other discovery file, and the
WAF runbook this feature needs), `docs/seo.md` (which pages are public and
indexable).

## What it is

Search for Agents is a per-zone switch (zone Overview, Quick Actions, Search
for Agents). The owner turned it on for `besidka.com` on 2026-11-29. It works
at the network level, so nothing in this repository serves it:

- Cloudflare created an AI Search instance named
  `search-for-agents-<ZONE_ID>` in the account's `default` namespace. It is a
  website data source for `https://besidka.com` with the `discover` parse
  type (sitemaps plus links, depth 5).
- Cloudflare serves the search endpoint on our own host:
  `https://besidka.com/.well-known/search`. It returns Markdown chunks with
  source URLs and relevance scores. It never generates an answer.
- Cloudflare adds four meta tags to the `<head>` of every HTML page it
  proxies, so an agent that reads any page learns about the endpoint:

```html
<meta name="agent:instructions" content="Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown.">
<meta name="agent:endpoint" content="https://besidka.com/.well-known/search?q={query}">
<meta name="agent:method" content="GET">
<meta name="agent:documentation" content="https://developers.cloudflare.com/ai-search/how-to/search-for-agents/">
```

Cloudflare also adds the same data as YAML front matter to Markdown responses,
but only when its own "Markdown for Agents" is on. That feature stays off: the
app negotiates Markdown itself (see `docs/agent-readiness.md`, runbook step 5),
so the front matter is not applicable here, not a failure.

The app must never define a route at `/.well-known/search`. Cloudflare answers
that path before the Worker, and a route there would only work on preview
hosts. `tests/unit/server/routes/waf-blocked-paths.spec.ts` fails if one
appears.

## Endpoints

| Endpoint | Status | Notes |
| --- | --- | --- |
| `GET https://besidka.com/.well-known/search?q=<query>` | Live, not capped (see [Limits, cost and abuse](#limits-cost-and-abuse)) | Markdown results |
| `QUERY https://besidka.com/.well-known/search` with `Content-Type: text/plain` | Live, not capped (see [Limits, cost and abuse](#limits-cost-and-abuse)) | Body is the query text. `QUERY` is RFC 10008 |
| `QUERY https://besidka.com/.well-known/search` with `Content-Type: application/json` | Live, not capped (see [Limits, cost and abuse](#limits-cost-and-abuse)) | Body is `{"q":"<query>"}` |
| `<ID>.search.ai.cloudflare.com/search` and `/mcp` | Off (the public endpoint is enabled only to hold the cap settings) | See [The separate public endpoint](#the-separate-public-endpoint) |
| `<ID>.search.ai.cloudflare.com/chat/completions` | Off, closed owner decision | Never turn it on, see below |

### The separate public endpoint

AI Search also has a "public endpoint" for an instance or a namespace: a
generated host on `search.ai.cloudflare.com` with `/search`,
`/chat/completions` (OpenAI-compatible, generates an answer with a Workers AI
model) and `/mcp` (one `search` tool). It is a different feature from Search
for Agents, and Search for Agents does not need it.

The namespace has no public endpoint. The instance has one, with every path
disabled, so that its settings are in place if the owner turns a path on:

| Setting | Value |
| --- | --- |
| `enabled` | `true` |
| `search_endpoint.disabled` | `true` (`401`, code `60008`) |
| `mcp.disabled` | `true` (`401`, code `60007`) |
| `chat_completions_endpoint.disabled` | `true` (`401`, code `60009`) |
| `rate_limit` | 18 requests per 3,600,000 ms, `fixed` |

`GET` on the instance may show `search_endpoint` as `null` while the update
response shows `{"disabled": true}`; trust a real request, not the `GET`.

This resting state has one trap: `public_endpoint_params` is replaced in full
on every update, and an omitted `disabled` flag falls back to the default,
which is on. Any later update must resend all three `disabled` flags and the
`rate_limit`. Setting `public_endpoint_params` to `null` instead would turn
the public endpoint off entirely (the id is kept) and remove the trap, but
also the stored cap; that is the owner's call.

**`/chat/completions` stays off: closed owner decision (2026-11-29).** The
owner's reason: "I am not going to pay for other people's requests. It does
not align with our app's logic: open source and BYOK." It is unauthenticated
text generation billed to the owner's Cloudflare account. Do not turn it on,
do not offer it as an option, and do not add caps to make it acceptable. If
the public endpoint is ever enabled, every update must keep
`chat_completions_endpoint.disabled: true`, because `public_endpoint_params`
is replaced in full on each update and an omitted field falls back to the
default.

**`/search` and `/mcp`: off, because they cannot share a budget with
`/.well-known/search`.** The owner's budget (2026-11-29) is at most $10 a
month on top of the free amount, across every search path together: 1,000 free
queries plus $10 / $0.75 per 1,000, about 14,300 queries a month. Tested on
2026-11-29:

- Both are index lookups with no generation. `/mcp` exposes one tool,
  `search`, that returns the same chunks. Each call runs the query-embedding
  model (included in the AI Search price) and counts as one hybrid query.
- Public callers cannot add billed options. A request to the public `/search`
  with `ai_search_options.query_rewrite` and `reranking` enabled (and the cache
  off, on a fresh query) came back with the query text unchanged and no
  `reranking_score`. The same query through the authenticated API came back
  rewritten (`"Where do you keep the API keys and are they safe?"`) with a
  `reranking_score`. So the public endpoint ignores those overrides.
- The rate limit is per instance and covers every public path, enabled or not:
  the 18th request of the hour, counting two refused `/mcp` and
  `/chat/completions` probes, returned `429` with code `60005`. The longest
  period the API accepts is one hour (`period_ms` at most 3,600,000; a day is
  refused). At 18 an hour the worst case is 13,392 queries in a 31-day month,
  12,392 above the free 1,000, about $9.29.
- It does **not** cover `/.well-known/search`. About 21 requests to that path
  in the same hour all returned `200`, including one sent right after the
  public host returned `429`.

So the public `/search` and `/mcp` would add up to $9.29 a month on top of an
uncapped `/.well-known/search`, which breaks the budget. They stay off. If
`/.well-known/search` is ever turned off and the instance survives, they can
serve agents instead, inside the budget. The command, which keeps chat
completions off and describes the MCP tool:

```bash
cf ai-search update search-for-agents-<ZONE_ID> --name default \
  --public-endpoint-params-enabled \
  --public-endpoint-params-chat-completions-endpoint-disabled \
  --public-endpoint-params-rate-limit-requests 18 \
  --public-endpoint-params-rate-limit-period-ms 3600000 \
  --public-endpoint-params-rate-limit-technique fixed \
  --public-endpoint-params-mcp-description "Search the public pages of besidka.com: product overview, BYOK, memory, API key guides and legal pages. Returns Markdown chunks with source URLs." \
  --dry-run
```

The host is `<public_endpoint_id>.search.ai.cloudflare.com` (the
`public_endpoint_id` field of the instance). Add it to the AI catalog and this
doc when a path is turned on.

Our own MCP server at `https://besidka.com/mcp` (`docs/mcp-server.md`) is a
separate server and is unchanged by any of this. It does not use AI Search.

## Instance configuration

Read the live configuration with:

```bash
cf ai-search list --name default
```

| Setting | Value | Why |
| --- | --- | --- |
| Source | `https://besidka.com`, website, `discover` | Created by the zone switch. The data source and embedding model cannot change |
| `source_params.include_items` | See below | Only public, indexable pages |
| Embedding model | `@cf/qwen/qwen3-embedding-0.6b` | Default |
| Search | Hybrid (vector and keyword, RRF), 10 results, threshold 0.4 | Default |
| Query rewriting, reranking, generation model | Off or unset | No generation runs on our account |
| Similarity cache | On, `close_enough`, 48 hours | Default. Repeated queries are answered from cache |
| Sync interval | 24 hours | Default. Scheduled syncs pause after 31 days without a search |

### Which pages are indexed

The `discover` crawl follows links, so it reaches `/signin`, `/signup`,
`/reset-password` and any shared chat linked from a public page. `robots.txt`
does not stop it there: those pages are `noindex` but deliberately not
disallowed (see `CLAUDE.md`, "SEO and canonical host"), and Cloudflare does not
document whether the crawler reads `noindex`. So the instance has an include
allowlist. A URL is indexed only if it matches one of these patterns
(micromatch, matched against the full URL, case-sensitive, trailing slashes
not normalized):

```
https://besidka.com
https://besidka.com/
https://besidka.com/byok
https://besidka.com/memory
https://besidka.com/guides/*
https://besidka.com/privacy-policy
https://besidka.com/terms-of-use
https://besidka.com/cookie-policy
https://besidka.com/llms.txt
```

That is the sitemap (19 URLs) plus `/llms.txt`. The limit is 10 patterns.
`/guides/*` matches one path segment, so `/guides/<slug>/<more>` is not
indexed. Private routes (`/chats`, `/profile`, `/api`, `/files`, `/admin`,
`/shared`) are excluded twice: by `robots.txt`, which the crawler honors, and
by the allowlist. Shared chats are never indexed, even an indexable one: they
are user content, and the allowlist has no `/shared` pattern.

When a new public page ships (for example `/docs` or `/blog`, see
`docs/agent-readiness.md`, "Ownership boundary"), add its pattern:

```bash
B=https://besidka.com
cf ai-search update search-for-agents-<ZONE_ID> --name default \
  --source-params-web-crawler-parse-type discover \
  --source-params-include-items "$B" "$B/" "$B/byok" "$B/memory" \
    "$B/guides/*" "$B/privacy-policy" "$B/terms-of-use" \
    "$B/cookie-policy" "$B/llms.txt" \
  --dry-run
```

The update starts a new indexing job. Pages that no longer match are removed
from the index by that job.

## Discovery

| Signal | Where | Who serves it |
| --- | --- | --- |
| `agent:*` meta tags on every HTML page | `<head>` | Cloudflare, at the edge |
| ARD catalog entry `urn:air:besidka.com:search:site` | `/.well-known/ai-catalog.json` | The app, only when the host is `besidka.com`, because the endpoint exists only on that zone |
| "Site search" link | `/llms.txt`, "Agent resources" section | The app (`nuxt.config.ts`, `llms.sections`) |

Cloudflare documents no `Link` header and no discovery file of its own for
this feature, so none is added. The API catalog (RFC 9727) stays anchored on
`/mcp`: `/.well-known/search` is not an API that the app owns.

**AI agents do not see the meta tags.** Our own Markdown negotiation
(`nuxt-agent-discovery`, `Vary: Accept, User-Agent`) redirects known agent
user agents (tested: `ClaudeBot`, `GPTBot`, `Claude-User`) from `/` to
`/raw/index.md`, so they never receive the HTML that carries Cloudflare's
`agent:*` tags. Browsers, `curl` and `Googlebot` do get them. Our Markdown
twins do not carry Cloudflare's `agent:` front matter either: the module
builds the front matter itself (`title`, `description`, `canonical_url`) with
no hook to extend it. Agents still find the endpoint through `/llms.txt` and
the AI catalog. Adding the `agent:` block to our Markdown twins is a
follow-up; the isitagentready.com `searchForAgents` check passes without it,
because it finds the endpoint itself.

## WAF

The zone custom rule "URL attackers" blocks every `.well-known` path that is
not on its allowlist. Cloudflare states that requests to `/.well-known/search`
stay subject to the zone's WAF and AI Crawl Control. So the endpoint answers
`403` in production, while the meta tags on every page pointed agents at it,
until `/.well-known/search` was added to the allowlist on 2026-11-29 (rule
version 19, `docs/agent-readiness.md`, runbook step 1d).

The crawler itself is not blocked: the zone's bot settings (Bot Fight Mode,
AI bots protection, crawler protection, AI Crawl Control) are all off, and the
crawler user agent `Cloudflare-AI-Search` is allowed by the wildcard group in
`robots.txt`. `Content-Signal: search=yes, ai-input=yes` is required: a `no`
for either purpose makes the `discover` crawl refuse the site.

## Verification

Run these against production. The preview hosts cannot test the endpoint: it
lives on the `besidka.com` zone, not in the Worker.

```bash
curl -s --get https://besidka.com/.well-known/search --data-urlencode 'q=how do I get a Gemini API key'
curl -s -X QUERY -H 'Content-Type: text/plain' --data 'does Besidka store my API keys' https://besidka.com/.well-known/search
curl -s -X QUERY -H 'Content-Type: application/json' --data '{"q":"what does memory remember"}' https://besidka.com/.well-known/search
curl -s https://besidka.com/ | grep -o '<meta name="agent:[^>]*>'
curl -s https://besidka.com/.well-known/ai-catalog.json
curl -s -o /dev/null -w '%{http_code}\n' https://besidka.com/.well-known/zzz
```

The first three must return `200` with Markdown whose result headings name
only URLs from the allowlist. The last must still print `403`.

Check the index itself, not only sample queries:

```bash
cf ai-search items list --id search-for-agents-<ZONE_ID> --name default --per-page 50
cf ai-search jobs list --id search-for-agents-<ZONE_ID> --name default
cf ai-search stats search-for-agents-<ZONE_ID> --name default
```

Every `key` must be a URL from the allowlist.

### Results on 2026-11-29

| Check | Result |
| --- | --- |
| `GET /.well-known/search?q=byok` before step 1d | `403`, Cloudflare "Attention Required" page from the WAF rule |
| After step 1d, while the first index was building | `503`, `Search index is being built. Please try again later.` |
| `GET /.well-known/search?q=how do I get a Gemini API key` | `200`, `content-type: text/markdown; charset=utf-8`, sources `/`, `/byok`, `/guides/gemini-api-key`, `/guides/kimi-api-key` |
| `QUERY` with `text/plain` "does Besidka store my API keys" | `200`, sources `/` and `/guides/openai-api-key` first |
| `QUERY` with JSON `{"q":"what does memory remember"}` | `200`, sources `/memory` first |
| `/.well-known/search-x`, `/.well-known/zzz` | `403` |
| `/.well-known/api-catalog`, `/.well-known/ai-catalog.json`, `/.well-known/oauth-authorization-server`, `/.well-known/mcp/server-card.json` | `200` |
| `agent:*` meta tags on `https://besidka.com/` | All four present, `agent:endpoint` is `https://besidka.com/.well-known/search?q={query}` |
| `robots.txt` | `Content-Signal: search=yes, ai-input=yes, ai-train=no`; private prefixes disallowed |
| Zone bot settings (`cf bot-management get`) | Bot Fight Mode, AI bots, crawler and content bot protection all off |
| Index after the allowlist and a retry sync | Exactly the 19 sitemap URLs, all `completed`. `/signin`, `/signup` and `/reset-password` were `skipped` by the include rule and then dropped. `/llms.txt` was not discovered (no page links to it), which is acceptable: it repeats the indexed pages |
| Indexing errors | `vectorize_rate_limited` on 7 pages during the first crawl, a Cloudflare-side throttle; a manual sync indexed them |
| Public `/search` (enabled for the tests, then turned off) | `200` with chunks; overrides ignored; `429` code `60005` at the hourly cap |
| Public `/chat/completions`, `/mcp` | `401`, codes `60009` and `60007` |
| Preview host (PR preview) | `/llms.txt` lists "Site search"; the AI catalog leaves the entry out (host is not `besidka.com`); `/.well-known/search` is `404` there, as expected |

## Limits, cost and abuse

Who pays: the owner's Cloudflare account. The endpoint is unauthenticated, and
every query runs on the instance in that account.

AI Search billing starts on 2026-12-01 (moved from 2026-11-01 by Cloudflare's
changelog of 2026-11-02; the limits page agrees). Each account gets, per month:

| Usage | Included | Then |
| --- | --- | --- |
| Ingestion | 5 million tokens | $0.75 per million tokens |
| Storage | 10 GB-month | $2.00 per GB-month |
| Semantic and hybrid queries | 1,000 | $0.75 per 1,000 |
| Full-text queries | 1,000 | $0.10 per 1,000 |

The index is about 20 pages, so ingestion and storage stay far inside the free
amounts, even with a daily resync. Queries are the only cost that can grow,
and the instance runs hybrid search, so each query counts as a hybrid query.
Repeated queries are served from the similarity cache. Generation is off, so
no Workers AI text generation runs for a search.

What limits `/.well-known/search` today:

- The zone's WAF and bot rules apply to it.
- Cloudflare's own handling of the endpoint. It documents no rate limit for
  this path, and none showed up in testing.
- **Not** the AI Search public endpoint `rate_limit`. Tested: it does not
  count `/.well-known/search` requests.
- **Not** the zone's single rate-limiting rule (Free plan), "API flood limit":
  it does not match this path, and even if it did, it counts per IP in
  10-second windows, so it cannot cap the total.
- A Cloudflare budget alert, "AI Search budget watch ($5)", emails the
  existing billing recipients when the account's usage-based spend for the
  billing period reaches $5. Usage is processed daily, so it fires a day late,
  and it is account-wide, not AI Search only. Per-product usage alerts need a
  Pro plan or higher.

So the owner's $10 budget is not enforced for `/.well-known/search`; it is
only watched. The worst case is open: a client could send queries as fast as
Cloudflare serves them, at $0.75 per 1,000 after the free 1,000.

**How fast the budget alert fires.** Cloudflare processes usage once a day,
for the previous day, so a budget alert fires the day after spend crosses the
threshold, not in real time. It fires once per billing period and resets at
the start of the next one. It only informs: it does not stop usage.

### Owner decision: what to do about the uncapped path

Decision for 2026-11-29 (orchestrator, owner asleep): leave
`/.well-known/search` live as it is, so the first month shows real numbers,
with the $5 alert as the tripwire. The options below are for the owner.

**(a) Keep it and watch the alert.** No work. The cost is open-ended until the
alert arrives, a day late. Real agent traffic is near zero today.

**(b) Turn Search for Agents off.** Dashboard: zone `besidka.com`, Overview,
Quick Actions, Search for Agents. That stops `/.well-known/search` and the
injected meta tags at once. The `cf` CLI has no zone toggle for it. Cloudflare
does not document whether turning it off keeps or deletes the
`search-for-agents-<ZONE_ID>` instance and its index; this was not tested,
because testing means toggling. Assume the instance may go, and if it does,
the capped public `/search` and `/mcp` go with it.

**(c) Remove `"/.well-known/search"` from the WAF set.** Runbook step 1d in
`docs/agent-readiness.md`, in reverse. The path is `403` at once, the instance
stays, but the meta tags keep pointing agents at a dead endpoint. Only useful
as an emergency stop.

**(d) Turn Search for Agents off and serve our own `/.well-known/search` from
the Worker.** The Worker answers `GET ?q=` and `QUERY` (text or JSON) the same
way, calls an AI Search instance through a Workers binding (the
`ai_search` or `ai_search_namespaces` binding in `wrangler.jsonc`), counts
every query against a hard monthly budget, and returns `429` once it is spent.
We publish our own discovery: a `<meta name="agent:endpoint">` tag, a `Link`
header, the AI catalog entry and `llms.txt` (the last two already exist).

- **Requires (b) first.** While the zone switch is on, Cloudflare answers
  `/.well-known/search` before the Worker, so a route there never runs. That
  is why `waf-blocked-paths.spec.ts` currently forbids such a route; (d)
  changes that test.
- **Instance.** If (b) deletes the auto-created instance, create our own in
  the `default` namespace with the same settings (website source,
  `discover`, the same include allowlist). Its name goes in `wrangler.jsonc`,
  so pick a plain name such as `besidka-public`, not the zone-id name.
- **Counter.** A hard cap needs an atomic counter. KV is eventually consistent
  and allows about one write per second per key, so a KV counter undercounts
  under bursts. A D1 single-row `UPDATE ... SET count = count + 1 WHERE month
  = ? AND count < ? RETURNING count` is atomic and fits the existing D1; it is
  a new additive table (no rebuild). A Durable Object would also work but adds
  a new binding and class. Stop at 14,000 a month, about $9.75 above the free
  amount, leaving room for our own test queries.
- **Effort.** About one to two days: the route with both methods and input
  limits, the binding, the counter table and migration, the discovery tags,
  unit tests for the counter and the route, an e2e check on a preview, this
  doc and the runbook. Plus the owner's (b) toggle and, if needed, recreating
  the instance and its include allowlist.
- **Risks.** When the budget is spent, every agent gets `429` until the month
  resets: the cap turns cost abuse into a denial of the feature, not of the
  app. Each query adds one D1 write. The Worker path runs our code on every
  search, so input bounds (query length) and the evlog wide event must not log
  query text. Preview hosts can then test the endpoint, which is a gain.
  Privacy stays the same: the same public index, Cloudflare as processor.

### Reading the first month

Review date: 2026-12-29. The `cf` CLI has no query count for AI Search:
`cf ai-search stats` returns only indexing counters (queued, completed,
errors, vectors). Read the numbers in the dashboard instead (not yet verified
against real traffic):

- AI Search, the instance `search-for-agents-<ZONE_ID>`, Metrics: queries over
  time.
- Manage Account, Billing, Billable Usage: the AI Search row, usage and cost
  so far in the billing period.

Compare the month's queries with the budget of about 14,300. The tests of
2026-11-29 sent about 60 queries; they fall before billing starts and inside
the free 1,000 anyway.

## Privacy

What is indexed: only the public pages in the allowlist. They hold no user
data. Checked on 2026-11-29 by dumping every chunk (`cf ai-search items
chunks`, about 557 KB of text) and searching it: the only email addresses are
`privacy@besidka.com`, `support@besidka.com` and DeepSeek's published privacy
address, there are no phone numbers, and the only personal data is the
controller's name, which the Privacy Policy and Terms of Use publish on
purpose.
No chat, share, file, profile or account data can enter the index, because no
such URL matches the allowlist and every private prefix is disallowed in
`robots.txt`.

What is processed per query: the query text and the request metadata (the
caller's IP address and user agent), by Cloudflare, as part of serving
`besidka.com`. Cloudflare is already listed as the processor for "everything
the service stores and serves". The callers are agents and their operators,
not signed-in users, and nothing in the app links a query to an account.
Cloudflare does not document how long AI Search keeps query text for its
analytics.

Assessment (engineer-drafted, not lawyer-reviewed): no new recipient, no new
transfer and no new purpose that affects users, so this is not a material
change and needs no notice. A clarifying sentence keeps the Privacy Policy and
the Art. 30 record accurate. The text below is a draft for the owner. It is
not applied: legal text, notices and consent versions are the owner's
decision.

Draft for the Cloudflare row of "Who else receives your data", appended to
the processor description:

> plus the site search that AI agents can use at
> besidka.com/.well-known/search (Cloudflare AI Search), which indexes only
> the public pages of this site and receives the search text and the request
> details of whoever searches

Draft for the Art. 30 record (`docs/legal/art30-record.md`), row 15
"Operational logging", or a new row:

> Public site search for agents (Cloudflare Search for Agents, AI Search
> instance in the default namespace). Purpose: let AI agents search the public
> pages. Basis: legitimate interests, Art. 6(1)(f). Data subjects: visitors
> and agents' operators who send queries. Data: query text, IP address, user
> agent. Recipient: Cloudflare as processor. Retention: Cloudflare's, not
> documented. Index content: public pages only, no personal data.
