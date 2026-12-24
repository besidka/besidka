# Custom deep research: data, limits and estimate

Custom deep research (BES-227) runs on any chat model that can call tools,
direct or through a gateway, and searches with the user's own Brave or Exa key.
Besidka runs every search itself. For the research agents that a provider hosts
(Google), see [`deep-research.md`](deep-research.md).

**Status:** the data model, the limits and the estimate exist (BES-251). Nothing
starts a run yet.

## Data

Both engines share the table `research_jobs`. `engine` is `custom` for a custom
run and null for every job of a provider's own agent. A custom job can also name
OpenAI or Google as its provider, so code that calls a hosted agent asks
`getHostedResearchProviderId(job)` and never reads `job.provider` alone.

| Column | Holds |
|---|---|
| `engine` | `custom`, or null for a hosted agent |
| `gateway_id` | The gateway of the model, or null for a direct provider |
| `search_provider` | `brave` or `exa`. One run uses one of them |
| `budget` | The limits, the price and the estimate at the start of the run |
| `cost_cap_usd` | The hard limit that the user accepted |
| `progress` | Phase and totals, written only between steps |
| `workflow_instance_id`, `step_token_hash` | The background run and the SHA-256 of its token |
| `stop_requested_at` | Set when the user asks for the report now |

`research_steps` has one row for each step, with the key `(job_id, name)`. The
insert is the claim: a step that already has a row never runs again, so a
repeated request cannot spend money twice. Every step writes its usage only to
its own row, so segments that run at the same time never overwrite each other.
The rows hold counters and the lines of the progress view, never page text, and
cascade from the job.

`user_settings.research` holds the preferred size and search provider.

## Limits

| Setting | Sources | Searches | Page reads (Exa) | Segments | Writes the report after | Ends at |
|---|---|---|---|---|---|---|
| Quick | 60 | 12 | 20 | 4 | 4 min | 9 min |
| Standard (default) | 120 | 24 | 40 | 8 | 7 min | 12 min |
| Maximum | 200 | 40 | 60 | 12 | 10 min | 15 min |

- The limits are split between the segments before they start
  (`getResearchSegmentAllowance`). Segments that run at the same time need no
  shared counter and cannot overspend.
- The run stops researching at 90% of the time or of the cost cap, after the
  last segment, or when the user asks for the report
  (`getResearchWritingReason`). The cost check first keeps the price of the
  report free.
- The number of sources is a limit, not a goal: a narrow question can end with
  fewer. It does not stop the run early, because that would drop the last parts
  of the question.
- Brave has no page reads. Its results already carry extracts of the pages.

## Estimate

`estimateResearchCost()` gives a low and a high price before the start: the
tokens of the plan, the segments and the report, plus the searches and page
reads. The cap that the start card offers is the high end, rounded up to 5
cents, from $0.05 to $25.

- The token numbers in `server/utils/research/custom/estimate.ts` are
  assumptions about the shape of a run. Real runs correct them (BES-284).
- An unknown price of the model or of a search gives no price, never 0. The
  other limits still hold.
- Prompt caching is left out, so the estimate is rather too high.
- The price of a model comes from `resolveModelPricePerMillion()`, for direct
  providers and for the catalogs of all three gateways.
