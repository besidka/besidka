import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decideDriftCheck } from '../../../scripts/drift-check-decision.mjs'

const repositoryRoot = resolve(__dirname, '../../..')
const workflow = readFileSync(
  join(repositoryRoot, '.github/workflows/models-drift-check.yml'),
  'utf8',
)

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
})
