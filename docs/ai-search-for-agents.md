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
| `GET https://besidka.com/.well-known/search?q=<query>` | Blocked by the WAF (`403`) until step 1d is applied | Markdown results |
| `QUERY https://besidka.com/.well-known/search` with `Content-Type: text/plain` | Blocked by the WAF (`403`) until step 1d is applied | Body is the query text. `QUERY` is RFC 10008 |
| `QUERY https://besidka.com/.well-known/search` with `Content-Type: application/json` | Blocked by the WAF (`403`) until step 1d is applied | Body is `{"q":"<query>"}` |
| `<ID>.search.ai.cloudflare.com/search` and `/mcp` | Off, waiting for an owner decision on cost | See [The separate public endpoint](#the-separate-public-endpoint) |
| `<ID>.search.ai.cloudflare.com/chat/completions` | Off, closed owner decision | Never turn it on, see below |

### The separate public endpoint

AI Search also has a "public endpoint" for an instance or a namespace: a
generated host on `search.ai.cloudflare.com` with `/search`,
`/chat/completions` (OpenAI-compatible, generates an answer with a Workers AI
model) and `/mcp` (one `search` tool). It is a different feature from Search
for Agents, and Search for Agents does not need it.

It is off on both the instance and the `default` namespace
(`public_endpoint_params` is `null`).

**`/chat/completions` stays off: closed owner decision (2026-11-29).** The
owner's reason: "I am not going to pay for other people's requests. It does
not align with our app's logic: open source and BYOK." It is unauthenticated
text generation billed to the owner's Cloudflare account. Do not turn it on,
do not offer it as an option, and do not add caps to make it acceptable. If
the public endpoint is ever enabled, every update must keep
`chat_completions_endpoint.disabled: true`, because `public_endpoint_params`
is replaced in full on each update and an omitted field falls back to the
default.

**`/search` and `/mcp`: open, waiting for the owner.** Both are index lookups
with no generation: `/mcp` exposes one tool, `search`, that returns the same
chunks. Each call still runs the query-embedding model and counts as one
hybrid query, billed to the owner's account: the first 1,000 a month (shared
with every other AI Search query on the account) are free, then $0.75 per
1,000. The embedding is included in that price. Unverified: whether a public
caller can switch on query rewriting or reranking per request through
`ai_search_options`. If it can, that adds Workers AI model calls billed to the
owner. Test it right after enabling, and turn the endpoint off if the
override works.

The public endpoint's only cap is its rate limit, which is per instance and
shared by all of its paths (default 120 requests a minute). Worst case per
month at a sliding 60 a minute: about 2.6 million queries, roughly $1,940. At
10 a minute: about 432,000 queries, roughly $320.

If the owner approves, this is the command. It keeps chat completions off and
names the MCP tool's content:

```bash
cf ai-search update search-for-agents-<ZONE_ID> --name default \
  --public-endpoint-params-enabled \
  --public-endpoint-params-chat-completions-endpoint-disabled \
  --public-endpoint-params-rate-limit-requests 60 \
  --public-endpoint-params-rate-limit-period-ms 60000 \
  --public-endpoint-params-rate-limit-technique sliding \
  --public-endpoint-params-mcp-description "Search the public pages of besidka.com: product overview, BYOK, memory, API key guides and legal pages. Returns Markdown chunks with source URLs." \
  --dry-run
```

Drop `--dry-run` to apply. The response carries `public_endpoint_id`; the host
is `<public_endpoint_id>.search.ai.cloudflare.com`. Then add the host to this
doc and to the AI catalog.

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

## WAF

The zone custom rule "URL attackers" blocks every `.well-known` path that is
not on its allowlist. Cloudflare states that requests to `/.well-known/search`
stay subject to the zone's WAF and AI Crawl Control. So the endpoint answers
`403` in production, while the meta tags on every page point agents at it,
until `/.well-known/search` is added to the allowlist. The change is
`docs/agent-readiness.md`, runbook step 1d. It is approved but not applied
yet.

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
| `GET /.well-known/search?q=byok` on production | `403`, Cloudflare "Attention Required" page from the WAF rule. Expected until step 1d is applied |
| `agent:*` meta tags on `https://besidka.com/` | All four present, `agent:endpoint` is `https://besidka.com/.well-known/search?q={query}` |
| `robots.txt` | `Content-Signal: search=yes, ai-input=yes, ai-train=no`; private prefixes disallowed |
| Zone bot settings (`cf bot-management get`) | Bot Fight Mode, AI bots, crawler and content bot protection all off |
| Index scope after the allowlist resync | 22 items: 19 public pages indexed or queued, `/signin`, `/signup` and `/reset-password` `skipped` by the include rule, no other URL. `/llms.txt` was not discovered by the crawl (no page links to it), which is acceptable: it repeats the indexed pages |
| Indexing errors | `vectorize_rate_limited` on some pages during the first crawls, a Cloudflare-side indexing throttle. They are retried on the next sync |
| Search through the API (`cf ai-search search`, "how do I get a gemini api key") | Chunks from `/`, `/byok` (its "How to get a free Gemini API key" section) and the key guides, scores 0.52 to 1.0 |
| `*.search.ai.cloudflare.com` public endpoint | Not enabled, not tested |

## Limits, cost and abuse

Who pays: the owner's Cloudflare account. The endpoint is unauthenticated, and
every query runs on the instance in that account.

AI Search billing starts on 2026-12-01. Each account gets, per month:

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

What limits abuse today:

- The WAF and bot rules of the zone apply to the endpoint.
- Cloudflare's own handling of the endpoint. It documents no rate limit for
  `/.well-known/search`. The `rate_limit` of the separate public endpoint does
  not apply here.
- The zone's single rate-limiting rule (Free plan), "API flood limit", allows
  100 requests per 10 seconds per IP and does not cover `/.well-known/search`.

So today nothing in the zone caps the query rate. Even with the path added to
that rule, one IP could still send 600 queries a minute; at $0.75 per 1,000,
a full day of that would cost about $650. Open owner decisions, in order of
effect:

1. Add `starts_with(http.request.uri.path, "/.well-known/search")` to the
   "API flood limit" expression. It caps each IP, not the total.
2. Set a Cloudflare billing notification for AI Search usage.
3. If abuse shows up, turn the zone switch off. That stops the endpoint and
   the meta tags at once; the instance and its index stay.

## Privacy

What is indexed: only the public pages in the allowlist. They hold no
personal data about users. The only addresses in them are the role mailboxes
already published in the legal pages (`privacy@`, `support@` and the others).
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
