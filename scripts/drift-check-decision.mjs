#!/usr/bin/env node
/**
 * Decides what the weekly models.dev drift check
 * (.github/workflows/models-drift-check.yml) does after the snapshot
 * refresh, the successor proposal and the validation steps ran: whether a
 * proposal is kept or dropped, whether the refreshed snapshot failed the
 * catalog checks, whether a refresh PR opens, and whether the run fails.
 *
 * Inputs are the raw step outputs as strings. A step that did not run gives
 * an empty string. Any exit code other than "0" from a step that ran counts
 * as a failure, so a check that died before printing its code never passes.
 *
 * As a CLI it reads the inputs from environment variables and appends the
 * result to $GITHUB_OUTPUT.
 */

import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function passed(exitCode) {
  return exitCode === '0'
}

/**
 * @param {object} input
 * @param {string} input.snapshotCommitted "true" when the refreshed
 *   snapshot was committed
 * @param {string} input.proposedCount number of proposed successors
 * @param {string} input.proposedFetchExit exit code of the second
 *   models:fetch, run only when something was proposed
 * @param {string} input.proposalValidateExit exit code of the validation
 *   with the proposal on disk
 * @param {string} input.snapshotValidateExit exit code of the validation
 *   of the snapshot refresh alone
 */
export function decideDriftCheck({
  snapshotCommitted,
  proposedCount,
  proposedFetchExit,
  proposalValidateExit,
  snapshotValidateExit,
}) {
  const snapshotChanged = snapshotCommitted === 'true'
  const proposed = Number(proposedCount || '0') > 0
  const proposalKept = proposed
    && passed(proposedFetchExit)
    && passed(proposalValidateExit)
  const proposalDropped = proposed && !proposalKept
  const snapshotFailed = snapshotChanged
    && !proposalKept
    && !passed(snapshotValidateExit)
  const changed = snapshotChanged || proposalKept
  const proposalOnlyFailure = proposalDropped && !changed

  let proposalDropReason = ''

  if (proposalDropped) {
    proposalDropReason = passed(proposedFetchExit)
      ? 'validation'
      : 'fetch'
  }

  return {
    proposalKept,
    proposalDropped,
    proposalDropReason,
    snapshotFailed,
    changed,
    proposalOnlyFailure,
    failRun: snapshotFailed || proposalOnlyFailure,
  }
}

function main() {
  const decision = decideDriftCheck({
    snapshotCommitted: process.env.SNAPSHOT_COMMITTED ?? '',
    proposedCount: process.env.PROPOSED_COUNT ?? '',
    proposedFetchExit: process.env.PROPOSED_FETCH_EXIT ?? '',
    proposalValidateExit: process.env.PROPOSAL_VALIDATE_EXIT ?? '',
    snapshotValidateExit: process.env.SNAPSHOT_VALIDATE_EXIT ?? '',
  })
  const lines = [
    `proposal_kept=${decision.proposalKept}`,
    `proposal_dropped=${decision.proposalDropped}`,
    `proposal_drop_reason=${decision.proposalDropReason}`,
    `snapshot_failed=${decision.snapshotFailed}`,
    `changed=${decision.changed}`,
    `proposal_only_failure=${decision.proposalOnlyFailure}`,
    `fail_run=${decision.failRun}`,
  ]

  console.log(lines.join('\n'))

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
