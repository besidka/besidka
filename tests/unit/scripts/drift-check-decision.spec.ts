import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { decideDriftCheck } from '../../../scripts/drift-check-decision.mjs'

const repositoryRoot = resolve(__dirname, '../../..')
const workflow = readFileSync(
  join(repositoryRoot, '.github/workflows/models-drift-check.yml'),
  'utf8',
)

interface WorkflowStep {
  name?: string
  if?: string
  env?: Record<string, string>
  run?: string
}

const steps = (parse(workflow) as {
  jobs: { 'check-drift': { steps: WorkflowStep[] } }
}).jobs['check-drift'].steps

function stepNamed(name: string): WorkflowStep {
  const step = steps.find(candidate => candidate.name === name)

  if (!step) {
    throw new Error(`No step named ${name}`)
  }

  return step
}

const noRun = {
  snapshotCommitted: 'false',
  proposedCount: '0',
  proposedFetchExit: '',
  proposalValidateExit: '',
  snapshotValidateExit: '',
}

describe('decideDriftCheck', () => {
  it('does nothing when nothing changed and nothing was proposed', () => {
    expect(decideDriftCheck(noRun)).toEqual({
      proposalKept: false,
      proposalDropped: false,
      proposalDropReason: '',
      snapshotFailed: false,
      changed: false,
      proposalOnlyFailure: false,
      failRun: false,
    })
  })

  it('opens a green PR for a snapshot refresh that passes', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      snapshotValidateExit: '0',
    })

    expect(decision.changed).toBe(true)
    expect(decision.snapshotFailed).toBe(false)
    expect(decision.failRun).toBe(false)
  })

  it('opens a draft PR and fails when the snapshot breaks the checks', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      snapshotValidateExit: '1',
    })

    expect(decision.changed).toBe(true)
    expect(decision.snapshotFailed).toBe(true)
    expect(decision.failRun).toBe(true)
  })

  it('treats a snapshot check that printed no exit code as failed', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      snapshotValidateExit: '',
    })

    expect(decision.snapshotFailed).toBe(true)
  })

  it('keeps a proposal that fetched and validated', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      proposedCount: '1',
      proposedFetchExit: '0',
      proposalValidateExit: '0',
    })

    expect(decision.proposalKept).toBe(true)
    expect(decision.proposalDropped).toBe(false)
    expect(decision.snapshotFailed).toBe(false)
    expect(decision.changed).toBe(true)
  })

  it('keeps a passing proposal even when the snapshot did not change', () => {
    const decision = decideDriftCheck({
      ...noRun,
      proposedCount: '2',
      proposedFetchExit: '0',
      proposalValidateExit: '0',
    })

    expect(decision.proposalKept).toBe(true)
    expect(decision.changed).toBe(true)
    expect(decision.failRun).toBe(false)
  })

  it('never keeps a proposal whose validation printed no exit code', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      proposedCount: '1',
      proposedFetchExit: '0',
      proposalValidateExit: '',
      snapshotValidateExit: '0',
    })

    expect(decision.proposalKept).toBe(false)
    expect(decision.proposalDropped).toBe(true)
    expect(decision.proposalDropReason).toBe('validation')
  })

  it('drops a failing proposal and still reports the snapshot', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      proposedCount: '1',
      proposedFetchExit: '0',
      proposalValidateExit: '1',
      snapshotValidateExit: '0',
    })

    expect(decision.proposalDropped).toBe(true)
    expect(decision.changed).toBe(true)
    expect(decision.proposalOnlyFailure).toBe(false)
    expect(decision.failRun).toBe(false)
  })

  it('fails the run when a dropped proposal is the only drift', () => {
    const decision = decideDriftCheck({
      ...noRun,
      proposedCount: '1',
      proposedFetchExit: '0',
      proposalValidateExit: '1',
    })

    expect(decision.changed).toBe(false)
    expect(decision.proposalOnlyFailure).toBe(true)
    expect(decision.failRun).toBe(true)
  })

  it('drops a proposal whose second fetch failed', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      proposedCount: '1',
      proposedFetchExit: '1',
      snapshotValidateExit: '0',
    })

    expect(decision.proposalDropped).toBe(true)
    expect(decision.proposalDropReason).toBe('fetch')
    expect(decision.changed).toBe(true)
    expect(decision.failRun).toBe(false)
  })

  it('drops a proposal and fails when the snapshot also breaks', () => {
    const decision = decideDriftCheck({
      ...noRun,
      snapshotCommitted: 'true',
      proposedCount: '1',
      proposedFetchExit: '0',
      proposalValidateExit: '1',
      snapshotValidateExit: '1',
    })

    expect(decision.proposalDropped).toBe(true)
    expect(decision.snapshotFailed).toBe(true)
    expect(decision.failRun).toBe(true)
  })
})

