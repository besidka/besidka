import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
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
    expect(DISPATCH_AFTER_HOURS).toBe(120)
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

  it('treats exactly 120 hours as still on schedule', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(120),
      lastSuccessAt: hoursBefore(120),
      now,
    })

    expect(decision.dispatch).toBe(false)
    expect(decision.resolved).toBe(true)
  })

  it('dispatches a run once a scheduled run was skipped', () => {
    const decision = decideDriftWatchdog({
      lastRunAt: hoursBefore(120.5),
      lastSuccessAt: hoursBefore(120.5),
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

  it('does not resolve while the last success is older than 120 hours', () => {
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
            LAST_RUN_AT: hoursBefore(130),
            LAST_SUCCESS_AT: hoursBefore(250),
            NOW: now,
          },
        },
      )

      expect(result.status).toBe(0)
      expect(readFileSync(outputFile, 'utf8')).toBe([
        'age_hours=130',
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
  const alertStepName = 'Raise the not-running Linear alert'
  const resolveStepName
    = 'Close the not-running Linear alert once the check succeeded again'

  it('runs daily with the least privileges it needs', () => {
    expect(workflow).toContain('cron: \'40 7 * * *\'')
    expect(workflow).toContain('workflow_dispatch:')
    expect(workflow).toContain('actions: write')
    expect(workflow).toContain('contents: read')
    expect(workflow).toContain('issues: write')
    expect(workflow).not.toContain('ALERT_ASSIGNEE')
    expect(workflow).not.toContain('secrets.GITHUB_TOKEN')
  })

  it('decides through the script and acts on its outputs', () => {
    expect(workflow).toContain('node scripts/drift-watchdog-decision.mjs')
    expect(workflow).toContain('steps.decision.outputs.dispatch')
    expect(workflow).toContain('steps.decision.outputs.alert')
    expect(workflow).toContain('steps.decision.outputs.resolved')
    expect(workflow).toContain('gh workflow run "$WATCHED_WORKFLOW"')
  })

  it('watches the models and voice drift checks', () => {
    const matrix = (parse(workflow) as {
      jobs: { watch: { strategy: { matrix: { workflow: string[] } } } }
    }).jobs.watch.strategy.matrix.workflow

    expect(matrix).toEqual([
      'models-drift-check.yml',
      'voice-models-drift-check.yml',
    ])
    expect(workflow).toContain('--workflow "$WATCHED_WORKFLOW"')
  })

  it('lets every watched workflow be started by hand', () => {
    for (const watched of [
      'models-drift-check.yml',
      'voice-models-drift-check.yml',
    ]) {
      const watchedWorkflow = readFileSync(
        join(repositoryRoot, '.github/workflows', watched),
        'utf8',
      )

      expect(watchedWorkflow).toMatch(/^ {2}workflow_dispatch:/m)
    }
  })

  it('measures runs from their last start, falling back to createdAt', () => {
    const run = stepNamed('Find the newest completed and successful runs').run

    expect(run).toContain(
      '--json startedAt,createdAt,status,conclusion,event',
    )
    expect(run).toContain('(.startedAt // .createdAt)')
    expect(run).toContain('select(.conclusion == "success")')
    expect(run).toContain('last_run_at=')
    expect(run).toContain('last_success_at=')
  })

  it('ignores pull request runs of a watched workflow', () => {
    const run = stepNamed('Find the newest completed and successful runs').run
    const eventFilter
      = 'select(.event == "schedule" or .event == "workflow_dispatch")'

    expect((run ?? '').split(eventFilter)).toHaveLength(3)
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
    const alert = stepNamed(alertStepName)

    expect(dispatch.id).toBe('dispatch')
    expect(dispatch['continue-on-error']).toBe(true)
    expect(alert.if).toBe(
      'steps.decision.outputs.alert == \'true\' '
      + '|| steps.dispatch.outcome == \'failure\'',
    )
    expect(alert.env?.DISPATCH_OUTCOME).toBe('${{ steps.dispatch.outcome }}')
  })

  it('says in the alert that the dispatch itself failed', () => {
    const run = stepNamed(alertStepName).run

    expect(run).toContain('if [ "$DISPATCH_OUTCOME" == "failure" ]')
    expect(run).toContain('The dispatch itself failed')
  })

  it('raises an Urgent Linear alert, not a GitHub issue', () => {
    const alert = stepNamed(alertStepName)

    expect(alert.env?.LINEAR_API_KEY).toBe('${{ secrets.LINEAR_API_KEY }}')
    expect(alert.run).toContain('node scripts/linear-alert.mjs')
    expect(alert.run).toContain(
      '--title "${WATCHED_WORKFLOW} has had no successful run for 8 days"',
    )
    expect(alert.run).toContain('--body-file "$BODY_FILE"')
    expect(alert.run).toContain('--priority 1')
    expect(alert.run).not.toContain('gh issue')
  })

  it('opens a GitHub issue only when the Linear alert fails', () => {
    const alert = stepNamed(alertStepName)
    const fallback = stepNamed(
      'Open a GitHub issue when Linear cannot be reached',
    )

    expect(alert.id).toBe('linear-alert')
    expect(alert['continue-on-error']).toBeUndefined()
    expect(fallback.if).toBe(
      'failure() && steps.linear-alert.outcome == \'failure\'',
    )
    expect(fallback.env).toBeUndefined()
    expect(fallback.run).toContain('gh issue list --app github-actions ')
  })

  it.each([
    { openIssues: [], creates: true },
    { openIssues: [{ number: 1, title: 'Another issue' }], creates: true },
    {
      openIssues: [{
        number: 7,
        title: 'Linear alert failed for models-drift-check.yml',
      }],
      creates: false,
    },
  ])('keeps one open fallback issue: $openIssues', (scenario) => {
    const directory = mkdtempSync(join(tmpdir(), 'watchdog-fallback-'))

    try {
      const calls = join(directory, 'calls.txt')

      writeFileSync(join(directory, 'watchdog-alert-body.md'), 'No runs.\n')
      writeFileSync(join(directory, 'gh'), [
        '#!/bin/bash',
        'if [ "$2" == "list" ]; then echo "$OPEN_ISSUES"; exit 0; fi',
        'echo "$@" >> "$CALLS"',
        'cat "${@: -1}" >> "$CALLS"',
      ].join('\n'), { mode: 0o755 })

      const fallback = stepNamed(
        'Open a GitHub issue when Linear cannot be reached',
      )
      const result = spawnSync('bash', ['-eo', 'pipefail', '-c', fallback.run!], {
        encoding: 'utf8',
        env: {
          PATH: `${directory}:${process.env.PATH}`,
          RUNNER_TEMP: directory,
          WATCHED_WORKFLOW: 'models-drift-check.yml',
          OPEN_ISSUES: JSON.stringify(scenario.openIssues),
          CALLS: calls,
        },
      })

      expect(result.stderr).toBe('')
      expect(result.status).toBe(0)
      expect(existsSync(calls)).toBe(scenario.creates)

      if (scenario.creates) {
        const created = readFileSync(calls, 'utf8')

        expect(created).toContain(
          'issue create --title Linear alert failed for models-drift-check.yml',
        )
        expect(created).toContain('`LINEAR_API_KEY`')
        expect(created).toContain('No runs.')
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps the alert body the same from day to day', () => {
    const alert = stepNamed(alertStepName)

    expect(alert.env).not.toHaveProperty('AGE_HOURS')
    expect(alert.env).not.toHaveProperty('SUCCESS_AGE_HOURS')
    expect(alert.run).not.toMatch(/hours ago|AGE_HOURS|RUN_URL|GITHUB_RUN_ID/)
  })

  it('closes the alert under the same title once the check succeeded', () => {
    const resolve = stepNamed(resolveStepName)

    expect(resolve.if).toBe('steps.decision.outputs.resolved == \'true\'')
    expect(resolve.env?.LINEAR_API_KEY).toBe('${{ secrets.LINEAR_API_KEY }}')
    expect(resolve.run).toContain('node scripts/linear-alert.mjs')
    expect(resolve.run).toContain(
      '--title "${WATCHED_WORKFLOW} has had no successful run for 8 days"',
    )
    expect(resolve.run).toContain('--resolve')
    expect(resolve.run).not.toContain('--priority')
  })
})
