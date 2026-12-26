#!/usr/bin/env node

/**
 * Opens, edits and merges pull requests through the "PR Ops" workflow, from
 * any machine that has `gh` (BES-645). A pull request created straight from a
 * cloud session gets a tool attribution line in its body and in its squash
 * commit; one created by the workflow does not.
 *
 * Usage:
 *   node scripts/pr.mjs open --title <title> --body-file <file>
 *                            [--branch <branch>] [--base <branch>]
 *   node scripts/pr.mjs edit <number> [--title <title>] [--body-file <file>]
 *   node scripts/pr.mjs attach <number> <file>...
 *   node scripts/pr.mjs merge <number> --sha <reviewed head commit>
 *                            [--owner-approved]
 *   node scripts/pr.mjs delete-branch <branch> --sha <its last commit>
 *
 * `attach` appends the files to the body in the order given, with alt text
 * made from the file name (`02-model-picker-dark.png` reads "model picker
 * dark"). The files travel through the preview R2 bucket and are deleted from
 * it afterwards, so it needs `CLOUDFLARE_ACCOUNT_ID` and
 * `CLOUDFLARE_API_TOKEN` (a cloud session has both).
 *
 * `--owner-approved` is for a migration, the text of a legal page, a legal
 * notice or the consent version, and only after the owner approved that change
 * in chat.
 *
 * `delete-branch` is for the branch of dropped work. A merge deletes its own
 * branch. Keep the printed commit: it restores the branch.
 *
 * The command waits for the workflow and exits with code 1 and the reason when
 * the operation is refused.
 */

/* eslint-disable no-console */

import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const REPOSITORY = 'besidka/besidka'
const WORKFLOW = 'pr-ops.yml'
const OPERATIONS = ['open', 'edit', 'attach', 'merge', 'delete-branch']
const MEDIA_BUCKET = 'besidka-preview'
const API_VERSION = '2022-11-28'
const POLL_INTERVAL_MS = 5_000
const TIMEOUT_MS = 10 * 60_000

export function mediaKey(number, batch, index, file) {
  const name = basename(file).toLowerCase().replace(/[^a-z0-9.]+/g, '-')
  const position = String(index + 1).padStart(2, '0')

  return `pr-media/${number}/${batch}/${position}-${name.replace(/^\d+-/, '')}`
}

export function buildInputs(operation, values, positionals, currentBranch) {
  const body = values['body-file']
    ? readFileSync(values['body-file'], 'utf8')
    : undefined
  const isBranchOperation = ['open', 'delete-branch'].includes(operation)
  const inputs = {
    operation,
    'number': isBranchOperation ? undefined : positionals[0],
    'branch': operation === 'open'
      ? values.branch ?? currentBranch
      : operation === 'delete-branch' ? positionals[0] : undefined,
    'base': operation === 'open' ? values.base ?? 'main' : undefined,
    'title': values.title,
    body,
    'head-sha': values.sha,
    'owner-approved': values['owner-approved'] ? 'true' : undefined,
  }

  if (operation === 'open' && (!values.title || !body)) {
    throw new Error('open needs --title and --body-file')
  }

  if (!isBranchOperation && !/^[1-9]\d*$/.test(inputs.number ?? '')) {
    throw new Error(`${operation} needs a pull request number`)
  }

  if (operation === 'merge' && !/^[0-9a-f]{40}$/.test(values.sha ?? '')) {
    throw new Error('merge needs --sha with the full reviewed head commit')
  }

  if (
    operation === 'delete-branch'
    && (!inputs.branch || !/^[0-9a-f]{40}$/.test(values.sha ?? ''))
  ) {
    throw new Error('delete-branch needs a branch and --sha with its commit')
  }

  return Object.fromEntries(
    Object.entries(inputs).filter(([, value]) => value !== undefined),
  )
}

export function ghApi(args, input) {
  const output = execFileSync('gh', ['api', ...args], {
    encoding: 'utf8',
    input,
  })

  return output ? JSON.parse(output) : null
}

