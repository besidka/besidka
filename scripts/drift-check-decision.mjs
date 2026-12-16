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
 * With `--drafts` it decides instead on the new-model draft entries
 * (scripts/propose-new-family-drafts.mjs, BES-623), which run after the
 * successor commit: whether the drafts are kept or dropped, whether a
 * refresh PR opens, and whether it opens as a draft PR.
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

/**
 * Decides what happens to the new-family draft entries
 * (scripts/propose-new-family-drafts.mjs), which run after the decision
 * above. Drafts are kept only when the script, the refetch and the
 * validation all passed. A kept draft opens the refresh PR even when
 * nothing else changed, and turns it into a draft PR, so no draft is
 * curated before a human reviews it.
 *
 * @param {object} input
 * @param {string} input.changed "true" when the refresh PR opens anyway
 * @param {string} input.snapshotFailed "true" when the refreshed snapshot
 *   failed the catalog checks
 * @param {string} input.draftScriptExit exit code of the draft script
 * @param {string} input.draftCount number of drafted entries
 * @param {string} input.draftFetchExit exit code of the models:fetch that
 *   added the drafts to the snapshot
 * @param {string} input.draftValidateExit exit code of the validation with
 *   the drafts on disk
 */
export function decideDraftEntries({
  changed,
  snapshotFailed,
  draftScriptExit,
  draftCount,
  draftFetchExit,
  draftValidateExit,
}) {
  const scriptFailed = draftScriptExit !== '' && !passed(draftScriptExit)
  const drafted = Number(draftCount || '0') > 0
  const draftsKept = drafted
    && passed(draftFetchExit)
    && passed(draftValidateExit)
  const draftsDropped = scriptFailed || (drafted && !draftsKept)

  let draftDropReason = ''

  if (scriptFailed) {
    draftDropReason = 'script'
  } else if (draftsDropped) {
    draftDropReason = passed(draftFetchExit) ? 'validation' : 'fetch'
  }

  return {
    draftsKept,
    draftsDropped,
    draftDropReason,
    openPr: changed === 'true' || draftsKept,
    draftPr: snapshotFailed === 'true' || draftsKept,
  }
}

function mainDrafts() {
  const decision = decideDraftEntries({
    changed: process.env.CHANGED ?? '',
    snapshotFailed: process.env.SNAPSHOT_FAILED ?? '',
    draftScriptExit: process.env.DRAFT_SCRIPT_EXIT ?? '',
    draftCount: process.env.DRAFT_COUNT ?? '',
    draftFetchExit: process.env.DRAFT_FETCH_EXIT ?? '',
    draftValidateExit: process.env.DRAFT_VALIDATE_EXIT ?? '',
  })

  writeLines([
    `drafts_kept=${decision.draftsKept}`,
    `drafts_dropped=${decision.draftsDropped}`,
    `draft_drop_reason=${decision.draftDropReason}`,
    `open_pr=${decision.openPr}`,
    `draft_pr=${decision.draftPr}`,
  ])
}

function writeLines(lines) {
  console.log(lines.join('\n'))

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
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

  writeLines(lines)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv.includes('--drafts')) {
    mainDrafts()
  } else {
    main()
  }
}
