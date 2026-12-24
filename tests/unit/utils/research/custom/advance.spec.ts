import { describe, expect, it } from 'vitest'
import type { ResearchStepRow } from '~~/server/utils/research/custom/types.d'
import {
  decideNextResearchRound,
  type ResearchDecisionInput,
} from '~~/server/utils/research/custom/advance'
import { createEmptyResearchUsage } from '~~/server/utils/research/custom/budget'
import { getResearchStepTimeoutMs } from '~~/server/utils/research/custom/timing'
import { createResearchJob } from '../../../../setup/helpers/research-run'

const job = createResearchJob({ startedAt: 0 })
const minuteMs = 60_000

function createRows(
  ...rows: Array<[string, ResearchStepRow['status'], number?]>
): ResearchStepRow[] {
  return rows.map(([name, status, costUsd = 0]) => {
    return {
      name,
      status,
      sources: 5,
      trace: null,
      usage: { ...createEmptyResearchUsage(), tokenCostUsd: costUsd },
    }
  })
}

function decide(
  steps: ResearchStepRow[],
  changes: Partial<ResearchDecisionInput> = {},
) {
  return decideNextResearchRound({
    job,
    steps,
    segmentsPlanned: 4,
    writingReserveUsd: 0.1,
    now: minuteMs,
    ...changes,
  })
}

describe('decideNextResearchRound', () => {
  it('runs two segments at a time', () => {
    expect(decide(createRows(['plan', 'done']))).toMatchObject({
      phase: 'researching',
      steps: ['segment-1', 'segment-2'],
    })
    expect(decide(createRows(
      ['plan', 'done'],
      ['segment-1', 'done'],
      ['segment-2', 'failed'],
    ))).toMatchObject({ steps: ['segment-3', 'segment-4'] })
  })

  it('writes the report before the cost cap is reached', () => {
    expect(decide(createRows(
      ['plan', 'done'],
      ['segment-1', 'done', 0.85],
    ))).toMatchObject({ steps: ['report'] })
  })

  it('ends when the first two segments fail', () => {
    expect(decide(createRows(
      ['plan', 'done'],
      ['segment-1', 'failed'],
      ['segment-2', 'failed'],
    ))).toEqual({ kind: 'fail', failedStep: 'segment-1', reason: 'step' })
  })

  it('delivers the notes at the hard limit', () => {
    const rows = createRows(['plan', 'done'], ['segment-1', 'done'])

    expect(decide(rows, { now: 9 * minuteMs }))
      .toEqual({ kind: 'deliver-notes' })
    expect(decide(createRows(['plan', 'done']), { now: 9 * minuteMs }))
      .toEqual({ kind: 'fail', failedStep: null, reason: 'timeout' })
  })

  it('delivers a report that was ready at the hard limit', () => {
    expect(decide(createRows(
      ['plan', 'done'],
      ['segment-1', 'done'],
      ['report', 'done'],
    ), { now: 20 * minuteMs })).toEqual({ kind: 'deliver-report' })
  })

  it('has nothing to deliver when it is stopped before the first search',
    () => {
      const stopped = { job: { ...job, stopRequested: true } }

      expect(decide([], stopped)).toMatchObject({ reason: 'stopped' })
      expect(decide(createRows(['plan', 'done']), stopped))
        .toMatchObject({ reason: 'stopped' })
    })
})

describe('getResearchStepTimeoutMs', () => {
  it('cuts a step at the hard limit of the run', () => {
    expect(getResearchStepTimeoutMs('segment-1', job, 0)).toBe(250_000)
    expect(getResearchStepTimeoutMs('report', job, 7 * minuteMs))
      .toBe(2 * minuteMs)
    expect(getResearchStepTimeoutMs('report', job, 9 * minuteMs))
      .toBe(minuteMs)
  })
})
