#!/usr/bin/env node

/**
 * Checks a deployed page in the iPhone Simulator without the owner's computer
 * (BES-663). The "iOS check" workflow runs your steps in Safari and in the
 * home-screen app on a GitHub macOS runner, and this command downloads the
 * screenshots.
 *
 * Usage:
 *   node scripts/ios-check.mjs <target> <steps file> [output directory]
 *
 * `target` is a pull request number, `preview` (main) or `production`. The
 * steps file is one self-contained module, for example:
 *
 *   export default async (ios) => {
 *     await ios.open('/signin')
 *     await ios.tap('button=Reject all')
 *     await ios.tap('input[type=email]')
 *     ios.screenshot('keyboard')
 *     await ios.installApp('/signin')
 *     await ios.tap('input[type=email]')
 *     ios.screenshot('keyboard')
 *   }
 *
 * The helpers are described under `ios-check.yml` in
 * `.github/workflows/README.md`.
 *
 * The repository is public, so anybody can read the log and, until this
 * command deletes them, the screenshots. Use a throwaway account, never the
 * preview test account or the owner's.
 *
 * A check takes 15 to 40 minutes. GitHub drops a job that waits for a free
 * macOS runner for about 16 minutes, so the command starts it again.
 */

/* eslint-disable no-console */

import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { resolveOrigin } from './ci/ios-check.mjs'
import { ghApi, runWorkflow, waitForRun } from './pr.mjs'

const ACTIONS = 'repos/besidka/besidka/actions'
const WORKFLOW = 'ios-check.yml'
const WAIT = { timeout: 60 * 60_000, interval: 20_000 }
const MAX_ATTEMPTS = 5
const MAX_STEPS_LENGTH = 60_000
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024

export function buildInputs(target, steps) {
  resolveOrigin(target)

  if (!/^export default\b/m.test(steps)) {
    throw new Error('The steps file needs a default export')
  }

  if (steps.length > MAX_STEPS_LENGTH) {
    throw new Error(`The steps file is over ${MAX_STEPS_LENGTH} characters`)
  }

  return { target, steps }
}

export function hasNoRunner({ jobs }) {
  return jobs.every(({ conclusion, runner_id: runnerId }) => {
    return conclusion === 'cancelled' && !runnerId
  })
}

async function runCheck(inputs) {
  let run = await runWorkflow(inputs, WORKFLOW, WAIT)

  for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
    if (!hasNoRunner(ghApi([`${ACTIONS}/runs/${run.runId}/jobs`]))) {
      return run
    }

    console.log('No free macOS runner, starting again')
    ghApi(['-X', 'POST', `${ACTIONS}/runs/${run.runId}/rerun-failed-jobs`])
    run = await waitForRun(run.runId, WAIT)
  }

  return run
}

function download(runId, directory) {
  const { artifacts: [artifact] } = ghApi([
    `${ACTIONS}/runs/${runId}/artifacts`,
  ])

  if (!artifact) {
    throw new Error('The run has no screenshots')
  }

  const path = `${ACTIONS}/artifacts/${artifact.id}`
  const archive = join(directory, 'archive.zip')

  mkdirSync(directory, { recursive: true })
  writeFileSync(archive, execFileSync('gh', ['api', `${path}/zip`], {
    maxBuffer: MAX_ARCHIVE_BYTES,
  }))
  execFileSync('unzip', ['-q', '-o', archive, '-d', directory])
  rmSync(archive)
  ghApi(['-X', 'DELETE', path])
}

async function main() {
  const [target, stepsFile, output] = process.argv.slice(2)

  if (!target || !stepsFile) {
    throw new Error(
      'Usage: node scripts/ios-check.mjs '
      + '<pull request number>|preview|production <steps file> [directory]',
    )
  }

  const inputs = buildInputs(target, readFileSync(stepsFile, 'utf8'))
  const { runId, conclusion } = await runCheck(inputs)
  const directory = output ?? join(tmpdir(), `ios-check-${runId}`)

  download(runId, directory)

  const log = join(directory, 'log.txt')

  if (existsSync(log)) {
    console.log(readFileSync(log, 'utf8'))
  }

  for (const file of readdirSync(directory).sort()) {
    console.log(join(directory, file))
  }

  if (conclusion !== 'success') {
    throw new Error(`The iOS check ended with ${conclusion}`)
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
