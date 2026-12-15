import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ALERT_AFTER_HOURS,
  DISPATCH_AFTER_HOURS,
  decideDriftWatchdog,
} from '../../../scripts/drift-watchdog-decision.mjs'

const repositoryRoot = resolve(__dirname, '../../..')
const workflow = readFileSync(
  join(repositoryRoot, '.github/workflows/models-drift-watchdog.yml'),
  'utf8',
)
const now = '2026-12-15T07:40:00Z'

function hoursBefore(hours: number) {
  return new Date(Date.parse(now) - hours * 60 * 60 * 1000).toISOString()
}

describe('decideDriftWatchdog', () => {
  it('uses 100 and 192 hour thresholds', () => {
    expect(DISPATCH_AFTER_HOURS).toBe(100)
    expect(ALERT_AFTER_HOURS).toBe(192)
  })

  it('does nothing and resolves after a recent run', () => {
    expect(decideDriftWatchdog({ lastRunAt: hoursBefore(24), now })).toEqual({
      ageHours: 24,
      dispatch: false,
      alert: false,
      resolved: true,
    })
  })

  it('treats exactly 100 hours as still on schedule', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(100),
      now,
    })

    expect(decision.dispatch).toBe(false)
    expect(decision.resolved).toBe(true)
  })

  it('dispatches a run once a scheduled run was skipped', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(100.5),
      now,
    })

    expect(decision.dispatch).toBe(true)
    expect(decision.alert).toBe(false)
    expect(decision.resolved).toBe(false)
  })

  it('alerts after 8 days without a run', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(193),
      now,
    })

    expect(decision.dispatch).toBe(true)
    expect(decision.alert).toBe(true)
    expect(decision.resolved).toBe(false)
  })

  it('does not alert at exactly 192 hours', () => {
    expect(decideDriftWatchdog({ lastRunAt: hoursBefore(192), now }).alert)
      .toBe(false)
  })

  it.each(['', undefined, 'not a date'])(
    'dispatches and alerts when there is no run (%j)',
    (lastRunAt) => {
      expect(decideDriftWatchdog({ lastRunAt, now })).toEqual({
        ageHours: null,
        dispatch: true,
        alert: true,
        resolved: false,
      })
    },
  )
})

describe('scripts/drift-watchdog-decision.mjs CLI', () => {
  it('appends every output to GITHUB_OUTPUT', () => {
    const directory = mkdtempSync(join(tmpdir(), 'drift-watchdog-'))
    const outputFile = join(directory, 'output')

    try {
      const result = spawnSync(
        process.execPath,
        [join(repositoryRoot, 'scripts/drift-watchdog-decision.mjs')],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_OUTPUT: outputFile,
            LAST_RUN_AT: hoursBefore(120),
            NOW: now,
          },
        },
      )

      expect(result.status).toBe(0)
      expect(readFileSync(outputFile, 'utf8')).toBe([
        'age_hours=120',
        'dispatch=true',
        'alert=false',
        'resolved=false',
        '',
      ].join('\n'))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('models-drift-watchdog workflow wiring', () => {
  it('runs daily with the least privileges it needs', () => {
    expect(workflow).toContain('cron: \'40 7 * * *\'')
    expect(workflow).toContain('workflow_dispatch:')
    expect(workflow).toContain('actions: write')
    expect(workflow).toContain('issues: write')
    expect(workflow).toContain('contents: read')
    expect(workflow).not.toContain('secrets.GITHUB_TOKEN')
  })

  it('decides through the script and acts on its outputs', () => {
    expect(workflow).toContain('node scripts/drift-watchdog-decision.mjs')
    expect(workflow).toContain('steps.decision.outputs.dispatch')
    expect(workflow).toContain('steps.decision.outputs.alert')
    expect(workflow).toContain('steps.decision.outputs.resolved')
    expect(workflow).toContain('gh workflow run "$WATCHED_WORKFLOW"')
  })

  it('watches every workflow in the matrix, starting with the drift check', () => {
    expect(workflow).toContain('workflow:\n          - models-drift-check.yml')
    expect(workflow).toContain('--workflow "$WATCHED_WORKFLOW"')
    expect(workflow).toContain(
      'MARKER="<!-- models-drift-watchdog:${WATCHED_WORKFLOW} -->"',
    )
  })
})
