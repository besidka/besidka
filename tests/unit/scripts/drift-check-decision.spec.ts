import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import {
  decideDraftEntries,
  decideDriftCheck,
} from '../../../scripts/drift-check-decision.mjs'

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

describe('decideDraftEntries', () => {
  const noDrafts = {
    changed: 'false',
    snapshotFailed: 'false',
    draftScriptExit: '0',
    draftCount: '0',
    draftFetchExit: '',
    draftValidateExit: '',
  }

  it('does nothing when nothing was drafted', () => {
    expect(decideDraftEntries(noDrafts)).toEqual({
      draftsKept: false,
      draftsDropped: false,
      draftDropReason: '',
      openPr: false,
      draftPr: false,
    })
  })

  it('keeps passing drafts and opens a draft PR for them', () => {
    expect(decideDraftEntries({
      ...noDrafts,
      draftCount: '2',
      draftFetchExit: '0',
      draftValidateExit: '0',
    })).toEqual({
      draftsKept: true,
      draftsDropped: false,
      draftDropReason: '',
      openPr: true,
      draftPr: true,
    })
  })

  it('drops drafts that fail validation without opening a PR', () => {
    expect(decideDraftEntries({
      ...noDrafts,
      draftCount: '1',
      draftFetchExit: '0',
      draftValidateExit: '1',
    })).toEqual({
      draftsKept: false,
      draftsDropped: true,
      draftDropReason: 'validation',
      openPr: false,
      draftPr: false,
    })
  })

  it('drops drafts whose fetch failed, treating a skipped validation as '
    + 'failed', () => {
    expect(decideDraftEntries({
      ...noDrafts,
      changed: 'true',
      draftCount: '1',
      draftFetchExit: '1',
    })).toMatchObject({
      draftsKept: false,
      draftsDropped: true,
      draftDropReason: 'fetch',
      openPr: true,
      draftPr: false,
    })
  })

  it('reports a failed draft script as dropped', () => {
    expect(decideDraftEntries({
      ...noDrafts,
      draftScriptExit: '1',
      draftCount: '',
    })).toMatchObject({
      draftsKept: false,
      draftsDropped: true,
      draftDropReason: 'script',
    })
  })

  it('keeps a failing snapshot PR a draft when the draft step was '
    + 'skipped', () => {
    expect(decideDraftEntries({
      changed: 'true',
      snapshotFailed: 'true',
      draftScriptExit: '',
      draftCount: '',
      draftFetchExit: '',
      draftValidateExit: '',
    })).toEqual({
      draftsKept: false,
      draftsDropped: false,
      draftDropReason: '',
      openPr: true,
      draftPr: true,
    })
  })
})

