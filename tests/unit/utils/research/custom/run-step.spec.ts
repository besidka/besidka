import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CustomResearchJob,
  ResearchOutcome,
} from '~~/server/utils/research/custom/types.d'
import * as schema from '~~/server/db/schema'
import {
  createResearchEvidenceStore,
} from '~~/server/utils/research/custom/evidence'
import { runResearchStep } from '~~/server/utils/research/custom/run-step'
import { readResearchSteps } from '~~/server/utils/research/custom/steps'
import { parseResearchAdvanceResponse } from '#shared/utils/research-workflow-protocol'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import {
  createFakeSearchClient,
  createMemoryBucket,
  createResearchJob,
  createScriptedResearchModel,
  type ScriptedAnswer,
  type ScriptedRequest,
} from '../../../../setup/helpers/research-run'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const PLAN = JSON.stringify({
  title: 'Heat pumps',
  parts: [
    { title: 'Prices', questions: ['What does one cost?'] },
    { title: 'Noise', questions: ['How loud is one?'] },
  ],
})

const REPORT = '# Heat pumps\n\nThey cost less [1] and are quiet [2].'

function isPlanning(request: ScriptedRequest): boolean {
  return request.prompt.includes('You plan web research')
}

function isWriting(request: ScriptedRequest): boolean {
  return request.prompt.includes('You write the final report')
}

function getPartName(request: ScriptedRequest): string {
  return /Part: (\w+)/.exec(request.prompt)?.[1] ?? 'none'
}

/** Three search rounds and two page rounds for each part, then the notes. */
function createThoroughModel(plan = PLAN) {
  const rounds = new Map<string, number>()

  return createScriptedResearchModel((request): ScriptedAnswer => {
    if (isPlanning(request)) {
      return plan
    }

    if (isWriting(request)) {
      return REPORT
    }

    const part = getPartName(request)
    const round = (rounds.get(part) ?? 0) + 1

    rounds.set(part, round)

    if (round <= 3) {
      return {
        calls: [{
          name: 'web_search_exa',
          input: { query: `${part} ${round}` },
        }],
      }
    }

    if (round <= 5) {
      return {
        calls: [{ name: 'read_url', input: { source: `S${round - 3}` } }],
      }
    }

    return `- ${part} fact [S1]\n- Another [S2, S9]`
  })
}

