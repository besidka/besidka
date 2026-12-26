# Research orchestrator: the Worker that keeps a custom research run going

Custom deep research (BES-227) runs on any chat model that can call tools,
for up to 23 minutes, after the user may have closed the tab. No request to the
app lives that long, so a Cloudflare Workflow in its own Worker drives the run
and calls the app for every step.

**Status:** the app starts it for every custom run (BES-263), behind the
`research.custom` flag. The steps and the routes are in
[`custom-research.md`](custom-research.md).

## Why a separate Worker

- The Nitro preset for Workers cannot export a `WorkflowEntrypoint` class, so
  the Workflow cannot live in the app's own Worker.
- A binding to a Workflow always runs the deployed code of the Worker that owns
  it. A pull request preview would then run the code of `main`.

So the Workflow holds no research logic. It asks the app what to do next, calls
the app once for each step it names, and asks again. The plan, the budget, the
keys, the prompts and the saved state are all in the app, and a pull request
preview runs its own version of them.

| File | Role |
|---|---|
| `workers/research-orchestrator/src/main.ts` | The `ResearchWorkflow` class and a `fetch` that always answers 404 |
| `workers/research-orchestrator/src/run.ts` | The driver loop, without Cloudflare imports, so unit tests can run it |
| `workers/research-orchestrator/wrangler.jsonc` | `besidka-research` and `besidka-research-preview`, no public hosts |
| `shared/utils/research-workflow-protocol.ts` | The contract that both sides import |

## One run

```
app: create the job, then RESEARCH_WORKFLOW.create({ id, params })
        │
        ▼
Workflow  advance-1 ──POST {step:'advance'}──> app: what is next?
          <── { state:'run', steps:[{ name:'plan', timeoutSeconds:180 }] }
          plan ──POST {step:'plan'}──> app works, saves the result
          advance-2 ──> { state:'run', steps:[segment-0, segment-1] }
          segment-0 and segment-1 at the same time
          ...
          advance-n ──> { state:'finished' }
```

- **`advance` can run many times.** It only reads and moves saved state, so it
  gets 5 retries with a growing delay (10 s, 20 s, 40 s and so on).
- **Every other step gets one attempt** (`retries.limit: 0`), because it can
  spend the user's money. The Workflows default of 5 retries would bill the key
  again and again. A step that fails or is lost never fails the run: the app
  sees at the next `advance` that the step has no saved result and decides how
  to go on without it.
- **The request ends before the step does.** The timeout of a Workflow step
  does not close its open request (checked in the local runtime), so the app
  could still spend money on a step while the next one runs. The driver aborts
  the request at the step's timeout, and the step itself ends 15 seconds later.
- **A 4xx answer to `advance` ends the instance.** The job is over, the token is
  not valid, or the preview is gone. A 5xx, 408, 425 or 429 answer is retried.
- **Limits:** 40 rounds (120 for a chat task), 4 steps at the same time, 30 minutes for one step. A
  plan outside them is refused.
- **Long steps keep the connection open.** The app sends spaces while it works
  and JSON at the end, so a proxy does not close an idle connection.

## The second task: a chat reply in the background

The same Worker drives the background part of a chat reply (BES-418). The app
starts an instance with `task: 'chat'` in `params`, and the driver then calls
`/api/v1/internal/chats/background/step` instead of the research route. An
instance without `task` is research, so older instances keep working. A task
that the Worker does not know is refused before any request.

A plan can also be `{ state: 'wait', seconds }`, up to 5 minutes. The Workflow
then sleeps and holds no connection. A chat task gets 120 rounds instead of 40,
because most of them only wait.

The app side, the limits and the states are in
[`chats/background-tasks.md`](chats/background-tasks.md).

## How the app knows the caller

The app makes a random token for every job, gives it to the Workflow in
`params` and keeps only its SHA-256 on the job row. The token is valid for that
one job and only while the job is active. It travels in the request body, never
in a URL or a header, so request logs do not hold it.

This replaces the HMAC callbacks of the first plan. A shared secret would sit in
two Workers and two environments and could sign for any job. The token opens one
job, stops working when the job ends, and needs no secret to set up or rotate.

The origin the Workflow calls comes from the app, and
`RESEARCH_ALLOWED_ORIGINS` limits it:

| Worker | Allowed origins | How it calls the app |
|---|---|---|
| `besidka-research` | `https://besidka.com` | Service binding `APP` |
| `besidka-research-preview` | `https://*-besidka.chernenko.workers.dev`, where `*` is one label | Public fetch |

The preview Worker needs the flag `global_fetch_strictly_public`: without it, a
fetch to a `workers.dev` host of the same account fails with error 1042.

## What Cloudflare keeps

An instance holds the kind of task, the id of the job or run, its token, the
origin, the names of the steps and
`answered` or `failed`. It holds no question, source, report or key. Cloudflare
deletes an instance 1 day after a success and 3 days after an error.

## Deploy

`production.yml` deploys both Workers in `deploy-satellites`, before the app,
so the target of the app's `RESEARCH_WORKFLOW` binding always exists. There are
no variables or secrets to set. `env.production` binds `besidka-research` and
`env.production.previews` binds `besidka-research-preview`.

Previews use the Worker of the latest `main`, like the document renderer (see
[`cloudflare-previews.md`](cloudflare-previews.md)). A change to the driver or
to the protocol is therefore not in the preview of its own pull request:

- Test the driver with the unit tests and in the local runtime.
- Keep the protocol compatible in both directions. A run that is in progress
  during a deploy talks to the new app with the old driver. Raise
  `RESEARCH_PROTOCOL_VERSION` when that is not possible.

`pnpm run dev` has no `RESEARCH_WORKFLOW` binding. The app then runs the steps
itself (`server/utils/research/custom/local-runner.ts`).
