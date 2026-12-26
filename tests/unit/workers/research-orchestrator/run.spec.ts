import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CHAT_BACKGROUND_MAX_ROUNDS,
  CHAT_BACKGROUND_STEP_ROUTE,
  RESEARCH_MAX_ROUNDS,
  RESEARCH_STEP_ROUTE,
  type ResearchStepRequest,
  type ResearchWorkflowParams,
} from '#shared/utils/research-workflow-protocol'
import {
  runResearch,
  type ResearchOrchestratorEnv,
  type ResearchStepConfig,
  type ResearchStepRunner,
} from '~~/workers/research-orchestrator/src/run'

const params: ResearchWorkflowParams = {
  version: 1,
  jobId: 'job-1',
  token: 'token-1',
  origin: 'https://besidka.com',
}

interface RecordedStep {
  name: string
  config: ResearchStepConfig
}

function createStepRunner(attempts: number = 1) {
  const recorded: RecordedStep[] = []
  const sleeps: { name: string, durationMs: number }[] = []
  const step: ResearchStepRunner = {
    sleep: async (name, durationMs) => {
      sleeps.push({ name, durationMs })
    },
    do: async (name, config, callback) => {
      recorded.push({ name, config })

      const limit = Math.min(attempts, config.retries.limit + 1)

      for (let attempt = 1; ; attempt += 1) {
        try {
          return await callback()
        } catch (exception) {
          if (attempt >= limit) {
            throw exception
          }
        }
      }
    },
  }

  return { step, recorded, sleeps }
}

function createApp(
  answer: (request: ResearchStepRequest, call: number) => Response,
) {
  const requests: { url: string, body: ResearchStepRequest }[] = []
  const fetchApp = vi.fn(async (input: RequestInfo | URL) => {
    const request = input as Request
    const body = await request.json() as ResearchStepRequest

    requests.push({ url: request.url, body })

    return answer(body, requests.length)
  })
  const env: ResearchOrchestratorEnv = {
    RESEARCH_ALLOWED_ORIGINS: 'https://besidka.com',
    APP: { fetch: fetchApp } as unknown as ResearchOrchestratorEnv['APP'],
  }

  return { env, requests, fetchApp }
}

function answerRounds(rounds: unknown[]) {
  let round = 0

  return (request: ResearchStepRequest): Response => {
    if (request.step !== 'advance') {
      return Response.json({ ok: true })
    }

    const answer = rounds[round] ?? { state: 'finished' }

    round += 1

    return Response.json(answer)
  }
}

