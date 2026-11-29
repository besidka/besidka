# Cloudflare Search for Agents: tried and turned off

Decision record for Linear BES-491. On 2026-11-29 the owner turned on
Cloudflare's
[Search for Agents](https://developers.cloudflare.com/ai-search/how-to/search-for-agents/)
(beta) for `besidka.com`. It was measured for one night and turned off the same
day, because Cloudflare offers no hard spend cap for it. This doc records what
it was, what was measured, the state left behind, and when to revisit.

Related docs: `docs/agent-readiness.md` (the WAF runbook, step 1d),
`docs/seo.md` (which pages are public).

## Decision

**Off, by owner decision (2026-11-29).** In the owner's words: "Just turn it
off. We do nothing. Let Cloudflare give us a spend cap, not an alert."

The owner's budget rule for this feature was at most $10 a month on top of the
paid Workers plan, preferably zero. A budget alert does not count as a cap:
it is informational, and Cloudflare processes usage once a day, so it fires a
day late and never stops usage.

**Revisit when Cloudflare adds a hard spend cap for AI Search** (a limit that
stops queries, like the spending limits it already offers for Workers and
Durable Objects). Not before, and not with an alert in its place.

## What it was

Search for Agents is a per-zone switch, the zone setting `search_for_agents`.
It works at the network level, so nothing in this repository served it:

- Cloudflare created an AI Search instance `search-for-agents-<ZONE_ID>` in
  the account's `default` namespace: a website source for
  `https://besidka.com`, parse type `discover` (sitemaps plus links).
- Cloudflare answered `https://besidka.com/.well-known/search` before the
  Worker: `GET ?q=<query>`, or `QUERY` (RFC 10008) with a `text/plain` or
  `{"q":"..."}` JSON body. It returned Markdown chunks with source URLs and
  never generated an answer.
- Cloudflare added four `agent:*` meta tags (`instructions`, `endpoint`,
  `method`, `documentation`) to every HTML page it proxied.

To use it, the WAF rule "URL attackers" had to allow the path (runbook step 1d
in `docs/agent-readiness.md`), and the instance needed an include allowlist,
because the `discover` crawl had also indexed `/signin`, `/signup` and
`/reset-password`. With the allowlist the index held exactly the 19 sitemap
pages: the landing page, `/byok`, `/memory`, `/guides/*`, the three legal pages
and `/llms.txt`. `/shared/*` was never indexed. A dump of every chunk held no
user data.

## Why there was no cap

Billing for AI Search starts on 2026-12-01. After the monthly free 1,000
semantic or hybrid queries, each 1,000 costs $0.75. The owner's $10 is about
14,300 queries a month.

Tested on 2026-11-29:

| Limit | Covers `/.well-known/search`? |
| --- | --- |
| The AI Search public endpoint `rate_limit` (18 per hour, the longest period the API accepts) | No. About 21 requests in the same hour all returned `200`, one of them right after the public endpoint returned `429` (code `60005`) |
| The zone's one rate-limiting rule (Free plan, "API flood limit", 100 requests per 10 seconds per IP) | No, it does not match the path. Adding the path would bound one IP at about 10 requests a second, roughly 26.8 million queries or $20,000 a month, so it limits a single bot, not the total |
| A budget alert | Not a cap: it emails a day late and stops nothing |

Cloudflare does not document a rate limit of its own for the endpoint. At
1 request a second the month costs about $2,000; at 10 a second, about $20,000.
$300 is about 401,000 queries, 11 hours at 10 requests a second.

A Worker-served endpoint with our own hard monthly counter (an atomic D1
`UPDATE ... WHERE count < ?`, not KV, which loses concurrent increments) would
be a real cap. It needs the zone switch off first, because Cloudflare answers
the path before the Worker, and about one to two days of work. The owner
declined it: we build nothing for this feature.

## What was measured

Cloudflare's analytics SQL API has one row per request, with time, status and
user agent but no client IP:

```bash
cf analytics sql get -z besidka.com --query "SELECT timestamp, edgeResponseStatus, userAgent FROM events.httpRequests WHERE zoneTag = '<ZONE_ID>' AND clientRequestPath = '/.well-known/search' AND requestSource = 'eyeball' AND timestamp >= '2026-11-29T00:00:00Z' ORDER BY timestamp LIMIT 1000 FORMAT TSV"
```

Requests from 00:13 to 10:33 UTC on 2026-11-29 that reached the search
(`200`), split by user agent and timing:

| Caller | Searches |
| --- | --- |
| Our own tests (`curl` from the owner's Mac) | 23 |
| Probably the owner, in Safari | 2 |
| Two link-scanner bursts at 00:31 and 01:31 (VirusTotal and others, which also fetched `/signin` and `/signup`) | 10 |
| One unknown caller | 1 |

So 11 to 13 outside searches in one night, none from a recognizable AI agent
user agent. Projected to a month, that is about 85 to 960 queries, inside the
free 1,000. Real demand was close to zero.

One more finding: AI agent user agents (ClaudeBot, GPTBot, Claude-User) are
redirected by our own Markdown negotiation to `/raw/index.md`
(`docs/agent-readiness.md`), so they never saw Cloudflare's meta tags.

## State left behind

| Item | State |
| --- | --- |
| Zone setting `search_for_agents` | `off` since 2026-11-29 11:54 UTC. `/.well-known/search` now falls through to the Worker's `404`, and the `agent:*` meta tags are gone |
| Instance `search-for-agents-<ZONE_ID>` | Kept. Turning the switch off did not delete it. The owner decides whether to delete it |
| The instance's public endpoint `<ID>.search.ai.cloudflare.com` | Enabled with every path off: `/search` `401` (`60008`), `/mcp` `401` (`60007`), `/chat/completions` `401` (`60009`) |
| WAF "URL attackers" | `"/.well-known/search"` was added on 2026-11-29 (rule version 19); revert it, see runbook step 1d |
| Budget alert "AI Search budget watch ($5)" | Kept. It watches all usage-based spend on the account, not only AI Search |

**The idle instance costs nothing that we know of.** With every query path off,
it gets no queries. Storage is about 4.5 MB against 10 GB-month free.
Scheduled syncs run every 24 hours and re-index only new or changed pages;
even a full re-index of about 250 chunks every day stays under the 5 million
free ingestion tokens a month. Cloudflare pauses scheduled syncs after 31 days
without a search. File summaries (billed as Workers AI) are off. The free
amounts are per account, so this holds only while no other AI Search use
spends them.

**Trap if the public endpoint is ever changed:** `public_endpoint_params` is
replaced in full on every update, and an omitted `disabled` flag falls back to
on. Any update must resend all three `disabled` flags and the `rate_limit`.

**`/chat/completions` stays off: closed owner decision (2026-11-29).** "I am
not going to pay for other people's requests. It does not align with our app's
logic: open source and BYOK." It is unauthenticated text generation billed to
the owner. Do not turn it on, offer it, or cap it to make it acceptable.

## If it is revisited

1. Check that Cloudflare's cap stops queries on `/.well-known/search`, and test
   it the way the table above did.
2. Turn the switch on: `cf zones settings edit search_for_agents -z besidka.com
   --body '{"value":"on"}'`. Check whether it reuses the kept instance and its
   include allowlist.
3. Allow the path in the WAF again (runbook step 1d).
4. Add the discovery entries that were dropped from this PR: an AI catalog
   entry `urn:air:besidka.com:search:site` (only on `besidka.com`) and a "Site
   search" link in `llms.txt`.
5. Never add an app route at `/.well-known/search`: Cloudflare answers it
   before the Worker while the switch is on.
6. Privacy: only public pages are indexed, and Cloudflare is already the
   hosting processor. Re-check the Privacy Policy and the Art. 30 record
   (`docs/legal/art30-record.md`) before turning it on.
