import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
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

interface WorkflowStep {
  'id'?: string
  'name'?: string
  'if'?: string
  'continue-on-error'?: boolean
  'env'?: Record<string, string>
  'run'?: string
}

const steps = (parse(workflow) as {
  jobs: { watch: { steps: WorkflowStep[] } }
}).jobs.watch.steps

function stepNamed(name: string): WorkflowStep {
  const step = steps.find(candidate => candidate.name === name)

  if (!step) {
    throw new Error(`No step named ${name}`)
  }

  return step
}

function hoursBefore(hours: number) {
  return new Date(Date.parse(now) - hours * 60 * 60 * 1000).toISOString()
}

describe('decideDriftWatchdog', () => {
  it('uses 100 and 192 hour thresholds', () => {
    expect(DISPATCH_AFTER_HOURS).toBe(100)
    expect(ALERT_AFTER_HOURS).toBe(192)
  })

  it('does nothing and resolves after a recent successful run', () => {
    expect(decideDriftWatchdog({
      lastRunAt: hoursBefore(24),
      lastSuccessAt: hoursBefore(24),
      now,
    })).toEqual({
      ageHours: 24,
      successAgeHours: 24,
      dispatch: false,
      alert: false,
      resolved: true,
    })
  })

  it('treats exactly 100 hours as still on schedule', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(100),
      lastSuccessAt: hoursBefore(100),
      now,
    })

    expect(decision.dispatch).toBe(false)
    expect(decision.resolved).toBe(true)
  })

  it('dispatches a run once a scheduled run was skipped', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(100.5),
      lastSuccessAt: hoursBefore(100.5),
      now,
    })

    expect(decision.dispatch).toBe(true)
    expect(decision.alert).toBe(false)
    expect(decision.resolved).toBe(false)
  })

  it('alerts after 8 days without a successful run', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(193),
      lastSuccessAt: hoursBefore(193),
      now,
    })

    expect(decision.dispatch).toBe(true)
    expect(decision.alert).toBe(true)
    expect(decision.resolved).toBe(false)
  })

  it('does not alert at exactly 192 hours', () => {
    expect(decideDriftWatchdog({
      lastRunAt: hoursBefore(192),
      lastSuccessAt: hoursBefore(192),
      now,
    }).alert).toBe(false)
  })

  it('alerts when runs keep failing, without dispatching another', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(12),
      lastSuccessAt: hoursBefore(300),
      now,
    })

    expect(decision).toEqual({
      ageHours: 12,
      successAgeHours: 300,
      dispatch: false,
      alert: true,
      resolved: false,
    })
  })

  it('does not resolve while the last success is older than 100 hours', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(2),
      lastSuccessAt: hoursBefore(150),
      now,
    })

    expect(decision.dispatch).toBe(false)
    expect(decision.alert).toBe(false)
    expect(decision.resolved).toBe(false)
  })

  it('resolves once a run succeeds again after failures', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(1),
      lastSuccessAt: hoursBefore(1),
      now,
    })

    expect(decision.alert).toBe(false)
    expect(decision.resolved).toBe(true)
  })

  it('alerts but does not dispatch when only failures were ever seen', () => {
    expect(decideDriftWatchdog({
      lastRunAt: hoursBefore(10),
      lastSuccessAt: '',
      now,
    })).toEqual({
      ageHours: 10,
      successAgeHours: null,
      dispatch: false,
      alert: true,
      resolved: false,
    })
  })

  it('rounds ages to one decimal', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(24.04),
      lastSuccessAt: hoursBefore(48.26),
      now,
    })

    expect(decision.ageHours).toBe(24)
    expect(decision.successAgeHours).toBe(48.3)
  })

  it.each(['', undefined, 'not a date'])(
    'dispatches and alerts when there is no run at all (%j)',
    (missing) => {
      expect(decideDriftWatchdog({
        lastRunAt: missing,
        lastSuccessAt: missing,
        now,
      })).toEqual({
        ageHours: null,
        successAgeHours: null,
        dispatch: true,
        alert: true,
        resolved: false,
      })
    },
  )

  it('dispatches and alerts when the current time is unreadable', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(1),
      lastSuccessAt: hoursBefore(1),
      now: 'not a date',
    })

    expect(decision.dispatch).toBe(true)
    expect(decision.alert).toBe(true)
    expect(decision.resolved).toBe(false)
  })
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
            LAST_SUCCESS_AT: hoursBefore(250),
            NOW: now,
          },
        },
      )

      expect(result.status).toBe(0)
      expect(readFileSync(outputFile, 'utf8')).toBe([
        'age_hours=120',
        'success_age_hours=250',
        'dispatch=true',
        'alert=true',
        'resolved=false',
        '',
      ].join('\n'))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('reports unknown ages when no run was found', () => {
    const directory = mkdtempSync(join(tmpdir(), 'drift-watchdog-'))
    const outputFile = join(directory, 'output')

    try {
      spawnSync(
        process.execPath,
        [join(repositoryRoot, 'scripts/drift-watchdog-decision.mjs')],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_OUTPUT: outputFile,
            LAST_RUN_AT: '',
            LAST_SUCCESS_AT: '',
            NOW: now,
          },
        },
      )

      expect(readFileSync(outputFile, 'utf8')).toContain(
        'age_hours=unknown\nsuccess_age_hours=unknown\n',
      )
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

  it('measures runs from their last start, falling back to createdAt', () => {
    const run = stepNamed('Find the newest completed and successful runs').run

    expect(run).toContain('--json startedAt,createdAt,status,conclusion')
    expect(run).toContain('(.startedAt // .createdAt)')
    expect(run).toContain('select(.conclusion == "success")')
    expect(run).toContain('last_run_at=')
    expect(run).toContain('last_success_at=')
  })

  it('feeds both times to the decision script', () => {
    const decision = stepNamed('Decide what to do')

    expect(decision.env).toMatchObject({
      LAST_RUN_AT: '${{ steps.last-run.outputs.last_run_at }}',
      LAST_SUCCESS_AT: '${{ steps.last-run.outputs.last_success_at }}',
    })
  })

  it('lets the dispatch fail without skipping the alert', () => {
    const dispatch = stepNamed('Run the watched workflow now')
    const alert = stepNamed('Open or update the not-running issue')

    expect(dispatch.id).toBe('dispatch')
    expect(dispatch['continue-on-error']).toBe(true)
    expect(alert.if).toBe(
      'steps.decision.outputs.alert == \'true\' '
      + '|| steps.dispatch.outcome == \'failure\'',
    )
    expect(alert.env?.DISPATCH_OUTCOME).toBe('${{ steps.dispatch.outcome }}')
  })

  it('says in the issue that the dispatch itself failed', () => {
    const run = stepNamed('Open or update the not-running issue').run

    expect(run).toContain('if [ "$DISPATCH_OUTCOME" == "failure" ]')
    expect(run).toContain('The dispatch itself failed')
    expect(run).toContain('gh issue comment "$EXISTING" --body-file "$DETAILS_FILE"')
    expect(run).toContain('cat "$DETAILS_FILE"')
  })

  it('titles the issue by successful runs and finds it by the marker', () => {
    const run = stepNamed('Open or update the not-running issue').run
    const closeRun = stepNamed(
      'Close the not-running issue once the check succeeded again',
    ).run

    expect(run).toContain('has had no successful run for 8 days')
    expect(run).toContain('"\\"has had no successful run\\" in:title"')
    expect(run).toContain('contains(\\"$MARKER\\")')
    expect(closeRun).toContain('"\\"has had no successful run\\" in:title"')
    expect(closeRun).toContain('contains(\\"$MARKER\\")')
  })

  it('links open issues of the drift check itself', () => {
    const run = stepNamed('Open or update the not-running issue').run

    expect(run).toContain('"$WATCHED_WORKFLOW" == "models-drift-check.yml"')
    expect(run).toContain('<!-- models-drift-check-workflow-failure -->')
    expect(run).toContain('<!-- models-drift-check -->')
  })
})
