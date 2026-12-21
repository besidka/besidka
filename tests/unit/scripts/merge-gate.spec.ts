import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import {
  SCRIPTS_CHECK_PATHS,
  STATUS_CONTEXT,
  requiredWorkflows,
  resolveStatus,
  workflowState,
} from '../../../scripts/ci/merge-gate.mjs'

function readWorkflow(fileName: string) {
  return parse(readFileSync(`.github/workflows/${fileName}`, 'utf8'))
}

const success = { status: 'completed', conclusion: 'success' }
const summary = { name: 'Summary', conclusion: 'success' }

describe('requiredWorkflows', () => {
  it('needs nothing for documentation', () => {
    expect(requiredWorkflows(['docs/seo.md', 'README.md'])).toEqual([])
  })

  it('needs the build for application code', () => {
    expect(requiredWorkflows(['docs/seo.md', 'app/app.vue']))
      .toEqual(['preview-build.yml'])
  })

  it('needs the scripts check for scripts only', () => {
    expect(requiredWorkflows(['scripts/pr.mjs']))
      .toEqual(['scripts-check.yml'])
  })

  it('needs both when a script test changes', () => {
    expect(requiredWorkflows(['tests/unit/scripts/pr-ops.spec.ts']))
      .toEqual(['preview-build.yml', 'scripts-check.yml'])
  })
})

describe('workflowState', () => {
  it('waits for a missing or running workflow', () => {
    expect(workflowState('preview-build.yml', undefined)).toBe('pending')
    expect(workflowState('preview-build.yml', { status: 'in_progress' }))
      .toBe('pending')
  })

  it.each(['failure', 'cancelled', 'timed_out', 'action_required'])(
    'fails on %s',
    (conclusion) => {
      expect(workflowState('preview-build.yml', {
        status: 'completed',
        conclusion,
      })).toBe('failure')
    },
  )

  it('passes only when the last job of the workflow passed', () => {
    expect(workflowState('preview-build.yml', success, [summary]))
      .toBe('success')
    expect(workflowState('preview-build.yml', success, [
      { name: 'Reuse previous build', conclusion: 'success' },
    ])).toBe('success')
    expect(workflowState('preview-build.yml', success, [
      { name: 'Summary', conclusion: 'skipped' },
    ])).toBe('pending')
  })
})

describe('resolveStatus', () => {
  it('is green when nothing has to run', () => {
    expect(resolveStatus({}).state).toBe('success')
  })

  it('reports a failure before a pending workflow', () => {
    expect(resolveStatus({
      'preview-build.yml': 'pending',
      'scripts-check.yml': 'failure',
    })).toEqual({
      state: 'failure',
      description: 'Failed: scripts-check.yml',
    })
  })

  it('stays pending until every workflow passed', () => {
    expect(resolveStatus({
      'preview-build.yml': 'pending',
      'scripts-check.yml': 'success',
    }).state).toBe('pending')
  })
})

describe('parity with the workflows', () => {
  it('uses the path filter of scripts-check.yml', () => {
    expect(readWorkflow('scripts-check.yml').on.pull_request.paths)
      .toEqual(SCRIPTS_CHECK_PATHS)
  })

  it('names jobs that exist', () => {
    const names = ['preview-build.yml', 'scripts-check.yml']
      .flatMap((fileName) => {
        const jobs: Array<{ name: string }> = Object.values(
          readWorkflow(fileName).jobs,
        )

        return jobs.map(job => job.name)
      })

    expect(names).toEqual(expect.arrayContaining([
      'Summary',
      'Reuse previous build',
      'Lint & test scripts',
    ]))
  })

  it('follows both workflows and has no path filter', () => {
    const { on, jobs } = readWorkflow('pr-check.yml')

    expect(on.workflow_run.workflows).toEqual([
      readWorkflow('preview-build.yml').name,
      readWorkflow('scripts-check.yml').name,
    ])
    expect(Object.keys(on.pull_request)).toEqual(['types'])
    expect(jobs.attribution.name).toBe('PR check')
    expect(STATUS_CONTEXT).toBe('CI')
  })
})