describe('scripts/drift-check-decision.mjs CLI', () => {
  it('appends every output to GITHUB_OUTPUT', () => {
    const directory = mkdtempSync(join(tmpdir(), 'drift-decision-'))
    const outputFile = join(directory, 'output')

    try {
      const result = spawnSync(
        process.execPath,
        [join(repositoryRoot, 'scripts/drift-check-decision.mjs')],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_OUTPUT: outputFile,
            SNAPSHOT_COMMITTED: 'false',
            PROPOSED_COUNT: '1',
            PROPOSED_FETCH_EXIT: '0',
            PROPOSAL_VALIDATE_EXIT: '1',
            SNAPSHOT_VALIDATE_EXIT: '',
          },
        },
      )

      expect(result.status).toBe(0)
      expect(readFileSync(outputFile, 'utf8')).toBe([
        'proposal_kept=false',
        'proposal_dropped=true',
        'proposal_drop_reason=validation',
        'snapshot_failed=false',
        'changed=false',
        'proposal_only_failure=true',
        'fail_run=true',
        '',
      ].join('\n'))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('models-drift-check workflow wiring', () => {
  it('decides through the script and acts on its outputs', () => {
    expect(workflow).toContain('run: node scripts/drift-check-decision.mjs')
    expect(workflow).toContain(
      'if: steps.validation.outputs.fail_run == \'true\'',
    )
    expect(workflow).toContain('PROPOSAL_ONLY_FAILURE: ${{ steps.validation')
  })

  it('turns an existing refresh PR into a draft when it fails', () => {
    expect(workflow).toContain('\'always-true\' || \'false\'')
    expect(workflow).toContain('gh pr ready')
  })

  it('keeps the first fetch log apart from the proposal fetch log', () => {
    expect(workflow).toContain('models-fetch-proposed.log')
    expect(workflow).not.toMatch(/set -o pipefail\n\s+pnpm run models:fetch/)
  })

  it('reports a setup failure through the catch-all issue step', () => {
    const catchAll = stepNamed('Open or update workflow failure issue')

    expect(catchAll.if).toBe(
      'failure() && (steps.fetch.outputs.exit_code == \'0\' '
      + '|| steps.fetch.outputs.exit_code == \'\')',
    )
    expect(catchAll.env?.EXIT_CODE).toBe('${{ steps.fetch.outputs.exit_code }}')
    expect(catchAll.run).toContain('if [ -z "$EXIT_CODE" ]')
    expect(catchAll.run).toContain('failed before \\`models:fetch\\` ran')
    expect(catchAll.run).toContain('Workflow run: $RUN_URL')
  })

  it('leaves exit 1 and 3 to the fetch-failure issue step only', () => {
    const fetchFailure = stepNamed('Open or update drift-check failure issue')
    const catchAll = stepNamed('Open or update workflow failure issue')

    expect(fetchFailure.if).toContain('steps.fetch.outputs.exit_code != \'0\'')
    expect(fetchFailure.if).toContain('steps.fetch.outputs.exit_code != \'\'')
    expect(catchAll.if).not.toContain('!=')
  })

  it('comments again on exit 3 only when the missing ids changed', () => {
    const run = stepNamed('Open or update drift-check failure issue').run

    expect(run).toContain('sha256sum')
    expect(run).toContain('<!-- missing-ids-fingerprint:${FINGERPRINT} -->')
    expect(run).toContain('gh issue view "$EXISTING"')
    expect(run).toContain('--json body,comments')
    expect(run).toContain(
      '[ "$EXIT_CODE" == "3" ] && [ "$LAST_FINGERPRINT" == "$FINGERPRINT" ]',
    )
  })
})