describe('a run of custom research', () => {
  let testDb: MemoryExtractionTestDb
  let outcomes: ResearchOutcome[]

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    outcomes = []
    testDb.sqlite.pragma('foreign_keys = OFF')

    await testDb.db.insert(schema.researchJobs).values({
      chatId: 'pub-1',
      userId: 1,
      userMessageId: 'message-1',
      provider: 'openrouter',
      level: 'quick',
      modelId: 'test/model',
      status: 'running',
      engine: 'custom',
    })
  })

  afterEach(() => {
    testDb.close()
  })

  async function createRun(input: {
    model: ReturnType<typeof createScriptedResearchModel>
    client?: ReturnType<typeof createFakeSearchClient>
    job?: CustomResearchJob
  }) {
    const { bucket, objects } = createMemoryBucket()
    const evidence = createResearchEvidenceStore('pub-1', bucket)
    const client = input.client ?? createFakeSearchClient()
    const job = input.job ?? createResearchJob()

    await evidence.writeBrief('Compare heat pumps for old houses.')

    async function step(name: string, now?: number) {
      return await runResearchStep({
        db: testDb.db,
        job,
        step: name,
        evidence,
        getModel: async () => input.model.model,
        getSearchClient: async () => client,
        finish: async (outcome) => {
          outcomes.push(outcome)
        },
        ...(now === undefined ? {} : { now: () => now }),
      })
    }

    async function runAll(): Promise<string[][]> {
      const rounds: string[][] = []

      while (rounds.length < 40) {
        const answer = parseResearchAdvanceResponse(
          JSON.stringify(await step('advance')),
        )

        if (!answer) {
          throw new Error('The Worker would refuse this answer')
        }

        if (answer.state === 'finished') {
          return rounds
        }

        rounds.push(answer.steps.map(({ name }) => name))
        await Promise.all(answer.steps.map(({ name }) => step(name)))
      }

      return rounds
    }

    return { client, evidence, job, objects, runAll, step }
  }

  async function readJob() {
    return await testDb.db.query.researchJobs.findFirst({
      where: { id: 'pub-1' },
    })
  }

  it('shows the chat to the plan and only the subject to the rest',
    async () => {
      const model = createThoroughModel(JSON.stringify({
        subject: 'Heat pumps of the brand Acme',
        ...JSON.parse(PLAN),
      }))
      const { evidence, runAll } = await createRun({ model })

      await evidence.writeChatContext('User: My pump of Acme hums at night')
      await runAll()

      const [first, ...rest] = model.requests

      expect(first!.prompt).toContain('hums at night')
      expect(rest.length).toBeGreaterThan(2)

      for (const { prompt } of rest) {
        expect(prompt).toContain('Heat pumps of the brand Acme')
        expect(prompt).not.toContain('hums at night')
      }
    })

  it('plans, researches in parallel and writes a cited report', async () => {
    const model = createThoroughModel()
    const { client, runAll } = await createRun({ model })

    expect(await runAll()).toEqual([
      ['plan'],
      ['segment-1', 'segment-2'],
      ['report'],
    ])

    const steps = await readResearchSteps(testDb.db, 'pub-1')
    const outcome = outcomes[0]!

    expect(steps.map(({ name, status }) => [name, status]).sort()).toEqual([
      ['plan', 'done'],
      ['report', 'done'],
      ['segment-1', 'done'],
      ['segment-2', 'done'],
    ])
    expect(client.queries).toHaveLength(6)
    expect(client.pages).toHaveLength(4)
    expect(outcomes).toHaveLength(1)
    expect(outcome.kind).toBe('completed')

    if (outcome.kind === 'completed') {
      expect(outcome.report.text).toContain(
        'cost less [1](https://example.com/Prices%201/1)',
      )
      expect(outcome.report.sources).toHaveLength(2)
      expect(outcome.report).toMatchObject({
        isNotesOnly: false,
        isTruncated: false,
      })
    }
  })

  it('adds up the usage of all steps on the job', async () => {
    const model = createThoroughModel()
    const { runAll } = await createRun({ model })

    await runAll()

    const steps = await readResearchSteps(testDb.db, 'pub-1')
    const report = steps.find(step => step.name === 'report')!
    const segment = steps.find(step => step.name === 'segment-1')!

    expect(report.usage).toMatchObject({ inputTokens: 1000 })
    expect(segment.usage).toMatchObject({
      searchCalls: 3,
      pageReads: 2,
      inputTokens: 6000,
      outputTokens: 600,
      hasUnknownCost: false,
    })
    expect(segment.usage!.tokenCostUsd).toBeCloseTo(6 * 0.0015)
    expect(segment.usage!.searchCostUsd).toBeCloseTo(3 * 0.007 + 2 * 0.001)
    expect(segment.trace).toContainEqual({ kind: 'search', text: 'Prices 1' })
    expect((await readJob())!.progress).toMatchObject({
      phase: 'writing',
      searchCalls: 6,
      pageReads: 4,
      segmentsDone: 2,
    })
  })

  it('spends nothing when a step is asked for again', async () => {
    const model = createThoroughModel()
    const { client, runAll, step } = await createRun({ model })

    await runAll()

    const requests = model.requests.length

    for (const name of ['plan', 'segment-1', 'report']) {
      expect(await step(name)).toEqual({ state: 'skipped' })
    }

    expect(model.requests).toHaveLength(requests)
    expect(client.queries).toHaveLength(6)
  })

  it('gives the same answer to a repeated advance', async () => {
    const { step } = await createRun({ model: createThoroughModel() })
    const now = Date.now()

    expect(await step('advance', now)).toEqual(await step('advance', now))
  })

  it('gives up a step that lost its connection and goes on', async () => {
    const { runAll } = await createRun({ model: createThoroughModel() })

    await testDb.db.insert(schema.researchSteps).values({
      jobId: 'pub-1',
      name: 'segment-1',
      status: 'running',
    })

    expect(await runAll()).toEqual([['plan'], ['segment-2'], ['report']])
    expect(outcomes[0]!.kind).toBe('completed')
  })

  it('tries the report twice, then delivers the notes', async () => {
    const model = createScriptedResearchModel((request) => {
      return isWriting(request)
        ? { text: 'Cut', finishReason: 'length' }
        : isPlanning(request) ? PLAN : `- ${getPartName(request)} [S1]`
    })
    const { runAll } = await createRun({ model })

    expect((await runAll()).at(-1)).toEqual(['report-2'])
    expect(outcomes[0]).toMatchObject({
      kind: 'completed',
      report: { isNotesOnly: true },
    })
  })

  it('fails with the error of the provider when the plan fails', async () => {
    const model = createScriptedResearchModel(() => {
      return {
        error: Object.assign(new Error('Incorrect API key provided'), {
          statusCode: 401,
        }),
      }
    })
    const { runAll } = await createRun({ model })

    expect(await runAll()).toEqual([['plan']])
    expect(outcomes[0]).toMatchObject({
      kind: 'failed',
      error: { code: 'provider-auth' },
    })

    const [plan] = await readResearchSteps(testDb.db, 'pub-1')

    expect(plan!.usage).toMatchObject({ hasUnknownCost: false })
  })

  it('stops a step after the run was canceled', async () => {
    const model = createScriptedResearchModel((request) => {
      return isPlanning(request)
        ? PLAN
        : {
          calls: [{
            name: 'web_search_exa',
            input: { query: `again ${Math.random()}` },
          }],
        }
    })
    const { step } = await createRun({ model })

    await step('plan')
    await testDb.db.update(schema.researchJobs).set({ status: 'cancelled' })

    const before = model.requests.length

    await step('segment-1')

    expect(model.requests.length - before).toBeLessThanOrEqual(2)
  })

  it.each([
    ['plan', 'You plan web research'],
    ['segment-1', 'Part: Prices'],
    ['report', 'You write the final report'],
  ])('leaves nothing behind when %s ends after a cancel', async (
    name,
    marker,
  ) => {
    let isLastRequest = false
    const model = createScriptedResearchModel((request) => {
      if (isLastRequest && request.prompt.includes(marker)) {
        testDb.sqlite.exec('UPDATE research_jobs SET status = \'cancelled\'')
        objects.clear()
      }

      return isPlanning(request)
        ? PLAN
        : isWriting(request) ? REPORT : '- A fact [S1]'
    })
    const { objects, step } = await createRun({ model })

    for (const earlier of ['plan', 'segment-1', 'report']) {
      isLastRequest = earlier === name

      const result = await step(earlier)

      if (isLastRequest) {
        expect(result).toEqual({ state: 'skipped' })

        break
      }

      expect(result).toEqual({ state: 'done' })
    }

    expect([...objects.keys()]).toEqual([])
  })

  it('does not pay for a second report over the cost cap', async () => {
    const model = createScriptedResearchModel((request) => {
      return isWriting(request)
        ? { text: 'Cut', finishReason: 'length' }
        : isPlanning(request) ? PLAN : `- ${getPartName(request)} [S1]`
    })
    const { runAll } = await createRun({
      model,
      job: createResearchJob({ costCapUsd: 0.095 }),
    })

    expect((await runAll()).at(-1)).toEqual(['report'])
    expect(outcomes[0]).toMatchObject({
      kind: 'completed',
      report: { isNotesOnly: true },
    })
  })

  it('goes straight to the report when the user asks for it', async () => {
    const model = createThoroughModel()
    const { evidence, objects, step } = await createRun({
      model,
      job: createResearchJob({ stopRequested: true }),
    })

    await evidence.writePlan(JSON.parse(PLAN))
    await step('plan')
    await step('segment-1')

    expect(await step('advance')).toMatchObject({
      state: 'run',
      steps: [{ name: 'report' }],
    })
    expect(objects.size).toBeGreaterThan(0)

    await evidence.clear()

    expect(objects.size).toBe(0)
  })

  it('refuses a step name that is not part of a run', async () => {
    const { step } = await createRun({ model: createThoroughModel() })

    await expect(step('segment-0')).rejects.toThrow('Unknown research step.')
    await expect(step('drop')).rejects.toThrow('Unknown research step.')
  })
})
