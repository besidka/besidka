# Tasks that go on in the background (BES-418)

A long reply with connector, Besidka or Google tools works in rounds
(`docs/connectors.md` section 6.6). Before BES-418 each round needs the open
page. With the flag `tool-approvals.background` the server goes on after the
user closes the tab, the installed app or the chat, on every model, because
each round goes through the same chat route.

Status: built behind the internal flag, off until the user turns on **Finish
tasks in the background** in Labs (the flag spends the user's key, so the
opt-in is required).

## What the user gets

- The task goes on after the page is gone. A push says when it is done, when
  it needs an approval, when it reached a limit and when it broke.
- Stop and Continue work on every device. The open chat shows "Working in the
  background · round N of 10".
- A cost limit for each task: $0.50, $1, $2 (default), $5 or $10, in Labs under
  the flag (`user_settings.background_tasks`).
- Nothing is ever approved without the user. A call that asks ends the run as
  `needs-approval`, and the usual approval card waits in the chat for 24 hours.

## What stays as it was

- A reply without a tool loop stops on a disconnect
  (`docs/chats/stuck-generation-guard.md`).
- With the flag off nothing changes: leaving a chat sends Stop, a round starts
  only from a visible page.
- A page closed in the first seconds, before the reply starts to stream, can
  leave no reply. The next visit asks again, as before.

## How a reply is handed over

`server/utils/chats/background/handover.ts`, used by the chat route:

1. The page leaves while a step runs. The route inserts a row in
   `chat_background_runs` with the status `handover` and starts the Worker.
2. The step gets 18 seconds to end. A Worker lives about 30 seconds after a
   disconnect, and the reply must be stored inside them. A longer step is cut:
   the model call aborts with `GENERATION_HANDOVER_REASON` and
   `settleInterruptedParts` keeps what is safe. A sentence cut in the middle is
   dropped. A tool call without a result becomes an error that says "It may
   have run. Check before you repeat it", so a write is never repeated blindly.
3. The reply is stored with a `data-tool-budget` part (reason `paused`), which
   says where to go on. The row becomes `waiting`.

A page can also close between two rounds. So a round that ends with more to do
starts a run with the origin `round-end`. An open page has 25 seconds to take
the round itself (`claimed`). The driver starts it only after that.

## Who runs the rounds

The `besidka-research` Worker (`docs/research-orchestrator.md`) calls
`POST /api/v1/internal/chats/background/step`:

- `advance` reads the stored reply and decides (`decideBackgroundStep`):
  wait, run `round-N`, or end.
- `round-N` calls the chat route inside the app (`localFetch`) with
  `{ continue }` and the session of the user who owns the row. All checks of
  the route apply: consent, keys, tool permissions, limits, the claim of the
  round.

The token of the run is the whole authorization. Only its hash is stored, and
it works only while the run is active. Every refusal is the same 404. The user
comes from the row, never from the request. `event.context` cannot be set from
outside, so a public request cannot pretend to be a background round.

In `pnpm run dev` there is no Worker, and `runBackgroundLocally` takes its
place.

## One step never runs twice

- The unique index on `chat_id` for active states allows one run for a chat.
- `source_run_id` is unique: a Stop writes a row for the run of the page first,
  so a request that hands the same run over later finds it taken.
- A round is claimed by one `UPDATE` on the state and `rounds_run`, and again by
  its claim in `tool_approval_claims`.
- A round that started and stored nothing ends the run as `interrupted`. Its
  tools may have run.

## Stop in the background

Stop marks the run, sets the stop marker of the round and ends the Worker. The
round then ends in one of two ways, and both store what it did:

- its step runs too long, so it is cut like a long step on a disconnect;
- its step ends first, so the round stores its own last answer or its own
  `data-tool-budget` part.

The same holds for a round of a page that left before the Stop. A round that
the user stops in the open page stores nothing, as before.

The chat shows "Stopping the background task" for up to 15 seconds, until the
stored reply holds the round. Continue then runs the next round. When a round
is lost (`failed`, or nothing stored after a Stop), its claim is used, so
Continue sends a new message instead.

## Two pages

While a run is active, a resend of the page waits and another message answers
409.

## Limits

| Limit | Value |
|---|---|
| Rounds in one reply | 10 (`TOOL_ROUNDS_PER_MESSAGE`) |
| Cost of the background part | The user's limit. It is checked between steps, so the step that runs at that moment can pass it |
| Model without a known price | 3 rounds |
| Active runs of one user | 3 |
| Time of one round | 12 minutes |

## When a run ends

`completed`, `needs-approval`, `paused` (with `cost-limit`, `unknown-price`,
`round-limit` or `feature-off`), `stopped` or `failed`. When the flag cannot be
read, the step fails and the Worker asks again. The push texts are fixed
strings (`notify.ts`). A Stop and a switched off feature send none.

`server/plugins/chat-background-sweep.ts` runs every 5 minutes. It settles runs
without a change for 20 minutes from what is stored, never starts a round, and
deletes rows of ended runs after 30 days. A chat or account that is deleted
takes its rows along (cascade).

## Data

A row holds ids, states, the round, the cost limit, the origin and the time zone
of the page, the hash of the token and a short error. It holds no message, tool
argument or key. The Worker keeps what `docs/research-orchestrator.md` lists.

## Before the flag opens to users

The owner decides when. The Privacy Policy and the Terms do not mention this
feature yet, because no user has it. They must first say that a task can go on
and spend after the page is closed, what the limit does and what a push says.
The Art. 30 record (row 10f) and the DPIA (3.22, risks 134 to 136) describe it
already.

## Tests

`tests/unit/server/utils/chats/background/`,
`tests/integration/api/chats-background-step.spec.ts`, "in the background" in
`tests/integration/api/chats-tool-approval-continuation.spec.ts`,
`tests/unit/composables/chat-background-run.spec.ts` and "with a reply in the
background" in `tests/unit/composables/chat.tool-approvals.spec.ts`.