describe('runResearch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('runs the steps that the app names until it says finished', async () => {
    const { step, recorded } = createStepRunner()
    const { env, requests } = createApp(answerRounds([
      { state: 'run', steps: [{ name: 'plan', timeoutSeconds: 180 }] },
      {
        state: 'run',
        steps: [
          { name: 'segment-0', timeoutSeconds: 300 },
          { name: 'segment-1', timeoutSeconds: 300 },
        ],
      },
    ]))

    await expect(runResearch({ env, params, step }))
      .resolves.toEqual({ rounds: 3 })
    expect(recorded.map(entry => entry.name)).toEqual([
      'advance-1',
      'plan',
      'advance-2',
      'segment-0',
      'segment-1',
      'advance-3',
    ])
    expect(requests.map(request => request.body.step)).toEqual([
      'advance',
      'plan',
      'advance',
      'segment-0',
      'segment-1',
      'advance',
    ])
    expect(requests[0]).toEqual({
      url: `https://besidka.com${RESEARCH_STEP_ROUTE}`,
      body: { version: 1, jobId: 'job-1', token: 'token-1', step: 'advance' },
    })
  })

  it('gives a step that can spend money one attempt', async () => {
    const { step, recorded } = createStepRunner(10)
    const { env, requests } = createApp((request, call) => {
      if (request.step === 'plan') {
        throw new Error('connection lost')
      }

      return Response.json(call === 1
        ? { state: 'run', steps: [{ name: 'plan', timeoutSeconds: 180 }] }
        : { state: 'finished' })
    })

    await expect(runResearch({ env, params, step }))
      .resolves.toEqual({ rounds: 2 })
    expect(requests.filter(({ body }) => body.step === 'plan')).toHaveLength(1)
    expect(recorded.find(entry => entry.name === 'plan')?.config.retries.limit)
      .toBe(0)
  })

  it('retries advance after a server error', async () => {
    const { step } = createStepRunner(3)
    const { env, requests } = createApp((_request, call) => {
      return call < 3
        ? new Response(null, { status: 503 })
        : Response.json({ state: 'finished' })
    })

    await expect(runResearch({ env, params, step }))
      .resolves.toEqual({ rounds: 1 })
    expect(requests).toHaveLength(3)
  })

  it.each([408, 429])('retries advance after a %i answer', async (status) => {
    const { step } = createStepRunner(3)
    const { env, requests } = createApp((_request, call) => {
      return call < 3
        ? new Response(null, { status })
        : Response.json({ state: 'finished' })
    })

    await expect(runResearch({ env, params, step }))
      .resolves.toEqual({ rounds: 1 })
    expect(requests).toHaveLength(3)
  })

  it.each([401, 404, 410])('ends the run on a %i answer', async (status) => {
    const { step } = createStepRunner(3)
    const { env, requests } = createApp(() => {
      return new Response(null, { status })
    })

    await expect(runResearch({ env, params, step }))
      .resolves.toEqual({ rounds: 1 })
    expect(requests).toHaveLength(1)
  })

  it('fails on a plan that it does not know', async () => {
    const { step } = createStepRunner(2)
    const { env } = createApp(() => {
      return Response.json({ state: 'wait' })
    })

    await expect(runResearch({ env, params, step }))
      .rejects.toThrow('unknown plan')
  })

  it('never calls an origin outside the list', async () => {
    const { step, recorded } = createStepRunner()
    const { env, fetchApp } = createApp(() => {
      return Response.json({ state: 'finished' })
    })

    await expect(runResearch({
      env,
      params: { ...params, origin: 'https://evil.example' },
      step,
    })).rejects.toThrow('origin is not allowed')
    expect(fetchApp).not.toHaveBeenCalled()
    expect(recorded).toEqual([])
  })

  it('calls the public host when there is no app binding', async () => {
    const { step } = createStepRunner()
    const publicFetch = vi.fn(async (request: Request) => {
      return Response.json({ state: 'finished', url: request.url })
    })

    vi.stubGlobal('fetch', publicFetch)

    await runResearch({
      env: {
        RESEARCH_ALLOWED_ORIGINS: 'https://*-besidka.chernenko.workers.dev',
      },
      params: {
        ...params,
        origin: 'https://pr-7-besidka.chernenko.workers.dev',
      },
      step,
    })

    expect(publicFetch).toHaveBeenCalledOnce()
    expect(publicFetch.mock.calls[0]?.[0].url).toBe(
      `https://pr-7-besidka.chernenko.workers.dev${RESEARCH_STEP_ROUTE}`,
    )
  })

  it('calls the chat route for a chat task', async () => {
    const { step } = createStepRunner()
    const { env, requests } = createApp(answerRounds([
      { state: 'run', steps: [{ name: 'round-2', timeoutSeconds: 600 }] },
    ]))

    await expect(runResearch({ env, params: { ...params, task: 'chat' }, step }))
      .resolves.toEqual({ rounds: 2 })
    expect(new Set(requests.map(({ url }) => url)))
      .toEqual(new Set([`https://besidka.com${CHAT_BACKGROUND_STEP_ROUTE}`]))
    expect(requests.map(({ body }) => body.step))
      .toEqual(['advance', 'round-2', 'advance'])
  })

  it('sleeps between two questions when the app says wait', async () => {
    const { step, sleeps } = createStepRunner()
    const { env, requests } = createApp(answerRounds([
      { state: 'wait', seconds: 10 },
      { state: 'wait', seconds: 30 },
    ]))

    await expect(runResearch({ env, params: { ...params, task: 'chat' }, step }))
      .resolves.toEqual({ rounds: 3 })
    expect(sleeps).toEqual([
      { name: 'wait-1', durationMs: 10_000 },
      { name: 'wait-2', durationMs: 30_000 },
    ])
    expect(requests).toHaveLength(3)
  })

  it('refuses a task that it does not know', async () => {
    const { step } = createStepRunner()
    const { env, fetchApp } = createApp(() => {
      return Response.json({ state: 'finished' })
    })

    await expect(runResearch({
      env,
      params: { ...params, task: 'toString' as 'chat' },
      step,
    })).rejects.toThrow('task is not known')
    expect(fetchApp).not.toHaveBeenCalled()
  })

  it('stops a chat task that only waits', async () => {
    const { step, sleeps } = createStepRunner()
    const { env } = createApp(() => {
      return Response.json({ state: 'wait', seconds: 1 })
    })

    await expect(runResearch({ env, params: { ...params, task: 'chat' }, step }))
      .rejects.toThrow('did not finish')
    expect(sleeps).toHaveLength(CHAT_BACKGROUND_MAX_ROUNDS)
  })

  it('stops a run that never finishes', async () => {
    const { step, recorded } = createStepRunner()
    let index = 0
    const { env } = createApp((request) => {
      index += 1

      return Response.json(request.step === 'advance'
        ? {
          state: 'run',
          steps: [{ name: `segment-${index}`, timeoutSeconds: 1 }],
        }
        : { ok: true })
    })

    await expect(runResearch({ env, params, step }))
      .rejects.toThrow('did not finish')
    expect(recorded.filter(({ name }) => name.startsWith('advance')))
      .toHaveLength(RESEARCH_MAX_ROUNDS)
  })
})