describe('models-drift-check workflow wiring', () => {
  const fetchFailureStepName = 'Raise the drift-check failure alert'
  const workflowFailureStepName = 'Raise the workflow failure alert'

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

  it('validates new-model drafts apart and drops them on failure', () => {
    const drafts = stepNamed('Draft entries for new models')
    const fetchDrafts = stepNamed('Refresh snapshot for draft entries')
    const validateDrafts = stepNamed('Validate catalog with draft entries')
    const decision = stepNamed('Decide on draft entries')
    const drop = stepNamed('Drop draft entries')
    const commit = stepNamed('Commit draft entries')
    const stepNames = steps.map(step => step.name)

    expect(drafts.if).toContain(
      'steps.validation.outputs.snapshot_failed != \'true\'',
    )
    expect(drafts.run).toContain('node scripts/propose-new-family-drafts.mjs')
    expect(drafts.run).toContain('exit 0')
    expect(fetchDrafts.run).toContain('models-fetch-drafts.log')
    expect(fetchDrafts.env?.DRAFT_IDS)
      .toBe('${{ steps.drafts.outputs.draft_ids }}')
    expect(validateDrafts.run).toContain('drafts-validate.log')
    expect(decision.run)
      .toBe('node scripts/drift-check-decision.mjs --drafts')
    expect(drop.if)
      .toBe('steps.drafts-decision.outputs.drafts_dropped == \'true\'')
    expect(drop.run).toContain('git reset --hard HEAD')
    expect(commit.if)
      .toBe('steps.drafts-decision.outputs.drafts_kept == \'true\'')
    expect(stepNames.indexOf('Draft entries for new models'))
      .toBeGreaterThan(stepNames.indexOf('Commit proposed curation'))
    expect(stepNames.indexOf('Commit draft entries'))
      .toBeLessThan(stepNames.indexOf('Open pull request'))
  })

  it('opens the refresh PR as a draft while it carries new-model drafts',
    () => {
      const openPr = stepNamed('Open pull request') as WorkflowStep & {
        with?: Record<string, string>
      }
      const markReady = stepNamed('Mark refresh PR ready for review')

      expect(openPr.if)
        .toBe('steps.drafts-decision.outputs.open_pr == \'true\'')
      expect(openPr.with?.draft).toBe(
        '${{ steps.drafts-decision.outputs.draft_pr == \'true\' '
        + '&& \'always-true\' || \'false\' }}',
      )
      expect(markReady.if)
        .toContain('steps.drafts-decision.outputs.draft_pr != \'true\'')
      expect(stepNamed('Build pull request body').run)
        .toContain('## New model drafts')
    })

  it('keeps the first fetch log apart from the proposal fetch log', () => {
    expect(workflow).toContain('models-fetch-proposed.log')
    expect(workflow).not.toMatch(/set -o pipefail\n\s+pnpm run models:fetch/)
  })

  it('reports a setup failure through the catch-all alert step', () => {
    const catchAll = stepNamed(workflowFailureStepName)

    expect(catchAll.if).toBe(
      'failure() && (steps.fetch.outputs.exit_code == \'0\' '
      + '|| steps.fetch.outputs.exit_code == \'\')',
    )
    expect(catchAll.env?.EXIT_CODE).toBe('${{ steps.fetch.outputs.exit_code }}')
    expect(catchAll.run).toContain('if [ -z "$EXIT_CODE" ]')
    expect(catchAll.run).toContain('failed before \\`models:fetch\\` ran')
  })

  it('leaves exit 1 and 3 to the fetch-failure alert step only', () => {
    const fetchFailure = stepNamed(fetchFailureStepName)
    const catchAll = stepNamed(workflowFailureStepName)

    expect(fetchFailure.if).toContain('steps.fetch.outputs.exit_code != \'0\'')
    expect(fetchFailure.if).toContain('steps.fetch.outputs.exit_code != \'\'')
    expect(catchAll.if).not.toContain('!=')
  })

  it('raises both failures as one High Linear alert', () => {
    for (const name of [fetchFailureStepName, workflowFailureStepName]) {
      const step = stepNamed(name)

      expect(step.env?.LINEAR_API_KEY).toBe('${{ secrets.LINEAR_API_KEY }}')
      expect(step.run).toContain('node scripts/linear-alert.mjs')
      expect(step.run).toContain('--title "models.dev drift check failed"')
      expect(step.run).toContain('--body-file "$BODY_FILE"')
      expect(step.run).toContain('--priority 2')
      expect(step.run).not.toContain('gh issue')
      expect(step.run).not.toContain('--assignee')
      expect(step.env).not.toHaveProperty('GH_TOKEN')
    }
  })

  it('keeps both alert bodies the same while the cause is unchanged', () => {
    for (const name of [fetchFailureStepName, workflowFailureStepName]) {
      const run = stepNamed(name).run

      expect(run).not.toMatch(/RUN_URL|GITHUB_RUN_ID|models-fetch\.log/)
      expect(run).not.toContain('sha256sum')
      expect(run).not.toContain('missing-ids-fingerprint')
    }
  })

  it('lists the missing ids and the refresh PR in the exit 3 body', () => {
    const run = stepNamed(fetchFailureStepName).run

    expect(run).toContain('if [ "$EXIT_CODE" == "3" ]')
    expect(run).toContain('Refresh PR: $PR_URL')
    expect(run).toContain('cat "$RUNNER_TEMP/missing-models.md"')
  })

  it('closes the alert only after a clean fetch and a successful job', () => {
    const resolve = stepNamed('Close the drift-check failure alert')

    expect(steps.at(-1)).toBe(resolve)
    expect(resolve.if).toBe(
      'success() && steps.fetch.outputs.exit_code == \'0\'',
    )
    expect(resolve.env?.LINEAR_API_KEY).toBe('${{ secrets.LINEAR_API_KEY }}')
    expect(resolve.run).toContain('node scripts/linear-alert.mjs')
    expect(resolve.run).toContain('--title "models.dev drift check failed"')
    expect(resolve.run).toContain('--resolve')
    expect(resolve.run).not.toContain('--priority')
  })

  it('keeps the run red even when the Linear alert step fails', () => {
    const failJob = stepNamed('Fail job when models:fetch failed')

    expect(failJob.if).toBe(
      '!cancelled() && steps.fetch.outputs.exit_code != \'0\' '
      + '&& steps.fetch.outputs.exit_code != \'\'',
    )
  })

  it('keeps the unreviewed models issue as a GitHub issue', () => {
    const unreviewed = stepNamed(
      'Open, update or close the unreviewed models issue',
    )

    expect(unreviewed.run).toContain('<!-- models-drift-check-unreviewed -->')
    expect(unreviewed.run).toContain(
      'TITLE=\'models.dev lists new models to review\'',
    )
    expect(unreviewed.run).toContain('gh issue create')
    expect(unreviewed.run).toContain('--assignee "$ALERT_ASSIGNEE"')
    expect(workflow).toContain('issues: write')
  })

  it('opens no GitHub issue for the two alert paths', () => {
    const alertSteps = [
      stepNamed(fetchFailureStepName),
      stepNamed(workflowFailureStepName),
    ]

    for (const step of alertSteps) {
      expect(step.run).not.toContain('gh label create')
      expect(step.run).not.toContain('gh issue')
    }
    expect(workflow.match(/gh issue create/g)).toHaveLength(1)
  })

  it('alerts on a crashed draft script or refetch and never fails the run', () => {
    const step = stepNamed('Raise or close the draft entries alert')
    const names = steps.map(candidate => candidate.name)

    expect(step.if).toContain('!cancelled()')
    expect((step as { 'continue-on-error'?: boolean })['continue-on-error'])
      .toBe(true)
    expect(step.env?.DROP_REASON)
      .toBe('${{ steps.drafts-decision.outputs.draft_drop_reason }}')
    expect(step.run).toContain('"$DROP_REASON" == "script"')
    expect(step.run).toContain('"$DROP_REASON" == "fetch"')
    expect(step.run).toContain('--priority 3')
    expect(step.run).toContain('--resolve')
    expect(step.run).not.toContain('exit 1')
    expect(names.indexOf('Raise or close the draft entries alert'))
      .toBeGreaterThan(names.indexOf('Decide on draft entries'))
  })

  it('sends draft PR reviewers to their own branch, not the bot PR', () => {
    const body = stepNamed('Build pull request body').run ?? ''

    expect(body).toContain('git switch -c feat/BES-<n>-<model> FETCH_HEAD')
    expect(body).toContain('no CI and no preview')
    expect(body).not.toContain('test a send on the PR preview')
  })
})