function uploadMedia(number, batch, files) {
  const {
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: token,
  } = process.env

  if (!account || !token) {
    throw new Error(
      'attach needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN',
    )
  }

  for (const [index, file] of files.entries()) {
    if (!statSync(file).isFile()) {
      throw new Error(`${file} is not a file`)
    }

    execFileSync('curl', [
      '--silent', '--show-error', '--fail', '--output', '/dev/null',
      '--request', 'PUT', '--config', '-', '--data-binary', `@${file}`,
      '--header', 'Content-Type: application/octet-stream',
      `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/`
      + `${MEDIA_BUCKET}/objects/${mediaKey(number, batch, index, file)}`,
    ], { input: `header = "Authorization: Bearer ${token}"\n` })
  }
}

/**
 * GitHub answers with the run only when it is asked to. Without the run id the
 * client could not tell whether a merge happened.
 */
export function dispatchRequest(inputs, workflow = WORKFLOW) {
  return {
    args: [
      '-X', 'POST',
      '-H', `X-GitHub-Api-Version: ${API_VERSION}`,
      `repos/${REPOSITORY}/actions/workflows/${workflow}/dispatches`,
      '--input', '-',
    ],
    body: { ref: 'main', inputs, return_run_details: true },
  }
}

export async function waitForRun(
  runId,
  { timeout = TIMEOUT_MS, interval = POLL_INTERVAL_MS } = {},
) {
  const deadline = Date.now() + timeout

  while (Date.now() < deadline) {
    await sleep(interval)

    const run = ghApi([`repos/${REPOSITORY}/actions/runs/${runId}`])

    if (run.status === 'completed') {
      return { runId, conclusion: run.conclusion }
    }
  }

  throw new Error(
    'The run did not finish in time: '
    + `https://github.com/${REPOSITORY}/actions/runs/${runId}`,
  )
}

export async function runWorkflow(inputs, workflow = WORKFLOW, wait = {}) {
  const { args, body } = dispatchRequest(inputs, workflow)
  const dispatch = ghApi(args, JSON.stringify(body))

  if (!dispatch?.workflow_run_id) {
    throw new Error(
      'The workflow started, but GitHub did not return the run. Check the '
      + `pull request before you repeat this: https://github.com/${REPOSITORY}`
      + `/actions/workflows/${workflow}`,
    )
  }

  console.log(dispatch.html_url)

  return waitForRun(dispatch.workflow_run_id, wait)
}

export function readMessages(runId, title = 'PR Ops') {
  const { jobs } = ghApi([`repos/${REPOSITORY}/actions/runs/${runId}/jobs`])

  return jobs.flatMap((job) => {
    return ghApi([`repos/${REPOSITORY}/check-runs/${job.id}/annotations`])
  }).filter(annotation => annotation.title === title)
    .map(annotation => annotation.message)
}

async function main() {
  const { values, positionals: [operation, ...positionals] } = parseArgs({
    allowPositionals: true,
    options: {
      'title': { type: 'string' },
      'body-file': { type: 'string' },
      'branch': { type: 'string' },
      'base': { type: 'string' },
      'sha': { type: 'string' },
      'owner-approved': { type: 'boolean' },
    },
  })

  if (!OPERATIONS.includes(operation)) {
    throw new Error(`Usage: node scripts/pr.mjs ${OPERATIONS.join('|')}`)
  }

  const currentBranch = execFileSync(
    'git',
    ['branch', '--show-current'],
    { encoding: 'utf8' },
  ).trim()
  const inputs = buildInputs(operation, values, positionals, currentBranch)

  if (operation === 'attach') {
    const files = positionals.slice(1)

    if (!files.length) {
      throw new Error('attach needs at least one file')
    }

    inputs['media-batch'] = Date.now().toString(36)
    inputs['media-count'] = String(files.length)
    uploadMedia(inputs.number, inputs['media-batch'], files)
  }

  const { runId, conclusion } = await runWorkflow(inputs)

  for (const message of readMessages(runId)) {
    console.log(message)
  }

  if (conclusion !== 'success') {
    throw new Error(`PR Ops ended with ${conclusion}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main()
  } catch (exception) {
    console.error(exception.stderr || exception.message)
    process.exit(1)
  }
}
